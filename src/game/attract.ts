import * as THREE from 'three';
import type { Bus } from '../bus/Bus';
import type { RoadPath } from '../road/RoadPath';
import { CameraRig } from './cameras';
import { CONFIG } from './config';
import { groundH } from '../scenery/ground';

/**
 * Title-screen cinematic ("attract mode"): the player's bus drives itself along the
 * route behind the menu while this director cuts between camera shots, the way
 * driving games show themselves off. The driving is done by Game (autopilot in
 * cruise mode); this class only owns the camera and the fade-to-black.
 */
type Shot = 'chase' | 'drone' | 'roadside' | 'front' | 'wheel' | 'cabin' | 'aerial';

const SHOT_LEN: Record<Shot, [number, number]> = {
  chase: [6, 8],
  drone: [7, 9],
  roadside: [6, 8],
  front: [5, 7],
  wheel: [4, 5],
  cabin: [6, 8],
  aerial: [1e9, 1e9],
};

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();

export class AttractDirector {
  private rig: CameraRig;
  private shot: Shot = 'chase';
  private shotT = 0;
  private shotLen = 7;
  private last: Shot[] = [];
  private pos = new THREE.Vector3();
  private look = new THREE.Vector3();
  private fresh = true;
  /** which side of the bus the wheel shot sits on (+1 / −1, bus-local z) */
  private wheelSide = 1;
  private fadeEl: HTMLDivElement;
  /** Only the slow aerial orbit, no cuts (recording the title-screen video). */
  aerialOnly = false;
  /** world heading the aerial orbit starts from */
  private aerialA0 = 0;

  constructor(
    private camera: THREE.PerspectiveCamera,
    private path: RoadPath,
    parent: HTMLElement,
  ) {
    this.rig = new CameraRig(camera, path);
    const f = document.createElement('div');
    f.id = 'attract-fade';
    parent.appendChild(f);
    this.fadeEl = f;
  }

  /** Start over (new attract run): open on a chase shot. */
  reset(bus: Bus) {
    this.last = [];
    if (this.aerialOnly) {
      const i = this.path.idx(bus.s + 20);
      this.aerialA0 = Math.atan2(this.path.tz[i], this.path.tx[i]);
    }
    this.cut(this.aerialOnly ? 'aerial' : 'chase', bus);
  }

  /** Black fade over the scene (0 = clear, 1 = black). */
  setFade(on: boolean) {
    this.fadeEl.classList.toggle('on', on);
  }

  update(dt: number, bus: Bus) {
    this.shotT += dt;
    if (this.shotT > this.shotLen) this.cut(this.pickNext(bus), bus);
    const m = bus.model;
    const cam = this.camera;
    if (this.shot === 'chase' || this.shot === 'roadside' || this.shot === 'cabin') {
      this.rig.update(dt, bus);
      return;
    }
    m.exterior.visible = m.interior.visible = m.saloon.driver.visible = true;
    for (const w of m.wheels) w.visible = true;
    const bp = m.root.position;
    const fx = Math.cos(bus.heading);
    const fz = Math.sin(bus.heading);
    let fov = CONFIG.camera.fov;
    if (this.shot === 'aerial') {
      // high over the valley, behind and to the open side, swinging slowly round the bus
      // drone up over the hillside behind the bus, looking across it and out over the valley
      // to the far ridges; the heading follows the road only slowly, so hairpins swing through
      const t = this.shotT;
      const i = this.path.idx(bus.s + 20);
      const roadH = Math.atan2(this.path.tz[i], this.path.tx[i]);
      let dh = roadH - this.aerialA0;
      while (dh > Math.PI) dh -= Math.PI * 2;
      while (dh < -Math.PI) dh += Math.PI * 2;
      this.aerialA0 += dh * (1 - Math.exp(-0.35 * dt));
      const h = this.aerialA0 - t * 0.025;
      const tx = Math.cos(h);
      const tz = Math.sin(h);
      // hill side = +d, along (−tz, tx) of the road direction
      _a.set(bp.x - tx * 24 - tz * 20, bp.y + 22, bp.z - tz * 24 + tx * 20);
      const g = groundH(this.path, _a.x, _a.z, bus.idx);
      if (_a.y < g + 9) _a.y = g + 9;
      _b.set(bp.x + tx * 14 + tz * 22, bp.y - 2, bp.z + tz * 14 - tx * 22);
      if (this.fresh) {
        this.pos.copy(_a);
        this.look.copy(_b);
        this.fresh = false;
      } else {
        this.pos.lerp(_a, 1 - Math.exp(-2.5 * dt));
        this.look.lerp(_b, 1 - Math.exp(-2.5 * dt));
      }
      cam.position.copy(this.pos);
      cam.lookAt(this.look);
      fov = 55;
    } else if (this.shot === 'drone') {
      // high and behind, looking down the road ahead: the ghumtis stack up below
      const t = this.shotT / this.shotLen;
      const back = 30 - 12 * t;
      _a.set(bp.x - fx * back, bp.y + 24 + 4 * t, bp.z - fz * back);
      this.clear(_a, bus, 6);
      _b.set(bp.x + fx * 10, bp.y + 1.5, bp.z + fz * 10);
      fov = 52;
      this.follow(_a, _b, dt, 2.5);
    } else if (this.shot === 'front') {
      // front three-quarter, tracking ahead of the bus and looking back at it
      const s = this.wheelSide;
      m.root.updateMatrixWorld(true);
      m.root.localToWorld(_a.set(CONFIG.bus.length * 0.5 + 9, 2.4, s * 4.5));
      this.clear(_a, bus, 1.4);
      _b.set(bp.x, bp.y + 1.9, bp.z);
      fov = 50;
      this.follow(_a, _b, dt, 5);
    } else {
      // wheel: low along the bus flank, looking forward past the front wheel
      const s = this.wheelSide;
      m.root.updateMatrixWorld(true);
      m.root.localToWorld(_a.set(-CONFIG.bus.length * 0.25, 0.75, s * (CONFIG.bus.width * 0.5 + 0.9)));
      m.root.localToWorld(_b.set(CONFIG.bus.length * 0.5 + 6, 0.9, s * (CONFIG.bus.width * 0.5 - 0.2)));
      fov = 62;
      this.follow(_a, _b, dt, 30);
    }
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }

