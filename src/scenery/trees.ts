import { obstacles } from '../game/obstacles';
import * as THREE from 'three';
import type { RoadPath } from '../road/RoadPath';
import type { Chunk } from './World';
import { GeoBuilder } from '../utils/geo';
import { CardBuilder, canopy, conifer, foliageMaterial, type Region } from './foliage';
import { Rng } from '../utils/rng';
import { farHeightAt, nearHeight } from './terrain';
import { activeMap, pickWeighted, type TreeChoice } from '../game/maps';

/** Low-poly tree geometries (one merged geometry each → one draw call per chunk via InstancedMesh). */
export type TreeKind = 'pine' | 'broad' | 'rhodo' | 'bush' | 'pipal' | 'farPine' | 'farBroad' | 'juniper' | 'poplar' | 'apple' | 'farJuniper' | 'sal' | 'banana' | 'bamboo' | 'mango' | 'silverOak' | 'farSal';

export interface TreeGeo {
  trunk: THREE.BufferGeometry | null; // bark, branches, fruit (vertex colours)
  leaves: THREE.BufferGeometry | null; // alpha-tested leaf cards
}

const geos: Partial<Record<TreeKind, TreeGeo>> = {};
const C = (hex: string) => new THREE.Color(hex);
const BARK = '#4e3a2c';

let barkMat: THREE.MeshLambertMaterial | null = null;
/** Smooth-shaded bark (the cylinders carry their own smooth normals). */
export function barkMaterial(): THREE.MeshLambertMaterial {
  if (!barkMat) barkMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  return barkMat;
}

/** Trunk with a slight lean and a few limbs reaching into the crown. */
function trunk(g: GeoBuilder, rng: Rng, h: number, r0: number, r1: number, limbs: number, limbY: number, limbLen: number, color = BARK) {
  g.cyl(r1, r0, h, 7, 0, h / 2, 0, color, rng.range(-0.04, 0.04), 0, rng.range(-0.04, 0.04));
  for (let k = 0; k < limbs; k++) {
    const a = (k / limbs) * Math.PI * 2 + rng.range(-0.4, 0.4);
    const tilt = rng.range(0.55, 0.95);
    const y = limbY + rng.range(-0.4, 0.6);
    const L = limbLen * rng.range(0.8, 1.2);
    // limb rises outward from the trunk
    g.cyl(r1 * 0.45, r1 * 0.75, L, 5, Math.cos(a) * Math.sin(tilt) * L * 0.5, y + Math.cos(tilt) * L * 0.5, Math.sin(a) * Math.sin(tilt) * L * 0.5, color, Math.sin(a) * tilt, 0, -Math.cos(a) * tilt);
  }
}

