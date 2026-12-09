import * as THREE from 'three';
import { CONFIG } from '../game/config';
import type { RoadPath } from '../road/RoadPath';
import type { Bus } from '../bus/Bus';
import { buildVehicle, SPECS, type VehicleKind } from './vehicles';
import { Rng } from '../utils/rng';
import { clamp } from '../utils/noise';

interface Vehicle {
  kind: VehicleKind;
  obj: THREE.Object3D;
  s: number;
  d: number;
  speed: number;
  cruise: number;
  len: number;
  wid: number;
  stopT: number;
  hitCooldown: number;
  honked: boolean;
}

export type TrafficEvent = { type: 'collision'; kind: VehicleKind; impact: number } | { type: 'honk'; dist: number };

/**
 * Oncoming traffic in the right-hand lane (Nepal drives on the left).
 * Vehicles slow for bends, squeeze to the edge when the bus wanders over the
 * centre line, and stop after a collision.
 */
export class Traffic {
  vehicles: Vehicle[] = [];
  events: TrafficEvent[] = [];
  private rng = new Rng(777);
  private group = new THREE.Group();
  private tmp = { x: 0, y: 0, z: 0 };

  constructor(private path: RoadPath, scene: THREE.Scene) {
    scene.add(this.group);
  }

  clear() {
    for (const v of this.vehicles) this.group.remove(v.obj);
    this.vehicles = [];
  }

  private spawn(s: number) {
    const r = this.rng.next();
    const kind: VehicleKind = r < 0.38 ? 'truck' : r < 0.75 ? 'jeep' : 'bike';
    const spec = SPECS[kind];
    const T = CONFIG.traffic;
    const cruise = (kind === 'truck' ? T.truckSpeed : kind === 'jeep' ? T.jeepSpeed : T.bikeSpeed) * this.rng.range(0.85, 1.1);
    const obj = buildVehicle(kind, this.rng.int(0, 4));
    this.group.add(obj);
    this.vehicles.push({ kind, obj, s, d: this.path.widthAt(s) * 0.25, speed: cruise * 0.7, cruise, len: spec.length, wid: spec.width, stopT: 0, hitCooldown: 0, honked: false });
  }

  update(dt: number, bus: Bus) {
    this.events.length = 0;
    const T = CONFIG.traffic;
    const p = this.path;
    const want = Math.round(T.baseCount * T.density);
    // despawn
    this.vehicles = this.vehicles.filter((v) => {
      const keep = v.s > bus.s - T.despawnBehind && v.s < bus.s + 1000 && v.s > 5;
      if (!keep) this.group.remove(v.obj);
      return keep;
    });
    // spawn ahead, out of sight
    if (this.vehicles.length < want && this.rng.chance(dt * 1.5)) {
      const s = bus.s + this.rng.range(T.spawnAhead[0], T.spawnAhead[1]);
      const ok = s < p.length - 60 && this.vehicles.every((v) => Math.abs(v.s - s) > 45);
      const inStop = p.stops.some((st) => Math.abs(st.s - s) < 30);
      if (ok && !inStop) this.spawn(s);
    }

    // order by s (descending travel direction → vehicle with smaller s is "ahead")
    this.vehicles.sort((a, b) => a.s - b.s);
    for (let k = 0; k < this.vehicles.length; k++) {
      const v = this.vehicles[k];
      const hw = p.widthAt(v.s) * 0.5;
      v.hitCooldown = Math.max(0, v.hitCooldown - dt);
      // target speed from curvature ahead
      let kmax = 0;
      for (let a = 0; a <= 40; a += 8) kmax = Math.max(kmax, Math.abs(p.curvAt(v.s - a)));
      let target = Math.min(v.cruise, Math.sqrt(T.maxLateralAccel / Math.max(kmax, 1e-4)));
      // downhill for them = uphill for the bus: trucks crawl up, roll down
      const g = -p.gradeAt(v.s);
      target *= clamp(1 - g * 3, 0.55, 1.15);
      // keep gap to vehicle ahead (smaller s)
      const ahead = k > 0 ? this.vehicles[k - 1] : null;
      if (ahead && v.s - ahead.s < 18 + v.len) target = Math.min(target, ahead.speed * 0.9);
      // bus in our lane ahead?
      const gap = v.s - bus.s;
      const busRight = bus.d + CONFIG.bus.width / 2 + 0.2;
      let laneD = hw * 0.5 + (hw < 3 ? 0.15 : 0);
      if (gap > 0 && gap < 70) {
        const myLeft = laneD - v.wid / 2;
        if (busRight > myLeft) {
          // squeeze to the edge and slow down
          laneD = Math.min(hw - v.wid / 2 + 0.25, laneD + (busRight - myLeft));
          const stillBlocked = busRight > laneD - v.wid / 2;
          const halfLens = (v.len + CONFIG.bus.length) / 2;
          const alongside = gap < halfLens + 1.5;
          if (alongside) {
            // already side by side: never freeze here, creep past hugging the edge
            target = Math.min(target, Math.max(2.5, Math.abs(bus.speed) < 0.5 ? 3 : target * 0.5));
          } else if (stillBlocked) {
            // wait nose-to-nose a few metres short of the bus
            target = Math.min(target, Math.max(0, (gap - halfLens - 4) * 0.4));
          }
        }
        // honk at the bus around blind corners
        if (!v.honked && gap < 55 && p.blindCorners.some((bc) => v.s > bc.s0 - 20 && v.s < bc.s1 + 20)) {
          v.honked = true;
          this.events.push({ type: 'honk', dist: gap });
        }
      }
      if (v.stopT > 0) {
        v.stopT -= dt;
        target = 0;
      }
      const acc = target > v.speed ? 1.6 : 4.5;
      v.speed += clamp(target - v.speed, -acc * dt, acc * dt);
      v.s -= v.speed * dt;
      v.d += clamp(laneD - v.d, -1.2 * dt, 1.2 * dt);

      // collision with the bus (road-space boxes)
      const ds = Math.abs(v.s - bus.s);
      const dd = Math.abs(v.d - bus.d);
      if (bus.state === 'driving' && ds < (v.len + CONFIG.bus.length) / 2 - 0.3 && dd < (v.wid + CONFIG.bus.width) / 2 - 0.15) {
        if (v.hitCooldown <= 0) {
          const impact = Math.abs(bus.speed) + v.speed;
          this.events.push({ type: 'collision', kind: v.kind, impact });
          v.hitCooldown = 2.5;
          v.stopT = 3.5;
          v.speed = 0;
        }
        // separate along the road
        const push = (v.len + CONFIG.bus.length) / 2 - 0.3 - ds;
        v.s += Math.sign(v.s - bus.s || 1) * Math.min(push, 0.5);
      }

      // place
      p.pointAt(v.s, v.d, this.tmp);
      v.obj.position.set(this.tmp.x, this.tmp.y, this.tmp.z);
      v.obj.rotation.set(0, -(p.headingAt(v.s) + Math.PI), 0);
      v.obj.rotateZ(-Math.atan(p.gradeAt(v.s))); // they face -s, so +grade means nose down
      if (v.kind === 'bike') v.obj.rotateX(clamp(-p.curvAt(v.s) * v.speed * v.speed * 0.08, -0.35, 0.35));
    }
  }
}
