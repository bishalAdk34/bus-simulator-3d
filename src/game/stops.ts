import * as THREE from 'three';
import { CONFIG } from './config';
import type { RoadPath, StopInfo } from '../road/RoadPath';
import type { Bus } from '../bus/Bus';
import { Person } from './people';
import { Rng } from '../utils/rng';
import { nearHeight } from '../scenery/terrain';
import { BREAK_INFO, type BreakKind } from './routes';

export interface Rider {
  dest: number; // stop index
  boardKm: number; // real km where they got on (fares use real distance)
}

export type StopEvent =
  | { type: 'fare'; fare: number; tip: number }
  | { type: 'boarded' }
  | { type: 'arrive'; stop: StopInfo; index: number }
  | { type: 'served'; stop: StopInfo; index: number }
  | { type: 'missed'; stop: StopInfo; index: number; stranded: number }
  | { type: 'breakStart'; stop: StopInfo; kind: BreakKind }
  | { type: 'breakEnd'; stop: StopInfo; kind: BreakKind }
  | { type: 'breakOver'; stop: StopInfo }
  | { type: 'leftBehind'; stop: StopInfo; count: number }
  | { type: 'complete' };

type BreakPhase = 'out' | 'rest' | 'return';

interface BreakState {
  kind: BreakKind;
  phase: BreakPhase;
  t: number;
  off: number; // riders who got off for tea / khana
  back: number; // how many are back on board (fractional while boarding)
  walkers: Person[]; // the ones you can see
  hurry: boolean;
  skip: boolean;
}

