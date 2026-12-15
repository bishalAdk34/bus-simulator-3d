import * as THREE from 'three';
import { CONFIG } from './config';
import type { RoadPath, StopInfo } from '../road/RoadPath';
import type { Bus } from '../bus/Bus';
import { Person, randomLook, type PersonLook } from './people';
import { Rng } from '../utils/rng';
import { nearHeight } from '../scenery/terrain';
import { BREAK_INFO, type BreakKind } from './routes';
import { SERVICE_SPOTS, serviceStops } from './services';

/** Who is riding: changes the fare, the tip and how much bumps upset them. */
export type PaxType = 'regular' | 'student' | 'elderly' | 'tourist' | 'farmer';
export const PAX: Record<PaxType, { icon: string; name: string; weight: number; fareMul: number; tipMul: number; comfortMul: number; cargo: number }> = {
  regular: { icon: '🧑', name: 'passenger', weight: 0.5, fareMul: 1, tipMul: 1, comfortMul: 1, cargo: 0 },
  student: { icon: '🎒', name: 'student (half fare)', weight: 0.16, fareMul: 0.5, tipMul: 0.3, comfortMul: 0.8, cargo: 0 },
  elderly: { icon: '👵', name: 'elderly passenger (drive gently)', weight: 0.12, fareMul: 1, tipMul: 1.2, comfortMul: 2, cargo: 0 },
  tourist: { icon: '📷', name: 'tourist (tips well)', weight: 0.1, fareMul: 1.5, tipMul: 2.2, comfortMul: 1.2, cargo: 0 },
  farmer: { icon: '🌾', name: 'farmer with sacks on the roof', weight: 0.12, fareMul: 1, tipMul: 0.6, comfortMul: 0.8, cargo: 150 },
};

export interface Rider {
  dest: number; // stop index
  boardKm: number; // real km where they got on (fares use real distance)
  type: PaxType;
  look?: PersonLook; // the same villager who got on (seated in the cabin, walks off later)
}

/** Someone waving the bus down between stops. */
interface Flagger {
  s: number;
  count: number;
  people: Person[];
  state: 'idle' | 'shown' | 'boarding' | 'done';
}

export type StopEvent =
  | { type: 'fare'; fare: number; tip: number; pax: PaxType; cargo: number }
  | { type: 'boarded'; pax?: PaxType }
  | { type: 'flagger' }
  | { type: 'flagPickup'; count: number }
  | { type: 'arrive'; stop: StopInfo; index: number }
  | { type: 'served'; stop: StopInfo; index: number }
  | { type: 'missed'; stop: StopInfo; index: number; stranded: number }
  | { type: 'breakStart'; stop: StopInfo; index: number; kind: BreakKind }
  | { type: 'breakEnd'; stop: StopInfo; kind: BreakKind }
  | { type: 'breakOver'; stop: StopInfo }
  | { type: 'leftBehind'; stop: StopInfo; count: number }
  | { type: 'complete' };

type BreakPhase = 'out' | 'rest' | 'return';

interface BreakState {
  stop: StopInfo;
  index: number; // stop index (a called chiya break can be at a stop already served)
  s0: number; // where the bus stood when it began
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
  private breaksTaken = new Set<number>(); // stop indices where everyone has had a break
  private teaWanted = -1; // the driver asked for a chiya break at this stop
  events: StopEvent[] = [];
  lastServedS: number;
  /** clock minutes that passed this frame because of a break */
  minutesGained = 0;
  /** the conductor crams in standing passengers past the seat count */
  overload = false;
  private flaggers: Flagger[] = [];
  /** waiting passengers a rival micro took, per stop index */
  private stolen = new Map<number, number>();
  /** people walking inside the bus (to / from a seat) and how to finish them off at once */
  private inside = new Map<Person, () => void>();

  constructor(private path: RoadPath, scene: THREE.Scene) {
    scene.add(this.group);
    this.lastServedS = path.stops[0].s + 10;
    this.buildMarkings(scene);
  }

  private clearPeople() {
    this.finishInside();
    for (const p of [...this.waiting, ...this.walkers]) this.group.remove(p.group);
    for (const p of this.brk?.walkers ?? []) this.group.remove(p.group);
    for (const f of this.flaggers) for (const p of f.people) this.group.remove(p.group);
    for (const f of this.flaggers) {
      f.people = [];
      if (f.state !== 'done') f.state = 'idle';
    }
    this.waiting = [];
    this.walkers = [];
    this.exchange = null;
    this.brk = null;
    this.breakDone = false;
    this.teaWanted = -1;
    this.spawnedFor = -1;
  }

