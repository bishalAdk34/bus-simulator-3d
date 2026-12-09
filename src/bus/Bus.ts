import * as THREE from 'three';
import { CONFIG } from '../game/config';
import type { RoadPath } from '../road/RoadPath';
import { buildBus, type BusModel } from './busModel';
import { applyBusType, type BusId } from './busTypes';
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
  | { type: 'crashed' };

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
  private wheelSpin = 0;
  private fallT = 0;
  private fv = new THREE.Vector3();
  private fAng = new THREE.Vector3();
  scraping = false;
  events: BusEvent[] = [];

  typeId: BusId;

  constructor(private path: RoadPath, id: BusId = 'pahadi') {
    this.typeId = id;
    applyBusType(id);
    this.model = buildBus(id);
  }

  /** Switch to another bus type: applies its physics and rebuilds the model. Caller re-adds model.root to the scene. */
  setType(id: BusId) {
    this.typeId = id;
    applyBusType(id);
    this.model = buildBus(id);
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
    this.model.root.rotation.set(0, 0, 0);
    this.model.pitch.rotation.set(0, 0, 0);
    this.syncModel(0);
  }

  /** Note: events accumulate; the game clears `events` after reading them each frame. */
  update(dt: number, input: DriveInput) {
    this.events.length = 0; // per sub-step; Game copies them out after every call
    if (this.state === 'falling') return this.updateFall(dt);
    if (this.state === 'crashed') return;
    const B = CONFIG.bus;
    const p = this.path;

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
    if (input.throttle > 0) {
      if (v >= -0.3) {
        const f = Math.max(0, 1 - (Math.max(v, 0) / B.maxSpeed) ** 2);
        a += input.throttle * B.engineAccel * (0.35 + 0.65 * f) * (v > B.maxSpeed ? 0 : 1);
      } else resist += B.brakeDecel * input.throttle; // throttle while rolling back = brake
    }
    if (input.brake > 0) {
      if (v > 0.4) resist += B.brakeDecel * input.brake;
      else if (input.throttle === 0) {
        // reverse
        if (v > -B.maxReverse) a -= input.brake * B.engineAccel * 0.6;
      }
    }
    if (input.handbrake) resist += B.handbrakeDecel;

    let nv = v + a * dt;
    // resistive forces push toward zero but never through it
    const rdv = resist * dt;
    if (Math.abs(nv) <= rdv) nv = 0; // friction/brakes hold the bus
    else nv -= Math.sign(nv) * rdv;

    // ---- lateral ----
    let yaw = (nv * Math.tan(this.steer)) / B.wheelBase;
    let lat = nv * yaw;
    const maxLat = B.maxLateralAccel * (input.handbrake ? 0.6 : 1);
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
    // spring-damped body roll
    const rollTarget = clamp(-lat * B.bodyRollFactor, -0.09, 0.09);
    this.rollV += ((rollTarget - this.roll) * 40 - this.rollV * 7) * dt;
    this.roll += this.rollV * dt;
    this.dive = damp(this.dive, clamp(-this.longAccel * B.bodyPitchFactor, -0.05, 0.05), 6, dt);
    this.doorT = damp(this.doorT, this.doorsOpen ? 1 : 0, 6, dt);
    this.wheelSpin -= (nv * dt) / B.wheelRadius;
    this.syncModel(dt);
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

  private syncModel(_dt: number) {
    const m = this.model;
    m.root.position.set(this.x, this.y, this.z);
    m.root.rotation.y = -this.heading;
    m.pitch.rotation.z = this.slopePitch;
    m.body.rotation.x = this.roll;
    m.body.rotation.z = this.dive;
    for (const w of m.wheels) w.rotation.z = this.wheelSpin;
    for (const fp of m.frontPivots) fp.rotation.y = -this.steer;
    m.steeringWheel.rotation.z = -this.steer * 9;
    m.door.position.x = m.doorX - this.doorT * 0.95;
    m.door.position.z = m.doorZ - this.doorT * 0.07;
  }

  get kmh() {
    return Math.abs(this.speed) * 3.6;
  }
}
