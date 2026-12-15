import { CONFIG } from './config';
import type { Bus, DriveInput } from '../bus/Bus';
import type { RoadPath } from '../road/RoadPath';
import type { StopManager } from './stops';
import type { Traffic } from '../traffic/Traffic';
import type { Action } from './input';
import { clamp } from '../utils/noise';

type Phase = 'drive' | 'atStop' | 'leaving';

/** Comfortable limits the bot drives to (below the comfort thresholds in CONFIG.gameplay). */
const LAT_ACCEL = 1.9; // m/s² in bends
const BRAKE_PLAN = 1.5; // m/s² planned deceleration
const MAX_BRAKE = 0.46; // pedal (× brakeDecel 5.2 ≈ 2.4 m/s², just under the comfort limit)

const wrap = (a: number) => {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
};

/**
 * Autopilot: a scripted driver that plays the route by itself.
 * Each frame it reads the road ahead, traffic and the stop state and returns
 * the same DriveInput + actions a human would produce.
 *  - steering: curvature feed-forward + heading and lane error (keeps left),
 *  - speed: limited by bends ahead, narrow road, rough patches, set pieces, traffic and stops,
 *  - stops: pull into the box, open the doors, wait for passengers / tea break, close, go,
 *  - honks before blind corners.
 */
export class Autopilot {
  /** Game asks the bot to wait at the stop (e.g. filling up at a petrol pump). */
  holdAtStop: () => boolean = () => false;
  /** Where to park for a stop (arc length): its box, or the petrol pump just past it. */
  parkAt: (index: number) => number = (k) => this.path.stops[k].s;
  private honkedAt = new WeakSet<object>();
  on = false;
  /** title-screen drive: ignore bus stops and keep rolling (no stop / door logic) */
  cruise = false;
  /** last target speed (m/s), for the HUD badge */
  target = 0;
  private phase: Phase = 'drive';
  private stopIdx = -1;
  private honked = new Set<number>();
  private hurried = false;
  private hornT = 0;
  private stuckT = 0;
  private reverseT = 0;
  private blockT = 0;
  /** lane offset the bot is aiming for (m, − = left) */
  laneTarget = 0;
  private actions: Action[] = [];

  constructor(
    private path: RoadPath,
    private stops: StopManager,
    private traffic: Traffic,
  ) {}

  reset() {
    this.phase = 'drive';
    this.stopIdx = -1;
    this.honked.clear();
    this.hurried = false;
    this.hornT = this.stuckT = this.reverseT = this.blockT = 0;
    this.actions = [];
  }

  get hornHeld(): boolean {
    return this.hornT > 0;
  }

  /** Short status for the HUD badge. */
  get status(): string {
    if (this.reverseT > 0) return 'backing up';
    if (this.blockT > 1) return 'squeezing past traffic';
    if (this.phase === 'atStop') return this.stops.breakInfo ? 'tea break' : 'at stop';
    if (this.phase === 'leaving') return 'closing doors';
    return `${Math.round(this.target * 3.6)} km/h`;
  }

  /** Actions (doors, horn…) the bot wants this frame. */
  takeActions(): Action[] {
    const a = this.actions;
    this.actions = [];
    return a;
  }

  private honk() {
    this.actions.push('horn');
    this.hornT = 0.55;
  }

