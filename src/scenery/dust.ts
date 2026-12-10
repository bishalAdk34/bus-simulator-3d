import * as THREE from 'three';
import type { Bus } from '../bus/Bus';
import { CONFIG } from '../game/config';
import { softDotTexture } from './textures';

/** Dust kicked up behind the bus on unpaved roads. */
export class DustFx {
  points: THREE.Points;
  private N = 120;
  private pos: Float32Array;
  private vel: Float32Array;
  private age: Float32Array;
  private life: Float32Array;
  private next = 0;
  private acc = 0;
  enabled = false;

  constructor(scene: THREE.Scene) {
    this.pos = new Float32Array(this.N * 3).fill(-1e5);
    this.vel = new Float32Array(this.N * 3);
    this.age = new Float32Array(this.N).fill(99);
    this.life = new Float32Array(this.N).fill(1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    const m = new THREE.PointsMaterial({ map: softDotTexture(), color: '#cdb796', size: 3.2, transparent: true, opacity: 0.32, depthWrite: false, sizeAttenuation: true });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
    scene.add(this.points);
  }

  update(dt: number, bus: Bus) {
    const v = Math.abs(bus.speed);
    if ((this.enabled || bus.offRoad > 0.5) && bus.state === 'driving' && v > 2.5) {
      this.acc += dt * Math.min(60, v * 3.2);
      const fx = Math.cos(bus.heading);
      const fz = Math.sin(bus.heading);
      const back = -CONFIG.bus.length / 2 + 0.8;
      while (this.acc >= 1) {
        this.acc -= 1;
        const k = this.next;
        this.next = (this.next + 1) % this.N;
        const side = Math.random() < 0.5 ? -1 : 1;
        const lat = side * (CONFIG.bus.width / 2 - 0.2);
        this.pos[k * 3] = bus.x + fx * back - fz * lat + (Math.random() - 0.5);
        this.pos[k * 3 + 1] = bus.y + 0.3;
        this.pos[k * 3 + 2] = bus.z + fz * back + fx * lat + (Math.random() - 0.5);
        this.vel[k * 3] = -fx * v * 0.15 + (Math.random() - 0.5) * 1.5;
        this.vel[k * 3 + 1] = 0.6 + Math.random() * 1.2;
        this.vel[k * 3 + 2] = -fz * v * 0.15 + (Math.random() - 0.5) * 1.5;
        this.age[k] = 0;
        this.life[k] = 1.4 + Math.random() * 1.2;
      }
    }
    for (let k = 0; k < this.N; k++) {
      if (this.age[k] > this.life[k]) continue;
      this.age[k] += dt;
      if (this.age[k] > this.life[k]) {
        this.pos[k * 3 + 1] = -1e5;
        continue;
      }
      const damp = Math.exp(-1.5 * dt);
      this.vel[k * 3] *= damp;
      this.vel[k * 3 + 2] *= damp;
      this.vel[k * 3 + 1] *= Math.exp(-0.8 * dt);
      this.pos[k * 3] += this.vel[k * 3] * dt;
      this.pos[k * 3 + 1] += this.vel[k * 3 + 1] * dt;
      this.pos[k * 3 + 2] += this.vel[k * 3 + 2] * dt;
    }
    (this.points.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }
}
