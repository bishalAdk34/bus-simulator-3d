import * as THREE from 'three';
import { Rng } from '../utils/rng';
import { flagTime } from './props';

/**
 * Realistic-looking vegetation on a budget: leaves are alpha-tested "cards"
 * (quads) cut from one procedural texture atlas. Card normals point away from
 * the canopy centre, so a cluster of flat cards shades like a soft, leafy
 * volume. A tiny vertex shader sways them in the wind.
 *
 * Atlas (1024 x 1024, v up):
 *   broad   leafy cluster            u 0.00-0.50  v 0.50-1.00
 *   conifer whole-tree silhouette    u 0.50-0.75  v 0.50-1.00
 *   frond   conifer branch (top view) u 0.75-1.00 v 0.75-1.00
 *   blossom leaves + red flowers      u 0.75-1.00 v 0.50-0.75
 *   grass   tuft                      u 0.00-0.50 v 0.25-0.50
 *   fern    shrub / fern              u 0.50-1.00 v 0.25-0.50
 *   dry     dry grass                 u 0.00-0.50 v 0.00-0.25
 *   reed    tall grass / reeds        u 0.50-1.00 v 0.00-0.25
 */
export type Region = 'broad' | 'conifer' | 'frond' | 'blossom' | 'grass' | 'fern' | 'dry' | 'reed';
const REGIONS: Record<Region, [number, number, number, number]> = {
  broad: [0, 0.5, 0.5, 1],
  conifer: [0.5, 0.5, 0.75, 1],
  frond: [0.75, 0.75, 1, 1],
  blossom: [0.75, 0.5, 1, 0.75],
  grass: [0, 0.25, 0.5, 0.5],
  fern: [0.5, 0.25, 1, 0.5],
  dry: [0, 0, 0.5, 0.25],
  reed: [0.5, 0, 1, 0.25],
};

let atlas: THREE.DataTexture | null = null;