export function treeGeometry(kind: TreeKind): TreeGeo {
  if (geos[kind]) return geos[kind]!;
  const g = new GeoBuilder();
  const cb = new CardBuilder();
  const rng = new Rng(kind.length * 131 + kind.charCodeAt(0));
  switch (kind) {
    case 'pine':
      // chir pine / blue pine: tall straight conifer
      g.cyl(0.16, 0.3, 4, 7, 0, 2, 0, '#5a3d2a');
      conifer(cb, rng, 9.5, 2.4, C('#b9d0b4'), 1.6);
      break;
    case 'broad':
      trunk(g, rng, 3.2, 0.32, 0.2, 4, 2.6, 2.0);
      canopy(cb, rng, 0, 4.7, 0, 2.6, 2.0, 32, 2.7, C('#ffffff'));
      break;
    case 'rhodo':
      // lali gurans: gnarled, low, red trusses
      trunk(g, rng, 2.0, 0.26, 0.16, 5, 1.6, 1.6, '#5b3a2a');
      canopy(cb, rng, 0, 3.4, 0, 2.2, 1.4, 18, 1.8, C('#e8f0e0'));
      canopy(cb, rng, 0, 3.5, 0, 2.1, 1.3, 10, 1.6, C('#ffffff'), 'blossom');
      break;
    case 'bush':
      canopy(cb, rng, 0, 0.75, 0, 1.2, 0.7, 7, 1.3, C('#f2f8e8'));
      cb.star(new THREE.Vector3(0, 0.55, 0), 2.0, 1.1, 'fern', C('#e8f2e0'), new THREE.Vector3(0, 0, 0), rng, 3, 0.3, { sway: 0.03, swayBase: 0 });
      break;
    case 'farPine':
      conifer(cb, rng, 7.5, 1.9, C('#a9c2a6'), 0.3, false); // distant: silhouettes only
      break;
    case 'juniper':
      g.cyl(0.14, 0.26, 1.6, 6, 0, 0.8, 0, '#5b4632', 0, 0, 0.12);
      conifer(cb, rng, 4.4, 1.5, C('#9db09a'), 0.5);
      canopy(cb, rng, -0.3, 2.4, 0.2, 1.0, 0.9, 6, 1.2, C('#a8b8a0'));
      break;
    case 'poplar':
      g.cyl(0.1, 0.2, 7.5, 6, 0, 3.75, 0, '#8a7a62');
      canopy(cb, rng, 0, 5.2, 0, 1.15, 3.6, 26, 1.5, C('#fff7c8'));
      break;
    case 'apple':
      trunk(g, rng, 1.5, 0.22, 0.14, 4, 1.2, 1.4, '#6a4e36');
      canopy(cb, rng, 0, 2.5, 0, 1.8, 1.2, 16, 1.6, C('#f4ffe0'));
      for (let k = 0; k < 14; k++) {
        const a = rng.range(0, Math.PI * 2);
        g.ico(0.09, 0, Math.cos(a) * rng.range(1.2, 1.7), rng.range(1.7, 3), Math.sin(a) * rng.range(1.2, 1.7), k % 3 ? '#c8262a' : '#d9a028');
      }
      break;
    case 'sal':
      // tall straight sal of the Terai forest
      trunk(g, rng, 7.5, 0.34, 0.22, 4, 6.8, 2.2, '#5d4a38');
      canopy(cb, rng, 0, 8.6, 0, 2.8, 1.7, 32, 2.8, C('#f6ffe0'));
      break;
    case 'banana': {
      g.cyl(0.14, 0.2, 2.2, 7, 0, 1.1, 0, '#7f8f4a');
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2;
        g.box(1.9, 0.03, 0.55, Math.cos(a) * 0.9, 2.35 - (k % 2) * 0.15, Math.sin(a) * 0.9, k % 2 ? '#6fae3a' : '#5c9a30', 0, -a, -0.45);
      }
      break;
    }
    case 'bamboo':
      for (let k = 0; k < 11; k++) {
        const a = (k / 11) * Math.PI * 2;
        const lean = 0.16 + (k % 3) * 0.06;
        g.cyl(0.05, 0.07, 7.5, 6, Math.cos(a) * (0.3 + lean * 3.7), 3.7, Math.sin(a) * (0.3 + lean * 3.7), '#8faa4a', Math.sin(a) * lean, 0, -Math.cos(a) * lean);
        canopy(cb, rng, Math.cos(a) * (0.3 + lean * 7), 6.6, Math.sin(a) * (0.3 + lean * 7), 0.9, 1.1, 4, 1.2, C('#fff8c0'));
      }
      break;
    case 'mango':
      trunk(g, rng, 2.4, 0.4, 0.26, 5, 2.0, 2.4, '#5b4231');
      canopy(cb, rng, 0, 4.4, 0, 3.4, 2.3, 34, 2.6, C('#c8dcc0'));
      break;
    case 'silverOak':
      g.cyl(0.1, 0.2, 7, 6, 0, 3.5, 0, '#6b5a48');
      canopy(cb, rng, 0, 6.8, 0, 1.4, 2.4, 18, 1.6, C('#e0ecd8'));
      break;
    case 'farSal':
      g.cyl(0.25, 0.32, 5, 5, 0, 2.5, 0, '#5d4a38');
      canopy(cb, rng, 0, 6.6, 0, 2.6, 1.6, 6, 3.5, C('#f0ffe0'));
      break;
    case 'farJuniper':
      conifer(cb, rng, 4, 1.4, C('#9aae96'), 0.2, false);
      break;
    case 'farBroad':
      g.cyl(0.2, 0.28, 2.4, 5, 0, 1.2, 0, BARK);
      canopy(cb, rng, 0, 3.6, 0, 2.3, 1.8, 6, 3.4, C('#ffffff'));
      break;
    case 'pipal':
      // big sacred fig for the chautara
      g.cyl(0.55, 0.85, 4.5, 9, 0, 2.25, 0, '#6b4d33');
      trunk(g, rng, 0.1, 0.1, 0.42, 6, 4.4, 4.2, '#6b4d33');
      canopy(cb, rng, 0, 8.4, 0, 5.4, 3.2, 60, 3.2, C('#f2ffe4'));
      break;
  }
  const out: TreeGeo = { trunk: g.size ? g.build() : null, leaves: cb.empty ? null : cb.build() };
  geos[kind] = out;
  return out;
}