  reset() {
    this.clearPeople();
    this.breaksTaken.clear();
    this.next = 1;
    this.carried = 0;
    this.riders = [];
    this.lastServedS = this.path.stops[0].s + 10;
    const n = this.path.stops.length;
    for (let k = 0; k < CONFIG.gameplay.startPassengers; k++) {
      const type = this.rollPax();
      this.riders.push({ dest: 1 + Math.floor(this.rng.next() * (n - 1)), boardKm: this.path.stops[0].km, type, look: randomLook(this.rng, type) });
    }
    this.stolen.clear();
    this.makeFlaggers();
  }

  private rollPax(): PaxType {
    let r = this.rng.next();
    for (const [k, v] of Object.entries(PAX) as [PaxType, (typeof PAX)[PaxType]][]) {
      r -= v.weight;
      if (r <= 0) return k;
    }
    return 'regular';
  }

  /** Seats, plus standing room when the conductor is packing them in. */
  get maxRiders(): number {
    const c = CONFIG.gameplay.capacity;
    return this.overload ? Math.round(c * CONFIG.gameplay.overloadMul) : c;
  }

  /** Riders over the seat count (standing / on the roof). */
  get overloaded(): number {
    return Math.max(0, this.riders.length - CONFIG.gameplay.capacity);
  }

  /** How touchy the passengers are about bumps (elderly riders, people standing). */
  get comfortSensitivity(): number {
    if (this.riders.length === 0) return 1;
    let sum = 0;
    for (const r of this.riders) sum += PAX[r.type].comfortMul;
    return (sum / this.riders.length) * (1 + 0.012 * this.overloaded);
  }

  /**
   * People are still getting on or off here (the khalasi stays down on the road
   * waving them in): the door exchange, a roadside pickup, a meal break, or
   * someone still walking the aisle.
   */
  get busyAtDoor(): boolean {
    return !!this.exchange?.active || !!this.brk || this.inside.size > 0 || this.flaggers.some((f) => f.state === 'boarding');
  }

  /** Riders off the bus right now (tea / khana break): their seats sit empty. */
  get offBoard(): number {
    const b = this.brk;
    return b ? Math.max(0, Math.ceil(b.off - b.back - 1e-6)) : 0;
  }

  /** Counts of each kind of rider aboard (for the HUD tooltip). */
  get mix(): Partial<Record<PaxType, number>> {
    const m: Partial<Record<PaxType, number>> = {};
    for (const r of this.riders) m[r.type] = (m[r.type] ?? 0) + 1;
    return m;
  }

  /** A rival micro got to stop k first and took some of the people waiting there. */
  rivalTake(k: number): number {
    if (k < this.next) return 0;
    const n = 1 + Math.floor(this.rng.next() * 3);
    if (this.spawnedFor === k && k === this.next && !this.exchange) {
      const gone = this.waiting.splice(0, Math.min(n, this.waiting.length));
      for (const p of gone) this.group.remove(p.group);
      return gone.length;
    }
    if (this.spawnedFor === k) return 0;
    this.stolen.set(k, (this.stolen.get(k) ?? 0) + n);
    return n;
  }

  /** Roughly every other stretch, someone between stops flags the bus down. */
  private makeFlaggers() {
    for (const f of this.flaggers) for (const p of f.people) this.group.remove(p.group);
    this.flaggers = [];
    const st = this.path.stops;
    for (let k = 0; k < st.length - 1; k++) {
      const a = st[k].s + 90;
      const b = st[k + 1].s - 90;
      if (b - a < 300 || !this.rng.chance(CONFIG.gameplay.flaggerChance)) continue;
      const s = a + this.rng.range(0.25, 0.75) * (b - a);
      if (this.path.setPieces.some((sp) => s > sp.s0 - 30 && s < sp.s1 + 30)) continue;
      this.flaggers.push({ s, count: 1 + Math.floor(this.rng.next() * 2), people: [], state: 'idle' });
    }
  }

  /** A flagger the bus is near enough to pick up (stopped beside them). */
  private flaggerAt(bus: Bus): Flagger | null {
    for (const f of this.flaggers) if (f.state === 'shown' && Math.abs(bus.s - f.s) < 14 && bus.d < 0.5) return f;
    return null;
  }

