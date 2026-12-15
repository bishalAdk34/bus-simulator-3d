import * as THREE from 'three';
import { CONFIG } from '../game/config';
import type { RoadPath } from '../road/RoadPath';
import { buildBus, type BusModel } from './busModel';
import { applyBusType, type BusId } from './busTypes';
import type { Upgrades } from '../game/career';
import { clamp, damp } from '../utils/noise';
import { groundAt } from '../scenery/ground';
import { obstacles } from '../game/obstacles';
import { WreckBody } from './wreck';
import { BusDamage } from './damage';

export interface DriveInput {
  throttle: number; // 0..1
  brake: number; // 0..1 (also reverse when stopped)
  steer: number; // -1 (left) .. 1 (right)
  handbrake: boolean;
}

export type TumbleCause = 'edge' | 'rollover' | 'damaged';
export type CrashCause = 'fell' | 'rolled' | 'damaged';

export type BusEvent =
  | { type: 'scrape'; amount: number }
  | { type: 'wallHit'; impact: number; kind: string }
  | { type: 'impact'; speed: number; x: number; y: number; z: number; nx: number; nz: number }
  | { type: 'tumble'; cause: TumbleCause }
  | { type: 'landed' }
  | { type: 'crashed'; cause: CrashCause }
  | { type: 'overheat' }
  | { type: 'fuelEmpty' }
  | { type: 'engineStart' }
  | { type: 'crankFail' }
  | { type: 'stall' };

/**
 * Simple custom bus physics: kinematic bicycle model + grade gravity +
 * understeer limit + road-relative collisions (hillside, guard walls, edge).
 */
export class Bus {
  model: BusModel;
  x = 0;
  z = 0;
  y = 0;
  heading = 0;
  speed = 0; // m/s along heading (negative = reversing)
  steer = 0; // front wheel angle (rad)
  yawRate = 0;
  s = 0;
  d = 0;
  idx = 0;
  latAccel = 0;
  longAccel = 0;
  health = 100;
  doorsOpen = false;
  doorT = 0;
  state: 'driving' | 'tumbling' | 'crashed' = 'driving';
  tumbleCause: TumbleCause = 'edge';
  /** 0 = on the tarmac, 1 = well onto rough ground */
  offRoad = 0;
  /** tan of the ground pitch along the heading (+ = uphill) */
  private groundSlope = 0;
  /** sideways tilt of the ground under the wheels (visual + tipping) */
  private groundRoll = 0;
  private hitCool = 0;
  wreck = new WreckBody(CONFIG.bus.length, CONFIG.bus.width, CONFIG.bus.height);
  damage: BusDamage;
  private roll = 0;
  private rollV = 0;
  private dive = 0;
  private slopePitch = 0;
  private shakeT = 0;
  /** body bounce on loose gravel / mud (visual) */
  private bounce = 0;
  private bounceV = 0;
  private wheelSpin = 0;
  scraping = false;
  events: BusEvent[] = [];
  /** -1 = reverse, 0 = neutral, 1..5 = forward gears */
  gear = 1;
  autoGear = true;
  /** engine revs, 0..~1.3 of redline (≥1 = at/over the limiter) */
  rpm = 0;
  /** engine running (the bus starts cold: turn the key) */
  engineOn = false;
  /** seconds left on the starter motor (>0 = cranking) */
  crankT = 0;
  private crankTries = 0;
  private lugT = 0;
  private shiftT = 0;
  private autoCool = 0;
  private charmX = 0;
  private charmZ = 0;
  private charmVx = 0;
  private charmVz = 0;
  private flameT = 0;

  typeId: BusId;

  // ---- wear and tear (CONFIG.mechanics) ----
  /** brake temperature 0..1; above brakeFadeStart the brakes fade */
  brakeTemp = 0;
  /** engine temperature 0..1 */
  engineTemp = 0.3;
  overheated = false;
  /** fuel 0..1 of the tank */
  fuel = 1;
  /** metres a full tank lasts (set per route by the game) */
  tankRange = 15000;
  /** -1 / 1 = side of a flat tyre, 0 = none */
  flat = 0;
  /** weather grip multiplier (rain); set by the game */
  grip = 1;

  constructor(private path: RoadPath, id: BusId = 'pahadi', up?: Upgrades) {
    this.typeId = id;
    applyBusType(id, up);
    this.model = buildBus(id);
    this.damage = new BusDamage(this.model);
  }

  /** Switch to another bus type: applies its physics and rebuilds the model. Caller re-adds model.root to the scene. */
  setType(id: BusId, up?: Upgrades) {
    this.typeId = id;
    this.model.saloon.crowd.dispose();
    applyBusType(id, up);
    this.model = buildBus(id);
    this.damage = new BusDamage(this.model);
    this.wreck = new WreckBody(CONFIG.bus.length, CONFIG.bus.width, CONFIG.bus.height);
  }

  /** Re-apply physics numbers (after buying an upgrade) without rebuilding the model. */
  applyUpgrades(up: Upgrades) {
    applyBusType(this.typeId, up);
  }

