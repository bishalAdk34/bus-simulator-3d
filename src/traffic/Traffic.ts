import * as THREE from 'three';
import { CONFIG } from '../game/config';
import type { Chowk, RoadPath } from '../road/RoadPath';
import { groundH } from '../scenery/ground';
import type { Bus } from '../bus/Bus';
import { ANIMALS, buildVehicle, SPECS, type VehicleKind } from './vehicles';
import { animateAnimal, setLying } from './animals';
import { Rng } from '../utils/rng';
import { clamp } from '../utils/noise';

export interface Vehicle {
  kind: VehicleKind;
  obj: THREE.Object3D;
  s: number;
  d: number;
  /** travel direction along the road: -1 oncoming, +1 same way as the bus, 0 an animal wandering */
  dir: -1 | 0 | 1;
  speed: number; // ≥ 0, along dir
  cruise: number;
  len: number;
  wid: number;
  stopT: number;
  hitCooldown: number;
  honked: boolean;
  /** same-way vehicle pulled over to let the bus by (seconds left) */
  yieldT: number;
  /** animal scared off the road by the horn */
  flee: number; // 0 = no, else side (-1 / 1)
  /** one-lane standoff (oncoming trucks): waiting → reversing → pulled in */
  standoff: 'none' | 'waiting' | 'reversing' | 'pulled';
  standT: number;
  reverseFrom: number;
  /** rival micro: stop indices already worked */
  visited: Set<number>;
  dwell: number;
  wander: number;
  lying: boolean; // a cow dozing on the road
  prevS: number;
  prevD: number;
  /** at a chowk: pulling out of / turning into a side lane */
  cross: CrossState | null;
  /** chowks this vehicle already decided not to turn into */
  passed: Set<Chowk>;
  gone: boolean;
  face: number;
  /** pass-by sound already played for this approach */
  passSnd: boolean;
}

interface CrossState {
  c: Chowk;
  side: 1 | -1;
  phase: 'out' | 'wait' | 'turn' | 'in' | 'leave';
  e: number; // metres up the lane from the road edge
  t: number;
  clearT: number;
  turnDir: -1 | 1;
  fromS: number;
  fromD: number;
}

export type TrafficEvent =
  /** atFault: the bus drove into it (false = it drove into the bus, e.g. rear-ended a stopped bus) */
  | { type: 'collision'; kind: VehicleKind; impact: number; atFault: boolean; s: number; d: number }
  | { type: 'honk'; dist: number }
  | { type: 'rivalStop'; stop: number }
  | { type: 'standoff'; phase: 'blocked' | 'reversing' }
  | { type: 'yield'; kind: VehicleKind }
  /** a vehicle is about to go past the bus (side: -1 left … 1 right) */
  | { type: 'passBy'; kind: VehicleKind; closing: number; side: number; lateral: number };

/**
 * Traffic on the hill road (Nepal drives on the left):
 *  - oncoming trucks, jeeps and bikes in the right lane; on a one-lane stretch a
 *    truck stops nose to nose and, if you wait or honk, reverses to a wider spot,
 *  - slow tractors and laden trucks going your way; honk and they pull over,
 *  - a rival micro bus racing to the next stop to take your passengers,
 *  - cows, goats and dogs on the road; the horn shoos them off (don't hit a cow).
 */
export class Traffic {
  vehicles: Vehicle[] = [];
  events: TrafficEvent[] = [];
  private rng = new Rng(777);
  private group = new THREE.Group();
  private tmp = { x: 0, y: 0, z: 0 };
  private honkT = 0; // the bus honked recently
  private seeded = new Set<Chowk>();

  constructor(private path: RoadPath, scene: THREE.Scene) {
    scene.add(this.group);
  }

  clear() {
    for (const v of this.vehicles) this.group.remove(v.obj);
    this.vehicles = [];
    this.seeded.clear();
  }

  /** The bus sounded its horn. */
  honk() {
    this.honkT = 1.2;
  }

  /** Vehicle (or animal) that is moving aside for the bus right now. */
  yielding(v: Vehicle): boolean {
    return v.yieldT > 0 || v.flee !== 0 || v.standoff === 'pulled' || v.standoff === 'reversing';
  }