  private updateFlaggers(dt: number, bus: Bus) {
    const out = { x: 0, z: 0 };
    for (const f of this.flaggers) {
      if (f.state === 'idle' && f.s - bus.s < 320 && f.s - bus.s > 60) {
        f.state = 'shown';
        for (let q = 0; q < f.count; q++) {
          const pax = this.rollPax();
          const p = new Person(this.rng, randomLook(this.rng, pax));
          const i = this.path.idx(f.s + q * 1.2);
          const hw = this.path.width[i] * 0.5;
          const y = nearHeight(this.path, i, -(hw + 0.8), out);
          p.group.position.set(out.x, y, out.z);
          p.group.rotation.y = Math.atan2(this.path.tz[i], -this.path.tx[i]) + Math.PI * 0.5; // facing the road
          p.userData.pax = pax;
          p.wave = q === 0; // one of them flags the bus down
          this.group.add(p.group);
          f.people.push(p);
        }
        this.events.push({ type: 'flagger' });
      }
      if (f.state === 'shown' && bus.s > f.s + 40) {
        // drove past them
        for (const p of f.people) this.group.remove(p.group);
        f.people = [];
        f.state = 'done';
      }
    }
    const f = this.flaggerAt(bus);
    if (f && bus.doorsOpen && Math.abs(bus.speed) < CONFIG.gameplay.stopMaxSpeed && !this.exchange) {
      f.state = 'boarding';
      const room = Math.max(0, this.maxRiders - this.riders.length);
      const boarding = f.people.slice(0, room);
      for (const p of f.people.slice(room)) this.group.remove(p.group);
      let got = 0;
      let arrived = 0;
      for (const p of boarding) {
        const counted = () => {
          if (++arrived === boarding.length) {
            this.events.push({ type: 'flagPickup', count: got });
            f.state = 'done';
          }
        };
        p.wave = false;
        p.walkTo(this.doorWorld(bus, 0.25), () => {
          if (!bus.doorsOpen || Math.abs(bus.speed) > 0.6) {
            this.giveUp(p);
            counted();
            return;
          }
          const n = this.path.stops.length;
          this.climbIn(p, bus, () => {});
          this.riders.push({ dest: Math.min(n - 1, this.next + Math.floor(this.rng.next() * (n - this.next))), boardKm: this.path.realKmAt(f.s), type: (p.userData.pax as PaxType) ?? 'regular', look: p.look });
          got++;
          this.events.push({ type: 'boarded', pax: p.userData.pax as PaxType });
          counted();
        });
        this.walkers.push(p);
      }
      f.people = [];
      if (boarding.length === 0) f.state = 'done';
    }
    void dt;
  }

  /** Walk a list of points one after the other. */
  private walkPath(p: Person, pts: THREE.Vector3[], done: () => void, k = 0) {
    if (k >= pts.length) return done();
    p.walkTo(pts[k], () => this.walkPath(p, pts, done, k + 1));
  }

  /** The bus is moving (or the run reset): everyone still walking inside is seated / gone at once. */
  private finishInside() {
    for (const f of [...this.inside.values()]) f();
    this.inside.clear();
  }

