import * as THREE from 'three';
import { Rng } from '../utils/rng';
import { activeMap } from '../game/maps';
import { noise2 } from '../utils/noise';

/**
 * Distant Himalaya + hazy foothill ridges. A backdrop that follows the camera
 * horizontally so the snow peaks are always on the horizon. Fog is disabled;
 * colours are blended toward the sky haze per vertex (bases hazier than summits)
 * for atmospheric depth. Each massif is a ridged radial mesh, not a plain cone,
 * and every map has a few named "hero" peaks in fixed directions.
 */
export interface HeroPeak {
  name: string;
  ang: number; // degrees: 0 = along the route, negative = valley (left) side
  dist: number;
  height: number;
  radius: number;
  fishtail?: boolean;
}

interface Built {
  geo: THREE.BufferGeometry;
  base: Float32Array;
  haze: Float32Array; // per-vertex haze amount
}

/**
 * Distant snow in shadow is still bright (lit by the whole sky). Add a fill term
 * proportional to the vertex colour so shaded snow stays blue-white and rock stays dark.
 */
function skyFilled(m: THREE.MeshLambertMaterial, amount: number): THREE.MeshLambertMaterial {
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      #ifdef USE_COLOR
        totalEmissiveRadiance += vColor.rgb * vec3(${(amount * 0.92).toFixed(3)}, ${(amount * 0.96).toFixed(3)}, ${amount.toFixed(3)});
      #endif`,
    );
  };
  return m;
}