  private pick(): { kind: VehicleKind; dir: -1 | 0 | 1 } {
    const r = this.rng.next();
    const T = CONFIG.traffic;
    if (r < T.animalChance) return { kind: this.rng.pick(ANIMALS), dir: 0 };
    if (r < T.animalChance + T.sameWayChance) {
      const q = this.rng.next();
      return { kind: q < 0.4 ? 'tractor' : q < 0.7 ? 'truck' : 'micro', dir: 1 };
    }
    const q = this.rng.next();
    return { kind: q < 0.38 ? 'truck' : q < 0.75 ? 'jeep' : 'bike', dir: -1 };
  }

  private time = 0;

  private spawn(s: number) {
    const { kind, dir } = this.pick();
    this.add(kind, dir, s);
    // goats travel in herds
    if (kind === 'goat') {
      const n = this.rng.int(2, 5);
      const lead = this.vehicles[this.vehicles.length - 1];
      for (let k = 0; k < n; k++) this.add('goat', 0, s + this.rng.range(-6, 6), lead.d + this.rng.range(-1.5, 1.5));
    }
  }

  private add(kind: VehicleKind, dir: -1 | 0 | 1, s: number, dOverride?: number) {
    const spec = SPECS[kind];
    const T = CONFIG.traffic;
    const base: Record<VehicleKind, number> = {
      truck: dir > 0 ? T.ladenTruckSpeed : T.truckSpeed,
      jeep: T.jeepSpeed,
      bike: T.bikeSpeed,
      tractor: T.tractorSpeed,
      micro: T.microSpeed,
      cow: 0.25,
      goat: 0.35,
      dog: 0.5,
    };
    const cruise = base[kind] * this.rng.range(0.85, 1.1);
    const obj = buildVehicle(kind, this.rng.int(0, 4));
    this.group.add(obj);
    const hw = this.path.widthAt(s) * 0.5;
    const d = dOverride ?? (dir < 0 ? hw * 0.5 : dir > 0 ? -hw * 0.5 : this.rng.range(-hw * 0.7, hw * 0.7));
    const lying = kind === 'cow' && this.rng.chance(0.4);
    if (lying) setLying(obj, true);
    this.vehicles.push({
      kind,
      obj,
      s,
      d,
      dir,
      speed: cruise * 0.7,
      cruise,
      len: spec.length,
      wid: spec.width,
      stopT: 0,
      hitCooldown: 0,
      honked: false,
      yieldT: 0,
      flee: 0,
      standoff: 'none',
      standT: 0,
      reverseFrom: 0,
      visited: new Set(),
      dwell: 0,
      wander: this.rng.range(0, 6.28),
      lying,
      prevS: s,
      prevD: d,
      cross: null,
      passed: new Set(),
      gone: false,
      face: 0,
      passSnd: false,
    });
  }

  /** A vehicle waiting up a chowk lane to pull out onto the highway. */
  private seedChowk(c: Chowk) {
    const q = this.rng.next();
    const kind: VehicleKind = q < 0.35 ? 'bike' : q < 0.65 ? 'jeep' : q < 0.85 ? 'tractor' : 'micro';
    const side: 1 | -1 = c.side === 0 ? (this.rng.chance(0.5) ? 1 : -1) : c.side;
    this.add(kind, 0, c.s);
    const v = this.vehicles[this.vehicles.length - 1];
    const e = Math.min(c.len - 3, 22) * this.rng.range(0.6, 1);
    v.cross = { c, side, phase: 'out', e, t: 0, clearT: 0, turnDir: this.rng.chance(0.5) ? 1 : -1, fromS: 0, fromD: 0 };
    v.speed = 0;
    v.stopT = this.rng.range(0, 3); // sets off when it likes
    v.d = side * (this.path.widthAt(c.s) / 2 + e);
    v.s = c.s - side * c.laneW * 0.22; // keeps to its left
    v.face = this.path.headingAt(c.s) + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
  }