  update(dt: number, bus: Bus): DriveInput {
    const p = this.path;
    const st = this.stops;
    this.hornT = Math.max(0, this.hornT - dt);
    const v = bus.speed;
    const hw = p.widthAt(bus.s) * 0.5;

    // ---------------- stop state machine ----------------
    const cur = this.cruise ? null : st.current;
    if (this.cruise) {
      /* title-screen drive: no stops */
    } else if (this.phase === 'drive' && bus.doorsOpen && !st.canServe(bus)) this.actions.push('doors'); // never drive with doors open
    if (this.phase === 'drive' && cur && st.canServe(bus) && Math.abs(v) < 0.3 && !bus.doorsOpen) {
      this.phase = 'atStop';
      this.stopIdx = st.next;
      this.hurried = false;
      this.actions.push('doors');
    } else if (this.phase === 'atStop') {
      const bi = st.breakInfo;
      if (bi?.phase === 'return' && !this.hurried) {
        this.hurried = true;
        this.honk(); // "hidnus hidnus!"
      }
      if (!bus.doorsOpen && !st.exchanging && !bi) this.actions.push('doors'); // re-open if something closed them
      if (st.readyToLeave && bus.doorsOpen && !this.holdAtStop()) {
        this.actions.push('doors');
        this.phase = 'leaving';
      }
    } else if (this.phase === 'leaving') {
      if (st.next !== this.stopIdx || !cur) this.phase = 'drive';
      else if (bus.doorsOpen && st.readyToLeave) this.actions.push('doors');
    }

    // ---------------- target speed ----------------
    const B = CONFIG.bus;
    let vT = B.maxSpeed * 0.8;
    const look = 140;
    for (let a = 0; a <= look; a += 4) {
      const s = bus.s + a;
      // bends: v² = aLat / κ at the bend, reachable from here by braking gently
      const k = Math.abs(p.curvAt(s));
      let vAt = Math.sqrt(LAT_ACCEL / Math.max(k, 1e-4));
      if (p.widthAt(s) < 6) vAt = Math.min(vAt, 11);
      if (p.roughAt(s) > 0.05) vAt = Math.min(vAt, 5);
      vT = Math.min(vT, Math.sqrt(vAt * vAt + 2 * BRAKE_PLAN * a));
    }
    // set pieces: police booth, school speed breakers, market crowd
    for (const sp of p.setPieces) {
      if (bus.s > sp.s1 + 10 || bus.s < sp.s0 - 200) continue;
      const brakeTo = (x: number, vMax: number) => {
        const ahead = x - bus.s;
        if (ahead > -6) vT = Math.min(vT, Math.sqrt(vMax * vMax + 2 * BRAKE_PLAN * Math.max(0, ahead - 4)));
      };
      if (sp.kind === 'checkpost') brakeTo(sp.at[0], 2.6);
      else if (sp.kind === 'school') for (const h of sp.at) brakeTo(h, 3.3);
      else if (sp.kind === 'haat') {
        brakeTo(sp.s0, 5);
        if (bus.s > sp.s0 && bus.s < sp.s1) vT = Math.min(vT, 5);
      }
    }
    // hot brakes: drive slower so they can cool; a flat: pull over and wait for the conductor
    if (bus.brakeTemp > 0.45) vT *= 1 - Math.min(0.4, (bus.brakeTemp - 0.45) * 0.9);
    if (bus.flat) vT = 0;
    // the next bus stop: come to rest at the middle of the box
    if (this.cruise) {
      /* title-screen drive: roll past the stops */
    } else if (this.phase !== 'drive') vT = 0;
    else if (cur) {
      const dist = this.parkAt(st.next) - bus.s;
      if (dist > -6) {
        const creep = dist > 1.5 ? 1.3 : 0;
        vT = Math.min(vT, Math.max(creep, Math.sqrt(2 * BRAKE_PLAN * Math.max(0, dist - 1))));
      }
    } else vT = 0;

    // oncoming traffic: hug the left edge early, slow on narrow road, and if a
    // vehicle still overlaps our lane, ease up to it and creep past (it squeezes over too)
    let squeeze = false;
    let blocked = false;
    let overtakeD: number | null = null;
    const oncomingNear = this.traffic.vehicles.some((t) => t.dir < 0 && t.s - bus.s > -10 && t.s - bus.s < 160);
    for (const t of this.traffic.vehicles) {
      const gap = t.s - bus.s - (t.len + B.length) / 2; // bumper to bumper
      if (t.dir > 0 && gap > -(t.len + B.length) - 6 && gap < 50) {
        // going our way in our lane: follow, honk so it pulls over, then pass on the right
        // (decided on position along the road only, so the choice can't flip-flop mid-pass)
        const side = Math.min(hw - B.width / 2 - 0.3, t.d + (t.wid + B.width) / 2 + 0.6);
        const canPass = this.traffic.yielding(t) && hw > 2.6 && side > t.d + (t.wid + B.width) / 2 + 0.2;
        if (canPass && (!oncomingNear || gap < 0)) {
          overtakeD = overtakeD === null ? side : Math.max(overtakeD, side);
          vT = Math.min(vT, 8);
        } else if (gap > -2) {
          if (!this.traffic.yielding(t) && gap < 35 && !this.honkedAt.has(t)) {
            this.honkedAt.add(t);
            this.honk();
          }
          vT = Math.min(vT, Math.max(0, t.speed * 0.9 + (gap - 8) * 0.3));
        }
        continue;
      }
      if (gap < -2 || gap > 120) continue;
      if (t.dir === 0) {
        // an animal on the road: slow, honk, wait for it to wander off
        const clear = Math.abs(t.d - bus.d) - (t.wid + B.width) / 2;
        if (clear < 0.4 && gap < 50) {
          if (!this.traffic.yielding(t) && gap < 40 && !this.honkedAt.has(t)) {
            this.honkedAt.add(t);
            this.honk();
          }
          vT = Math.min(vT, Math.max(0, (gap - 6) * 0.3));
        }
        continue;
      }
      squeeze = true;
      if (hw < 3.2 && gap < 80) vT = Math.min(vT, 6);
      const clear = Math.abs(t.d - bus.d) - (t.wid + B.width) / 2; // side clearance (they hit below −0.15)
      if (clear < 0.3 && gap < 45) {
        blocked = true;
        // mirrors just clear: roll by slowly. Truly in our lane: wait, but never forever
        // (a scraped mirror beats a standoff that blocks the road all day)
        const creep = clear > -0.1 && this.blockT > 1.2 ? 1.2 : this.blockT > 15 ? 0.7 : 0;
        vT = Math.min(vT, Math.max(creep, (gap - 6) * 0.3));
      }
    }
    this.blockT = blocked ? this.blockT + dt : 0;

    // honk before blind corners (inside the bonus window)
    const [h0, h1] = CONFIG.gameplay.hornWindow;
    p.blindCorners.forEach((bc, i) => {
      const ahead = bc.s0 - bus.s;
      if (ahead > h0 + 3 && ahead < h1 - 10 && !this.honked.has(i)) {
        this.honked.add(i);
        this.honk();
      }
    });

    this.target = Math.max(0, vT);

    // ---------------- steering ----------------
    // keep left; with oncoming traffic about, hug the left edge (wheels on the shoulder if needed)
    const dT = overtakeD ?? (squeeze ? -clamp(hw - 1.15, 0.9, 2.0) : -clamp(hw - 1.6, 1.0, 2.1));
    this.laneTarget = dT;
    // Stanley-style: curvature feed-forward (a little ahead, for the slow steering rack)
    // + heading error + cross-track error
    const lead = Math.max(0, v) * 0.25 + 0.5;
    const kappa = p.curvAt(bus.s + lead);
    const headErr = wrap(p.headingAt(bus.s) - bus.heading);
    const e = dT - bus.d; // + = need to move right
    const delta = Math.atan(B.wheelBase * kappa) + headErr + Math.atan((1.6 * e) / (Math.abs(v) + 1.5));
    const maxSteer = ((B.maxSteerDeg * Math.PI) / 180) / (1 + B.steerSpeedFalloff * Math.abs(v));
    const steer = clamp(delta / maxSteer, -1, 1);

    // ---------------- pedals ----------------
    // stuck against something (not at a stop): back up a little
    if (this.reverseT > 0) {
      this.reverseT -= dt;
      return { throttle: 0, brake: 0.6, steer: -steer, handbrake: false };
    }
    if (this.phase === 'drive' && vT > 2 && !blocked && Math.abs(v) < 0.25) {
      this.stuckT += dt;
      if (this.stuckT > 3.5) {
        this.stuckT = 0;
        this.reverseT = 2.2;
      }
    } else this.stuckT = 0;

    if (vT < 0.3 && Math.abs(v) < 0.6) return { throttle: 0, brake: 0, steer, handbrake: true };
    const err = vT - v;
    let throttle = 0;
    let brake = 0;
    if (err > 0) throttle = clamp(0.2 + err * 0.5, 0, 1);
    else if (err < -0.4) {
      brake = clamp(-err * 0.3, 0, MAX_BRAKE);
      if (err < -4) brake = clamp(-err * 0.18, MAX_BRAKE, 1); // way too fast: brake hard anyway
    }
    if (v < 0.4) brake = 0; // brake at a standstill would select reverse
    return { throttle, brake, steer, handbrake: false };
  }
}