  /** Stuck against a wall or a vehicle: put the bus back in its lane at the same spot (keeps damage, fuel, passengers). */
  unstick() {
    const p = this.path;
    const s = this.s;
    const hw = p.widthAt(s) * 0.5;
    const pt = p.pointAt(s, -hw * 0.5, { x: 0, y: 0, z: 0 });
    this.x = pt.x;
    this.z = pt.z;
    this.y = pt.y;
    this.heading = p.headingAt(s);
    this.speed = 0;
    this.steer = 0;
    this.idx = p.idx(s);
    this.d = -hw * 0.5;
    this.roll = this.rollV = this.dive = 0;
    this.groundRoll = this.slopePitch = this.groundSlope = 0;
  }

  reset(s: number) {
    const p = this.path;
    const hw = p.widthAt(s) * 0.5;
    const pt = p.pointAt(s, -hw * 0.5, { x: 0, y: 0, z: 0 });
    this.x = pt.x;
    this.z = pt.z;
    this.y = pt.y;
    this.heading = p.headingAt(s);
    this.speed = 0;
    this.steer = 0;
    this.idx = p.idx(s);
    this.s = s;
    this.d = -hw * 0.5;
    this.health = 100;
    this.state = 'driving';
    this.doorsOpen = false;
    this.doorT = 0;
    this.roll = this.rollV = this.dive = 0;
    this.groundRoll = this.slopePitch = this.groundSlope = 0;
    this.offRoad = 0;
    this.hitCool = 0;
    this.damage.reset();
    this.gear = 1;
    this.rpm = 0;
    this.engineOn = false;
    this.crankT = 0;
    this.crankTries = 0;
    this.lugT = 0;
    this.shiftT = this.autoCool = 0;
    this.brakeTemp = 0;
    this.engineTemp = 0.3;
    this.overheated = false;
    this.flat = 0;
    this.model.root.quaternion.identity();
    this.model.pitch.rotation.set(0, 0, 0);
    this.model.body.rotation.set(0, 0, 0);
    this.syncModel(0);
  }

  /** Turn the key: start a cold engine (cranks ~1 s, an old diesel may need a second try) or switch it off. */
  ignition(): 'cranking' | 'off' | 'noFuel' | 'busy' {
    if (this.state !== 'driving') return 'busy';
    if (this.engineOn) {
      this.engineOn = false; // (events are cleared each sub-step: the caller plays the sound)
      return 'off';
    }
    if (this.crankT > 0) return 'busy';
    if (this.fuel <= 0) return 'noFuel';
    this.crankT = 0.7 + Math.random() * 0.5;
    return 'cranking';
  }

  /** Start immediately (autopilot, attract mode). */
  startEngineNow() {
    if (this.fuel <= 0) return;
    this.engineOn = true;
    this.crankT = 0;
    this.rpm = Math.max(this.rpm, 0.18);
  }

  private updateEngineState(dt: number, pedal: number) {
    if (this.crankT > 0) {
      this.crankT -= dt;
      this.rpm = 0.07 + 0.03 * Math.sin(this.crankT * 60);
      if (this.crankT <= 0) {
        this.crankT = 0;
        // a hot or already-tried engine catches; a cold one sometimes coughs and dies
        const p = this.crankTries > 0 || this.engineTemp > 0.45 ? 0.97 : 0.75;
        this.crankTries++;
        if (Math.random() < p && this.fuel > 0) {
          this.engineOn = true;
          this.rpm = 0.32; // flare on catch, settles to idle
          this.events.push({ type: 'engineStart' });
        } else {
          this.rpm = 0;
          this.events.push({ type: 'crankFail' });
        }
      }
    }
    // manual box: lugging a high gear down to a crawl stalls the engine (no clutch pedal: use 1st or N)
    if (this.engineOn && !this.autoGear && this.gear >= 2 && this.shiftT <= 0) {
      const r = Math.max(0, this.speed) / this.gearTopSpeed(this.gear);
      this.lugT = r < 0.07 ? this.lugT + dt * (pedal > 0.2 ? 0.6 : 1) : 0;
      if (this.lugT > 0.8) this.stall();
    } else this.lugT = 0;
  }

  private stall() {
    this.engineOn = false;
    this.lugT = 0;
    this.events.push({ type: 'stall' });
  }

  /** Top speed (m/s) of a gear at the redline. */
  gearTopSpeed(g: number): number {
    const B = CONFIG.bus;
    if (g < 0) return B.maxReverse;
    return B.maxSpeed * B.gearTop[Math.max(0, Math.min(B.gearTop.length, g) - 1)];
  }

  get topGear(): number {
    return CONFIG.bus.gearTop.length;
  }

  /** Gear label for the HUD: R, N, 1..5. */
  get gearLabel(): string {
    return this.gear < 0 ? 'R' : this.gear === 0 ? 'N' : String(this.gear);
  }