  /**
   * Someone reached the open door: they get on, climb the steps and walk down
   * the aisle to the seat the cabin books for them. Returns false if there is no room.
   */
  private climbIn(p: Person, bus: Bus, onSeated: () => void): void {
    const crowd = bus.model.saloon.crowd;
    const path = crowd.boardPath(p.look);
    const finish = () => {
      if (!this.inside.delete(p)) return;
      this.group.remove(p.group);
      this.walkers = this.walkers.filter((w) => w !== p);
      crowd.arrive(p.look);
      onSeated();
    };
    if (!path) {
      // nowhere to stand inside: round to the back and up the ladder to the roof
      const m = bus.model;
      const D = m.dims;
      const local = [
        new THREE.Vector3(-D.L / 2 - 0.35, 0, -D.W / 2 - 0.4),
        new THREE.Vector3(-D.L / 2 - 0.3, 0, 0.55),
        new THREE.Vector3(-D.L / 2 - 0.22, D.roofY + 0.15, 0.55),
        new THREE.Vector3(-D.L / 2 + 1.4, D.roofY + 0.25, 0.4),
      ];
      m.root.updateMatrixWorld();
      const gy = this.path.heightAt(bus.s) + 0.05;
      const pts = local.map((v, k) => {
        const w = v.clone().applyMatrix4(m.root.matrixWorld);
        if (k < 2) w.y = gy;
        return w;
      });
      p.speed = (p.look.pace ?? 1.2) * 0.9;
      this.inside.set(p, finish);
      this.walkPath(p, pts, finish);
      return;
    }
    p.speed = (p.look.pace ?? 1.2) * 0.75; // narrow aisle
    this.inside.set(p, finish);
    this.walkPath(p, path, finish);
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
  get breakInfo(): { kind: BreakKind; phase: BreakPhase; frac: number; secsLeft: number; off: number; back: number; stop: StopInfo } | null {
    const b = this.brk;
    if (!b) return null;
    const G = CONFIG.breaks;
    const total = b.phase === 'rest' ? G.restSec : b.phase === 'return' ? G.returnSec : G.outSec;
    return { kind: b.kind, phase: b.phase, frac: 1 - Math.max(0, b.t) / total, secsLeft: Math.max(0, b.t), off: b.off, back: Math.floor(b.back), stop: b.stop };
  }

  /** Index of the stop whose shops the bus is beside (stop box to just past the pump), or -1. */
  shopsAt(bus: Bus): number {
    if (bus.d >= 0.3) return -1;
    const st = this.path.stops;
    for (let k = 1; k < st.length - 1; k++) {
      const past = bus.s - st[k].s;
      if (past > -CONFIG.gameplay.stopZoneLength / 2 - 1.5 && past < SERVICE_SPOTS.reach) return k;
    }
    return -1;
  }

  /** Passengers can get on and off here: in the stop box, or parked at the stop's shops / pump. */
  canServe(bus: Bus): boolean {
    return this.inZone(bus) || this.shopsAt(bus) === this.next;
  }

  /** Stop index where a chiya / khana break can be called right now, or -1. */
  teaAt(bus: Bus): number {
    if (this.brk || this.teaWanted >= 0) return -1;
    const k = this.shopsAt(bus);
    return k < 0 || this.breaksTaken.has(k) ? -1 : k;
  }

  /** "T": break at the shops beside the bus, once anyone getting on or off is done. The doors must be opened too. */
  callTea(bus: Bus): boolean {
    const k = this.teaAt(bus);
    if (k < 0) return false;
    this.teaWanted = k;
    return true;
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
    const pumps = serviceStops(this.path).filter((x) => x.fuel);
    const L = CONFIG.gameplay.stopZoneLength;
    const paint = (at: number, mat: THREE.MeshLambertMaterial) => {
      const pos: number[] = [];
      const uv: number[] = [];
      const idx: number[] = [];
      const steps = 8;
      for (let r = 0; r <= steps; r++) {
        const s = at - L / 2 + (L * r) / steps;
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
    };
    for (const st of this.path.stops.slice(1)) paint(st.s, st.break ? (hotelMat ??= this.stopTexture('HOTEL', 'BUS STOP')) : busMat);
    if (pumps.length) {
      const fuelMat = this.stopTexture('PETROL', 'MECHANIC');
      for (const x of pumps) paint(x.stop.s + SERVICE_SPOTS.pump, fuelMat);
    }
  }

  private spawnWaiting(k: number) {
    const st = this.path.stops[k];
    const last = k === this.path.stops.length - 1;
    const count = last ? 0 : Math.max(0, 2 + Math.floor(this.rng.next() * 5) - (this.stolen.get(k) ?? 0));
    const out = { x: 0, z: 0 };
    for (let q = 0; q < count; q++) {
      const pax = this.rollPax();
      const p = new Person(this.rng, randomLook(this.rng, pax));
      const s = st.s - 7 + this.rng.range(0, 10);
      const i = this.path.idx(s);
      const hw = this.path.width[i] * 0.5;
      const d = -(hw + this.rng.range(1.5, 3.4));
      const y = nearHeight(this.path, i, d, out);
      p.group.position.set(out.x, y, out.z);
      p.group.rotation.y = Math.atan2(this.path.tz[i], -this.path.tx[i]) + Math.PI + this.rng.range(-0.6, 0.6);
      p.dest = k + 1 + Math.floor(this.rng.next() * (this.path.stops.length - 1 - k));
      p.userData.pax = pax;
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

  /** Missed the bus: walk back off the road and go home. */
  private giveUp(p: Person) {
    const pos = p.group.position;
    const pr = this.path.project(pos.x, pos.z, this.path.nearest(pos.x, pos.z, 60)?.i ?? 0, 10);
    const i = this.path.idx(pr.s);
    const hw = this.path.width[i] * 0.5;
    const out = { x: 0, z: 0 };
    const y = nearHeight(this.path, i, -(hw + this.rng.range(3, 7)), out);
    if (!this.walkers.includes(p)) this.walkers.push(p);
    p.speed = (p.look.pace ?? 1.2) * 0.8;
    p.walkTo(new THREE.Vector3(out.x, y, out.z), () => {
      this.group.remove(p.group);
      this.walkers = this.walkers.filter((w) => w !== p);
    });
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

  private startBreak(index: number, bus: Bus) {
    const st = this.path.stops[index];
    const kind = st.break ?? 'tea'; // a plain chiya pasal
    this.breaksTaken.add(index);
    this.teaWanted = -1;
    const off = this.riders.length;
    const b: BreakState = { stop: st, index, s0: bus.s, kind, phase: 'out', t: CONFIG.breaks.outSec, off, back: 0, walkers: [], hurry: false, skip: false };
    // the visible ones walk round the front of the bus and across to the hotel
    const front = bus.s + CONFIG.bus.length * 0.5 + 2.2;
    const n = Math.min(off, CONFIG.breaks.visibleWalkers);
    for (let q = 0; q < n; q++) {
      const p = new Person(this.rng, this.riders[q]?.look);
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
    this.events.push({ type: 'breakStart', stop: st, index, kind });
  }

  private updateBreak(dt: number, bus: Bus) {
    const b = this.brk!;
    const st = b.stop;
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
        if (b.index === this.next) this.breakDone = true;
        this.events.push({ type: 'breakOver', stop: st });
      }
    }
  }

  /** Driving off with people still at the hotel: they are left behind. */
  private abandonBreak() {
    const b = this.brk!;
    const st = b.stop;
    const left = Math.max(0, Math.ceil(b.off - b.back - 0.01));
    for (let k = 0; k < left && this.riders.length; k++) this.riders.splice(Math.floor(this.rng.next() * this.riders.length), 1);
    for (const p of b.walkers) this.group.remove(p.group);
    this.brk = null;
    if (b.index === this.next) this.breakDone = true;
    if (left > 0) this.events.push({ type: 'leftBehind', stop: st, count: left });
  }

  update(dt: number, bus: Bus, comfort: number) {
    this.events.length = 0;
    this.minutesGained = 0;
    const st = this.current;
    if (this.inside.size && Math.abs(bus.speed) > 0.4) this.finishInside();
    for (const p of this.walkers) p.update(dt);
    for (const p of this.waiting) p.update(dt);
    for (const f of this.flaggers) for (const p of f.people) p.update(dt);
    this.updateFlaggers(dt, bus);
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
    if (!this.exchange && bus.doorsOpen && stopped && !this.brk && this.canServe(bus)) {
      const off = this.riders.filter((r) => r.dest <= this.next).length;
      const space = this.maxRiders - (this.riders.length - off);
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
            const seatWalk = bus.model.saloon.crowd.alightPath(this.riders[idx]); // before their figure goes
            const r = this.riders.splice(idx, 1)[0];
            const km = Math.max(1, Math.abs(st.km - r.boardKm));
            const px = PAX[r.type] ?? PAX.regular;
            const fare = Math.round((CONFIG.gameplay.baseFare + CONFIG.gameplay.farePerRealKm * km) * px.fareMul);
            const tip = Math.round(fare * CONFIG.gameplay.maxTipFraction * px.tipMul * Math.max(0, (comfort - 30) / 70));
            this.carried++;
            this.events.push({ type: 'fare', fare: fare + px.cargo, tip, pax: r.type, cargo: px.cargo });
            // the same person walks off toward the village
            const p = new Person(this.rng, r.look);
            const start = this.doorWorld(bus, 0.3);
            p.group.position.copy(seatWalk ? seatWalk[0] : start);
            this.group.add(p.group);
            this.walkers.push(p);
            const i = this.path.idx(bus.s + this.rng.range(-12, 12));
            const hw = this.path.width[i] * 0.5;
            const out = { x: 0, z: 0 };
            const d = -(hw + this.rng.range(4, 8));
            const y = nearHeight(this.path, i, d, out);
            const away = () => {
              p.speed = p.look.pace ?? 1.2;
              p.walkTo(new THREE.Vector3(out.x, y, out.z), () => {
                this.group.remove(p.group);
                this.walkers = this.walkers.filter((w) => w !== p);
              });
            };
            if (seatWalk) {
              // up the aisle from their seat, down the steps, then off home
              const leftBus = () => {
                if (!this.inside.delete(p)) return;
                away();
              };
              this.inside.set(p, () => {
                this.inside.delete(p);
                p.group.position.copy(start); // bus pulled away: they hopped off at the door
                p.speed = p.look.pace ?? 1.2;
                away();
              });
              p.speed = (p.look.pace ?? 1.2) * 0.75;
              this.walkPath(p, [...seatWalk.slice(1), start], leftBus);
            } else away();
          } else if (ex.queueOn.length > 0) {
            const p = ex.queueOn.shift()!;
            ex.t = 0.45;
            ex.boarding++;
            const boardKm = st.km;
            this.waiting = this.waiting.filter((w) => w !== p); // now a walker (never updated twice)
            const door = this.doorWorld(bus, 0.25);
            p.speed = Math.max(p.speed, Math.min(3.2, p.group.position.distanceTo(door) / 6)); // parked up at the pump: they jog over
            p.walkTo(door, () => {
              if (!bus.doorsOpen || Math.abs(bus.speed) > 0.6) {
                // doors shut in their face: they shrug and walk back to the roadside
                ex.boarding--;
                this.giveUp(p);
                return;
              }
              const pax = (p.userData.pax as PaxType) ?? 'regular';
              this.climbIn(p, bus, () => ex.boarding--); // the stop is done once they're sat down
              this.riders.push({ dest: p.dest, boardKm, type: pax, look: p.look });
              this.events.push({ type: 'boarded', pax });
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

    // tea / khana break once the normal exchange is done: at hotel stops by itself, at any chiya pasal if the driver calls it
    if (!this.brk && !ex?.active) {
      if (this.teaWanted >= 0) {
        if (bus.doorsOpen && stopped) this.startBreak(this.teaWanted, bus);
        else this.teaWanted = -1; // doors shut or rolling again: changed their mind
      } else if (ex && st.break && !last && !this.breakDone && bus.doorsOpen && this.riders.length > 0) this.startBreak(this.next, bus);
    }
    if (this.brk) {
      const leaving = Math.abs(bus.speed) > 1.5 && Math.abs(bus.s - this.brk.s0) > 5;
      if (leaving) this.abandonBreak();
      else {
        this.updateBreak(dt, bus);
        return; // not served until everyone is back (or left behind)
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
    const fl = this.flaggerAt(bus);
    if (fl && !this.exchange) {
      if (Math.abs(bus.speed) >= CONFIG.gameplay.stopMaxSpeed) return { text: '🙋 Someone is waving the bus down: stop beside them', ok: false };
      if (!bus.doorsOpen) return { text: `🙋 Open the doors (${doorKey}) to pick them up`, ok: true };
    }
    if (this.flaggers.some((f) => f.state === 'boarding')) return { text: '🙋 Getting on…', ok: true };
    const b = this.brk;
    if (b) {
      const info = BREAK_INFO[b.kind];
      if (b.phase === 'return') {
        if (!bus.doorsOpen) return { text: `Open the doors (${doorKey})! Passengers are coming back`, ok: false };
        return { text: `Passengers getting back on (${Math.floor(b.back)}/${b.off})… ${mobile ? '📯' : 'H'} horn to hurry them`, ok: true };
      }
      return { text: `${info.icon} ${info.en} at ${b.stop.name}. Wait, or ${mobile ? 'tap ⏩' : 'press F'} to call them back early`, ok: true };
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
      } else if (this.canServe(bus) && Math.abs(bus.speed) < CONFIG.gameplay.stopMaxSpeed && !bus.doorsOpen) {
        return { text: `Open the doors (${doorKey}) for ${st.name} passengers`, ok: true };
      } else if (dist > 0) {
        if (st.break) return { text: `${BREAK_INFO[st.break].icon} ${BREAK_INFO[st.break].en} stop ahead: ${st.name}. Pull into the HOTEL box`, ok: false };
        return { text: `Bus stop ahead: ${st.name}. Pull into the yellow box`, ok: false };
      }
    }
    return null;
  }
}