function leafAtlas(): THREE.DataTexture {
  if (atlas) return atlas;
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, S, S);
  const r = new Rng(91);
  // canvas y is down: v = 1 - y / S
  const px = (u: number) => u * S;
  const py = (v: number) => (1 - v) * S;
  const green = (l: number, a = 1, hue = 0) => {
    const h = 95 + hue + r.range(-14, 10);
    return `hsla(${h},${r.range(32, 52)}%,${l}%,${a})`;
  };
  const leaf = (x: number, y: number, len: number, wid: number, ang: number, col: string) => {
    g.save();
    g.translate(x, y);
    g.rotate(ang);
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(0, 0);
    g.quadraticCurveTo(len * 0.5, -wid, len, 0);
    g.quadraticCurveTo(len * 0.5, wid, 0, 0);
    g.fill();
    g.restore();
  };

  // ---- broad leafy cluster: many leaves inside a lumpy disc, darker inside / below ----
  {
    const cx = px(0.25);
    const cy = py(0.75);
    const R = S * 0.235;
    const lumps = Array.from({ length: 7 }, (_, k) => ({ a: (k / 7) * Math.PI * 2 + r.range(-0.3, 0.3), d: r.range(0.35, 0.6), s: r.range(0.42, 0.6) }));
    const inside = (x: number, y: number) => {
      const dx = (x - cx) / R;
      const dy = (y - cy) / R;
      if (dx * dx + dy * dy < 0.42) return true;
      for (const l of lumps) {
        const lx = Math.cos(l.a) * l.d;
        const ly = Math.sin(l.a) * l.d;
        if ((dx - lx) ** 2 + (dy - ly) ** 2 < l.s * l.s) return true;
      }
      return false;
    };
    for (let k = 0; k < 2600; k++) {
      const x = cx + r.range(-R, R);
      const y = cy + r.range(-R, R);
      if (!inside(x, y)) continue;
      const shade = (y - cy) / R; // + = lower
      const l = 34 + 26 * r.next() - shade * 8;
      leaf(x, y, r.range(9, 17), r.range(3, 5.5), r.range(0, Math.PI * 2), green(l));
    }
    // a few sunlit leaves on top
    for (let k = 0; k < 500; k++) {
      const x = cx + r.range(-R, R);
      const y = cy + r.range(-R, R * 0.2);
      if (!inside(x, y)) continue;
      leaf(x, y, r.range(8, 14), r.range(3, 5), r.range(0, Math.PI * 2), green(r.range(58, 72), 0.9, -8));
    }
  }

  // ---- conifer silhouette: trunk + drooping tiers of needle sprays ----
  {
    const x0 = px(0.5);
    const w = S * 0.25;
    const top = py(1) + 6;
    const bot = py(0.5) - 4;
    const h = bot - top;
    g.fillStyle = '#4a3324';
    g.fillRect(x0 + w / 2 - 4, top + h * 0.2, 8, h * 0.8);
    const tiers = 13;
    for (let t = 0; t < tiers; t++) {
      const f = t / (tiers - 1); // 0 top .. 1 bottom
      const y = top + h * (0.04 + f * 0.86);
      const half = (w / 2 - 6) * (0.12 + 0.88 * f);
      for (const side of [-1, 1]) {
        for (let k = 0; k < 90; k++) {
          const along = r.next();
          const bx = x0 + w / 2 + side * along * half;
          const by = y + along * along * 16 * (0.4 + f) + r.range(-7, 7); // droop
          g.strokeStyle = green(26 + 24 * r.next() + (1 - f) * 6, 1, 25);
          g.lineWidth = r.range(1.2, 2.4);
          g.beginPath();
          g.moveTo(bx, by);
          g.lineTo(bx + side * r.range(2, 9), by + r.range(3, 12));
          g.stroke();
        }
      }
    }
  }

  // ---- frond: a fir branch seen from above ----
  {
    const x0 = px(0.75);
    const y0 = py(1);
    const W = S * 0.25;
    g.strokeStyle = '#3d2d20';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(x0 + 6, y0 + W / 2);
    g.lineTo(x0 + W - 6, y0 + W / 2);
    g.stroke();
    for (let k = 0; k < 900; k++) {
      const t = r.next();
      const bx = x0 + 6 + t * (W - 12);
      const spread = (W / 2 - 8) * (1 - t * 0.75);
      const by = y0 + W / 2 + r.range(-spread, spread);
      g.strokeStyle = green(26 + 26 * r.next(), 1, 25);
      g.lineWidth = r.range(1.3, 2.2);
      g.beginPath();
      g.moveTo(bx, by);
      g.lineTo(bx + r.range(3, 10), by + r.range(-4, 4));
      g.stroke();
    }
  }

  // ---- blossom: rhododendron leaves with red flower trusses ----
  {
    const cx = px(0.875);
    const cy = py(0.625);
    const R = S * 0.115;
    for (let k = 0; k < 700; k++) {
      const a = r.range(0, Math.PI * 2);
      const d = Math.sqrt(r.next()) * R;
      leaf(cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.9, r.range(8, 14), r.range(3, 5), r.range(0, 6.28), green(30 + 24 * r.next(), 1, 5));
    }
    for (let k = 0; k < 26; k++) {
      const a = r.range(0, Math.PI * 2);
      const d = Math.sqrt(r.next()) * R * 0.85;
      const fx = cx + Math.cos(a) * d;
      const fy = cy + Math.sin(a) * d;
      for (let q = 0; q < 9; q++) {
        g.fillStyle = `hsl(${r.range(350, 362) % 360},${r.range(70, 85)}%,${r.range(38, 52)}%)`;
        g.beginPath();
        g.arc(fx + r.range(-6, 6), fy + r.range(-6, 6), r.range(3, 5.5), 0, Math.PI * 2);
        g.fill();
      }
    }
  }

  // ---- grass tufts (green and dry) and reeds: blades rising from the bottom edge ----
  const tuft = (u0: number, v0: number, u1: number, v1: number, n: number, col: () => string, maxH: number, lean: number) => {
    const x0 = px(u0);
    const x1 = px(u1);
    const yb = py(v0) - 2;
    const H = (py(v0) - py(v1)) * maxH;
    for (let k = 0; k < n; k++) {
      const bx = x0 + (x1 - x0) * (0.1 + 0.8 * r.next());
      const h = H * r.range(0.35, 1);
      const tip = bx + r.range(-lean, lean) * h;
      g.strokeStyle = col();
      g.lineWidth = r.range(1.6, 3.2);
      g.beginPath();
      g.moveTo(bx, yb);
      g.quadraticCurveTo(bx + (tip - bx) * 0.2, yb - h * 0.6, tip, yb - h);
      g.stroke();
    }
  };
  const olive = () => `hsl(${r.range(72, 92)},${r.range(22, 36)}%,${r.range(30, 54)}%)`;
  tuft(0, 0.25, 0.5, 0.5, 520, olive, 0.95, 0.35);
  tuft(0, 0, 0.5, 0.25, 480, () => `hsl(${r.range(38, 52)},${r.range(30, 45)}%,${r.range(42, 66)}%)`, 0.9, 0.4);
  tuft(0.5, 0, 1, 0.25, 260, () => `hsl(${r.range(62, 80)},${r.range(24, 38)}%,${r.range(34, 52)}%)`, 0.98, 0.15);

  // ---- fern / shrub: fronds fanning out from the base ----
  {
    const cx = px(0.75);
    const yb = py(0.25) - 4;
    const H = S * 0.24;
    for (let f = 0; f < 22; f++) {
      const ang = -Math.PI / 2 + r.range(-1.25, 1.25);
      const len = H * r.range(0.55, 1);
      const col = green(30 + 24 * r.next(), 1, 15);
      for (let k = 0; k < 26; k++) {
        const t = k / 26;
        const x = cx + Math.cos(ang) * len * t * 1.3;
        const y = yb + Math.sin(ang) * len * t + t * t * 30;
        const ll = (1 - t) * 16 + 4;
        leaf(x, y, ll, 3, ang + 1.3, col);
        leaf(x, y, ll, 3, ang - 1.3, col);
      }
    }
  }

  // Transparent pixels come back black; when mipmaps average them in, leaf edges go
  // dark at a distance. Give every transparent pixel the mean colour of its region
  // (alpha stays 0), and flip rows for a DataTexture (row 0 = v 0).
  const img = g.getImageData(0, 0, S, S).data;
  const data = new Uint8Array(S * S * 4);
  const cells = 8; // mean colour per 128 px cell
  const cs = S / cells;
  const mean: number[][] = [];
  for (let cy = 0; cy < cells; cy++)
    for (let cx = 0; cx < cells; cx++) {
      let r0 = 0, g0 = 0, b0 = 0, n = 0;
      for (let y = cy * cs; y < (cy + 1) * cs; y += 2)
        for (let x = cx * cs; x < (cx + 1) * cs; x += 2) {
          const i = (y * S + x) * 4;
          if (img[i + 3] > 128) {
            r0 += img[i];
            g0 += img[i + 1];
            b0 += img[i + 2];
            n++;
          }
        }
      mean.push(n ? [r0 / n, g0 / n, b0 / n] : [70, 90, 50]);
    }
  for (let y = 0; y < S; y++) {
    const fy = S - 1 - y;
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      const o = (fy * S + x) * 4;
      const a = img[i + 3];
      if (a > 200) {
        data[o] = img[i];
        data[o + 1] = img[i + 1];
        data[o + 2] = img[i + 2];
      } else {
        const m = mean[Math.floor(y / cs) * cells + Math.floor(x / cs)];
        const k = a / 255;
        data[o] = img[i] * k + m[0] * (1 - k);
        data[o + 1] = img[i + 1] * k + m[1] * (1 - k);
        data[o + 2] = img[i + 2] * k + m[2] * (1 - k);
      }
      data[o + 3] = a;
    }
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  atlas = t;
  return t;
}