  private selectGear(g: number, instant = false) {
    if (g === this.gear) return;
    this.gear = g;
    this.shiftT = instant ? 0 : CONFIG.bus.shiftTime;
  }

  /**
   * Manual gear change. Returns an error message if the box refuses
   * (e.g. reverse while still rolling forward), otherwise null.
   */
  shiftTo(g: number): string | null {
    g = Math.max(-1, Math.min(this.topGear, g));
    if (g === this.gear) return null;
    if (g === -1 && this.speed > 1) return 'Stop before selecting reverse';
    if (g > 0 && this.speed < -1) return 'Stop before selecting a forward gear';
    // refuse a downshift that would over-rev the engine badly
    if (g > 0 && this.speed > 0 && this.speed > this.gearTopSpeed(g) * 1.15) return `Too fast for gear ${g}`;
    this.selectGear(g);
    return null;
  }

  shiftBy(d: number): string | null {
    return this.shiftTo(this.gear + d);
  }

  /** Automatic box: shift on revs, kick down for hills / hard throttle. */
  private autoShift(v: number, throttle: number, dt: number, slope = 0) {
    const B = CONFIG.bus;
    this.autoCool = Math.max(0, this.autoCool - dt);
    const g = this.gear;
    if (g < 1 || this.autoCool > 0 || this.shiftT > 0) return;
    const r = Math.max(0, v) / this.gearTopSpeed(g);
    let to = g;
    if (g < this.topGear && (r > (throttle > 0 ? B.autoUpRpm : 1.02))) to = g + 1;
    else if (g > 1 && r < B.autoDownRpm) to = g - 1;
    // kick-down: flooring it while slowing (a climb) drops a gear if it fits under the redline
    else if (g > 1 && throttle > 0.9 && this.longAccel < 0.15 && v / this.gearTopSpeed(g - 1) < 0.72) to = g - 1;
    // hill-descent mode: off the gas on a steep downhill, hold a lower gear so the engine brakes (saves the brakes)
    else if (g > 2 && throttle === 0 && slope < -0.045 && v / this.gearTopSpeed(g - 1) < 0.85) to = g - 1;
    if (to !== g) {
      this.selectGear(to);
      this.autoCool = 1.0;
    }
  }

