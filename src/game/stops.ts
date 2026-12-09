import * as THREE from 'three';
import { CONFIG } from './config';
import type { RoadPath, StopInfo } from '../road/RoadPath';
import type { Bus } from '../bus/Bus';
import { Person } from './people';
import { Rng } from '../utils/rng';
import { nearHeight } from '../scenery/terrain';

export interface Rider {
  dest: number; // stop index
  boardS: number;
}

export type StopEvent =
  | { type: 'fare'; fare: number; tip: number }
  | { type: 'boarded' }
  | { type: 'served'; stop: StopInfo; index: number }
  | { type: 'missed'; stop: StopInfo; index: number; stranded: number }
  | { type: 'complete' };

/**
 * Bus stops along the route: road markings, waiting villagers, the door
 * exchange (alight first, then board), fares and tips.
 */
export class StopManager {
  next = 1; // index of next stop to serve
  riders: Rider[] = [];
  carried = 0;
  waiting: Person[] = [];
  private walkers: Person[] = [];
  private group = new THREE.Group();
  private rng = new Rng(4242);
  private exchange: { queueOff: number; queueOn: Person[]; t: number; active: boolean; boarding: number } | null = null;
  private spawnedFor = -1;
  events: StopEvent[] = [];
  lastServedS: number;

  constructor(private path: RoadPath, scene: THREE.Scene) {
    scene.add(this.group);
    this.lastServedS = path.stops[0].s + 10;
    this.buildMarkings(scene);
  }

  reset() {
    for (const p of [...this.waiting, ...this.walkers]) this.group.remove(p.group);
    this.waiting = [];
    this.walkers = [];
    this.exchange = null;
    this.next = 1;
    this.spawnedFor = -1;
    this.carried = 0;
    this.riders = [];
    this.lastServedS = this.path.stops[0].s + 10;
    const n = this.path.stops.length;
    for (let k = 0; k < CONFIG.gameplay.startPassengers; k++) {
      this.riders.push({ dest: 1 + Math.floor(this.rng.next() * (n - 1)), boardS: this.path.stops[0].s });
    }
  }

  /** Continue after a crash: resume at the last served stop. */
  resumeAt(stopIndex: number) {
    for (const p of [...this.waiting, ...this.walkers]) this.group.remove(p.group);
    this.waiting = [];
    this.walkers = [];
    this.exchange = null;
    this.spawnedFor = -1;
    this.next = stopIndex + 1;
    this.riders = this.riders.filter((r) => r.dest > stopIndex);
  }

  get current(): StopInfo | null {
    return this.path.stops[this.next] ?? null;
  }

  get exchanging(): boolean {
    return !!this.exchange?.active;
  }

