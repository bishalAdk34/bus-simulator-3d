import * as THREE from 'three';

/**
 * Rigid-body bus for when it leaves the ground: falling off an edge, rolling over,
 * being knocked around by a hard hit. A box (length L, width W, height H, local
 * x forward, y up, z to the right) with contact points on its corners and along
 * its sides, colliding with the terrain height field through impulses with
 * friction. Tumbles, bounces and slides until it comes to rest.
 */
export type GroundFn = (x: number, z: number) => number;

export interface WreckImpact {
  speed: number; // closing speed of the worst contact this step (m/s)
  point: THREE.Vector3; // world
  normal: THREE.Vector3; // ground normal (world)
}

const G = 9.81;

export class WreckBody {
  pos = new THREE.Vector3(); // centre of mass (world)
  vel = new THREE.Vector3();
  q = new THREE.Quaternion();
  w = new THREE.Vector3(); // angular velocity (world)
  t = 0;
  restT = 0;
  contacts = 0;
  /** centre of mass height above the wheel contact plane */
  readonly com: number;
  private pts: THREE.Vector3[] = [];
  private invI: THREE.Vector3; // body-frame inverse inertia (diag), mass = 1
  private impact: WreckImpact = { speed: 0, point: new THREE.Vector3(), normal: new THREE.Vector3() };

  constructor(
    readonly L: number,
    readonly W: number,
    readonly H: number,
  ) {
    this.com = H * 0.42;
    const ys = [0.12 - this.com, H - this.com];
    for (const x of [-L / 2, -L / 6, L / 6, L / 2]) for (const z of [-W / 2, W / 2]) for (const y of ys) this.pts.push(new THREE.Vector3(x, y, z));
    // solid box inertia (mass 1), a bit heavier low down (chassis, engine)
    const Ix = (W * W + H * H) / 12;
    const Iy = (L * L + W * W) / 12;
    const Iz = (L * L + H * H) / 12;
    this.invI = new THREE.Vector3(1 / Ix, 1 / Iy, 1 / Iz);
  }

  /** Start from the driving state. `root` = wheel-plane origin (world), Euler pieces as the bus model uses them. */
  start(rootX: number, rootY: number, rootZ: number, heading: number, pitch: number, roll: number, vel: THREE.Vector3, angVel: THREE.Vector3) {
    // same composition as the model: yaw(-heading) * pitch(z) * roll(x)
    const e = new THREE.Euler(roll, -heading, pitch, 'YZX');
    this.q.setFromEuler(e);
    const up = new THREE.Vector3(0, this.com, 0).applyQuaternion(this.q);
    this.pos.set(rootX, rootY, rootZ).add(up);
    this.vel.copy(vel);
    this.w.copy(angVel);
    this.t = 0;
    this.restT = 0;
  }

  /** World position of the wheel-plane origin (where the model root goes). */
  rootPosition(out: THREE.Vector3): THREE.Vector3 {
    return out.set(0, -this.com, 0).applyQuaternion(this.q).add(this.pos);
  }

  /** Local axis in world space. */
  axis(x: number, y: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(x, y, z).applyQuaternion(this.q);
  }

  get upDot(): number {
    return this.axis(0, 1, 0, _a).y;
  }

  get atRest(): boolean {
    return this.restT > 0.9;
  }

  /** Give the body a kick (impulse per unit mass) at a world point. */
  kick(impulse: THREE.Vector3, at: THREE.Vector3) {
    this.vel.add(impulse);
    _r.copy(at).sub(this.pos);
    _c.crossVectors(_r, impulse);
    this.applyInvI(_c);
    this.w.add(_c);
  }

  private applyInvI(v: THREE.Vector3) {
    // world -> body, scale, body -> world
    _qi.copy(this.q).invert();
    v.applyQuaternion(_qi);
    v.set(v.x * this.invI.x, v.y * this.invI.y, v.z * this.invI.z);
    v.applyQuaternion(this.q);
    return v;
  }

