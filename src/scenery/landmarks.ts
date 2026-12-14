import * as THREE from 'three';
import type { RoadPath, StopInfo } from '../road/RoadPath';
import type { Chunk } from './World';
import type { LandmarkId, VillageStyle } from '../game/legs';
import { Rng } from '../utils/rng';
import { GeoBuilder, vertexColorMaterial } from '../utils/geo';
import { nearHeight } from './terrain';
import { textTexture } from './textures';
import { placeFacingRoad, signBoard } from './village';

/**
 * Real-place set pieces (Muglin's bridge, the Manakamana cable car at Kurintar,
 * Malekhu's fish stalls…). The procedural village still fills in around the stop;
 * a landmark adds the few things that make the place recognisable.
 *
 * Each builder is modelled from reference photos in refs/<stop-slug>/ (not shipped)
 * and returns objects placed in world space for the part of the set piece that
 * falls inside the chunk.
 */
export interface LandmarkCtx {
  path: RoadPath;
  stop: StopInfo;
  style: VillageStyle;
  rng: Rng;
  s0: number; // chunk range along the road
  s1: number;
  inChunk: (s: number) => boolean;
}

type LandmarkBuilder = (ctx: LandmarkCtx) => THREE.Object3D[];

/** Filled in one place at a time, as reference photos arrive. */
const BUILDERS: Partial<Record<LandmarkId, LandmarkBuilder>> = {
  muglin: buildMuglin,
  daman: buildDaman,
};

/** How far (m) along the road around the stop a landmark may reach. */
const SPAN = 160;

export function decorateLandmarks(path: RoadPath, chunk: Chunk) {
  const s0 = path.sOf(chunk.i0);
  const s1 = path.sOf(chunk.i1);
  path.stops.forEach((stop, k) => {
    const id = path.villageStyles[k]?.landmark;
    const build = id && BUILDERS[id];
    if (!build) return;
    if (stop.s + SPAN < s0 || stop.s - SPAN >= s1) return;
    const rng = new Rng(Math.floor(stop.s) * 53 + 11);
    const objs = build({ path, stop, style: path.villageStyles[k], rng, s0, s1, inChunk: (s) => s >= s0 && s < s1 });
    for (const o of objs) chunk.near.add(o);
  });
}

// ---------------- helpers ----------------
const _p = { x: 0, y: 0, z: 0 };
const _o = { x: 0, z: 0 };
type V3 = { x: number; y: number; z: number };

/** World point at road distance s and signed offset d (+ = hill side, right), on the road surface. */
function at(path: RoadPath, s: number, d: number, lift = 0): V3 {
  path.pointAt(s, d, _p);
  return { x: _p.x, y: _p.y + lift, z: _p.z };
}

/** Same, but standing on the terrain (for things beside the road). */
function ground(path: RoadPath, s: number, d: number, lift = 0): V3 {
  const y = nearHeight(path, path.idx(s), d, _o);
  return { x: _o.x, y: y + lift, z: _o.z };
}

/** A straight beam (box) from a to b. */
function beam(g: GeoBuilder, a: V3, b: V3, t: number, color: string) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const dz = b.z - a.z;
  const hl = Math.hypot(dx, dz);
  const len = Math.hypot(hl, dy);
  if (len < 1e-3) return;
  g.box(len, t, t, (a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2, color, 0, -Math.atan2(dz, dx), Math.atan2(dy, hl));
}

/** Rotation that makes an object's local +Z face the road from the given side. */
function faceRoadYaw(path: RoadPath, s: number, side: 1 | -1): number {
  const i = path.idx(s);
  return Math.atan2(side * path.tz[i], -side * path.tx[i]);
}

function solid(g: GeoBuilder): THREE.Mesh {
  const m = new THREE.Mesh(g.build(), vertexColorMaterial());
  m.castShadow = true;
  m.receiveShadow = true;
  m.userData.castShadow = true;
  return m;
}

function board(tex: THREE.Texture, w: number, h: number): THREE.Mesh {
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide }));
}