  /** Note: events accumulate; the game clears `events` after reading them each frame. */
  update(dt: number, input: DriveInput) {
    this.events.length = 0; // per sub-step; Game copies them out after every call
    if (this.state === 'tumbling') return this.updateTumble(dt);
    if (this.state === 'crashed') return;
    const B = CONFIG.bus;
    const M = CONFIG.mechanics;
    const p = this.path;
    if (this.flat) input = { ...input, steer: input.steer + this.flat * M.flatPull }; // a flat pulls the bus to one side
    if (this.fuel <= 0 && this.engineOn) this.stall(); // dry tank: the engine dies
    this.updateEngineState(dt, input.throttle);
    const running = this.engineOn;

    // ---- steering (heavy, rate-limited) ----
    const v = this.speed;
    const av = Math.abs(v);
    const maxSteer = ((B.maxSteerDeg * Math.PI) / 180) / (1 + B.steerSpeedFalloff * av);
    const target = clamp(input.steer, -1, 1) * maxSteer;
    // no power steering with the engine off: the wheel is heavy at a crawl
    const assist = running ? 1 : 0.35 + 0.65 * Math.min(1, av / 4);
    const rate = (Math.abs(input.steer) > 0.01 ? B.steerRate : B.steerReturn) * assist;
    const ds = target - this.steer;
    this.steer += clamp(ds, -rate * dt, rate * dt);

    // ---- longitudinal ----
    const dirX = Math.cos(this.heading);
    const dirZ = Math.sin(this.heading);
    void dirX;
    void dirZ;
    const slope = this.groundSlope; // + = uphill along bus heading (road or terrain under the wheels)
    const gravityA = (-B.gravity * slope) / Math.sqrt(1 + slope * slope);

    let a = gravityA;
    let resist = B.rollingResist + B.airDrag * v * v; // opposes motion
    if (this.flat) resist += M.flatDrag;
    resist += this.offRoad * B.offRoadDrag * Math.min(1, Math.abs(v)); // soft ground, ruts, stones
    const brakeDecel = B.brakeDecel * this.brakeFade * (0.6 + 0.4 * this.grip);
    let braking = 0; // m/s² of service brake applied this step (heats the brakes)

    // ---- gearbox ----
    let pedal = running ? input.throttle : 0; // what drives the engine
    if (this.autoGear) {
      // automatic: gas = forward, brake at a standstill = reverse
      if (input.brake > 0 && input.throttle === 0 && v <= 0.4) {
        if (this.gear !== -1) this.selectGear(-1, true);
        pedal = running ? input.brake : 0;
      } else if (this.gear === -1) {
        if (input.throttle > 0 && v >= -0.3) this.selectGear(1, true);
        else if (input.throttle > 0) {
          resist += brakeDecel * input.throttle; // gas while rolling back = brake
          braking += brakeDecel * input.throttle;
          pedal = 0;
        }
      } else if (this.gear === 0 && input.throttle > 0) this.selectGear(1, true);
      if (input.brake > 0 && v > 0.4) braking += brakeDecel * input.brake;
    } else if (input.brake > 0 && Math.abs(v) > 0.05) braking += brakeDecel * input.brake;
    resist += braking;
    if (this.autoGear) this.autoShift(v, input.throttle, dt, slope);
    this.shiftT = Math.max(0, this.shiftT - dt);

    const g = this.gear;
    if (!running) {
      if (this.crankT <= 0) this.rpm = damp(this.rpm, 0, 5, dt);
    } else if (g === 0) {
      this.rpm = damp(this.rpm, 0.18 + 0.8 * pedal, 6, dt); // free revving in neutral
    } else {
      const dir = g > 0 ? 1 : -1;
      const top = this.gearTopSpeed(g);
      const vd = v * dir; // speed in the gear's direction
      const r = Math.max(0, vd) / top;
      // clutch slip lets 1st and R pull away from a standstill
      const slip = g === 1 || g === -1 ? 0.5 * pedal : 0;
      this.rpm = damp(this.rpm, Math.max(0.18, r, slip), 12, dt);
      if (this.shiftT <= 0) {
        if (pedal > 0 && r < 1) {
          let tc = 0.8 + 0.2 * Math.min(1, r / 0.6); // torque curve
          if (g >= 2 && r < 0.3) tc *= 0.25 + 2.5 * r; // lugging a high gear at low revs
          const torque = g > 0 ? B.gearTorque[g - 1] : 0.6;
          let push = pedal * B.engineAccel * torque * tc;
          if (this.overheated) {
            // limp mode: power is cut, but 1st / reverse can always crawl up the steepest grade
            const crawl = g === 1 || g === -1 ? pedal * (Math.abs(gravityA) + B.rollingResist + 0.35) : 0;
            push = Math.max(push * M.overheatPower, Math.min(push, crawl));
          }
          a += dir * push;
        }
        if (vd > 0.3) {
          // engine braking off-throttle (stronger in low gears), and hard when over-revving
          const gt = g > 0 ? B.gearTorque[g - 1] / B.gearTorque[0] : 1;
          if (pedal === 0) resist += B.engineBrake * Math.min(1.3, r) * gt;
          if (r > 1) resist += (r - 1) * 3 * gt;
        }
      }
    }
    if (input.handbrake) resist += B.handbrakeDecel;
    // engine off (parked, cranking or stalled): the parking brake holds the bus where it stands,
    // even on a steep grade, so it never creeps away before the key is turned
    if (!running && av < 2.5) resist += Math.abs(gravityA) + B.handbrakeDecel;
    this.updateWear(dt, braking, pedal, slope, av);

    let nv = v + a * dt;
    // resistive forces push toward zero but never through it
    const rdv = resist * dt;
    if (Math.abs(nv) <= rdv) nv = 0; // friction/brakes hold the bus
    else nv -= Math.sign(nv) * rdv;

    // ---- lateral ----
    let yaw = (nv * Math.tan(this.steer)) / B.wheelBase;
    let lat = nv * yaw;
    const maxLat = B.maxLateralAccel * (input.handbrake ? 0.6 : 1) * this.grip * (1 - (1 - B.offRoadGrip) * this.offRoad);
    if (Math.abs(lat) > maxLat && Math.abs(nv) > 0.5) {
      // understeer: yaw limited, tyres scrub speed
      yaw = (Math.sign(yaw) * maxLat) / Math.abs(nv);
      nv -= Math.sign(nv) * (Math.abs(lat) - maxLat) * 0.12 * dt;
      lat = Math.sign(lat) * maxLat;
    }
    this.longAccel = (nv - v) / Math.max(dt, 1e-4);
    this.latAccel = lat;
    this.speed = nv;
    this.yawRate = yaw;
    this.heading += yaw * dt;
    this.x += Math.cos(this.heading) * nv * dt;
    this.z += Math.sin(this.heading) * nv * dt;

    // ---- road relation & collisions ----
    this.projectToRoad();
    this.collide(dt);
    if (this.state !== 'driving') return;

    // ---- ground: follow the road / terrain under the four wheels ----
    if (!this.followGround(dt, lat)) return;
    // rattling over loose gravel, mud and rough ground
    // The body sits on springs: each stone or rut the wheels roll over kicks it, and the
    // suspension turns the kicks into a slow, damped heave and sway (~1.6 Hz), not a buzz.
    const rough = Math.max(p.roughAt(this.s), this.offRoad * 0.8);
    this.shakeT -= Math.abs(nv) * dt; // metres to the next bump
    if (this.shakeT <= 0) {
      this.shakeT = 1.4 + Math.random() * 2.2;
      if (rough > 0.02) {
        const k = rough * Math.min(1, Math.abs(nv) / 7);
        this.bounceV += (Math.random() * 2 - 1) * 0.22 * k;
        this.rollV += (Math.random() * 2 - 1) * 0.06 * k;
      }
    }
    const w = 10; // rad/s: the body's natural frequency on its springs
    this.bounceV += (-w * w * this.bounce - 2 * 0.45 * w * this.bounceV) * dt;
    this.bounce = clamp(this.bounce + this.bounceV * dt, -0.06, 0.06);
    // spring-damped body roll
    const rollTarget = clamp(-lat * B.bodyRollFactor, -0.09, 0.09);
    this.rollV += ((rollTarget - this.roll) * 40 - this.rollV * 7) * dt;
    this.roll += this.rollV * dt;
    this.dive = damp(this.dive, clamp(-this.longAccel * B.bodyPitchFactor, -0.05, 0.05), 6, dt);
    this.doorT = damp(this.doorT, this.doorsOpen ? 1 : 0, 6, dt);
    this.wheelSpin -= (nv * dt) / B.wheelRadius;
    this.syncModel(dt);
  }

