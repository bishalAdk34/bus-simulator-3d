import * as THREE from 'three';
import { CONFIG } from './config';
import type { Bus } from '../bus/Bus';
import type { RoadPath } from '../road/RoadPath';
import { profile } from '../scenery/terrain';
import { damp } from '../utils/noise';

export type CamMode = 'chase' | 'cabin' | 'cinematic';
const ORDER: CamMode[] = ['chase', 'cabin', 'cinematic'];

export class CameraRig {
  mode: CamMode = 'chase';
  private camHeading = 0;
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private cineSpot = new THREE.Vector3();
  private cineS = -1e9;
  private tmp = new THREE.Vector3();
  private tmpQ = new THREE.Quaternion();
  private initialized = false;

  constructor(public camera: THREE.PerspectiveCamera, private path: RoadPath) {}

  cycle(bus: Bus): CamMode {
    this.mode = ORDER[(ORDER.indexOf(this.mode) + 1) % ORDER.length];
    this.cineS = -1e9;
    this.snap(bus);
    return this.mode;
  }

  snap(bus: Bus) {
    this.initialized = false;
    this.update(0, bus);
  }

  update(dt: number, bus: Bus) {
    const m = bus.model;
    const cab = this.mode === 'cabin';
    m.interior.visible = cab;
    m.exterior.visible = !cab;
    for (const w of m.wheels) w.visible = !cab;
    const cam = this.camera;
    const C = CONFIG.camera;
    const targetFov = cab ? C.cabinFov : C.fov;
    if (Math.abs(cam.fov - targetFov) > 0.01) {
      cam.fov = dt === 0 ? targetFov : damp(cam.fov, targetFov, 4, dt);
      cam.updateProjectionMatrix();
    }
    const busPos = m.root.position;

    if (this.mode === 'chase' || bus.state !== 'driving') {
      if (!this.initialized) this.camHeading = bus.heading;
      // lag the heading so the bus swings visibly through bends
      let dh = bus.heading - this.camHeading;
      while (dh > Math.PI) dh -= Math.PI * 2;
      while (dh < -Math.PI) dh += Math.PI * 2;
      this.camHeading += dh * (dt === 0 ? 1 : 1 - Math.exp(-C.chaseStiffness * 0.85 * dt));
      const fx = Math.cos(this.camHeading);
      const fz = Math.sin(this.camHeading);
      const dist = C.chaseDistance + Math.abs(bus.speed) * 0.15;
      const want = this.tmp.set(busPos.x - fx * dist, busPos.y + C.chaseHeight, busPos.z - fz * dist);
      if (bus.state === 'driving') this.keepOutOfHill(want, bus);
      if (!this.initialized) this.pos.copy(want);
      else this.pos.lerp(want, 1 - Math.exp(-C.chaseStiffness * dt));
      // line of sight: never let the hillside sit between camera and bus
      if (bus.state === 'driving') this.clearLineOfSight(this.pos, busPos, bus);
      const lookT = this.tmp.set(busPos.x + fx * C.chaseLookAhead, busPos.y + 2.0, busPos.z + fz * C.chaseLookAhead);
      if (!this.initialized) this.look.copy(lookT);
      else this.look.lerp(lookT, 1 - Math.exp(-8 * dt));
      cam.position.copy(this.pos);
      cam.lookAt(this.look);
    } else if (cab) {
      m.root.updateMatrixWorld(true);
      m.driverEye.getWorldPosition(cam.position);
      m.body.getWorldQuaternion(this.tmpQ);
      // look slightly into the turn
      const yawOff = -bus.steer * 0.6;
      const fwd = this.tmp.set(Math.cos(yawOff), -0.17, Math.sin(-yawOff)).applyQuaternion(this.tmpQ);
      this.look.copy(cam.position).add(fwd);
      cam.lookAt(this.look);
    } else {
      // cinematic: fixed roadside drone shots ahead of the bus
      const hw = this.path.widthAt(bus.s) * 0.5;
      const dist = this.cineSpot.distanceTo(busPos);
      if (bus.s > this.cineS + 25 || dist > 140) {
        const ahead = 70 + Math.random() * 40;
        this.cineS = bus.s + ahead;
        const side = Math.random() < 0.6 ? -1 : 1;
        const d = side < 0 ? -(hw + 8 + Math.random() * 10) : hw + 2.2;
        const p = this.path.pointAt(this.cineS, d, { x: 0, y: 0, z: 0 });
        const i = this.path.idx(this.cineS);
        const ground = side > 0 ? profile(this.path, i, d) : p.y;
        this.cineSpot.set(p.x, Math.max(ground, p.y) + (side < 0 ? 4 + Math.random() * 8 : 2.5), p.z);
      }
      cam.position.copy(this.cineSpot);
      const lookT = this.tmp.set(busPos.x, busPos.y + 1.8, busPos.z);
      if (!this.initialized) this.look.copy(lookT);
      else this.look.lerp(lookT, 1 - Math.exp(-10 * dt));
      cam.lookAt(this.look);
      const f = THREE.MathUtils.clamp(70 - dist * 0.35, 28, 62);
      cam.fov = damp(cam.fov, f, 3, dt || 1);
      cam.updateProjectionMatrix();
    }
    this.initialized = true;
  }

  /**
   * Sample the segment bus→camera against the terrain profile. If the hill
   * blocks it, slide the camera in toward the bus and lift it.
   */
  private clearLineOfSight(cam: THREE.Vector3, busPos: THREE.Vector3, bus: Bus) {
    const eyeY = busPos.y + 2.6;
    let hint = bus.idx;
    for (let k = 1; k <= 10; k++) {
      const t = k / 10;
      const x = busPos.x + (cam.x - busPos.x) * t;
      const z = busPos.z + (cam.z - busPos.z) * t;
      const y = eyeY + (cam.y - eyeY) * t;
      const pr = this.path.project(x, z, hint, 30);
      hint = pr.i;
      const ground = profile(this.path, pr.i, pr.d);
      if (ground > y - 0.6) {
        // blocked at t: pull in to just before the blockage and rise above it
        const tt = Math.max(0.35, t - 0.12);
        cam.x = busPos.x + (cam.x - busPos.x) * tt;
        cam.z = busPos.z + (cam.z - busPos.z) * tt;
        cam.y = Math.max(cam.y, ground + 2.2, eyeY + 1.5);
        return;
      }
    }
  }

  /** Push the chase camera out of the hillside and above the terrain. */
  private keepOutOfHill(p: THREE.Vector3, bus: Bus) {
    const pr = this.path.project(p.x, p.z, bus.idx, 60);
    const hw = this.path.widthAt(pr.s) * 0.5;
    const maxD = hw + 1.0;
    if (pr.d > maxD) {
      const i = pr.i;
      const push = maxD - pr.d;
      p.x += -this.path.tz[i] * push;
      p.z += this.path.tx[i] * push;
      pr.d = maxD;
    }
    const g = profile(this.path, pr.i, pr.d) + 2.0;
    if (p.y < g) p.y = g;
  }
}
