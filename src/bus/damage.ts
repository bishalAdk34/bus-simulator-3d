import * as THREE from 'three';
import type { BusModel } from './busModel';
import { softDotTexture } from '../scenery/textures';

/**
 * Visible damage on the bus: panels that dent in where it hit something,
 * glass that cracks, and (CrashFx) smoke from a hurt engine plus bits of
 * bumper / glass / dust flying off on a hard hit.
 */
const MAX_DENT = 0.38;

interface Dentable {
  mesh: THREE.Mesh;
  orig: Float32Array;
}

export class BusDamage {
  private parts: Dentable[] = [];
  private cracks: { mesh: THREE.Mesh; level: number; face: CrackFace }[] = [];
  private inv = new THREE.Matrix4();

  constructor(private model: BusModel) {
    for (const m of model.dentables) {
      // own copy of the geometry so dents never leak into another bus
      m.geometry = m.geometry.clone();
      const pos = m.geometry.attributes.position as THREE.BufferAttribute;
      this.parts.push({ mesh: m, orig: Float32Array.from(pos.array as Float32Array) });
    }
    const D = model.dims;
    const glassY = D.lowerTop + D.upperH / 2;
    const make = (face: CrackFace, w: number, h: number, x: number, z: number, ry: number) => {
      const mat = new THREE.MeshBasicMaterial({ map: crackTexture(face === 'front' ? 1 : 2), transparent: true, opacity: 0, depthWrite: false });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      m.position.set(x, glassY, z);
      m.rotation.y = ry;
      m.visible = false;
      m.renderOrder = 3;
      model.exterior.add(m);
      this.cracks.push({ mesh: m, level: 0, face });
    };
    const sideZ = (D.W - 0.04) / 2 + 0.012;
    make('front', D.W - 0.1, D.upperH - 0.08, D.frontX - 0.018, 0, Math.PI / 2);
    make('right', D.bodyL * 0.45, D.upperH - 0.1, D.frontX - D.bodyL * 0.3, sideZ, 0);
    make('left', D.bodyL * 0.45, D.upperH - 0.1, D.frontX - D.bodyL * 0.3, -sideZ, Math.PI);
    make('rear', D.W - 0.1, D.upperH - 0.08, -D.L / 2 + 0.018, 0, -Math.PI / 2);
  }

  /** Push panels in around a world point. `dir` = direction of the push (into the body). */
  dent(point: THREE.Vector3, dir: THREE.Vector3, amount: number) {
    amount = Math.min(amount, 0.3);
    if (amount < 0.01) return;
    const radius = 0.7 + amount * 3.2;
    this.model.root.updateMatrixWorld(true);
    for (const p of this.parts) {
      const m = p.mesh;
      this.inv.copy(m.matrixWorld).invert();
      _lp.copy(point).applyMatrix4(this.inv);
      _ld.copy(dir).transformDirection(this.inv);
      const pos = m.geometry.attributes.position as THREE.BufferAttribute;
      const a = pos.array as Float32Array;
      let changed = false;
      for (let k = 0; k < a.length; k += 3) {
        const dx = a[k] - _lp.x;
        const dy = a[k + 1] - _lp.y;
        const dz = a[k + 2] - _lp.z;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        if (d >= radius) continue;
        const f = (1 - d / radius) ** 2 * amount;
        // a little crumple noise so it doesn't look like a smooth spoon dent
        const n = 0.75 + 0.5 * Math.abs(Math.sin(k * 12.9898 + d * 7.1));
        let nx = a[k] + _ld.x * f * n;
        let ny = a[k + 1] + _ld.y * f * n;
        let nz = a[k + 2] + _ld.z * f * n;
        // never crumple further than MAX_DENT from the factory shape
        const ox = nx - p.orig[k];
        const oy = ny - p.orig[k + 1];
        const oz = nz - p.orig[k + 2];
        const ol = Math.sqrt(ox * ox + oy * oy + oz * oz);
        if (ol > MAX_DENT) {
          const s = MAX_DENT / ol;
          nx = p.orig[k] + ox * s;
          ny = p.orig[k + 1] + oy * s;
          nz = p.orig[k + 2] + oz * s;
        }
        a[k] = nx;
        a[k + 1] = ny;
        a[k + 2] = nz;
        changed = true;
      }
      if (changed) {
        pos.needsUpdate = true;
        m.geometry.computeVertexNormals();
      }
    }
    // the glass on that side cracks on a real hit
    if (amount > 0.06) {
      _ld.copy(dir).applyQuaternion(_q.copy(this.model.root.quaternion).invert());
      const face: CrackFace = Math.abs(_ld.x) > Math.abs(_ld.z) ? (_ld.x < 0 ? 'front' : 'rear') : _ld.z < 0 ? 'right' : 'left';
      this.crack(face, amount * 2.5);
    }
  }