  /** Ground slope along the bus (+ = nose uphill), for sounds. */
  get slope(): number {
    return this.groundSlope;
  }

  /** Braking force left after heat (1 = cold brakes). */
  get brakeFade(): number {
    const M = CONFIG.mechanics;
    if (this.brakeTemp <= M.brakeFadeStart) return 1;
    const f = (this.brakeTemp - M.brakeFadeStart) / (1 - M.brakeFadeStart);
    return 1 - (1 - M.brakeFadeMin) * Math.min(1, f);
  }

  /** Brake and engine temperature, fuel burn. */
  private updateWear(dt: number, braking: number, pedal: number, slope: number, av: number) {
    const M = CONFIG.mechanics;
    const B = CONFIG.bus;
    const air = 0.4 + av / 15; // airflow cools
    this.brakeTemp += (braking * av * M.brakeHeatRate * B.brakeHeat - this.brakeTemp * M.brakeCoolRate * air) * dt;
    this.brakeTemp = clamp(this.brakeTemp, 0, 1);
    // engine: works hard on climbs, much harder lugging a high gear at low revs
    const r = this.gear > 0 ? Math.max(0, this.speed) / this.gearTopSpeed(this.gear) : 0;
    const lug = this.gear >= 2 && r < 0.35 && pedal > 0.5 ? M.engineLugHeat : 1;
    const load = pedal * Math.max(0, slope) * 10; // 1 = full throttle on a 10% climb
    this.engineTemp += (load * lug * M.engineHeatRate - Math.max(0, this.engineTemp - 0.3) * M.engineCoolRate * (1 + air)) * dt;
    this.engineTemp = clamp(this.engineTemp, 0.3, 1);
    if (!this.overheated && this.engineTemp > M.engineOverheat) {
      this.overheated = true;
      this.events.push({ type: 'overheat' });
    } else if (this.overheated && this.engineTemp < M.engineRecover) this.overheated = false;
    // fuel: per metre driven (more with the pedal down), plus a trickle at idle
    if (this.fuel > 0 && this.engineOn) {
      const burn = (av * (0.6 + 0.8 * pedal * Math.max(0.3, this.rpm)) + M.idleBurn) / this.tankRange;
      this.fuel = Math.max(0, this.fuel - burn * dt);
      if (this.fuel <= 0) this.events.push({ type: 'fuelEmpty' });
    }
  }

  /** A tyre goes. */
  puncture(): boolean {
    if (this.flat || this.state !== 'driving') return false;
    this.flat = Math.random() < 0.5 ? -1 : 1;
    return true;
  }

  private projectToRoad() {
    const far = Math.abs(this.d) > this.path.widthAt(this.s) * 0.5 + 3;
    const pr = this.path.project(this.x, this.z, this.idx, far ? 70 : 40);
    this.idx = pr.i;
    this.s = pr.s;
    this.d = pr.d;
  }

  /** Lateral extent of the bus body in the road frame. */
  private lateralExtent(): [number, number] {
    const p = this.path;
    const rel = this.heading - Math.atan2(p.tz[this.idx], p.tx[this.idx]);
    const c = Math.cos(rel);
    const s = Math.sin(rel);
    const hl = CONFIG.bus.length / 2;
    const hw = CONFIG.bus.width / 2;
    let mn = Infinity;
    let mx = -Infinity;
    for (const [lx, lz] of CORNERS) {
      const lat = lx * hl * s + lz * hw * c;
      mn = Math.min(mn, lat);
      mx = Math.max(mx, lat);
    }
    return [this.d + mn, this.d + mx];
  }

  private ground(x: number, z: number): number {
    return groundAt(this.path, x, z, this.idx).h;
  }

