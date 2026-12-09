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
    for (const cs of path.crossings) {
      if (cs < s0 || cs >= s1) continue;
      this.buildCrossing(path, chunk, cs);
    }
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

  /** A wide sandy Terai river crossing the road, with a long concrete bridge. */
  private buildCrossing(path: RoadPath, chunk: Chunk, cs: number) {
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
      for (let d = -420; d <= 420; d += 10) ds.push(d);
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
    chunk.near.add(strip(22, 0.06, 4, new THREE.MeshLambertMaterial({ color: '#d9cba6', side: THREE.DoubleSide })));
    const wt = waterTexture();
    chunk.near.add(strip(6.5, 0.14, 8, new THREE.MeshLambertMaterial({ map: wt, color: '#b8d4d0', side: THREE.DoubleSide })));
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
