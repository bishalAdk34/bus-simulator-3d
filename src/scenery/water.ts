import * as THREE from 'three';
import type { RoadPath } from '../road/RoadPath';
import type { Chunk } from './World';
import { farHeightAt, nearHeight, CROSS_DEPTH } from './terrain';
import { GeoBuilder, vertexColorMaterial } from '../utils/geo';
import { waterTexture } from './textures';
import { softDotTexture, waterfallTexture } from './textures';
import { Rng } from '../utils/rng';
import { activeMap } from '../game/maps';

/**
 * Waterfalls cascading down the hillside at gully heads, white mist at the
 * base, and the stream continuing under the road and down into the valley.
 */
let fallMat: THREE.MeshBasicMaterial | null = null;
let streamMat: THREE.MeshBasicMaterial | null = null;
let mistMat: THREE.PointsMaterial | null = null;
let fallTex: THREE.Texture | null = null;
let streamTex: THREE.Texture | null = null;

function materials() {
  if (!fallMat) {
    fallTex = waterfallTexture();
    fallMat = new THREE.MeshBasicMaterial({ map: fallTex, transparent: true, depthWrite: false, side: THREE.DoubleSide, color: '#f4fbff' });
    streamTex = waterfallTexture().clone();
    streamTex.needsUpdate = true;
    streamMat = new THREE.MeshBasicMaterial({ map: streamTex, transparent: true, depthWrite: false, side: THREE.DoubleSide, color: '#d8ecf0', opacity: 0.9 });
    mistMat = new THREE.PointsMaterial({ map: softDotTexture(), size: 2.6, transparent: true, opacity: 0.38, depthWrite: false, color: '#ffffff', sizeAttenuation: true });
  }
  return { fallMat: fallMat!, streamMat: streamMat!, mistMat: mistMat! };
}

interface Mist {
  points: THREE.Points;
  base: Float32Array; // per particle base xyz
  age: Float32Array;
  life: Float32Array;
  vel: Float32Array;
}

export class WaterFx {
  mists: Mist[] = [];

  update(dt: number) {
    // uv.v grows uphill, so a growing offset moves the streaks DOWN the cliff
    if (fallTex) fallTex.offset.y += dt * 0.45; // ~4 m/s down the cascade (texture repeats every 9 m)
    if (streamTex) streamTex.offset.y -= dt * 0.28; // ~2.5 m/s stream, ~1 m/s across fords
    // forget mists of chunks the world has destroyed
    if (this.mists.some((m) => !m.points.parent)) this.mists = this.mists.filter((m) => m.points.parent);
    for (const m of this.mists) {
      if (!m.points.parent || !m.points.parent.visible) continue;
      const pos = m.points.geometry.attributes.position as THREE.BufferAttribute;
      const arr = pos.array as Float32Array;
      for (let k = 0; k < m.age.length; k++) {
        m.age[k] += dt;
        if (m.age[k] > m.life[k]) m.age[k] = 0;
        const t = m.age[k] / m.life[k];
        arr[k * 3] = m.base[k * 3] + m.vel[k * 3] * t * 3;
        arr[k * 3 + 1] = m.base[k * 3 + 1] + t * 4.5;
        arr[k * 3 + 2] = m.base[k * 3 + 2] + m.vel[k * 3 + 2] * t * 3;
      }
      pos.needsUpdate = true;
    }
  }

  decorate = (path: RoadPath, chunk: Chunk) => {
    const s0 = path.sOf(chunk.i0);
    const s1 = path.sOf(chunk.i1);
    for (const ws of path.waterfalls) {
      if (ws < s0 || ws >= s1) continue;
      this.buildFall(path, chunk, ws);
    }
    path.crossings.forEach((cs, k) => {
      if (cs < s0 || cs >= s1) return;
      this.buildCrossing(path, chunk, cs, path.crossingHill[k] ?? false);
    });
  };