  /**
   * Hit something: health loss and dented panels. `speed` = closing speed (m/s),
   * `nx,nz` = unit normal pushing the bus away (world), at world point (px,py,pz).
   */
  hit(speed: number, px: number, py: number, pz: number, nx: number, ny: number, nz: number, scale = 1) {
    const B = CONFIG.bus;
    const over = Math.max(0, speed - B.impactThreshold);
    if (over <= 0) return 0;
    const dmg = over * over * B.impactDamage * scale;
    this.health = Math.max(0, this.health - dmg);
    // passengers thrown about
    this.dive += clamp(nx * Math.cos(this.heading) + nz * Math.sin(this.heading), -1, 1) * Math.min(0.08, over * 0.01);
    _pt.set(px, py, pz);
    _dir.set(-nx, -ny, -nz);
    this.damage.dent(_pt, _dir, over * 0.045 * Math.min(1.5, scale));
    this.events.push({ type: 'impact', speed, x: px, y: py, z: pz, nx, nz });
    return dmg;
  }

  /** Bounce off a solid face (terrain wall, house, tree, guard wall). n = unit XZ normal out of the obstacle. */
  private wallResponse(nx: number, nz: number, depth: number, dt: number, kind: 'terrain' | 'building' | 'tree' | 'prop' | 'guard') {
    const fx = Math.cos(this.heading);
    const fz = Math.sin(this.heading);
    const vx = fx * this.speed;
    const vz = fz * this.speed;
    const vn = vx * nx + vz * nz; // < 0 = moving into it
    this.x += nx * depth;
    this.z += nz * depth;
    this.scraping = true;
    this.events.push({ type: 'scrape', amount: dt });
    if (vn < 0) {
      const impact = -vn;
      // where it hit: the bus side facing the obstacle, at bumper height
      const hl = CONFIG.bus.length / 2;
      const hw = CONFIG.bus.width / 2;
      const lf = -(nx * fx + nz * fz); // obstacle direction in bus frame
      const lr = -(nx * -fz + nz * fx);
      const cf = clamp(lf * 1e3, -hl, hl);
      const cr = clamp(lr * 1e3, -hw, hw);
      const px = this.x + fx * cf - fz * cr;
      const pz = this.z + fz * cf + fx * cr;
      if (impact > 1.6 && this.hitCool <= 0) {
        this.hitCool = 0.25;
        this.events.push({ type: 'wallHit', impact, kind });
        this.hit(impact, px, this.y + 1.0, pz, nx, 0, nz, kind === 'tree' || kind === 'prop' ? 0.6 : 1);
      } else this.health -= 0.25 * dt * Math.abs(this.speed); // paint and mirrors
      // slide along: keep the tangential part, scrub some speed
      const tx = vx - vn * nx;
      const tz = vz - vn * nz;
      const along = tx * fx + tz * fz;
      this.speed = along * (1 - Math.min(0.6, 1.2 * dt + (impact > 4 ? 0.3 : 0)));
      // the nose swings along the face
      const tl = Math.hypot(tx, tz);
      if (tl > 0.3) {
        let dh = Math.atan2(tz * Math.sign(this.speed || 1), tx * Math.sign(this.speed || 1)) - this.heading;
        while (dh > Math.PI) dh -= 2 * Math.PI;
        while (dh < -Math.PI) dh += 2 * Math.PI;
        this.heading += clamp(dh, -0.6, 0.6) * Math.min(1, 3 * dt);
      }
    } else this.speed *= 1 - Math.min(0.5, 0.8 * dt);
  }

  private collide(dt: number) {
    const p = this.path;
    const hw = p.widthAt(this.s) * 0.5;
    const [mn] = this.lateralExtent();
    this.scraping = false;
    this.hitCool = Math.max(0, this.hitCool - dt);

    // guard walls / posts along the valley edge (only from the road side)
    const guard = p.guardAt(this.s);
    if (guard !== 0) {
      const lim = -(hw + 0.75);
      if (mn < lim && this.d > lim - 1.5) {
        const i = this.idx;
        // normal of the wall points back onto the road (+right vector)
        this.wallResponse(-p.tz[i], p.tx[i], lim - mn, dt, 'guard');
        this.projectToRoad();
      }
    }

    // steep ground: hillsides, rock cuts, terrace walls block the bus like a wall
    const fx = Math.cos(this.heading);
    const fz = Math.sin(this.heading);
    const hl = CONFIG.bus.length / 2 + 0.15;
    const hb = CONFIG.bus.width / 2 + 0.1;
    let worst = 0;
    let wnx = 0;
    let wnz = 0;
    for (const [cf, cr] of CORNERS) {
      const cx = this.x + fx * cf * hl - fz * cr * hb;
      const cz = this.z + fz * cf * hl + fx * cr * hb;
      const g = groundAt(p, cx, cz, this.idx);
      if (g.onRoad) continue;
      const h = g.h;
      const rise = h - (this.y + this.groundSlope * cf * hl);
      if (rise < 0.5) continue;
      // local steepness at the corner
      const e = 0.5;
      const gx = (this.ground(cx + e, cz) - this.ground(cx - e, cz)) / (2 * e);
      const gz = (this.ground(cx, cz + e) - this.ground(cx, cz - e)) / (2 * e);
      const steep = Math.hypot(gx, gz);
      if (steep < CONFIG.bus.maxClimbSlope) continue;
      const pen = Math.min(0.6, (rise - 0.5) / Math.max(steep, 0.5) + 0.02);
      if (pen > worst) {
        worst = pen;
        wnx = -gx / steep;
        wnz = -gz / steep;
      }
    }
    if (worst > 0) {
      this.wallResponse(wnx, wnz, worst, dt, 'terrain');
      this.projectToRoad();
    }

    // houses, shelters, tree trunks
    const ct = obstacles.collideBox(this.x, this.z, this.heading, CONFIG.bus.length / 2, CONFIG.bus.width / 2);
    if (ct) {
      this.wallResponse(ct.nx, ct.nz, ct.depth + 0.01, dt, ct.kind);
      this.projectToRoad();
    }

    // too far from the route: an invisible fence (rivers, other villages…)
    if (Math.abs(this.d) > CONFIG.bus.maxOffRoad) {
      const i = this.idx;
      const sgn = Math.sign(this.d);
      this.wallResponse(p.tz[i] * sgn, -p.tx[i] * sgn, Math.abs(this.d) - CONFIG.bus.maxOffRoad, dt, 'terrain');
      this.projectToRoad();
    }

    if (this.health <= 0 && this.state === 'driving') this.wreckNow('damaged', 0, 0);
  }