/** Concrete electricity poles with sagging wires along both sides of a bazaar. */
function bazaarPoles(g: GeoBuilder, ctx: LandmarkCtx, from: number, to: number, step: number) {
  const { path } = ctx;
  for (const side of [1, -1] as const) {
    let prev: V3[] | null = null;
    for (let s = from; s <= to; s += step) {
      const hw = path.width[path.idx(s)] * 0.5;
      const base = ground(ctx.path, s, side * (hw + 1.4));
      const top = { ...base, y: base.y + 8.5 };
      const arm = [-0.6, 0, 0.6].map((o) => at(path, s, side * (hw + 1.4) + o));
      const tops = arm.map((a) => ({ x: a.x, y: top.y - 0.2, z: a.z }));
      if (ctx.inChunk(s)) {
        g.box(0.26, 8.8, 0.26, base.x, base.y + 4.4, base.z, '#8b8782');
        beam(g, { ...tops[0], y: top.y - 0.25 }, { ...tops[2], y: top.y - 0.25 }, 0.12, '#5c5c5c');
        if (Math.round(s / step) % 3 === 1) g.box(0.6, 0.9, 0.6, base.x, base.y + 6.4, base.z, '#6f7a70'); // transformer
        if (prev) {
          for (let w = 0; w < 3; w++) {
            const a = prev[w];
            const b = tops[w];
            const mid = { x: (a.x + b.x) / 2, y: Math.min(a.y, b.y) - 0.7, z: (a.z + b.z) / 2 };
            beam(g, a, mid, 0.035, '#222');
            beam(g, mid, b, 0.035, '#222');
          }
        }
      }
      prev = tops;
    }
  }
}

// ---------------- Muglin ----------------
/**
 * Muglin bazaar (मुग्लिन) from Street View: the road bridge with chevron kerbs
 * (built by the crossing code in water.ts), the old white steel truss bridge
 * beside it, a grey concrete hotel at the bridge head, concrete poles and wires
 * along the bazaar, and the chowk board with distances to the three cities.
 */