  private follow(p: THREE.Vector3, l: THREE.Vector3, dt: number, k: number) {
    if (this.fresh) {
      this.pos.copy(p);
      this.look.copy(l);
      this.fresh = false;
    } else {
      const a = 1 - Math.exp(-k * dt);
      this.pos.lerp(p, a);
      this.look.lerp(l, Math.min(1, a * 1.6));
    }
    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
  }

  /** Keep a camera spot above the ground (and the line to the bus clear of the hill). */
  private clear(p: THREE.Vector3, bus: Bus, above: number) {
    const g = groundH(this.path, p.x, p.z, bus.idx);
    if (p.y < g + above) p.y = g + above;
    const bp = bus.model.root.position;
    for (let k = 1; k < 8; k++) {
      const t = k / 8;
      _c.lerpVectors(bp, p, t);
      const h = groundH(this.path, _c.x, _c.z, bus.idx);
      const lineY = bp.y + 2.4 + (p.y - bp.y - 2.4) * t;
      if (h > lineY - 0.8) p.y += (h - lineY + 1.5) / t; // lift until the bus is in view
    }
  }

  /** Is there a sharp bend (ghumti) within ~90 m ahead? */
  private bendAhead(bus: Bus): boolean {
    for (let a = 10; a < 90; a += 6) if (Math.abs(this.path.curvAt(bus.s + a)) > 1 / 45) return true;
    return false;
  }

  private pickNext(bus: Bus): Shot {
    const ghumti = this.bendAhead(bus);
    const w: [Shot, number][] = [
      ['chase', 1.2],
      ['drone', ghumti ? 3 : 1],
      ['roadside', ghumti ? 2.2 : 1],
      ['front', 1],
      ['wheel', 0.7],
      ['cabin', 0.8],
    ];
    const pool = w.filter(([s]) => !this.last.includes(s));
    let x = Math.random() * pool.reduce((a, [, n]) => a + n, 0);
    for (const [s, n] of pool) if ((x -= n) <= 0) return s;
    return pool[0][0];
  }

  private cut(shot: Shot, bus: Bus) {
    this.shot = shot;
    this.shotT = 0;
    const [a, b] = SHOT_LEN[shot];
    this.shotLen = a + Math.random() * (b - a);
    this.last = [shot, ...this.last].slice(0, 2);
    this.fresh = true;
    // flank shots go on the open side of the bus (toward the road centre, away from the hill)
    const m = bus.model;
    m.root.updateMatrixWorld(true);
    const side = (s: number) => {
      m.root.localToWorld(_a.set(0, 0, s * 4));
      return Math.abs(this.path.project(_a.x, _a.z, bus.idx, 30).d);
    };
    this.wheelSide = side(1) < side(-1) ? 1 : -1;
    if (shot === 'chase' || shot === 'roadside' || shot === 'cabin') {
      this.rig.mode = shot === 'roadside' ? 'cinematic' : shot;
      this.rig.snap(bus);
    }
  }
}