  /**
   * Put the wheels on the ground; tilt the body to the terrain; detect a drop,
   * a hanging wheel or a tip-over and hand over to the rigid-body wreck.
   * Returns false when the bus left the driving state.
   */
  private followGround(dt: number, lat: number): boolean {
    const B = CONFIG.bus;
    const fx = Math.cos(this.heading);
    const fz = Math.sin(this.heading);
    const a = B.wheelBase / 2;
    const t = B.width / 2 - 0.25;
    const hw = (cf: number, cr: number) => this.ground(this.x + fx * cf - fz * cr, this.z + fz * cf + fx * cr);
    const hFL = hw(a, -t);
    const hFR = hw(a, t);
    const hRL = hw(-a, -t);
    const hRR = hw(-a, t);
    const gc = groundAt(this.path, this.x, this.z, this.idx);
    this.offRoad = damp(this.offRoad, gc.onRoad ? 0 : clamp((gc.e - 0.4) / 1.5, 0, 1), 4, dt);
    const hF = (hFL + hFR) / 2;
    const hR = (hRL + hRR) / 2;
    const pitchT = Math.atan2(hF - hR, 2 * a);
    const rollT = Math.atan2((hFL + hRL) / 2 - (hFR + hRR) / 2, 2 * t);
    // plane through the four wheels: how far does each wheel hang below it?
    const mid = (hF + hR) / 2;
    const hang = Math.max(
      Math.abs(hFL + hRR - hFR - hRL) / 2, // twist: one wheel off the plane
      Math.max(0, gc.h - 0.35 - mid), // high centre (would ground the chassis)
    );
    let targetY = Math.max(mid, gc.h - 0.35);
    const drop = this.y - targetY;
    // ---- leaving the ground? ----
    const tip = Math.sin(rollT) - lat / 9.81; // top-to-the-right tendency
    if (drop > 0.7 || hang > 0.75 || Math.abs(pitchT) > 0.5 || Math.abs(tip) > B.tipThreshold) {
      const cause = Math.abs(tip) > B.tipThreshold ? 'rollover' : 'edge';
      const ang = new THREE.Vector3(0, -this.yawRate, 0);
      if (cause === 'rollover') ang.addScaledVector(_dir.set(fx, 0, fz), Math.sign(tip) * 1.2);
      this.startTumble(cause, ang);
      return false;
    }
    // suspension soaks up small steps; climbs follow straight away
    if (targetY > this.y) this.y = targetY;
    else this.y = damp(this.y, targetY, 18, dt);
    targetY = this.y;
    this.groundSlope = Math.tan(pitchT);
    this.slopePitch = damp(this.slopePitch, pitchT, 10, dt);
    this.groundRoll = damp(this.groundRoll, rollT, 10, dt);
    return true;
  }

  /** Leave the driving physics: the rigid body takes over (fall, rollover, wreck). */
  private startTumble(cause: TumbleCause, angVel: THREE.Vector3, extraVel?: THREE.Vector3) {
    const fx = Math.cos(this.heading);
    const fz = Math.sin(this.heading);
    _v.set(fx * this.speed, 0, fz * this.speed);
    if (extraVel) _v.add(extraVel);
    this.wreck.start(this.x, this.y, this.z, this.heading, this.slopePitch, this.groundRoll + this.roll, _v, angVel);
    this.state = 'tumbling';
    this.tumbleCause = cause;
    this.roll = this.rollV = this.dive = this.bounce = this.bounceV = 0;
    this.model.pitch.rotation.set(0, 0, 0);
    this.model.body.rotation.set(0, 0, 0);
    this.model.body.position.y = 0;
    this.events.push({ type: 'tumble', cause });
  }