function buildMuglin(ctx: LandmarkCtx): THREE.Object3D[] {
  const { path, stop, style } = ctx;
  const out: THREE.Object3D[] = [];
  const g = new GeoBuilder();

  // old steel truss bridge beside the road bridge, on the downstream (valley) side
  const cs = style.crossing !== undefined ? stop.s + style.crossing : NaN;
  if (style.crossing !== undefined && ctx.inChunk(cs)) {
    const hw = path.width[path.idx(cs)] * 0.5;
    const d0 = -(hw + 11);
    const half = 31;
    const W = '#f1f1ee';
    const deckY = (s: number) => at(path, s, d0).y + 0.4;
    for (const sg of [-1, 1]) {
      const dd = d0 + sg * 1.5;
      for (let s = cs - half; s < cs + half; s += 3) {
        const a = at(path, s, dd);
        const b = at(path, s + 3, dd);
        const ya = deckY(s);
        const yb = deckY(s + 3);
        beam(g, { ...a, y: ya }, { ...b, y: yb }, 0.2, W); // bottom chord
        beam(g, { ...a, y: ya + 2.4 }, { ...b, y: yb + 2.4 }, 0.16, W); // top chord
        beam(g, { ...a, y: ya }, { ...a, y: ya + 2.4 }, 0.12, W); // vertical
        beam(g, { ...a, y: ya }, { ...b, y: yb + 2.4 }, 0.1, '#d8d8d4'); // diagonal
      }
    }
    for (let s = cs - half; s < cs + half; s += 1.5) {
      const p = at(path, s + 0.75, d0);
      g.box(1.5, 0.08, 3.0, p.x, deckY(s) + 0.05, p.z, '#7d746a', 0, -path.headingAt(s), 0); // planks
    }
    // A-frame towers at both ends
    for (const se of [cs - half, cs + half]) {
      const y0 = deckY(se) - 1.2;
      const legs = [-1, 1].map((sg) => at(path, se, d0 + sg * 2.0));
      for (const l of legs) beam(g, { ...l, y: y0 }, { x: (legs[0].x + legs[1].x) / 2 + (l.x - (legs[0].x + legs[1].x) / 2) * 0.45, y: y0 + 8.5, z: (legs[0].z + legs[1].z) / 2 + (l.z - (legs[0].z + legs[1].z) / 2) * 0.45 }, 0.4, W);
      const tL = at(path, se, d0 - 0.9);
      const tR = at(path, se, d0 + 0.9);
      beam(g, { ...tL, y: y0 + 8.5 }, { ...tR, y: y0 + 8.5 }, 0.45, W);
      beam(g, { ...legs[0], y: y0 + 3.6 }, { ...legs[1], y: y0 + 3.6 }, 0.25, W);
      beam(g, { ...legs[0], y: y0 + 3.6 }, { ...tR, y: y0 + 8.3 }, 0.14, W);
      beam(g, { ...legs[1], y: y0 + 3.6 }, { ...tL, y: y0 + 8.3 }, 0.14, W);
      g.box(5.5, 2.4, 3.2, legs[0].x / 2 + legs[1].x / 2, y0 - 0.6, legs[0].z / 2 + legs[1].z / 2, '#8f8c84', 0, -path.headingAt(se), 0); // abutment
    }

  }
  if (style.crossing !== undefined) {
    // grey concrete hotel at the bazaar end of the bridge, hill side
    const half = 31;
    const hs = cs + half + 9;
    if (ctx.inChunk(hs)) {
      const h = new GeoBuilder();
      const Wd = 13;
      const D = 9;
      const floors = 4;
      const FH = 3.1;
      const grey = '#9e9b96';
      h.box(Wd, floors * FH, D, 0, (floors * FH) / 2, 0, grey);
      for (let f = 0; f < floors; f++) {
        const y = f * FH;
        h.box(Wd + 0.3, 0.22, D + 0.3, 0, y + FH, 0, '#b9b6b0'); // floor slab band
        if (f === 0) {
          for (let k = 0; k < 4; k++) h.box(2.6, 2.4, 0.1, -4.8 + k * 3.2, 1.3, D / 2 + 0.06, k === 1 ? '#3a4a5a' : '#5a5650'); // shutters
        } else {
          for (let k = 0; k < 4; k++) {
            h.box(2.5, 1.5, 0.1, -4.8 + k * 3.2, y + 1.6, D / 2 + 0.06, '#26313b'); // windows
            h.box(0.12, 1.5, 0.14, -4.8 + k * 3.2, y + 1.6, D / 2 + 0.08, '#1f4c8c'); // blue frame
          }
          h.box(Wd, 0.15, 1.3, 0, y + 0.1, D / 2 + 0.65, '#b0ada7'); // balcony
          h.box(Wd, 0.06, 0.06, 0, y + 1.05, D / 2 + 1.28, '#3b3b3b'); // railing
          for (let k = -6; k <= 6; k += 1.5) h.box(0.05, 1.0, 0.05, k, y + 0.6, D / 2 + 1.28, '#3b3b3b');
        }
      }
      // rooftop restaurant under a red canopy
      const top = floors * FH;
      for (const x of [-6, 0, 6]) for (const z of [-4, 4]) h.box(0.2, 2.6, 0.2, x, top + 1.3, z, '#8a8680');
      h.box(Wd + 1.2, 0.18, D + 1.2, 0, top + 2.7, 0, '#a3201b', -0.06);
      h.box(Wd + 1.2, 0.45, 0.12, 0, top + 2.55, D / 2 + 0.6, '#c0392b');
      const m = solid(h);
      // stands at road level, its back cut into the hillside
      const p = at(path, hs, path.width[path.idx(hs)] * 0.5 + 3.0 + D / 2);
      m.position.set(p.x, p.y - 0.15, p.z);
      m.rotation.y = faceRoadYaw(path, hs, 1);
      const sign = board(textTexture([{ text: 'होटल त्रिशूली एण्ड लज', size: 34, color: '#fff' }, { text: 'HOTEL TRISHULI & LODGE', size: 22, color: '#ffe14d' }], '#7a1d1d', 512, 128, '#ffe14d'), 7, 1.7);
      sign.position.set(0, FH + 1.3, D / 2 + 0.12);
      m.add(sign);
      out.push(m);
    }
  }

  // concrete poles and wires through the bazaar, both sides
  bazaarPoles(g, ctx, stop.s - 110, stop.s + 110, 27);

  // chowk board: distances to the three cities (Muglin is the junction)
  const bs = stop.s - 95;
  if (ctx.inChunk(bs)) {
    const hw = path.width[path.idx(bs)] * 0.5;
    const pL = ground(path, bs, hw + 2.2);
    const yaw = -path.headingAt(bs);
    for (const o of [-1.4, 1.4]) {
      const q = at(path, bs + o * 0, hw + 2.2 + o);
      g.box(0.14, 3.4, 0.14, q.x, pL.y + 1.7, q.z, '#cfcfcf');
    }
    const tex = textTexture(
      [
        { text: 'मुग्लिन चोक · MUGLIN CHOWK', size: 26, color: '#fff' },
        { text: 'काठमाडौं  KATHMANDU   110 km', size: 22, color: '#fff' },
        { text: 'पोखरा  POKHARA   95 km', size: 22, color: '#fff' },
        { text: 'नारायणगढ  NARAYANGHAT   36 km', size: 22, color: '#ffe14d' },
      ],
      '#1f4fa0', 512, 160, '#ffffff',
    );
    const b = board(tex, 3.6, 1.15);
    b.position.set(pL.x, pL.y + 3.2, pL.z);
    b.rotation.y = yaw - Math.PI / 2; // face oncoming traffic
    out.push(b);
  }

  if (g.size) out.push(solid(g));
  return out;
}