  /** Chowk movements: pull out, give way, turn onto the highway; or turn off it and drive away up the lane. */
  private crossing(v: Vehicle, dt: number, bus: Bus) {
    const x = v.cross!;
    const c = x.c;
    const hw = this.path.widthAt(c.s) / 2;
    const ease = (t: number) => t * t * (3 - 2 * t);
    const cruise = v.kind === 'bike' ? 4.5 : v.kind === 'tractor' ? 2.5 : 3.8;
    if (v.stopT > 0) {
      v.stopT -= dt;
      return;
    }
    if (x.phase === 'out' || x.phase === 'wait') {
      // conflict: the bus (or anything else) coming through the junction
      const gapBus = (c.s - bus.s) * Math.sign(bus.speed || 1);
      const busComing = gapBus > -CONFIG.bus.length && gapBus < 18 + Math.abs(bus.speed) * 3.5 && Math.abs(bus.speed) > 0.4;
      const busBlocking = Math.abs(c.s - bus.s) < CONFIG.bus.length / 2 + 4 && Math.abs(bus.d) < hw + 1;
      const other = this.vehicles.some((o) => o !== v && !o.cross && o.dir !== 0 && Math.abs(o.s - c.s) < 22);
      const blocked = busComing || busBlocking || other;
      if (x.phase === 'out') {
        const stopAt = 2.2;
        const target = x.e > stopAt + 4 ? cruise : Math.max(0.6, (x.e - stopAt) * 0.8);
        v.speed += clamp(target - v.speed, -3 * dt, 1.5 * dt);
        x.e = Math.max(stopAt, x.e - v.speed * dt);
        if (x.e <= stopAt + 0.05) {
          x.phase = 'wait';
          v.speed = 0;
        }
      } else {
        x.clearT = blocked ? 0 : x.clearT + dt;
        if (x.clearT > 0.9) {
          x.phase = 'turn';
          x.t = 0;
          x.fromS = v.s;
          x.fromD = x.side * (hw + x.e);
        }
      }
      v.d = x.side * (hw + x.e);
      return;
    }
    if (x.phase === 'turn' || x.phase === 'in') {
      x.t = Math.min(1, x.t + dt / 2.4);
      const k = ease(x.t);
      if (x.phase === 'turn') {
        const laneD = x.turnDir > 0 ? -hw * 0.5 : hw * 0.5;
        v.s = x.fromS + x.turnDir * 7 * k;
        v.d = x.fromD + (laneD - x.fromD) * Math.min(1, k * 1.25);
        if (x.t >= 1) {
          v.cross = null;
          v.dir = x.turnDir;
          v.speed = 3;
          v.d = laneD;
        }
      } else {
        const toS = c.s - x.side * c.laneW * 0.22 * -1;
        v.s = x.fromS + (toS - x.fromS) * k;
        v.d = x.fromD + (x.side * (hw + 4) - x.fromD) * k * k;
        if (x.t >= 1) {
          x.phase = 'leave';
          x.e = 4;
          v.speed = 3;
        }
      }
      return;
    }
    // leave: up the lane and away
    v.speed += clamp(cruise - v.speed, -3 * dt, 1.5 * dt);
    x.e += v.speed * dt;
    v.d = x.side * (hw + x.e);
    if (x.e > Math.min(c.len, 40)) v.gone = true;
  }