interface Placement {
  kind: TreeKind;
  m: THREE.Matrix4;
  c: THREE.Color;
}

const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

let floorPath: RoadPath | null = null;
let floorI = 0;
function place(list: Placement[], kind: TreeKind, x: number, y: number, z: number, scale: number, rot: number, tint: number, rng: Rng) {
  // keep the gravel river flats of a valley-floor map mostly bare
  if (floorPath && floorPath.floorMask[floorI] > 0.5 && y < floorPath.riverY[floorI] + 1.6 && rng.chance(0.88)) return;
  // keep chowk lanes clear
  if (floorPath && floorPath.chowkNear(floorI)) {
    const ck = floorPath.chowkNear(floorI)!;
    const nr = floorPath.nearest(x, z, 90);
    if (nr && (ck.side === 0 || Math.sign(nr.d) === ck.side)) {
      const e = Math.abs(nr.d) - floorPath.width[nr.i] / 2;
      const half = ck.laneW / 2 + 2.5 + (e > ck.len - 16 ? 10 : 0); // the hamlet yard at the lane end
      if (Math.abs(floorPath.sOf(nr.i) - ck.s) < half && e < ck.len + 24) return;
    }
  }
  _q.setFromAxisAngle(_up, rot);
  _s.set(scale * rng.range(0.9, 1.1), scale * rng.range(0.9, 1.15), scale * rng.range(0.9, 1.1));
  _p.set(x, y, z);
  const m = new THREE.Matrix4().compose(_p, _q, _s);
  const c = new THREE.Color().setHSL(0.27 + rng.range(-0.04, 0.03), 0.35 + rng.range(-0.1, 0.1), tint);
  // tint is multiplied with vertex colour; keep near white
  c.lerp(new THREE.Color(1, 1, 1), 0.55);
  list.push({ kind, m, c });
}

function toInstanced(list: Placement[], shadows: boolean, group: THREE.Group, rng: Rng) {
  // shuffle so density truncation stays uniform
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  const kinds = new Map<TreeKind, Placement[]>();
  for (const p of list) {
    if (!kinds.has(p.kind)) kinds.set(p.kind, []);
    kinds.get(p.kind)!.push(p);
  }
  for (const [kind, items] of kinds) {
    // near trees are solid: a trunk the bus can hit off-road (hidden instances above the density are skipped)
    if (!kind.startsWith('far') && kind !== 'banana' && kind !== 'bush') {
      items.forEach((p, k) => {
        p.m.decompose(_p, _q, _s);
        obstacles.add({ x: _p.x, z: _p.z, hx: 0.28 * _s.x, hz: 0, yaw: 0, kind: 'tree', rank: k / items.length });
      });
    }
    const tg = treeGeometry(kind);
    const parts: [THREE.BufferGeometry, THREE.Material][] = [];
    if (tg.trunk) parts.push([tg.trunk, barkMaterial()]);
    if (tg.leaves) parts.push([tg.leaves, foliageMaterial()]);
    for (const [geo, mat] of parts) {
      const im = new THREE.InstancedMesh(geo, mat, items.length);
      items.forEach((p, k) => {
        im.setMatrixAt(k, p.m);
        im.setColorAt(k, p.c);
      });
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.computeBoundingSphere();
      im.userData.fullCount = items.length;
      im.userData.densityScaled = true;
      im.userData.castShadow = shadows;
      im.castShadow = shadows;
      im.receiveShadow = true;
      im.name = 'trees-' + kind;
      group.add(im);
    }
  }
}

const FAR_KIND: Partial<Record<TreeChoice, TreeKind>> = { pine: 'farPine', broad: 'farBroad', juniper: 'farJuniper', rhodo: 'farBroad', poplar: 'farBroad', apple: 'farBroad', sal: 'farSal', banana: 'farBroad', bamboo: 'farBroad', mango: 'farBroad', silverOak: 'farPine' };