/**
 * Daman on the Tribhuvan Rajpath: the round concrete view tower on the ridge
 * above the road, where buses stop for tea and the whole Himalaya lines up.
 */
function buildDaman(ctx: LandmarkCtx): THREE.Object3D[] {
  const { path, stop } = ctx;
  const out: THREE.Object3D[] = [];
  const ts = stop.s - 30;
  if (ctx.inChunk(ts)) {
    const g = new GeoBuilder();
    const C = '#d9d4c8';
    const H = 13;
    g.cyl(3.4, 3.6, 0.6, 16, 0, 0.0, 0, '#8a8277'); // footing
    g.cyl(2.2, 2.6, H, 12, 0, H / 2, 0, C); // shaft
    for (let y = 2.5; y < H - 1; y += 3.2) g.cyl(2.65, 2.65, 0.18, 12, 0, y, 0, '#b9b2a4'); // floor bands
    g.cyl(3.6, 3.6, 0.35, 16, 0, H + 0.2, 0, C); // viewing deck
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      g.box(0.08, 1.1, 0.08, Math.cos(a) * 3.45, H + 0.9, Math.sin(a) * 3.45, '#3f4a5a'); // railing posts
    }
    g.cyl(3.5, 3.5, 0.08, 16, 0, H + 1.45, 0, '#3f4a5a'); // top rail
    g.cyl(0.18, 0.18, 2.6, 6, 0, H + 1.6, 0, '#7a7a7a'); // mast
    g.cone(2.6, 1.6, 12, 0, H + 3.4, 0, '#a8342e'); // little red roof over the stair head
    const m = solid(g);
    placeFacingRoad(path, m, ts, 1, 15);
    out.push(m);
  }
  if (ctx.inChunk(stop.s - 12)) {
    const tex = textTexture(
      [
        { text: 'दामन भ्यू टावर', size: 30, color: '#fff' },
        { text: 'DAMAN VIEW TOWER  ·  2322 m', size: 17, color: '#ffe14d' },
      ],
      '#1d4f91',
      256,
      112,
      '#ffffff',
    );
    out.push(signBoard(path, stop.s - 12, 1, 1.4, tex, 1.9, 0.85, 1.7));
  }
  return out;
}