  /**
   * Game-side wreck (a head-on smash, a cow at speed): knock the bus with an
   * impulse in world XZ and let the rigid body settle. If health is gone the
   * run ends when it comes to rest.
   */
  wreckNow(cause: TumbleCause, kx: number, kz: number) {
    if (this.state !== 'driving') return;
    const spin = new THREE.Vector3(0, (Math.random() - 0.5) * 1.5, 0);
    this.startTumble(cause, spin, new THREE.Vector3(kx, 0.6, kz));
  }

  private updateTumble(dt: number) {
    const w = this.wreck;
    const imp = w.step(dt, (x, z) => this.ground(x, z));
    if (imp.speed > CONFIG.bus.impactThreshold + 1) {
      const n = imp.normal;
      this.hit(imp.speed, imp.point.x, imp.point.y, imp.point.z, n.x, n.y, n.z, 0.55);
    }
    // grinding along on its side / roof wrecks it further
    if (w.contacts > 0) this.health = Math.max(0, this.health - w.vel.length() * dt * 1.8);
    this.speed = w.vel.length();
    const m = this.model;
    w.rootPosition(_v);
    this.x = _v.x;
    this.y = _v.y;
    this.z = _v.z;
    const f = w.axis(1, 0, 0, _dir);
    if (Math.hypot(f.x, f.z) > 0.2) this.heading = Math.atan2(f.z, f.x);
    this.projectToRoad();
    m.root.position.copy(_v);
    m.root.quaternion.copy(w.q);
    for (const wh of m.wheels) wh.rotation.z += w.vel.length() * dt * 0.5;
    const roadY = this.path.heightAt(this.s);
    const lost = this.y < roadY - 40;
    if (!w.atRest && w.t < 9 && !(lost && w.t > 4)) return;
    // came to rest: back on its wheels near the road = drive on
    const g = groundAt(this.path, this.x, this.z, this.idx);
    const nearRoad = g.e < 16 && this.y > roadY - 7;
    if (w.upDot > 0.8 && nearRoad && this.health > 0) {
      this.state = 'driving';
      this.speed = w.vel.x * f.x + w.vel.z * f.z;
      this.steer = 0;
      this.yawRate = 0;
      this.slopePitch = Math.asin(clamp(f.y, -1, 1));
      this.groundRoll = 0;
      m.root.quaternion.identity();
      m.root.rotation.set(0, -this.heading, 0);
      this.events.push({ type: 'landed' });
      return;
    }
    this.health = Math.max(0, this.health);
    this.state = 'crashed';
    this.events.push({ type: 'crashed', cause: !nearRoad ? 'fell' : w.upDot < 0.8 ? 'rolled' : 'damaged' });
  }

  private syncModel(dt: number) {
    const m = this.model;
    if (dt > 0 && m.interior.visible) this.swingCharm(dt);
    if (dt > 0) m.saloon.crowd.update(dt, this.roll, this.dive);
    if (dt > 0) m.saloon.khalasi.update(dt, this.doorT, this.speed, this.doorsOpen);
    m.root.position.set(this.x, this.y, this.z);
    m.root.rotation.set(0, -this.heading, 0);
    m.pitch.rotation.set(this.groundRoll, 0, this.slopePitch, 'ZYX');
    m.body.rotation.x = this.roll;
    m.body.rotation.z = this.dive;
    m.body.position.y = this.bounce;
    for (const w of m.wheels) w.rotation.z = this.wheelSpin;
    for (const fp of m.frontPivots) fp.rotation.y = -this.steer;
    m.steeringWheel.rotation.z = -this.steer * 9;
    m.door.position.x = m.doorX - this.doorT * 0.95;
    m.door.position.z = m.doorZ - this.doorT * 0.07;
  }

  /** Cabin charm swings like a pendulum from the bus's accelerations; the diyo flame flickers. */
  private swingCharm(dt: number) {
    const m = this.model;
    const k = 38; // stiffness (≈ 1 Hz pendulum)
    const c = 1.6; // damping
    // braking swings it forward, corners swing it outward
    this.charmVx += (-k * this.charmX - c * this.charmVx - this.latAccel * 3.2) * dt;
    this.charmVz += (-k * this.charmZ - c * this.charmVz - this.longAccel * 3.2) * dt;
    this.charmX = clamp(this.charmX + this.charmVx * dt, -0.7, 0.7);
    this.charmZ = clamp(this.charmZ + this.charmVz * dt, -0.6, 0.6);
    m.charm.rotation.x = this.charmX;
    m.charm.rotation.z = this.charmZ;
    this.flameT += dt;
    const t = this.flameT;
    for (const f of m.flames) {
      const s = 1 + 0.12 * Math.sin(t * 23) + 0.08 * Math.sin(t * 37 + 1.3);
      f.scale.set(1, s, 1);
      f.rotation.z = 0.08 * Math.sin(t * 9) - this.longAccel * 0.04;
    }
  }

  get kmh() {
    return Math.abs(this.speed) * 3.6;
  }
}

const CORNERS: [number, number][] = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];
const _pt = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _v = new THREE.Vector3();