  update(dt: number, bus: Bus) {
    this.events.length = 0;
    this.time += dt;
    const T = CONFIG.traffic;
    const p = this.path;
    const want = Math.round(T.baseCount * T.density);
    const honked = this.honkT > 0;
    this.honkT = Math.max(0, this.honkT - dt);
    // despawn (animals that fled are gone once out of sight)
    this.vehicles = this.vehicles.filter((v) => {
      const keep = !v.gone && v.s > bus.s - T.despawnBehind && v.s < bus.s + 1000 && v.s > 5 && v.s < p.length + 200;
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

    // someone waiting to pull out at the next chowks
    for (const c of p.chowks) {
      const ahead = c.s - bus.s;
      if (ahead < 70 || ahead > 300 || this.seeded.has(c)) continue;
      this.seeded.add(c);
      if (this.rng.chance(c.town ? 0.9 : 0.6)) this.seedChowk(c);
      if (c.town && this.rng.chance(0.6)) this.seedChowk(c);
    }

    for (const v of this.vehicles) {
      v.hitCooldown = Math.max(0, v.hitCooldown - dt);
      // highway traffic sometimes turns off into a chowk lane
      if (!v.cross && v.dir !== 0 && v.kind !== 'truck' && v.kind !== 'micro' && v.standoff === 'none') {
        for (const c of p.chowks) {
          const to = (c.s - v.s) * v.dir;
          if (to < 4 || to > 10 || v.passed.has(c)) continue;
          v.passed.add(c);
          if (Math.abs(c.s - bus.s) > 25 && this.rng.chance(0.3)) {
            const side: 1 | -1 = c.side === 0 ? (this.rng.chance(0.5) ? 1 : -1) : c.side;
            v.cross = { c, side, phase: 'in', e: 0, t: 0, clearT: 0, turnDir: v.dir as 1 | -1, fromS: v.s, fromD: v.d };
            v.dir = 0;
          }
        }
      }
      if (v.cross) this.crossing(v, dt, bus);
      else if (v.dir < 0) this.oncoming(v, dt, bus, honked);
      else if (v.dir > 0) this.sameWay(v, dt, bus, honked);
      else this.animal(v, dt, bus, honked);

      // going past the bus: start the pass-by sound so its loudest moment lands as they cross
      if (v.dir !== 0) {
        const rel = v.s - bus.s;
        const relV = (v.cross ? 0 : v.dir * v.speed) - bus.speed; // d(rel)/dt
        const closing = Math.abs(relV);
        const lateral = Math.abs(v.d - bus.d);
        if (Math.abs(rel) > 45) v.passSnd = false;
        else if (!v.passSnd && rel * relV < 0 && closing > 2 && lateral < 12 && Math.abs(rel) < closing * 0.75 + (v.len + CONFIG.bus.length) / 2) {
          v.passSnd = true;
          this.events.push({ type: 'passBy', kind: v.kind, closing, side: (v.d - bus.d) / 5, lateral });
        }
      }
      // collision with the bus (road-space boxes)
      const ds = Math.abs(v.s - bus.s);
      const dd = Math.abs(v.d - bus.d);
      const sideways = !!v.cross && v.cross.phase !== 'turn' && v.cross.phase !== 'in';
      const vl = sideways ? v.wid : v.len;
      const vw = sideways ? v.len : v.wid;
      if (bus.state === 'driving' && ds < (vl + CONFIG.bus.length) / 2 - 0.3 && dd < (vw + CONFIG.bus.width) / 2 - 0.15) {
        if (v.hitCooldown <= 0) {
          const impact = v.dir < 0 ? Math.abs(bus.speed) + v.speed : Math.abs(bus.speed - v.dir * v.speed);
          // who closed the gap? speeds toward each other along the road
          const side = Math.sign(v.s - bus.s) || 1; // where the vehicle is: +1 ahead, -1 behind
          const busToward = bus.speed * side;
          const vehToward = -v.dir * v.speed * side;
          const atFault = v.cross ? v.cross.phase === 'wait' || v.cross.phase === 'out' || Math.abs(bus.speed) > 4 : v.dir === 0 || busToward > 0.8 || (busToward > 0.3 && busToward >= vehToward);
          this.events.push({ type: 'collision', kind: v.kind, impact, atFault, s: v.s, d: v.d });
          v.hitCooldown = 2.5;
          v.stopT = 3.5;
          v.speed = 0;
          if (v.dir === 0) v.flee = v.d > bus.d ? 1 : -1; // a hit animal bolts
          if (v.dir > 0) v.yieldT = Math.max(v.yieldT, 4); // after a bump the driver keeps to the edge
        }
        // separate along the road
        const push = (vl + CONFIG.bus.length) / 2 - 0.3 - ds;
        if (!v.cross) v.s += Math.sign(v.s - bus.s || 1) * Math.min(push, 0.5);
      }

      // place: oncoming face -s, the others face +s (animals face their wander direction)
      const ox = v.obj.position.x;
      const oz = v.obj.position.z;
      p.pointAt(v.s, v.d, this.tmp);
      // off the tarmac (chowk lanes, verges): stand on the ground
      const offRoad = Math.abs(v.d) > p.widthAt(v.s) / 2 + 0.6;
      const y = offRoad ? groundH(p, this.tmp.x, this.tmp.z, p.idx(v.s)) : this.tmp.y;
      v.obj.position.set(this.tmp.x, y, this.tmp.z);
      const h = p.headingAt(v.s);
      let face = v.dir < 0 ? h + Math.PI : v.dir > 0 ? h : h + (v.flee ? v.flee * 1.4 : Math.sin(v.wander) * 1.2);
      if (v.cross) {
        const mx = this.tmp.x - ox;
        const mz = this.tmp.z - oz;
        const sgn = v.cross.side;
        // waiting / driving on the lane: nose along it; turning: along the motion
        if (Math.hypot(mx, mz) > 0.002 && Math.hypot(mx, mz) < 3) face = Math.atan2(mz, mx);
        else if (v.cross.phase === 'leave') face = h + (sgn > 0 ? Math.PI / 2 : -Math.PI / 2);
        else face = v.cross.phase === 'turn' ? v.face : h + (sgn > 0 ? -Math.PI / 2 : Math.PI / 2);
        let df = face - v.face;
        while (df > Math.PI) df -= 2 * Math.PI;
        while (df < -Math.PI) df += 2 * Math.PI;
        face = v.face + df * Math.min(1, dt * 8);
      }
      v.face = face;
      v.obj.rotation.set(0, -face, 0);
      if (!v.cross && !offRoad) v.obj.rotateZ((v.dir < 0 ? -1 : 1) * Math.atan(p.gradeAt(v.s)));
      if (v.kind === 'bike') v.obj.rotateX(clamp(-p.curvAt(v.s) * v.speed * v.speed * 0.08, -0.35, 0.35));
    }
  }

  /** Target speed from the bends ahead (in travel direction). */
  private bendSpeed(v: Vehicle, dir: number): number {
    const p = this.path;
    let kmax = 0;
    for (let a = 0; a <= 40; a += 8) kmax = Math.max(kmax, Math.abs(p.curvAt(v.s + dir * a)));
    let target = Math.min(v.cruise, Math.sqrt(CONFIG.traffic.maxLateralAccel / Math.max(kmax, 1e-4)));
    const g = dir * p.gradeAt(v.s); // + = climbing for them
    target *= clamp(1 - g * 3, 0.55, 1.15);
    return target;
  }

  /** Closest vehicle in front of v going the same way (gap bumper to bumper). */
  private leaderGap(v: Vehicle): Vehicle | null {
    let best: Vehicle | null = null;
    let bestGap = 1e9;
    for (const o of this.vehicles) {
      if (o === v || o.dir !== v.dir) continue;
      const gap = (o.s - v.s) * v.dir;
      if (gap > 0 && gap < bestGap && Math.abs(o.d - v.d) < 1.6) {
        bestGap = gap;
        best = o;
      }
    }
    return best && bestGap < 18 + v.len ? best : null;
  }

  private oncoming(v: Vehicle, dt: number, bus: Bus, honked: boolean) {
    const p = this.path;
    const T = CONFIG.traffic;
    const hw = p.widthAt(v.s) * 0.5;
    let target = this.bendSpeed(v, -1);
    const lead = this.leaderGap(v);
    if (lead) target = Math.min(target, lead.speed * 0.9);
    const gap = v.s - bus.s;
    const busRight = bus.d + CONFIG.bus.width / 2 + 0.2;
    let laneD = hw * 0.5 + (hw < 3 ? 0.15 : 0);
    const halfLens = (v.len + CONFIG.bus.length) / 2;

    // ---- one-lane standoff: a big truck can't pass the bus on a narrow stretch ----
    if (v.kind === 'truck' && v.standoff === 'none' && hw * 2 < T.oneLaneWidth && gap > halfLens + 2 && gap < 70 && bus.speed > -0.5) {
      v.standoff = 'waiting';
      v.standT = 0;
      this.events.push({ type: 'standoff', phase: 'blocked' });
    }
    if (v.standoff === 'waiting') {
      target = Math.min(target, Math.max(0, (gap - halfLens - 6) * 0.4));
      laneD = hw - v.wid / 2 + 0.1;
      if (v.speed < 0.3 && Math.abs(bus.speed) < 0.8) v.standT += dt;
      // the bus waited (or honked): the truck driver backs up to a wider spot
      if ((v.standT > T.standoffWait || (honked && v.standT > 0.5)) && gap > 0) {
        v.standoff = 'reversing';
        v.reverseFrom = v.s;
        this.events.push({ type: 'standoff', phase: 'reversing' });
      }
      // the bus squeezed past anyway, or backed away
      if (gap < 0 || gap > 120) v.standoff = 'none';
    }
    if (v.standoff === 'reversing') {
      laneD = hw - v.wid / 2 + 0.1;
      v.speed = 0;
      const wide = p.widthAt(v.s) >= T.oneLaneWidth + 0.6 && p.widthAt(v.s + 6) >= T.oneLaneWidth + 0.6;
      if (wide || v.s - v.reverseFrom > 90) v.standoff = 'pulled';
      else v.s += T.reverseSpeed * dt; // backwards for an oncoming truck = +s
    }
    if (v.standoff === 'pulled') {
      // tucked in against the edge until the bus is by
      laneD = hw - v.wid / 2 + 0.35;
      target = gap > -halfLens ? 0 : target;
      if (gap < -halfLens - 4) v.standoff = 'none';
    }
    if (v.standoff === 'none' && gap > 0 && gap < 70) {
      const myLeft = laneD - v.wid / 2;
      if (busRight > myLeft) {
        // squeeze to the edge and slow down
        laneD = Math.min(hw - v.wid / 2 + 0.25, laneD + (busRight - myLeft));
        const stillBlocked = busRight > laneD - v.wid / 2;
        const alongside = gap < halfLens + 1.5;
        if (alongside) {
          // already side by side: never freeze here, creep past hugging the edge
          target = Math.min(target, Math.max(2.5, Math.abs(bus.speed) < 0.5 ? 3 : target * 0.5));
        } else if (stillBlocked) {
          // wait nose-to-nose a few metres short of the bus
          target = Math.min(target, Math.max(0, (gap - halfLens - 4) * 0.4));
        }
      }
    }
    // honk at the bus around blind corners
    if (!v.honked && gap > 0 && gap < 55 && p.blindCorners.some((bc) => v.s > bc.s0 - 20 && v.s < bc.s1 + 20)) {
      v.honked = true;
      this.events.push({ type: 'honk', dist: gap });
    }
    if (v.stopT > 0) {
      v.stopT -= dt;
      target = 0;
    }
    if (v.standoff !== 'reversing') {
      const acc = target > v.speed ? 1.6 : 4.5;
      v.speed += clamp(target - v.speed, -acc * dt, acc * dt);
      v.s -= v.speed * dt;
    }
    v.d += clamp(laneD - v.d, -1.2 * dt, 1.2 * dt);
  }

  private sameWay(v: Vehicle, dt: number, bus: Bus, honked: boolean) {
    const p = this.path;
    const T = CONFIG.traffic;
    const hw = p.widthAt(v.s) * 0.5;
    let target = this.bendSpeed(v, 1);
    const lead = this.leaderGap(v);
    if (lead) target = Math.min(target, lead.speed * 0.9);
    let laneD = -hw * 0.5;
    const behind = v.s - bus.s; // > 0: the bus is behind us
    // the bus is ahead in our lane: follow it, never drive into it. If it is
    // stopped (at a stop, or waiting), squeeze past on the right when there is room.
    const B = CONFIG.bus;
    const gapBus = -behind - (v.len + B.length) / 2;
    if (gapBus > -2 && gapBus < 45) {
      const busFwd = Math.max(0, bus.speed);
      if (busFwd < 1.2 && gapBus < 28) {
        const passD = bus.d + (B.width + v.wid) / 2 + 0.7;
        if (passD + v.wid / 2 <= hw + 0.4) laneD = passD;
      }
      const inLane = Math.abs(bus.d - v.d) < (v.wid + B.width) / 2 + 0.5;
      if (inLane) target = Math.min(target, busFwd + Math.sqrt(2 * 3 * Math.max(0, gapBus - 4)));
    }
    // the bus honks close behind: tractors and laden trucks pull over and slow ("side dinus")
    if (honked && v.kind !== 'micro' && behind > 0 && behind < 45 && v.yieldT <= 0) {
      v.yieldT = T.yieldSec;
      this.events.push({ type: 'yield', kind: v.kind });
    }
    if (v.yieldT > 0) {
      v.yieldT -= dt;
      laneD = -(hw - v.wid / 2 + 0.3);
      target = Math.min(target, v.cruise * 0.5);
      if (behind < -(v.len + CONFIG.bus.length) / 2 - 5) v.yieldT = 0; // the bus is well past
      else if (behind < 30 && bus.d > v.d) v.yieldT = Math.max(v.yieldT, 0.5); // never pull back out while it's passing
    }
    // the rival micro dives into every stop ahead of the bus and loads up
    if (v.kind === 'micro') {
      const st = p.stops;
      for (let k = 1; k < st.length - 1; k++) {
        if (v.visited.has(k)) continue;
        const ahead = st[k].s - v.s;
        if (ahead < -4) {
          v.visited.add(k);
          continue;
        }
        if (ahead < 40) target = Math.min(target, Math.max(0, ahead * 0.35));
        if (ahead < 2 && v.speed < 0.6) {
          v.dwell += dt;
          laneD = -(hw - v.wid / 2 + 0.2);
          if (v.dwell > T.microDwell) {
            v.visited.add(k);
            v.dwell = 0;
            this.events.push({ type: 'rivalStop', stop: k });
          } else target = 0;
        }
        break;
      }
    }
    if (v.stopT > 0) {
      v.stopT -= dt;
      target = 0;
    }
    const acc = target > v.speed ? 1.2 : 4;
    v.speed += clamp(target - v.speed, -acc * dt, acc * dt);
    v.s += v.speed * dt;
    v.d += clamp(laneD - v.d, -1.0 * dt, 1.0 * dt);
  }

  private animal(v: Vehicle, dt: number, bus: Bus, honked: boolean) {
    const p = this.path;
    const hw = p.widthAt(v.s) * 0.5;
    const ahead = v.s - bus.s;
    if (honked && v.flee === 0 && ahead > 0 && ahead < 55) {
      // cows are stubborn: they amble off slowly
      v.flee = v.d >= 0 ? 1 : -1;
      this.events.push({ type: 'yield', kind: v.kind });
    }
    if (v.stopT > 0) v.stopT -= dt;
    // gait from how far it actually moved this frame
    const moved = Math.hypot(v.s - v.prevS, v.d - v.prevD) / Math.max(dt, 1e-3);
    v.prevS = v.s;
    v.prevD = v.d;
    animateAnimal(v.obj, dt, moved, this.time);
    if (v.lying) {
      // a dozing cow only gets up when it's honked at or hit
      if (v.flee) {
        v.lying = false;
        setLying(v.obj, false);
        v.stopT = Math.max(v.stopT, 1.5); // takes a moment to stand
      }
      return;
    }
    if (v.stopT > 0 && v.flee) return; // still getting up
    if (v.flee) {
      const out = v.flee * (hw + 2.5);
      const sp = v.kind === 'cow' ? 0.9 : v.kind === 'goat' ? 2.2 : 3;
      v.d += clamp(out - v.d, -sp * dt, sp * dt);
      return;
    }
    // wander about the road
    v.wander += dt * 0.25;
    v.d = clamp(v.d + Math.sin(v.wander * 1.7) * v.cruise * dt, -hw + 0.4, hw - 0.4);
    v.s += Math.cos(v.wander) * v.cruise * 0.5 * dt;
  }
}