  crack(face: CrackFace, amount: number) {
    for (const c of this.cracks) {
      if (c.face !== face) continue;
      c.level = Math.min(1, c.level + amount);
      c.mesh.visible = c.level > 0.05;
      (c.mesh.material as THREE.MeshBasicMaterial).opacity = 0.35 + 0.65 * c.level;
    }
  }

  /** Factory-fresh panels and glass (repairs / new run). */
  reset() {
    for (const p of this.parts) {
      const pos = p.mesh.geometry.attributes.position as THREE.BufferAttribute;
      (pos.array as Float32Array).set(p.orig);
      pos.needsUpdate = true;
      p.mesh.geometry.computeVertexNormals();
    }
    for (const c of this.cracks) {
      c.level = 0;
      c.mesh.visible = false;
    }
  }
}

export type CrackFace = 'front' | 'rear' | 'left' | 'right';

const _lp = new THREE.Vector3();
const _ld = new THREE.Vector3();
const _q = new THREE.Quaternion();

const crackCache = new Map<number, THREE.Texture>();
/** Shattered-glass texture: a bullseye of radial cracks and rings (transparent). */
function crackTexture(seed: number): THREE.Texture {
  const hit = crackCache.get(seed);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  let r = seed * 9301 + 49297;
  const rnd = () => ((r = (r * 9301 + 49297) % 233280) / 233280);
  for (let hole = 0; hole < 2; hole++) {
    const cx = 60 + rnd() * 136;
    const cy = 60 + rnd() * 136;
    g.strokeStyle = 'rgba(235,240,245,0.9)';
    g.lineWidth = 1.4;
    const arms = 11 + Math.floor(rnd() * 6);
    const ends: [number, number][] = [];
    for (let k = 0; k < arms; k++) {
      let a = (k / arms) * Math.PI * 2 + rnd() * 0.4;
      let x = cx;
      let y = cy;
      g.beginPath();
      g.moveTo(x, y);
      const len = 60 + rnd() * 120;
      for (let s = 0; s < len; s += 12) {
        a += (rnd() - 0.5) * 0.35;
        x += Math.cos(a) * 12;
        y += Math.sin(a) * 12;
        g.lineTo(x, y);
      }
      g.stroke();
      ends.push([x, y]);
    }
    // concentric rings between the arms
    g.lineWidth = 0.9;
    for (const rr of [10, 22, 38]) {
      g.beginPath();
      for (let k = 0; k <= arms; k++) {
        const a = (k / arms) * Math.PI * 2;
        const rj = rr * (0.8 + rnd() * 0.4);
        const x = cx + Math.cos(a) * rj;
        const y = cy + Math.sin(a) * rj;
        if (k === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
    }
    // crushed centre
    const grd = g.createRadialGradient(cx, cy, 0, cx, cy, 14);
    grd.addColorStop(0, 'rgba(255,255,255,0.75)');
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(cx - 14, cy - 14, 28, 28);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  crackCache.set(seed, t);
  return t;
}

// ---------------------------------------------------------------------------

interface Debris {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  age: number;
  rest: boolean;
}

/**
 * Scene-level crash effects: engine smoke (grey, black when badly hurt), dust
 * clouds on big hits and debris (glass, bumper bits) that bounce and settle.
 */
export class CrashFx {
  /** continuous smoke from a hurt engine: off, it hid the road ahead (health bar shows damage) */
  static ENGINE_SMOKE = false;
  private N = 160;
  private points: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private vel: Float32Array;
  private age: Float32Array;
  private life: Float32Array;
  private next = 0;
  private acc = 0;
  private debris: Debris[] = [];
  private debrisGeo = [new THREE.BoxGeometry(0.35, 0.05, 0.22), new THREE.BoxGeometry(0.6, 0.12, 0.12), new THREE.TetrahedronGeometry(0.12)];
  private debrisMat = [
    new THREE.MeshPhongMaterial({ color: '#cfe3ea', transparent: true, opacity: 0.7, shininess: 120 }),
    new THREE.MeshLambertMaterial({ color: '#2b2b2b' }),
    new THREE.MeshLambertMaterial({ color: '#8b1e18' }),
  ];

  constructor(private scene: THREE.Scene) {
    this.pos = new Float32Array(this.N * 3).fill(-1e5);
    this.col = new Float32Array(this.N * 3).fill(0.5);
    this.vel = new Float32Array(this.N * 3);
    this.age = new Float32Array(this.N).fill(99);
    this.life = new Float32Array(this.N).fill(1);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    const m = new THREE.PointsMaterial({ map: softDotTexture(), size: 2.6, transparent: true, opacity: 0.55, depthWrite: false, vertexColors: true, sizeAttenuation: true });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
  }

  private puff(x: number, y: number, z: number, vx: number, vy: number, vz: number, grey: number, life: number) {
    const k = this.next;
    this.next = (this.next + 1) % this.N;
    this.pos.set([x, y, z], k * 3);
    this.vel.set([vx, vy, vz], k * 3);
    this.col.set([grey, grey * 0.98, grey * 0.95], k * 3);
    this.age[k] = 0;
    this.life[k] = life;
  }

  /** A hard hit: dust cloud, flying glass and bits of bumper. */
  burst(point: THREE.Vector3, normal: THREE.Vector3, strength: number) {
    const n = Math.min(40, Math.round(8 + strength * 4));
    for (let k = 0; k < n; k++) {
      this.puff(point.x + (Math.random() - 0.5), point.y + Math.random() * 0.6, point.z + (Math.random() - 0.5), normal.x * 2 + (Math.random() - 0.5) * 3, 0.8 + Math.random() * 1.8, normal.z * 2 + (Math.random() - 0.5) * 3, 0.62 + Math.random() * 0.15, 1.5 + Math.random() * 1.5);
    }
    const pieces = Math.min(14, Math.round(strength * 1.2));
    for (let k = 0; k < pieces; k++) {
      const t = k % 3;
      const mesh = new THREE.Mesh(this.debrisGeo[t], this.debrisMat[t === 2 ? 2 : t]);
      mesh.position.copy(point).add(new THREE.Vector3((Math.random() - 0.5) * 0.8, 0.5 + Math.random() * 0.8, (Math.random() - 0.5) * 0.8));
      this.scene.add(mesh); // too small to bother the shadow pass
      const sp = 2 + strength * 0.4;
      this.debris.push({
        mesh,
        vel: new THREE.Vector3(normal.x * sp + (Math.random() - 0.5) * sp, 2 + Math.random() * 3, normal.z * sp + (Math.random() - 0.5) * sp),
        spin: new THREE.Vector3(Math.random() * 12 - 6, Math.random() * 12 - 6, Math.random() * 12 - 6),
        age: 0,
        rest: false,
      });
    }
    // keep the scene tidy on long runs
    while (this.debris.length > 60) {
      const d = this.debris.shift()!;
      this.scene.remove(d.mesh);
    }
  }

  clear() {
    for (const d of this.debris) this.scene.remove(d.mesh);
    this.debris.length = 0;
    this.age.fill(99);
    this.pos.fill(-1e5);
  }

  /**
   * Smoke from the engine bay: `hurt` 0..1 (0 = healthy). `engine` = world point
   * of the engine (front of the bus), `ground` = terrain height for debris.
   */
  update(dt: number, hurt: number, engine: THREE.Vector3, ground: (x: number, z: number) => number) {
    if (CrashFx.ENGINE_SMOKE && hurt > 0.35) {
      this.acc += dt * (4 + hurt * 22);
      while (this.acc >= 1) {
        this.acc -= 1;
        const g = hurt > 0.8 ? 0.12 + Math.random() * 0.08 : 0.45 + Math.random() * 0.2 - hurt * 0.2;
        this.puff(engine.x + (Math.random() - 0.5) * 0.6, engine.y, engine.z + (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.4, 1.2 + Math.random() * 1.4, (Math.random() - 0.5) * 0.4, g, 2 + Math.random() * 2);
      }
    }
    for (let k = 0; k < this.N; k++) {
      if (this.age[k] > this.life[k]) continue;
      this.age[k] += dt;
      if (this.age[k] > this.life[k]) {
        this.pos[k * 3 + 1] = -1e5;
        continue;
      }
      const dmp = Math.exp(-1.2 * dt);
      this.vel[k * 3] = this.vel[k * 3] * dmp + 0.25 * dt; // drift with a light breeze
      this.vel[k * 3 + 1] *= Math.exp(-0.5 * dt);
      this.vel[k * 3 + 2] *= dmp;
      this.pos[k * 3] += this.vel[k * 3] * dt;
      this.pos[k * 3 + 1] += this.vel[k * 3 + 1] * dt;
      this.pos[k * 3 + 2] += this.vel[k * 3 + 2] * dt;
    }
    (this.points.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.points.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    for (const d of this.debris) {
      if (d.rest) continue;
      d.age += dt;
      d.vel.y -= 9.81 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);
      d.mesh.rotation.x += d.spin.x * dt;
      d.mesh.rotation.y += d.spin.y * dt;
      d.mesh.rotation.z += d.spin.z * dt;
      const h = ground(d.mesh.position.x, d.mesh.position.z) + 0.04;
      if (d.mesh.position.y < h) {
        d.mesh.position.y = h;
        d.vel.y = Math.abs(d.vel.y) * 0.3;
        d.vel.x *= 0.5;
        d.vel.z *= 0.5;
        d.spin.multiplyScalar(0.5);
        if (d.vel.lengthSq() < 0.2) {
          d.rest = true;
          d.mesh.rotation.x = d.mesh.rotation.z = 0;
        }
      }
    }
  }
}