export class Mountains {
  group = new THREE.Group();
  private built: Built[] = [];
  private mat = skyFilled(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, fog: false }), 0.5);
  private hillMat = skyFilled(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, fog: false }), 0.3);

  constructor(seed: number) {
    const rng = new Rng(seed + 99);
    const M = activeMap();
    const P = M.peaks;
    const parts: { pos: number[]; col: number[]; haze: number[] } = { pos: [], col: [], haze: [] };
    const baseY = -720;
    // regular range
    for (let k = 0; k < P.count; k++) {
      const ang = THREE.MathUtils.degToRad(-200 + (k / (P.count - 1)) * 245 + rng.range(-3, 3));
      const r = rng.range(P.radius - 500, P.radius + 700);
      const h = rng.range(1150, 1850) * P.heightMul;
      this.massif(parts, rng, Math.cos(ang) * r, baseY, Math.sin(ang) * r, h, h * rng.range(1.0, 1.4), P.snow, false);
    }
    // named hero peaks
    for (const hp of P.heroes) {
      const a = THREE.MathUtils.degToRad(hp.ang);
      this.massif(parts, rng, Math.cos(a) * hp.dist, baseY, Math.sin(a) * hp.dist, hp.height, hp.radius, P.snow - 0.08, !!hp.fishtail);
    }
    this.group.add(this.finish(parts, this.mat));

    // foothill ridges: a full ring of humps that hide the mountain bases
    const hills: { pos: number[]; col: number[]; haze: number[] } = { pos: [], col: [], haze: [] };
    const hc = new THREE.Color(M.palette.farB).multiplyScalar(0.85);
    for (let k = 0; k < 46; k++) {
      const ang = (k / 46) * Math.PI * 2 + rng.range(-0.04, 0.04);
      const r = rng.range(2500, 3100);
      const h = rng.range(330, 700);
      this.hump(hills, rng, h * 2.0, h, Math.cos(ang) * r, -420, Math.sin(ang) * r, hc);
    }
    this.group.add(this.finish(hills, this.hillMat));
    this.group.renderOrder = -5;
    this.group.traverse((o) => (o.frustumCulled = false));
  }

  /** Ridged mountain: rings from summit to base, ridgelines, per-face snow/rock. */
  private massif(out: { pos: number[]; col: number[]; haze: number[] }, rng: Rng, x: number, baseY: number, z: number, height: number, radius: number, snow: number, fishtail: boolean) {
    const S = 20;
    const R = 10;
    const ridges = rng.int(3, 5);
    const ph = rng.range(0, 6.28);
    const lean = rng.range(-0.12, 0.12) * radius;
    const seed = rng.range(0, 100);
    const ring: THREE.Vector3[][] = [];
    for (let j = 0; j <= R; j++) {
      const t = j / R;
      const row: THREE.Vector3[] = [];
      for (let i = 0; i < S; i++) {
        const th = (i / S) * Math.PI * 2;
        const ridge = 0.72 + 0.55 * Math.pow(Math.abs(Math.cos(th * ridges * 0.5 + ph)), 3);
        const n = noise2(th * 2.3 + seed, t * 4 + seed) * 0.16;
        const r = radius * Math.pow(t, 0.9) * (ridge + n);
        const y = baseY + height * (1 - Math.pow(t, 1.25)) + noise2(th * 5 + seed, t * 7) * height * 0.035 * t;
        row.push(new THREE.Vector3(x + Math.cos(th) * r + lean * (1 - t), y, z + Math.sin(th) * r));
      }
      ring.push(row);
    }
    const snowC = new THREE.Color('#f7faff');
    const rockC = new THREE.Color('#5c6370');
    const rockD = new THREE.Color('#4a505b');
    const c = new THREE.Color();
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const nrm = new THREE.Vector3();
    const tri = (p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3) => {
      a.subVectors(p1, p0);
      b.subVectors(p2, p0);
      nrm.crossVectors(a, b).normalize();
      if (nrm.y < 0) {
        // keep outward/upward winding
        const tmp = p1;
        p1 = p2;
        p2 = tmp;
        nrm.negate();
      }
      const cy = (p0.y + p1.y + p2.y) / 3;
      const hf = (cy - baseY) / height;
      const wob = noise2(p0.x * 0.004 + seed, p0.z * 0.004) * 0.09;
      const steep = nrm.y < 0.42;
      const isSnow = hf > snow + wob && (!steep || hf > snow + 0.28);
      c.copy(isSnow ? snowC : rockC);
      if (!isSnow) c.lerp(rockD, 0.5 + noise2(p0.x * 0.01, p0.z * 0.01) * 0.5);
      for (const p of [p0, p1, p2]) {
        out.pos.push(p.x, p.y, p.z);
        out.col.push(c.r, c.g, c.b);
        const vh = (p.y - baseY) / height;
        out.haze.push(0.18 + (1 - Math.min(1, vh)) * 0.5);
      }
    };
    for (let j = 0; j < R; j++) {
      for (let i = 0; i < S; i++) {
        const i2 = (i + 1) % S;
        tri(ring[j][i], ring[j + 1][i], ring[j + 1][i2]);
        if (j > 0) tri(ring[j][i], ring[j + 1][i2], ring[j][i2]);
      }
    }
    if (fishtail) {
      // Machhapuchhre's twin summit: a slimmer second horn beside the first
      this.massif(out, rng, x + radius * 0.16, baseY, z + radius * 0.05, height * 0.94, radius * 0.45, snow - 0.05, false);
    }
  }

  private hump(out: { pos: number[]; col: number[]; haze: number[] }, rng: Rng, radius: number, height: number, x: number, y: number, z: number, color: THREE.Color) {
    const g = new THREE.SphereGeometry(1, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2).toNonIndexed();
    const p = g.attributes.position as THREE.BufferAttribute;
    const sx = radius * rng.range(0.8, 1.4);
    for (let i = 0; i < p.count; i++) {
      const j = 1 + Math.sin(p.getX(i) * 7 + p.getZ(i) * 5) * 0.1;
      out.pos.push(p.getX(i) * sx + x, p.getY(i) * height * j + y, p.getZ(i) * radius + z);
      out.col.push(color.r, color.g, color.b);
      out.haze.push(0.6);
    }
    g.dispose();
  }

  private finish(parts: { pos: number[]; col: number[]; haze: number[] }, mat: THREE.Material): THREE.Mesh {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(parts.pos, 3));
    const base = Float32Array.from(parts.col);
    geo.setAttribute('color', new THREE.BufferAttribute(Float32Array.from(parts.col), 3));
    geo.computeVertexNormals();
    this.built.push({ geo, base, haze: Float32Array.from(parts.haze) });
    return new THREE.Mesh(geo, mat);
  }

  /** Re-tint toward the haze colour of the current time of day. */
  setHaze(haze: THREE.ColorRepresentation) {
    const h = new THREE.Color(haze);
    for (const b of this.built) {
      const col = b.geo.attributes.color as THREE.BufferAttribute;
      const arr = col.array as Float32Array;
      for (let v = 0; v < b.haze.length; v++) {
        const k = b.haze[v];
        const i = v * 3;
        arr[i] = b.base[i] + (h.r - b.base[i]) * k;
        arr[i + 1] = b.base[i + 1] + (h.g - b.base[i + 1]) * k;
        arr[i + 2] = b.base[i + 2] + (h.b - b.base[i + 2]) * k;
      }
      col.needsUpdate = true;
    }
  }

  update(camera: THREE.Camera) {
    this.group.position.x = camera.position.x;
    this.group.position.z = camera.position.z;
    this.group.position.y = camera.position.y * 0.85;
  }
}