  private buildMarkings(scene: THREE.Scene) {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 512;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, 128, 512);
    g.strokeStyle = '#ffd21f';
    g.lineWidth = 10;
    g.strokeRect(6, 6, 116, 500);
    g.globalAlpha = 0.35;
    g.lineWidth = 6;
    for (let y = -128; y < 512; y += 40) {
      g.beginPath();
      g.moveTo(0, y);
      g.lineTo(128, y + 128);
      g.stroke();
    }
    g.globalAlpha = 1;
    g.save();
    g.translate(64, 256);
    g.rotate(-Math.PI / 2);
    g.fillStyle = '#ffd21f';
    g.font = 'bold 54px system-ui';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('BUS STOP', 0, 0);
    g.restore();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshLambertMaterial({ map: tex, transparent: true, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, depthWrite: false });
    const L = CONFIG.gameplay.stopZoneLength;
    for (let k = 1; k < this.path.stops.length; k++) {
      const st = this.path.stops[k];
      const pos: number[] = [];
      const uv: number[] = [];
      const idx: number[] = [];
      const steps = 8;
      for (let r = 0; r <= steps; r++) {
        const s = st.s - L / 2 + (L * r) / steps;
        const hw = this.path.widthAt(s) * 0.5;
        for (const [d, u] of [
          [-hw + 0.25, 0],
          [-0.15, 1],
        ] as [number, number][]) {
          const p = this.path.pointAt(s, d, { x: 0, y: 0, z: 0 });
          pos.push(p.x, p.y + 0.05, p.z);
          uv.push(u, r / steps);
        }
        if (r > 0) {
          const a = (r - 1) * 2;
          idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      scene.add(mesh);
    }
  }

  private spawnWaiting(k: number) {
    const st = this.path.stops[k];
    const last = k === this.path.stops.length - 1;
    const count = last ? 0 : 2 + Math.floor(this.rng.next() * 5);
    const out = { x: 0, z: 0 };
    for (let q = 0; q < count; q++) {
      const p = new Person(this.rng);
      const s = st.s - 7 + this.rng.range(0, 10);
      const i = this.path.idx(s);
      const hw = this.path.width[i] * 0.5;
      const d = -(hw + this.rng.range(1.5, 3.4));
      const y = nearHeight(this.path, i, d, out);
      p.group.position.set(out.x, y, out.z);
      p.group.rotation.y = Math.atan2(this.path.tz[i], -this.path.tx[i]) + Math.PI + this.rng.range(-0.6, 0.6);
      p.dest = k + 1 + Math.floor(this.rng.next() * (this.path.stops.length - 1 - k));
      this.group.add(p.group);
      this.waiting.push(p);
    }
    this.spawnedFor = k;
  }

  inZone(bus: Bus): boolean {
    const st = this.current;
    if (!st) return false;
    return Math.abs(bus.s - st.s) < CONFIG.gameplay.stopZoneLength / 2 + 1.5 && bus.d < 0.3;
  }

  private doorWorld(bus: Bus, outward: number): THREE.Vector3 {
    const v = new THREE.Vector3(bus.model.doorX - 0.45, 0, bus.model.doorZ - outward);
    bus.model.root.updateMatrixWorld();
    v.applyMatrix4(bus.model.root.matrixWorld);
    v.y = this.path.heightAt(bus.s) + 0.05;
    return v;
  }

  update(dt: number, bus: Bus, comfort: number) {
    this.events.length = 0;
    const st = this.current;
    for (const p of this.walkers) p.update(dt);
    for (const p of this.waiting) p.update(dt);
    if (!st) return;
    // spawn villagers as the bus approaches
    if (this.spawnedFor !== this.next && st.s - bus.s < 380) this.spawnWaiting(this.next);

    // missed the stop?
    if (!this.exchange && bus.s > st.s + 45) {
      const stranded = this.riders.filter((r) => r.dest === this.next).length;
      for (const r of this.riders) if (r.dest === this.next) r.dest = Math.min(this.next + 1, this.path.stops.length - 1);
      for (const p of this.waiting) this.group.remove(p.group);
      this.waiting = [];
      this.events.push({ type: 'missed', stop: st, index: this.next, stranded });
      this.next++;
      return;
    }

    const stopped = Math.abs(bus.speed) < CONFIG.gameplay.stopMaxSpeed;
    const last = this.next === this.path.stops.length - 1;
    if (!this.exchange && bus.doorsOpen && stopped && this.inZone(bus)) {
      const off = this.riders.filter((r) => r.dest <= this.next).length;
      const space = CONFIG.gameplay.capacity - (this.riders.length - off);
      this.exchange = { queueOff: off, queueOn: this.waiting.slice(0, Math.max(0, space)), t: 0.6, active: true, boarding: 0 };
    }
    const ex = this.exchange;
    if (ex && ex.active) {
      if (!bus.doorsOpen || bus.state !== 'driving') {
        // doors closed early: whoever hasn't boarded is left behind
        ex.active = false;
      } else {
        ex.t -= dt;
        if (ex.t <= 0) {
          ex.t = 0.75;
          if (ex.queueOff > 0) {
            ex.queueOff--;
            const idx = this.riders.findIndex((r) => r.dest <= this.next);
            const r = this.riders.splice(idx, 1)[0];
            const km = Math.max(0.3, (bus.s - r.boardS) / 1000);
            const fare = Math.round(CONFIG.gameplay.baseFare + CONFIG.gameplay.farePerKm * km);
            const tip = Math.round(fare * CONFIG.gameplay.maxTipFraction * Math.max(0, (comfort - 30) / 70));
            this.carried++;
            this.events.push({ type: 'fare', fare, tip });
            // walk off toward the village
            const p = new Person(this.rng);
            const start = this.doorWorld(bus, 0.3);
            p.group.position.copy(start);
            this.group.add(p.group);
            this.walkers.push(p);
            const i = this.path.idx(bus.s + this.rng.range(-12, 12));
            const hw = this.path.width[i] * 0.5;
            const out = { x: 0, z: 0 };
            const d = -(hw + this.rng.range(4, 8));
            const y = nearHeight(this.path, i, d, out);
            p.walkTo(new THREE.Vector3(out.x, y, out.z), () => {
              this.group.remove(p.group);
              this.walkers = this.walkers.filter((w) => w !== p);
            });
          } else if (ex.queueOn.length > 0) {
            const p = ex.queueOn.shift()!;
            ex.t = 0.45;
            ex.boarding++;
            p.walkTo(this.doorWorld(bus, 0.25), () => {
              ex.boarding--;
              this.group.remove(p.group);
              this.waiting = this.waiting.filter((w) => w !== p);
              if (bus.doorsOpen) {
                this.riders.push({ dest: p.dest, boardS: this.path.stops[this.next]?.s ?? bus.s });
                this.events.push({ type: 'boarded' });
              }
            });
            this.walkers.push(p);
          } else if (ex.boarding <= 0) {
            ex.active = false;
            if (last) {
              this.events.push({ type: 'complete' });
              this.next++;
              this.exchange = null;
              return;
            }
          }
        }
      }
    }
    // stop is "served" once the exchange is over and doors are closed again
    if (ex && !ex.active && !bus.doorsOpen) {
      this.events.push({ type: 'served', stop: st, index: this.next });
      for (const p of this.waiting) this.group.remove(p.group);
      this.waiting = [];
      this.walkers = this.walkers.filter((w) => {
        if (!w.target) {
          this.group.remove(w.group);
          return false;
        }
        return true;
      });
      this.lastServedS = st.s;
      this.exchange = null;
      this.next++;
    }
  }

  /** Text for the on-screen prompt (or null). */
  promptText(bus: Bus, mobile: boolean): { text: string; ok: boolean } | null {
    const st = this.current;
    if (!st) return null;
    const dist = st.s - bus.s;
    const doorKey = mobile ? '🚪' : 'E';
    if (this.exchange?.active) return { text: `Passengers getting on and off at ${st.name}…`, ok: true };
    if (this.exchange && !this.exchange.active) return { text: `All aboard! Close the doors (${doorKey})`, ok: true };
    if (dist < 140 && dist > -40) {
      if (this.inZone(bus)) {
        if (Math.abs(bus.speed) >= CONFIG.gameplay.stopMaxSpeed) return { text: 'Stop the bus inside the box', ok: false };
        if (!bus.doorsOpen) return { text: `Open the doors (${doorKey})`, ok: true };
      } else if (dist > 0) return { text: `Bus stop ahead: ${st.name}. Pull into the yellow box`, ok: false };
    }
    return null;
  }
}