/** Near-tree species for this map; orchards and poplars cluster around villages. */
let nearTea = 0;
function nearKind(r: number, vill: number): TreeKind {
  const m = activeMap();
  if (m.houses === 'mustang' && vill > 0.05) return r < 0.55 ? 'apple' : 'poplar';
  if (m.houses === 'tharu' && vill > 0.05) return r < 0.4 ? 'banana' : r < 0.7 ? 'bamboo' : 'mango';
  if (nearTea > 0.4) return r < 0.75 ? 'silverOak' : 'broad';
  return pickWeighted(m.nearTrees, r) as TreeKind;
}

export function decorateTrees(path: RoadPath, chunk: Chunk) {
  const rng = new Rng(chunk.index * 7919 + 13);
  const near: Placement[] = [];
  const far: Placement[] = [];
  const out = { x: 0, z: 0 };
  // ---- near layer ----
  floorPath = path;
  for (let i = chunk.i0; i < chunk.i1; i += 2) {
    floorI = i;
    nearTea = path.teaMask[i];
    const hw = path.width[i] * 0.5;
    const forest = path.forestMask[i];
    const vill = path.villageMask[i];
    const slide = path.slideMask[i];
    const terr = path.terraceMask[i];
    // orchards and poplar rows around high-valley villages
    if (activeMap().houses === 'mustang' && vill > 0.05 && rng.chance(0.55)) {
      const side = rng.chance(0.5) ? 1 : -1;
      const e = side > 0 ? rng.range(15, 34) : rng.range(13, 30);
      const d = side * (hw + e);
      const y = nearHeight(path, i, d, out) - 0.2;
      place(near, rng.chance(0.6) ? 'apple' : 'poplar', out.x, y, out.z, rng.range(0.85, 1.2), rng.range(0, 6.28), rng.range(0.5, 0.62), rng);
    }
    // hill side
    if (rng.chance(0.15 + forest * 0.7)) {
      const e = 3.5 + 58 * Math.pow(rng.next(), 1.25);
      if (!(slide > 0.25 && e < 38) && !(vill > 0.2 && e < 20)) {
        const d = hw + e;
        const y = nearHeight(path, i, d, out) - 0.25;
        const r = rng.next();
        const kind = nearKind(r, vill);
        place(near, kind, out.x, y, out.z, rng.range(0.75, 1.35), rng.range(0, 6.28), rng.range(0.42, 0.6), rng);
      }
    }
    // roadside bushes on the hill shoulder
    if (rng.chance(0.3 * (1 - vill))) {
      const d = hw + rng.range(2.0, 9);
      const y = nearHeight(path, i, d, out) - 0.1;
      place(near, 'bush', out.x, y, out.z, rng.range(0.6, 1.1), rng.range(0, 6.28), 0.5, rng);
    }
    // valley side
    const e = 3 + 70 * Math.pow(rng.next(), 1.1);
    if (terr > 0.4 && e > 4) {
      if (rng.chance(0.08)) {
        const d = -(hw + e);
        const y = nearHeight(path, i, d, out) - 0.1;
        place(near, 'bush', out.x, y, out.z, rng.range(0.6, 1.0), rng.range(0, 6.28), 0.5, rng);
      }
    } else if (rng.chance(0.12 + forest * 0.6) && !(vill > 0.2 && e < 16)) {
      const d = -(hw + e);
      const y = nearHeight(path, i, d, out) - 0.25;
      const r = rng.next();
      const kind = nearKind(r, vill);
      place(near, kind, out.x, y, out.z, rng.range(0.8, 1.4), rng.range(0, 6.28), rng.range(0.42, 0.6), rng);
    }
  }
  // ---- far layer ----
  const span = chunk.i1 - chunk.i0;
  const attempts = 520;
  for (let k = 0; k < attempts; k++) {
    const i = chunk.i0 + Math.floor(rng.next() * span);
    floorI = i;
    const r = rng.next();
    let d: number;
    const rE = path.riverE[i];
    if (r < 0.5) d = 70 + 480 * Math.pow(rng.next(), 1.4);
    else if (r < 0.8) d = -(80 + (rE - 110) * rng.next());
    else d = -(rE + 25 + 450 * rng.next());
    const de = path.farWorld(i, d, out);
    void de;
    const y = farHeightAt(path, out.x, out.z, i) - 0.5;
    if (y - path.fy[i] > activeMap().treeLine) continue; // tree line
    if (activeMap().forest < 0.5 && rng.chance(0.55)) continue; // sparse in the dry valley
    place(far, FAR_KIND[pickWeighted(activeMap().farTrees, rng.next())] ?? 'farPine', out.x, y, out.z, rng.range(1.3, 2.2), rng.range(0, 6.28), rng.range(0.32, 0.45), rng);
  }
  toInstanced(near, true, chunk.near, rng);
  toInstanced(far, false, chunk.far, rng);
}