  private ribbon(path: RoadPath, i: number, eList: number[], sign: number, halfW: (e: number) => number, lift: number): THREE.BufferGeometry {
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const out = { x: 0, z: 0 };
    const hw = path.width[i] * 0.5;
    eList.forEach((e, r) => {
      const w = halfW(e);
      for (const k of [-1, 1]) {
        const ii = path.idx(path.sOf(i) + k * w);
        const d = sign * (hw + e);
        const y = nearHeight(path, ii, d, out) + lift;
        pos.push(out.x, y, out.z);
        uv.push(k < 0 ? 0 : 1, e / 9);
      }
      if (r > 0) {
        const a = (r - 1) * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeBoundingSphere();
    return g;
  }

  /** Shallow stream running ACROSS the road surface (no culvert), as on the Mustang road. */
  private ford(path: RoadPath, ws: number, mat: THREE.Material): THREE.Mesh {
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    const cols = 7;
    const rows = [-3, -1.5, 0, 1.5, 3];
    const out = { x: 0, y: 0, z: 0 };
    rows.forEach((ds, r) => {
      const s = ws + ds;
      const hw = path.widthAt(s) * 0.5 + 1.6;
      for (let c = 0; c < cols; c++) {
        const d = hw - (2 * hw * c) / (cols - 1);
        path.pointAt(s, d, out);
        pos.push(out.x, out.y + 0.07, out.z);
        uv.push(r / (rows.length - 1), -d / 4);
      }
      if (r > 0) {
        for (let c = 0; c < cols - 1; c++) {
          const a = (r - 1) * cols + c;
          idx.push(a, a + 1, a + cols, a + 1, a + cols + 1, a + cols);
        }
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat);
    m.renderOrder = 2;
    return m;
  }

  /**
   * A river crossing the road on a concrete bridge: a wide sandy Terai river, or
   * (hill) a rocky hill river under a Muglin-style bridge with yellow/black kerbs
   * and steel pipe railings.
   */
  private buildCrossing(path: RoadPath, chunk: Chunk, cs: number, hill = false) {
    const out = { x: 0, z: 0 };
    const hAt = (s: number, d: number) => {
      const i = path.idx(s);
      const hw = path.width[i] * 0.5;
      if (Math.abs(d) < hw + 60) {
        const y = nearHeight(path, i, d, out);
        return y;
      }
      const p = path.pointAt(s, d, { x: 0, y: 0, z: 0 });
      out.x = p.x;
      out.z = p.z;
      return farHeightAt(path, p.x, p.z, i);
    };
    const strip = (half: number, lift: number, wig: number, mat: THREE.Material) => {
      const pos: number[] = [];
      const uv: number[] = [];
      const idx: number[] = [];
      const ds: number[] = [];
      // a hill river comes out of a culvert under the road and runs down to the main river on the valley side
      const [dA, dB] = hill ? [-200, path.width[path.idx(cs)] * 0.5 - 1] : [-420, 420];
      for (let d = dA; d <= dB; d += 10) ds.push(d);
      if (ds[ds.length - 1] < dB) ds.push(dB);
      ds.forEach((d, r) => {
        const off = Math.sin(d / 60) * wig;
        for (const k of [-1, 1]) {
          const y = hAt(cs + off + k * half, d) + lift;
          pos.push(out.x, y, out.z);
          uv.push(k < 0 ? 0 : 1, d / 20);
        }
        if (r > 0) {
          const a = (r - 1) * 2;
          idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat);
      m.receiveShadow = true;
      return m;
    };
    const wt = waterTexture();
    if (hill) {
      chunk.near.add(strip(17, 0.06, 3, new THREE.MeshLambertMaterial({ color: '#a9a596', side: THREE.DoubleSide })));
      chunk.near.add(strip(6, 0.14, 5, wetMat(new THREE.MeshLambertMaterial({ map: wt, color: '#9fbcb4', side: THREE.DoubleSide }))));
      this.buildHillBridge(path, chunk, cs, hAt, out);
      return;
    }
    chunk.near.add(strip(22, 0.06, 4, new THREE.MeshLambertMaterial({ color: '#d9cba6', side: THREE.DoubleSide })));
    chunk.near.add(strip(6.5, 0.14, 8, wetMat(new THREE.MeshLambertMaterial({ map: wt, color: '#b8d4d0', side: THREE.DoubleSide }))));
    // the bridge: deck sides, parapets and pillars
    const g = new GeoBuilder();
    const p0 = { x: 0, y: 0, z: 0 };
    for (let s = cs - 30; s <= cs + 30; s += 2) {
      const i = path.idx(s);
      const hw = path.width[i] * 0.5;
      const yaw = -Math.atan2(path.tz[i], path.tx[i]);
      for (const sg of [-1, 1]) {
        path.pointAt(s, sg * (hw + 0.35), p0);
        g.box(2.05, 0.9, 0.5, p0.x, p0.y + 0.3, p0.z, '#c9c6bf', 0, yaw, 0); // parapet
        g.box(2.05, 1.2, 0.6, p0.x, p0.y - 0.75, p0.z, '#b3b0a8', 0, yaw, 0); // deck edge
      }
      if (Math.round(s - cs) % 12 === 0 && Math.abs(s - cs) < 26) {
        for (const sg of [-1, 1]) {
          path.pointAt(s, sg * (hw - 0.6), p0);
          g.box(1.0, CROSS_DEPTH + 0.4, 1.0, p0.x, p0.y - (CROSS_DEPTH + 0.4) / 2 - 0.2, p0.z, '#a8a59d', 0, yaw, 0);
        }
      }
    }
    const bridge = new THREE.Mesh(g.build(), vertexColorMaterial());
    bridge.castShadow = true;
    bridge.receiveShadow = true;
    chunk.near.add(bridge);
  }

  /** Muglin-style bridge: chevron-painted kerb blocks, pipe railings on striped posts, boulders in the riverbed. */
  private buildHillBridge(path: RoadPath, chunk: Chunk, cs: number, hAt: (s: number, d: number) => number, out: { x: number; z: number }) {
    const g = new GeoBuilder();
    const p0 = { x: 0, y: 0, z: 0 };
    const p1 = { x: 0, y: 0, z: 0 };
    const YEL = '#e5c22a';
    const BLK = '#1d1d1d';
    for (let s = cs - 32; s < cs + 32; s += 1) {
      const i = path.idx(s);
      const hw = path.width[i] * 0.5;
      const yaw = -Math.atan2(path.tz[i], path.tx[i]);
      const stripe = Math.floor(s) % 2 === 0;
      for (const sg of [-1, 1]) {
        path.pointAt(s + 0.5, sg * (hw + 0.3), p0);
        // low kerb block with chevron paint (alternating yellow / black)
        g.box(1.0, 0.55, 0.55, p0.x, p0.y + 0.27, p0.z, stripe ? YEL : BLK, 0, yaw, 0);
        g.box(1.0, 1.3, 0.75, p0.x, p0.y - 0.65, p0.z, '#9d9a92', 0, yaw, 0); // deck edge
        // pipe railing posts every 2 m, black/yellow banded
        if (Math.floor(s) % 2 === 0) {
          path.pointAt(s, sg * (hw + 0.62), p1);
          for (let b = 0; b < 4; b++) g.box(0.11, 0.24, 0.11, p1.x, p1.y + 0.62 + b * 0.24, p1.z, b % 2 ? YEL : BLK, 0, yaw, 0);
        }
        // two steel pipe rails
        path.pointAt(s + 0.5, sg * (hw + 0.62), p1);
        for (const ry of [0.95, 1.38]) g.box(1.02, 0.05, 0.05, p1.x, p1.y + ry, p1.z, '#8e9396', 0, yaw, 0);
      }
      // piers in the river
      if (Math.round(s - cs) % 16 === 0 && Math.abs(s - cs) < 26) {
        for (const sg of [-1, 1]) {
          path.pointAt(s, sg * (hw - 0.8), p0);
          g.box(1.2, CROSS_DEPTH + 0.6, 1.4, p0.x, p0.y - (CROSS_DEPTH + 0.6) / 2 - 0.3, p0.z, '#8f8c84', 0, yaw, 0);
        }
      }
    }
    // boulders in the riverbed
    const rng = new Rng(Math.floor(cs) * 7 + 3);
    for (let k = 0; k < 46; k++) {
      const d = rng.range(-150, path.width[path.idx(cs)] * 0.5 + 1);
      const ds = rng.range(-15, 15);
      if (Math.abs(d) < path.width[path.idx(cs)] * 0.5 + 2 && Math.abs(ds) < 30) continue;
      const y = hAt(cs + ds, d);
      const r = rng.range(0.4, 1.6);
      g.ico(r, 0, out.x, y + r * 0.3, out.z, rng.chance(0.5) ? '#9a958a' : '#c3bdaf', 1, 0.6, 1);
    }
    const bridge = new THREE.Mesh(g.build(), vertexColorMaterial());
    bridge.castShadow = true;
    bridge.receiveShadow = true;
    chunk.near.add(bridge);
  }

  private buildFall(path: RoadPath, chunk: Chunk, ws: number) {
    const { fallMat, streamMat, mistMat } = materials();
    const i = path.idx(ws);
    // cascade down the hillside (hill side, d > 0)
    const eUp: number[] = [];
    for (let e = 1.0; e <= 56; e += e < 6 ? 0.8 : 2.2) eUp.push(e);
    const fall = new THREE.Mesh(
      this.ribbon(path, i, eUp, 1, activeMap().fords ? (e) => 1.3 - Math.min(e, 50) * 0.012 : (e) => 3.2 - Math.min(e, 50) * 0.035, 0.35),
      fallMat,
    );
    fall.renderOrder = 2;
    chunk.near.add(fall);
    // stream down the valley side
    const eDown: number[] = [];
    for (let e = 0.5; e <= 70; e += 2.5) eDown.push(e);
    const stream = new THREE.Mesh(this.ribbon(path, i, eDown, -1, () => 1.6, 0.3), streamMat);
    stream.renderOrder = 2;
    chunk.near.add(stream);
    if (activeMap().fords) chunk.near.add(this.ford(path, ws, streamMat));

    // mist at the base
    const rng = new Rng(Math.floor(ws));
    const N = 36;
    const base = new Float32Array(N * 3);
    const vel = new Float32Array(N * 3);
    const age = new Float32Array(N);
    const life = new Float32Array(N);
    const out = { x: 0, z: 0 };
    const hw = path.width[i] * 0.5;
    for (let k = 0; k < N; k++) {
      const ii = path.idx(ws + rng.range(-2.5, 2.5));
      const d = hw + rng.range(1, 4.5);
      const y = nearHeight(path, ii, d, out);
      base.set([out.x, y + rng.range(0, 0.8), out.z], k * 3);
      vel.set([rng.range(-1, 1), 0, rng.range(-1, 1)], k * 3);
      life[k] = rng.range(1.8, 3.6);
      age[k] = rng.range(0, life[k]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(base), 3));
    const pts = new THREE.Points(g, mistMat);
    pts.frustumCulled = false;
    pts.renderOrder = 3;
    chunk.near.add(pts);
    this.mists.push({ points: pts, base, age, life, vel });
  }
}

/** Water surfaces are smooth in the realistic look (see look.ts). */
function wetMat<T extends THREE.Material>(m: T): T {
  m.userData.rough = 0.25;
  return m;
}