let foliageMat: THREE.MeshLambertMaterial | null = null;

/** Shared material for every leaf card and grass tuft: alpha-tested, double sided, swaying. */
export function foliageMaterial(): THREE.MeshLambertMaterial {
  if (foliageMat) return foliageMat;
  const m = new THREE.MeshLambertMaterial({ map: leafAtlas(), vertexColors: true, alphaTest: 0.42, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = flagTime;
    sh.vertexShader =
      'uniform float uTime;\nattribute float sway;\n' +
      sh.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float ph = 0.0;
        #ifdef USE_INSTANCING
          ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.29;
        #endif
        float gust = 0.6 + 0.4 * sin(uTime * 0.31 + ph * 0.2);
        transformed.x += sway * gust * (sin(uTime * 1.7 + ph) * 0.7 + sin(uTime * 3.1 + ph * 1.3) * 0.3);
        transformed.z += sway * gust * cos(uTime * 1.3 + ph * 0.8) * 0.5;`,
      );
    // keep the authored "away from the crown centre" normals on BOTH faces of a card
    // (three.js would flip them for back faces, turning half the leaves black)
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <normal_fragment_begin>',
      `float faceDirection = gl_FrontFacing ? 1.0 : -1.0;
      vec3 normal = normalize( vNormal );
      vec3 nonPerturbedNormal = normal;`,
    );
  };
  foliageMat = m;
  return m;
}

/** Builds one foliage geometry from cards (position, normal, uv, color, sway). */
export class CardBuilder {
  private pos: number[] = [];
  private nrm: number[] = [];
  private uv: number[] = [];
  private col: number[] = [];
  private sw: number[] = [];
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  private p = new THREE.Vector3();
  private n = new THREE.Vector3();

  /**
   * One quad. `right` and `up` are the half-extent axes (world units).
   * Normals point from `nCenter` to each corner (blended with `nUp` toward +Y),
   * colours are `color` darkened by `ao` at the bottom of the card.
   */
  quad(
    center: THREE.Vector3,
    right: THREE.Vector3,
    up: THREE.Vector3,
    region: Region,
    color: THREE.Color,
    nCenter: THREE.Vector3 | null,
    opts: { aoBottom?: number; aoTop?: number; sway?: number; swayBase?: number; nUp?: number; flipU?: boolean } = {},
  ) {
    const [u0, v0, u1, v1] = REGIONS[region];
    const corners: [number, number, number, number][] = [
      [-1, -1, opts.flipU ? u1 : u0, v0],
      [1, -1, opts.flipU ? u0 : u1, v0],
      [1, 1, opts.flipU ? u0 : u1, v1],
      [-1, 1, opts.flipU ? u1 : u0, v1],
    ];
    const flat = this.n.crossVectors(right, up).normalize().clone();
    const verts = corners.map(([sx, sy, u, v]) => {
      const p = this.p.copy(center).addScaledVector(right, sx).addScaledVector(up, sy).clone();
      let n: THREE.Vector3;
      if (nCenter) {
        n = this.a.subVectors(p, nCenter).normalize().clone();
        n.y += opts.nUp ?? 0.35;
        n.normalize();
      } else n = flat.clone().multiplyScalar(0.3).add(new THREE.Vector3(0, 1, 0)).normalize();
      const ao = sy < 0 ? (opts.aoBottom ?? 0.72) : (opts.aoTop ?? 1);
      const sway = Math.max(0, p.y - (opts.swayBase ?? 0.5)) * (opts.sway ?? 0.018);
      return { p, n, u, v, ao, sway };
    });
    for (const k of [0, 1, 2, 0, 2, 3]) {
      const q = verts[k];
      this.pos.push(q.p.x, q.p.y, q.p.z);
      this.nrm.push(q.n.x, q.n.y, q.n.z);
      this.uv.push(q.u, q.v);
      this.col.push(color.r * q.ao, color.g * q.ao, color.b * q.ao);
      this.sw.push(q.sway);
    }
    void this.b;
  }

  /** A star of `n` vertical-ish cards through a point (leaf clusters, tufts). */
  star(center: THREE.Vector3, w: number, h: number, region: Region, color: THREE.Color, nCenter: THREE.Vector3 | null, rng: Rng, n = 3, tilt = 0.5, opts: Parameters<CardBuilder['quad']>[6] = {}) {
    const base = rng.range(0, Math.PI);
    for (let k = 0; k < n; k++) {
      const a = base + (k / n) * Math.PI;
      const tx = rng.range(-tilt, tilt);
      const right = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)).multiplyScalar(w / 2);
      const up = new THREE.Vector3(Math.sin(a) * tx, 1, -Math.cos(a) * tx).normalize().multiplyScalar(h / 2);
      this.quad(center, right, up, region, color, nCenter, { ...opts, flipU: rng.chance(0.5) });
    }
  }

  get empty(): boolean {
    return this.pos.length === 0;
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('sway', new THREE.Float32BufferAttribute(this.sw, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** Leafy canopy: cluster cards scattered through an ellipsoid. */
export function canopy(cb: CardBuilder, rng: Rng, cx: number, cy: number, cz: number, rx: number, ry: number, clusters: number, card: number, color: THREE.Color, region: Region = 'broad') {
  const ctr = V(cx, cy - ry * 0.25, cz);
  for (let k = 0; k < clusters; k++) {
    // more clusters toward the surface of the crown
    const u = rng.range(0, Math.PI * 2);
    const v = Math.acos(rng.range(-0.75, 1));
    const rr = Math.pow(rng.next(), 0.35);
    const p = V(cx + Math.sin(v) * Math.cos(u) * rx * rr, cy + Math.cos(v) * ry * rr, cz + Math.sin(v) * Math.sin(u) * rx * rr);
    const s = card * rng.range(0.8, 1.2);
    // lower clusters sit in the crown's own shade
    const low = (p.y - (cy - ry)) / (2 * ry);
    const c = color.clone().multiplyScalar(0.72 + 0.38 * low);
    cb.star(p, s, s, region, c, ctr, rng, 2, 0.6, { aoBottom: 0.8, sway: 0.02 });
    // a flat-ish card on top so the crown isn't see-through from above
    if (low > 0.6) {
      const a = rng.range(0, 6.28);
      cb.quad(p, V(Math.cos(a), 0, Math.sin(a)).multiplyScalar(s / 2), V(-Math.sin(a), 0.5, Math.cos(a)).normalize().multiplyScalar(s / 2), region, c, ctr, { sway: 0.02 });
    }
  }
}

/** Conifer: crossed silhouette cards plus drooping frond cards in tiers. */
export function conifer(cb: CardBuilder, rng: Rng, height: number, radius: number, color: THREE.Color, baseY = 0.6, fronds = true) {
  const h = height - baseY;
  const mid = V(0, baseY + h / 2, 0);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI + rng.range(-0.15, 0.15);
    cb.quad(mid, V(Math.cos(a), 0, Math.sin(a)).multiplyScalar(radius), V(0, h / 2, 0), 'conifer', color, V(0, baseY + h * 0.4, 0), { aoBottom: 0.78, nUp: 0.15, sway: 0.012, flipU: k === 1 });
  }
  const tiers = fronds ? Math.max(3, Math.round(h / 1.4)) : 0;
  for (let t = 0; t < tiers; t++) {
    const f = (t + 0.5) / tiers; // 0 bottom
    const y = baseY + h * f * 0.9;
    const r = radius * (1 - f) * 0.95 + 0.3;
    const n = 5;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + t * 0.7 + rng.range(-0.2, 0.2);
      const dir = V(Math.cos(a), -0.35, Math.sin(a)).normalize();
      const side = V(-Math.sin(a), 0, Math.cos(a));
      const c = color.clone().multiplyScalar(0.8 + 0.3 * f);
      cb.quad(dir.clone().multiplyScalar(r * 0.55).add(V(0, y, 0)), dir.clone().multiplyScalar(r * 0.55), side.multiplyScalar(r * 0.45), 'frond', c, V(0, y - 0.5, 0), { aoBottom: 1, nUp: 0.5, sway: 0.014 });
    }
  }
}