/**
 * Bus stops along the route: road markings, waiting villagers, the door
 * exchange (alight first, then board), fares and tips, and at hotel stops the
 * tea / khana break (everyone off, rest, "hidnus hidnus!", everyone back on).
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
  private brk: BreakState | null = null;
  private breakDone = false;
  events: StopEvent[] = [];
  lastServedS: number;
  /** clock minutes that passed this frame because of a break */
  minutesGained = 0;

  constructor(private path: RoadPath, scene: THREE.Scene) {
    scene.add(this.group);
    this.lastServedS = path.stops[0].s + 10;
    this.buildMarkings(scene);
  }

  private clearPeople() {
    for (const p of [...this.waiting, ...this.walkers]) this.group.remove(p.group);
    for (const p of this.brk?.walkers ?? []) this.group.remove(p.group);
    this.waiting = [];
    this.walkers = [];
    this.exchange = null;
    this.brk = null;
    this.breakDone = false;
    this.spawnedFor = -1;
  }

  reset() {
    this.clearPeople();
    this.next = 1;
    this.carried = 0;
    this.riders = [];
    this.lastServedS = this.path.stops[0].s + 10;
    const n = this.path.stops.length;
    for (let k = 0; k < CONFIG.gameplay.startPassengers; k++) {
      this.riders.push({ dest: 1 + Math.floor(this.rng.next() * (n - 1)), boardKm: this.path.stops[0].km });
    }
  }

  /** Continue after a crash: resume at the last served stop. */
  resumeAt(stopIndex: number) {
    this.clearPeople();
    this.next = stopIndex + 1;
    this.riders = this.riders.filter((r) => r.dest > stopIndex);
  }

  get current(): StopInfo | null {
    return this.path.stops[this.next] ?? null;
  }

  get exchanging(): boolean {
    return !!this.exchange?.active;
  }

  /** Everyone is off and on (and any tea/khana break is over): doors can close. Used by the autopilot. */
  get readyToLeave(): boolean {
    const ex = this.exchange;
    const st = this.current;
    if (!ex || ex.active || this.brk || !st) return false;
    const last = this.next === this.path.stops.length - 1;
    const breakPending = !!st.break && !last && !this.breakDone && this.riders.length > 0;
    return !breakPending;
  }

  /** Break overlay info (null when no break is running). */
  get breakInfo(): { kind: BreakKind; phase: BreakPhase; frac: number; secsLeft: number; off: number; back: number } | null {
    const b = this.brk;
    if (!b) return null;
    const G = CONFIG.breaks;
    const total = b.phase === 'rest' ? G.restSec : b.phase === 'return' ? G.returnSec : G.outSec;
    return { kind: b.kind, phase: b.phase, frac: 1 - Math.max(0, b.t) / total, secsLeft: Math.max(0, b.t), off: b.off, back: Math.floor(b.back) };
  }

  /** "F": finish the rest early (passengers come straight back). */
  skipBreak() {
    if (this.brk && this.brk.phase !== 'return') this.brk.skip = true;
  }

  /** Horn while they walk back: passengers hurry. */
  hurry() {
    if (this.brk?.phase === 'return' && !this.brk.hurry) {
      this.brk.hurry = true;
      for (const p of this.brk.walkers) p.speed *= 1.9;
    }
  }

  private stopTexture(top: string, bottom: string | null): THREE.MeshLambertMaterial {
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
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    if (bottom) {
      g.font = 'bold 46px system-ui';
      g.fillText(top, 0, -24);
      g.font = 'bold 40px system-ui';
      g.fillText(bottom, 0, 26);
    } else {
      g.font = 'bold 54px system-ui';
      g.fillText(top, 0, 0);
    }
    g.restore();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshLambertMaterial({ map: tex, transparent: true, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, depthWrite: false });
  }

  private buildMarkings(scene: THREE.Scene) {
    const busMat = this.stopTexture('BUS STOP', null);
    let hotelMat: THREE.MeshLambertMaterial | null = null;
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
      const mat = st.break ? (hotelMat ??= this.stopTexture('HOTEL', 'BUS STOP')) : busMat;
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

  /** A point on the road surface (s, d). */
  private roadPoint(s: number, d: number): THREE.Vector3 {
    const p = this.path.pointAt(s, d, { x: 0, y: 0, z: 0 });
    return new THREE.Vector3(p.x, p.y + 0.05, p.z);
  }

  /** A spot in front of the roadside hotels (hill side, just past the stop). */
  private hotelSpot(st: StopInfo): THREE.Vector3 {
    const s = st.s + 16 + this.rng.range(-3, 3) + (this.rng.chance(0.4) ? this.rng.range(8, 14) : 0);
    const i = this.path.idx(s);
    const hw = this.path.width[i] * 0.5;
    const out = { x: 0, z: 0 };
    const d = hw + this.rng.range(1.4, 2.6);
    const y = nearHeight(this.path, i, d, out);
    return new THREE.Vector3(out.x, y, out.z);
  }

  private startBreak(st: StopInfo, bus: Bus) {
    const kind = st.break!;
    const off = this.riders.length;
    const b: BreakState = { kind, phase: 'out', t: CONFIG.breaks.outSec, off, back: 0, walkers: [], hurry: false, skip: false };
    // the visible ones walk round the front of the bus and across to the hotel
    const front = bus.s + CONFIG.bus.length * 0.5 + 2.2;
    const n = Math.min(off, CONFIG.breaks.visibleWalkers);
    for (let q = 0; q < n; q++) {
      const p = new Person(this.rng);
      p.speed = 1.9; // brisk: they want their tea before it gets cold
      const door = this.doorWorld(bus, 0.3);
      p.group.position.copy(door);
      p.group.visible = false;
      this.group.add(p.group);
      b.walkers.push(p);
      const spot = this.hotelSpot(st);
      const a = this.roadPoint(front + this.rng.range(0, 1.5), -0.8 + this.rng.range(-0.4, 0.4));
      const c = this.roadPoint(front + this.rng.range(0.5, 2.5), this.path.widthAt(front) * 0.5 - 0.3);
      p.userData = { a, c, spot };
      // stagger the exits through the door
      p.after(q * 0.38, () => {
        p.group.visible = true;
        p.walkTo(a, () => p.walkTo(c, () => p.walkTo(spot, () => p.face(c))));
      });
    }
    this.brk = b;
    this.events.push({ type: 'breakStart', stop: st, kind });
  }

  private updateBreak(dt: number, st: StopInfo, bus: Bus) {
    const b = this.brk!;
    const G = CONFIG.breaks;
    for (const p of b.walkers) p.update(dt);
    if (b.phase === 'out') {
      b.t -= dt;
      if (b.t <= 0) {
        b.phase = 'rest';
        b.t = G.restSec;
      }
    } else if (b.phase === 'rest') {
      const mul = b.skip ? G.skipSpeed : 1;
      const step = Math.min(b.t, dt * mul);
      b.t -= step;
      this.minutesGained += (BREAK_INFO[b.kind].minutes * step) / G.restSec;
      if (b.t <= 0) {
        b.phase = 'return';
        b.t = G.returnSec;
        this.events.push({ type: 'breakEnd', stop: st, kind: b.kind });
        // walk back: hotel → across the road in front of the bus → door
        for (const p of b.walkers) {
          const { a, c } = p.userData as { a: THREE.Vector3; c: THREE.Vector3 };
          const go = () => {
            p.group.visible = true;
            p.walkTo(c, () =>
              p.walkTo(a, () =>
                p.walkTo(this.doorWorld(bus, 0.25), () => {
                  this.group.remove(p.group);
                  b.walkers = b.walkers.filter((w) => w !== p);
                }),
              ),
            );
          };
          p.after(this.rng.range(0, 1.4), go);
        }
      }
    } else {
      // boarding needs the doors open
      if (bus.doorsOpen) {
        const rate = (b.off / G.returnSec) * (b.hurry ? 2 : 1);
        b.back = Math.min(b.off, b.back + rate * dt);
        b.t -= dt * (b.hurry ? 2 : 1);
      }
      if (b.back >= b.off && b.walkers.length === 0) {
        this.brk = null;
        this.breakDone = true;
        this.events.push({ type: 'breakOver', stop: st });
      }
    }
  }

  /** Driving off with people still at the hotel: they are left behind. */
  private abandonBreak(st: StopInfo) {
    const b = this.brk!;
    const left = Math.max(0, Math.ceil(b.off - b.back - 0.01));
    for (let k = 0; k < left && this.riders.length; k++) this.riders.splice(Math.floor(this.rng.next() * this.riders.length), 1);
    for (const p of b.walkers) this.group.remove(p.group);
    this.brk = null;
    this.breakDone = true;
    if (left > 0) this.events.push({ type: 'leftBehind', stop: st, count: left });
  }

  update(dt: number, bus: Bus, comfort: number) {
    this.events.length = 0;
    this.minutesGained = 0;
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
      this.breakDone = false;
      return;
    }

    const stopped = Math.abs(bus.speed) < CONFIG.gameplay.stopMaxSpeed;
    const last = this.next === this.path.stops.length - 1;
    if (!this.exchange && bus.doorsOpen && stopped && this.inZone(bus)) {
      const off = this.riders.filter((r) => r.dest <= this.next).length;
      const space = CONFIG.gameplay.capacity - (this.riders.length - off);
      this.exchange = { queueOff: off, queueOn: this.waiting.slice(0, Math.max(0, space)), t: 0.6, active: true, boarding: 0 };
      this.events.push({ type: 'arrive', stop: st, index: this.next });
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
            const km = Math.max(1, Math.abs(st.km - r.boardKm));
            const fare = Math.round(CONFIG.gameplay.baseFare + CONFIG.gameplay.farePerRealKm * km);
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
            const boardKm = st.km;
            p.walkTo(this.doorWorld(bus, 0.25), () => {
              ex.boarding--;
              this.group.remove(p.group);
              this.waiting = this.waiting.filter((w) => w !== p);
              if (bus.doorsOpen) {
                this.riders.push({ dest: p.dest, boardKm });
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

    // tea / khana break once the normal exchange is done
    if (ex && !ex.active && st.break && !last) {
      if (!this.brk && !this.breakDone && bus.doorsOpen && this.riders.length > 0) this.startBreak(st, bus);
      if (this.brk) {
        const leaving = !this.inZone(bus) && Math.abs(bus.speed) > 1.5;
        if (leaving) this.abandonBreak(st);
        else {
          this.updateBreak(dt, st, bus);
          return; // not served until everyone is back (or left behind)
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
      this.breakDone = false;
      this.next++;
    }
  }

  /** Text for the on-screen prompt (or null). */
  promptText(bus: Bus, mobile: boolean): { text: string; ok: boolean } | null {
    const st = this.current;
    if (!st) return null;
    const dist = st.s - bus.s;
    const doorKey = mobile ? '🚪' : 'E';
    const b = this.brk;
    if (b) {
      const info = BREAK_INFO[b.kind];
      if (b.phase === 'return') {
        if (!bus.doorsOpen) return { text: `Open the doors (${doorKey})! Passengers are coming back`, ok: false };
        return { text: `Passengers getting back on (${Math.floor(b.back)}/${b.off})… ${mobile ? '📯' : 'H'} horn to hurry them`, ok: true };
      }
      return { text: `${info.icon} ${info.en} at ${st.name}. Wait, or ${mobile ? 'tap ⏩' : 'press F'} to call them back early`, ok: true };
    }
    if (this.exchange?.active) return { text: `Passengers getting on and off at ${st.name}…`, ok: true };
    if (this.exchange && !this.exchange.active) {
      if (st.break && !this.breakDone && bus.doorsOpen && this.riders.length > 0) return { text: 'Everyone off for a break…', ok: true };
      return { text: `All aboard! Close the doors (${doorKey})`, ok: true };
    }
    if (dist < 140 && dist > -40) {
      if (this.inZone(bus)) {
        if (Math.abs(bus.speed) >= CONFIG.gameplay.stopMaxSpeed) return { text: 'Stop the bus inside the box', ok: false };
        if (!bus.doorsOpen) return { text: `Open the doors (${doorKey})`, ok: true };
      } else if (dist > 0) {
        if (st.break) return { text: `${BREAK_INFO[st.break].icon} ${BREAK_INFO[st.break].en} stop ahead: ${st.name}. Pull into the HOTEL box`, ok: false };
        return { text: `Bus stop ahead: ${st.name}. Pull into the yellow box`, ok: false };
      }
    }
    return null;
  }
}
