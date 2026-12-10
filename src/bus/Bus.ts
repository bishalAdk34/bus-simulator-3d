import * as THREE from 'three';
import { CONFIG } from '../game/config';
import type { RoadPath } from '../road/RoadPath';
import { buildBus, type BusModel } from './busModel';
import { applyBusType, type BusId } from './busTypes';
import type { Upgrades } from '../game/career';
import { clamp, damp } from '../utils/noise';
import { farHeightAt } from '../scenery/terrain';

export interface DriveInput {
  throttle: number; // 0..1
  brake: number; // 0..1 (also reverse when stopped)
  steer: number; // -1 (left) .. 1 (right)
  handbrake: boolean;
}

export type BusEvent =
  | { type: 'scrape'; amount: number }
  | { type: 'wallHit'; impact: number }
  | { type: 'fall' }
  | { type: 'crashed' }
  | { type: 'overheat' }
  | { type: 'fuelEmpty' };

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
  state: 'driving' | 'falling' | 'crashed' = 'driving';
  private roll = 0;
  private rollV = 0;
  private dive = 0;
  private slopePitch = 0;
  private shakeT = 0;
  /** body bounce on loose gravel / mud (visual) */
  private bounce = 0;
  private wheelSpin = 0;
  private fallT = 0;
  private fv = new THREE.Vector3();
  private fAng = new THREE.Vector3();
  scraping = false;
  events: BusEvent[] = [];
  /** -1 = reverse, 0 = neutral, 1..5 = forward gears */
  gear = 1;
  autoGear = true;
  /** engine revs, 0..~1.3 of redline (≥1 = at/over the limiter) */
  rpm = 0.18;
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
  }

  /** Switch to another bus type: applies its physics and rebuilds the model. Caller re-adds model.root to the scene. */
  setType(id: BusId, up?: Upgrades) {
    this.typeId = id;
    applyBusType(id, up);
    this.model = buildBus(id);
  }

  /** Re-apply physics numbers (after buying an upgrade) without rebuilding the model. */
  applyUpgrades(up: Upgrades) {
    applyBusType(this.typeId, up);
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
    this.fallT = 0;
    this.gear = 1;
    this.rpm = 0.18;
    this.shiftT = this.autoCool = 0;
    this.brakeTemp = 0;
    this.engineTemp = 0.3;
    this.overheated = false;
    this.flat = 0;
    this.model.root.rotation.set(0, 0, 0);
    this.model.pitch.rotation.set(0, 0, 0);
    this.syncModel(0);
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
    if (this.state === 'falling') return this.updateFall(dt);
    if (this.state === 'crashed') return;
    const B = CONFIG.bus;
    const M = CONFIG.mechanics;
    const p = this.path;
    if (this.flat) input = { ...input, steer: input.steer + this.flat * M.flatPull }; // a flat pulls the bus to one side
    if (this.fuel <= 0) input = { ...input, throttle: 0 }; // dry tank: the engine dies

    // ---- steering (heavy, rate-limited) ----
    const v = this.speed;
    const av = Math.abs(v);
    const maxSteer = ((B.maxSteerDeg * Math.PI) / 180) / (1 + B.steerSpeedFalloff * av);
    const target = clamp(input.steer, -1, 1) * maxSteer;
    const rate = Math.abs(input.steer) > 0.01 ? B.steerRate : B.steerReturn;
    const ds = target - this.steer;
    this.steer += clamp(ds, -rate * dt, rate * dt);

    // ---- longitudinal ----
    const dirX = Math.cos(this.heading);
    const dirZ = Math.sin(this.heading);
    const roadTx = p.tx[this.idx];
    const roadTz = p.tz[this.idx];
    const align = dirX * roadTx + dirZ * roadTz;
    const slope = p.gradeAt(this.s) * align; // + = uphill along bus heading
    const gravityA = (-B.gravity * slope) / Math.sqrt(1 + slope * slope);

    let a = gravityA;
    let resist = B.rollingResist + B.airDrag * v * v; // opposes motion
    if (this.flat) resist += M.flatDrag;
    const brakeDecel = B.brakeDecel * this.brakeFade * (0.6 + 0.4 * this.grip);
    let braking = 0; // m/s² of service brake applied this step (heats the brakes)

    // ---- gearbox ----
    let pedal = input.throttle; // what drives the engine
    if (this.autoGear) {
      // automatic: gas = forward, brake at a standstill = reverse
      if (input.brake > 0 && input.throttle === 0 && v <= 0.4) {
        if (this.gear !== -1) this.selectGear(-1, true);
        pedal = input.brake;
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
    if (g === 0) {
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
          a += dir * pedal * B.engineAccel * torque * tc * (this.overheated ? M.overheatPower : 1);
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
    this.updateWear(dt, braking, pedal, slope, av);

    let nv = v + a * dt;
    // resistive forces push toward zero but never through it
    const rdv = resist * dt;
    if (Math.abs(nv) <= rdv) nv = 0; // friction/brakes hold the bus
    else nv -= Math.sign(nv) * rdv;

    // ---- lateral ----
    let yaw = (nv * Math.tan(this.steer)) / B.wheelBase;
    let lat = nv * yaw;
    const maxLat = B.maxLateralAccel * (input.handbrake ? 0.6 : 1) * this.grip;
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

    // ---- height & visual pitch/roll ----
    this.y = p.heightAt(this.s);
    this.slopePitch = damp(this.slopePitch, Math.atan(slope), 8, dt);
    // rattling over loose gravel and mud
    const rough = p.roughAt(this.s);
    this.shakeT += dt * (8 + Math.abs(nv) * 2.2);
    const amp = rough * Math.min(1, Math.abs(nv) / 6) * 0.055;
    this.bounce = amp * (Math.sin(this.shakeT * 2.3) + 0.6 * Math.sin(this.shakeT * 3.7 + 1.1));
    // spring-damped body roll
    const rollTarget = clamp(-lat * B.bodyRollFactor, -0.09, 0.09);
    this.rollV += ((rollTarget - this.roll) * 40 - this.rollV * 7) * dt;
    this.roll += this.rollV * dt;
    this.dive = damp(this.dive, clamp(-this.longAccel * B.bodyPitchFactor, -0.05, 0.05), 6, dt);
    this.doorT = damp(this.doorT, this.doorsOpen ? 1 : 0, 6, dt);
    this.wheelSpin -= (nv * dt) / B.wheelRadius;
    this.syncModel(dt);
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
    if (this.fuel > 0) {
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
    const pr = this.path.project(this.x, this.z, this.idx);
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
    for (const [lx, lz] of [
      [hl, hw],
      [hl, -hw],
      [-hl, hw],
      [-hl, -hw],
    ]) {
      const lat = lx * s + lz * c;
      mn = Math.min(mn, lat);
      mx = Math.max(mx, lat);
    }
    return [this.d + mn, this.d + mx];
  }

  private pushLateral(amount: number) {
    const i = this.idx;
    this.x += -this.path.tz[i] * amount;
    this.z += this.path.tx[i] * amount;
    this.d += amount;
  }

  private collide(dt: number) {
    const B = CONFIG.bus;
    const p = this.path;
    const hw = p.widthAt(this.s) * 0.5;
    const [mn, mx] = this.lateralExtent();
    const roadH = Math.atan2(p.tz[this.idx], p.tx[this.idx]);
    let rel = this.heading - roadH;
    while (rel > Math.PI) rel -= 2 * Math.PI;
    while (rel < -Math.PI) rel += 2 * Math.PI;
    const latV = this.speed * Math.sin(rel);
    this.scraping = false;

    // hillside (right)
    const hillLimit = hw + 1.0;
    if (mx > hillLimit) {
      this.pushLateral(hillLimit - mx);
      this.scraping = true;
      this.speed *= 1 - Math.min(0.9, 1.4 * dt);
      // steer the bus back along the road
      this.heading -= clamp(rel, -0.6, 0.6) * Math.min(1, 3 * dt) * Math.sign(this.speed || 1);
      if (latV > 2.5) this.events.push({ type: 'wallHit', impact: latV });
      this.events.push({ type: 'scrape', amount: dt });
      this.health -= B.hillScrapeDamage * dt * (0.4 + Math.abs(this.speed) / 8);
    }

    // valley side (left)
    const guard = p.guardAt(this.s);
    const ledge = p.villageAt(this.s) > 0.3; // village ledge: solid ground with houses
    if (guard !== 0 || ledge) {
      const lim = guard !== 0 ? -(hw + 0.75) : -(hw + 2.4);
      if (mn < lim) {
        this.pushLateral(lim - mn);
        this.speed *= 1 - Math.min(0.9, 1.6 * dt);
        this.heading -= clamp(rel, -0.6, 0.6) * Math.min(1, 3 * dt) * Math.sign(this.speed || 1);
        this.scraping = true;
        if (latV < -2.0) this.events.push({ type: 'wallHit', impact: -latV });
        this.events.push({ type: 'scrape', amount: dt });
        this.health -= B.hillScrapeDamage * dt * (0.4 + Math.abs(this.speed) / 8);
      }
    } else if (this.d < -(hw + 1.3 + 0.35)) {
      this.startFall(latV);
    }
    if (this.health <= 0 && this.state === 'driving') {
      this.health = 0;
      this.state = 'crashed';
      this.events.push({ type: 'crashed' });
    }
  }

  private startFall(latV: number) {
    this.state = 'falling';
    this.fallT = 0;
    const i = this.idx;
    const rx = -this.path.tz[i];
    const rz = this.path.tx[i];
    this.fv.set(Math.cos(this.heading) * this.speed - rx * (2 + Math.max(0, -latV)), 0, Math.sin(this.heading) * this.speed - rz * (2 + Math.max(0, -latV)));
    this.fAng.set(-1.6, 0, 0.4);
    this.events.push({ type: 'fall' });
  }

  private updateFall(dt: number) {
    this.fallT += dt;
    this.fv.y -= 9.81 * dt;
    this.x += this.fv.x * dt;
    this.y += this.fv.y * dt;
    this.z += this.fv.z * dt;
    const ground = farHeightAt(this.path, this.x, this.z, this.idx) + 1.2;
    if (this.y < ground) {
      this.y = ground;
      this.fv.y = Math.abs(this.fv.y) * 0.35;
      this.fv.x *= 0.75;
      this.fv.z *= 0.75;
      // tumble outward/down the slope
      const i = this.idx;
      this.fv.x += this.path.tz[i] * 3;
      this.fv.z -= this.path.tx[i] * 3;
    }
    const m = this.model;
    m.root.position.set(this.x, this.y, this.z);
    m.body.rotation.x += this.fAng.x * dt;
    m.body.rotation.z += this.fAng.z * dt;
    if (this.fallT > 3.2) {
      this.state = 'crashed';
      this.events.push({ type: 'crashed' });
    }
  }

  private syncModel(dt: number) {
    const m = this.model;
    if (dt > 0 && m.interior.visible) this.swingCharm(dt);
    m.root.position.set(this.x, this.y, this.z);
    m.root.rotation.y = -this.heading;
    m.pitch.rotation.z = this.slopePitch;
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