  private normalAt(ground: GroundFn, x: number, z: number, out: THREE.Vector3) {
    const e = 0.6;
    const hx = ground(x + e, z) - ground(x - e, z);
    const hz = ground(x, z + e) - ground(x, z - e);
    return out.set(-hx, 2 * e, -hz).normalize();
  }

  /** Advance; returns the hardest contact this step (speed 0 = none). */
  step(dt: number, ground: GroundFn): WreckImpact {
    this.t += dt;
    this.impact.speed = 0;
    this.vel.y -= G * dt;
    let touching = 0;
    for (const lp of this.pts) {
      _r.copy(lp).applyQuaternion(this.q);
      _p.copy(_r).add(this.pos);
      const h = ground(_p.x, _p.z);
      if (_p.y >= h) continue;
      touching++;
      this.normalAt(ground, _p.x, _p.z, _n);
      // velocity of the contact point
      _vp.crossVectors(this.w, _r).add(this.vel);
      const vn = _vp.dot(_n);
      const pen = h - _p.y;
      if (vn < 0) {
        // effective mass along the normal
        _c.crossVectors(_r, _n);
        this.applyInvI(_c);
        _t.crossVectors(_c, _r);
        const k = 1 + _n.dot(_t);
        const restitution = -vn > 4 ? 0.22 : 0.05;
        const j = (-(1 + restitution) * vn) / k;
        _imp.copy(_n).multiplyScalar(j);
        this.vel.add(_imp);
        _c.crossVectors(_r, _imp);
        this.applyInvI(_c);
        this.w.add(_c);
        if (-vn > this.impact.speed) {
          this.impact.speed = -vn;
          this.impact.point.copy(_p);
          this.impact.normal.copy(_n);
        }
        // friction (Coulomb, capped by the normal impulse)
        _vp.crossVectors(this.w, _r).add(this.vel);
        _t.copy(_n).multiplyScalar(_vp.dot(_n));
        _vt.copy(_vp).sub(_t);
        const vt = _vt.length();
        if (vt > 1e-4) {
          _vt.divideScalar(vt);
          _c.crossVectors(_r, _vt);
          this.applyInvI(_c);
          _t.crossVectors(_c, _r);
          const kt = 1 + _vt.dot(_t);
          const jt = Math.min(vt / kt, 0.7 * j);
          _imp.copy(_vt).multiplyScalar(-jt);
          this.vel.add(_imp);
          _c.crossVectors(_r, _imp);
          this.applyInvI(_c);
          this.w.add(_c);
        }
      }
      // push out of the ground (split between the touching points)
      this.pos.addScaledVector(_n, pen * 0.35);
    }
    this.contacts = touching;
    if (touching > 0) {
      // crumpling metal and scraping soak up energy: it settles instead of spinning forever
      this.w.multiplyScalar(Math.max(0, 1 - (1.2 + 0.25 * touching) * dt));
      this.vel.x *= Math.max(0, 1 - 0.35 * dt);
      this.vel.z *= Math.max(0, 1 - 0.35 * dt);
    } else this.w.multiplyScalar(Math.max(0, 1 - 0.05 * dt));
    this.pos.addScaledVector(this.vel, dt);
    // q += 0.5 * (0, w) * q * dt
    _dq.set(this.w.x * 0.5 * dt, this.w.y * 0.5 * dt, this.w.z * 0.5 * dt, 0).multiply(this.q);
    this.q.set(this.q.x + _dq.x, this.q.y + _dq.y, this.q.z + _dq.z, this.q.w + _dq.w).normalize();
    if (touching > 0 && this.vel.length() < 0.45 && this.w.length() < 0.35) this.restT += dt;
    else this.restT = 0;
    return this.impact;
  }
}

const _a = new THREE.Vector3();
const _r = new THREE.Vector3();
const _p = new THREE.Vector3();
const _n = new THREE.Vector3();
const _c = new THREE.Vector3();
const _t = new THREE.Vector3();
const _vp = new THREE.Vector3();
const _vt = new THREE.Vector3();
const _imp = new THREE.Vector3();
const _qi = new THREE.Quaternion();
const _dq = new THREE.Quaternion();