// ---------------------------------------------------------------- ground cover
type TuftKind = 'grass' | 'dry' | 'fern' | 'reed';
const tuftGeos: Partial<Record<TuftKind, THREE.BufferGeometry>> = {};

function tuftGeometry(kind: TuftKind): THREE.BufferGeometry {
  if (tuftGeos[kind]) return tuftGeos[kind]!;
  const cb = new CardBuilder();
  const rng = new Rng(kind.length * 17);
  const region: Region = kind;
  const [w, h] = kind === 'reed' ? [1.1, 1.5] : kind === 'fern' ? [1.4, 0.8] : [1.1, 0.55];
  const col = new THREE.Color(kind === 'dry' ? '#f4ecd8' : '#ffffff');
  cb.star(new THREE.Vector3(0, h / 2, 0), w, h, region, col, new THREE.Vector3(0, -0.6, 0), rng, kind === 'fern' ? 3 : 2, 0.25, { aoBottom: 0.55, sway: kind === 'reed' ? 0.09 : 0.06, swayBase: 0, nUp: 0.9 });
  tuftGeos[kind] = cb.build();
  return tuftGeos[kind]!;
}

/** Grass, ferns and reeds along both sides of the road (the hills are never bare lawn). */
export function decorateGrass(path: RoadPath, chunk: Chunk) {
  const rng = new Rng(chunk.index * 4099 + 7);
  const m = activeMap();
  const lists: Record<TuftKind, Placement[]> = { grass: [], dry: [], fern: [], reed: [] };
  const out = { x: 0, z: 0 };
  const dryMap = m.houses === 'mustang';
  const terai = m.houses === 'tharu';
  for (let i = chunk.i0; i < chunk.i1; i++) {
    const hw = path.width[i] * 0.5;
    const vill = path.villageMask[i];
    const forest = path.forestMask[i];
    floorPath = path;
    floorI = i;
    const tries = 2.2 * (1 - vill * 0.7);
    for (let t = 0; t < tries; t++) {
      if (!rng.chance(0.85)) continue;
      const side = rng.chance(0.5) ? 1 : -1;
      const e = 0.5 + 22 * Math.pow(rng.next(), 1.6);
      if (vill > 0.2 && e < 9) continue;
      if (path.slideMask[i] > 0.3 && side > 0 && e < 30) continue;
      let kind: TuftKind = 'grass';
      const r = rng.next();
      if (dryMap) kind = r < 0.8 ? 'dry' : 'grass';
      else if (terai) kind = r < 0.3 ? 'reed' : r < 0.45 ? 'dry' : 'grass';
      else if (forest > 0.4 && side > 0 && e > 3) kind = r < 0.55 ? 'fern' : 'grass';
      else kind = r < 0.12 ? 'dry' : r < 0.22 ? 'fern' : 'grass';
      // tufts grow in clumps
      const n = 1 + Math.floor(rng.next() * 4);
      for (let q = 0; q < n; q++) {
        const ii = Math.min(chunk.i1 - 1, i + Math.floor(rng.range(0, 3)));
        const d = side * (path.width[ii] * 0.5 + Math.max(0.4, e + rng.range(-1, 1)));
        const y = nearHeight(path, ii, d, out) - 0.05;
        place(lists[kind], kind as unknown as TreeKind, out.x, y, out.z, rng.range(0.9, 1.8), rng.range(0, 6.28), rng.range(0.42, 0.6), rng);
      }
    }
  }
  for (const kind of Object.keys(lists) as TuftKind[]) {
    const items = lists[kind];
    if (!items.length) continue;
    const im = new THREE.InstancedMesh(tuftGeometry(kind), foliageMaterial(), items.length);
    items.forEach((p, k) => {
      im.setMatrixAt(k, p.m);
      im.setColorAt(k, p.c);
    });
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    im.computeBoundingSphere();
    im.userData.fullCount = items.length;
    im.userData.densityScaled = true;
    im.userData.castShadow = false;
    im.castShadow = false;
    im.receiveShadow = true;
    im.name = 'grass-' + kind;
    chunk.near.add(im);
  }
}
