import * as THREE from 'three';
import { Rng } from '../utils/rng';

/** Simple low-poly villagers who walk to and from the bus door. */
const box = new THREE.BoxGeometry(1, 1, 1);
box.translate(0, -0.5, 0); // pivot at top (for swinging limbs)
const head = new THREE.IcosahedronGeometry(0.13, 0);
const mats = new Map<string, THREE.MeshLambertMaterial>();
const m = (c: string) => {
  let x = mats.get(c);
  if (!x) mats.set(c, (x = new THREE.MeshLambertMaterial({ color: c, flatShading: true })));
  return x;
};

const SHIRTS = ['#d64545', '#3a6fd8', '#e0a526', '#2e9e6a', '#8e44ad', '#f2f2f2', '#c2185b', '#00897b'];
const PANTS = ['#2c2c34', '#4a4a55', '#3b3020', '#1e3a5f'];
const SAREES = ['#d81b60', '#e53935', '#ff8f00', '#43a047', '#8e24aa', '#f4511e'];
const SKIN = ['#8d5a3b', '#a56d47', '#7a4b31', '#b07a52'];

export class Person {
  group = new THREE.Group();
  private legL: THREE.Mesh;
  private legR: THREE.Mesh;
  private armL: THREE.Mesh;
  private armR: THREE.Mesh;
  private phase = Math.random() * 6;
  target: THREE.Vector3 | null = null;
  speed = 1.3;
  onArrive: (() => void) | null = null;
  dest = 0; // destination stop index (for waiting passengers)
  userData: Record<string, unknown> = {};
  private delay = 0;
  private afterDelay: (() => void) | null = null;

  constructor(rng: Rng) {
    const woman = rng.chance(0.45);
    const skin = rng.pick(SKIN);
    const top = woman ? rng.pick(SAREES) : rng.pick(SHIRTS);
    const bottom = woman ? top : rng.pick(PANTS);
    const s = rng.range(0.92, 1.05);
    const legH = 0.82 * s;
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.scale.set(sx, sy, sz);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      this.group.add(mesh);
      return mesh;
    };
    this.legL = add(box, m(bottom), 0.14, legH, 0.16, -0.1, legH, 0);
    this.legR = add(box, m(bottom), 0.14, legH, 0.16, 0.1, legH, 0);
    if (woman) add(box, m(top), 0.42, 0.6, 0.3, 0, legH + 0.05, 0); // skirt of sari
    add(box, m(top), 0.4, 0.6 * s, 0.24, 0, legH + 0.6 * s, 0); // torso
    this.armL = add(box, m(woman ? skin : top), 0.1, 0.58 * s, 0.12, -0.26, legH + 0.58 * s, 0);
    this.armR = add(box, m(woman ? skin : top), 0.1, 0.58 * s, 0.12, 0.26, legH + 0.58 * s, 0);
    const hy = legH + 0.6 * s + 0.16;
    const h = new THREE.Mesh(head, m(skin));
    h.position.y = hy;
    this.group.add(h);
    if (woman) {
      const hair = new THREE.Mesh(box, m('#1a1410'));
      hair.scale.set(0.24, 0.3, 0.12);
      hair.position.set(0, hy + 0.12, -0.07);
      this.group.add(hair);
    } else if (rng.chance(0.6)) {
      // dhaka topi
      const topi = new THREE.Mesh(box, m(rng.pick(['#7b1f1f', '#2f4f8f', '#5a3a1a', '#c0392b'])));
      topi.scale.set(0.24, 0.12, 0.22);
      topi.position.set(0, hy + 0.2, 0);
      topi.rotation.z = 0.12;
      this.group.add(topi);
    } else {
      const hair = new THREE.Mesh(box, m('#16110d'));
      hair.scale.set(0.25, 0.08, 0.25);
      hair.position.y = hy + 0.15;
      this.group.add(hair);
    }
    // some carry a bag / doko basket
    if (rng.chance(0.35)) {
      const bag = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.12, 0.45, 6), m(rng.chance(0.5) ? '#a0773f' : '#c0392b'));
      bag.position.set(0, legH + 0.55, -0.24);
      this.group.add(bag);
    }
  }

  /** Run `cb` after `sec` seconds of game time (pauses with the game). */
  after(sec: number, cb: () => void) {
    this.delay = sec;
    this.afterDelay = cb;
  }

  /** Turn to look at a point. */
  face(p: THREE.Vector3) {
    this.group.rotation.y = Math.atan2(p.x - this.group.position.x, p.z - this.group.position.z);
  }

  walkTo(p: THREE.Vector3, onArrive: () => void) {
    this.target = p.clone();
    this.onArrive = onArrive;
  }

  update(dt: number) {
    if (this.afterDelay) {
      this.delay -= dt;
      if (this.delay <= 0) {
        const cb = this.afterDelay;
        this.afterDelay = null;
        cb();
      }
    }
    if (!this.target) {
      // idle sway
      this.phase += dt;
      this.armL.rotation.x = Math.sin(this.phase * 0.8) * 0.05;
      return;
    }
    const pos = this.group.position;
    const dx = this.target.x - pos.x;
    const dz = this.target.z - pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.15) {
      pos.x = this.target.x;
      pos.z = this.target.z;
      pos.y = this.target.y;
      this.target = null;
      this.legL.rotation.x = this.legR.rotation.x = this.armL.rotation.x = this.armR.rotation.x = 0;
      const cb = this.onArrive;
      this.onArrive = null;
      cb?.();
      return;
    }
    const step = Math.min(dist, this.speed * dt);
    pos.x += (dx / dist) * step;
    pos.z += (dz / dist) * step;
    pos.y += (this.target.y - pos.y) * Math.min(1, dt * 4);
    this.group.rotation.y = Math.atan2(dx, dz);
    this.phase += dt * 9;
    const sw = Math.sin(this.phase) * 0.55;
    this.legL.rotation.x = sw;
    this.legR.rotation.x = -sw;
    this.armL.rotation.x = -sw * 0.8;
    this.armR.rotation.x = sw * 0.8;
  }
}
