import * as THREE from 'three';
import type { RoadPath } from '../road/RoadPath';
import type { Chunk } from './World';
import { GeoBuilder, vertexColorMaterial } from '../utils/geo';
import { Rng } from '../utils/rng';
import { farHeightAt, nearHeight } from './terrain';
import { activeMap, pickWeighted, type TreeChoice } from '../game/maps';

/** Low-poly tree geometries (one merged geometry each → one draw call per chunk via InstancedMesh). */
export type TreeKind = 'pine' | 'broad' | 'rhodo' | 'bush' | 'pipal' | 'farPine' | 'farBroad' | 'juniper' | 'poplar' | 'apple' | 'farJuniper' | 'sal' | 'banana' | 'bamboo' | 'mango' | 'silverOak' | 'farSal';

const geos: Partial<Record<TreeKind, THREE.BufferGeometry>> = {};

export function treeGeometry(kind: TreeKind): THREE.BufferGeometry {
  if (geos[kind]) return geos[kind]!;
  const g = new GeoBuilder();
  switch (kind) {
    case 'pine':
      g.cyl(0.18, 0.28, 2.4, 5, 0, 1.2, 0, '#5a3b25');
      g.cone(2.0, 3.4, 7, 0, 3.2, 0, '#2f5d2a');
      g.cone(1.6, 3.0, 7, 0, 4.9, 0, '#356b2f', 0.4);
      g.cone(1.05, 2.6, 7, 0, 6.6, 0, '#3c7533', 0.8);
      break;
    case 'broad':
      g.cyl(0.2, 0.32, 2.6, 5, 0, 1.3, 0, '#5f4128');
      g.ico(1.9, 0, 0, 3.9, 0, '#4f8a34', 1.1, 0.9, 1.1);
      g.ico(1.3, 0, 0.9, 4.8, 0.4, '#5c9a3a');
      g.ico(1.2, 0, -0.8, 4.4, -0.6, '#467d2f');
      break;
    case 'rhodo': {
      // Lali gurans — rhododendron with red blossoms
      g.cyl(0.16, 0.26, 1.8, 5, 0, 0.9, 0, '#5b3a2a', 0, 0, 0.08);
      g.ico(1.6, 0, 0, 3.0, 0, '#3f6e33', 1.2, 0.85, 1.2);
      g.ico(1.0, 0, 0.8, 3.6, 0.3, '#467a36');
      const rr = new Rng(3);
      for (let k = 0; k < 16; k++) {
        const a = rr.range(0, Math.PI * 2);
        const y = rr.range(2.4, 4.0);
        const r = rr.range(1.0, 1.7);
        g.ico(0.26, 0, Math.cos(a) * r, y, Math.sin(a) * r, k % 3 ? '#d7192a' : '#f0304a');
      }
      break;
    }
    case 'bush':
      g.ico(0.9, 0, 0, 0.55, 0, '#4d7f31', 1.2, 0.7, 1.1);
      g.ico(0.6, 0, 0.6, 0.6, 0.2, '#5a8f38');
      break;
    case 'farPine':
      g.cone(1.7, 6.5, 5, 0, 3.6, 0, '#2f5d2a');
      break;
    case 'juniper':
      // gnarled dark juniper of the dry high valleys
      g.cyl(0.14, 0.24, 1.4, 5, 0, 0.7, 0, '#5b4632', 0, 0, 0.12);
      g.cone(1.1, 2.4, 6, 0.1, 2.2, 0, '#3f5a3a');
      g.ico(0.75, 0, -0.35, 2.6, 0.3, '#4a6340', 1, 1.3, 1);
      g.cone(0.6, 1.4, 6, 0.15, 3.6, -0.1, '#47603d', 0.5);
      break;
    case 'poplar':
      // tall thin poplars planted around villages
      g.cyl(0.12, 0.2, 2.2, 5, 0, 1.1, 0, '#8a7a62');
      g.ico(1.0, 0, 0, 5.0, 0, '#7fa046', 0.75, 3.0, 0.75);
      g.ico(0.7, 0, 0.15, 7.4, 0, '#94b552', 0.7, 1.8, 0.7);
      break;
    case 'apple':
      // orchard tree with red fruit (Marpha apples)
      g.cyl(0.13, 0.2, 1.3, 5, 0, 0.65, 0, '#6a4e36');
      g.ico(1.35, 0, 0, 2.3, 0, '#5f8f3a', 1.2, 0.85, 1.2);
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2;
        g.ico(0.12, 0, Math.cos(a) * 1.25, 2.1 + (k % 3) * 0.25, Math.sin(a) * 1.25, '#c8262a');
      }
      break;
    case 'sal':
      // tall straight sal of the Terai forest
      g.cyl(0.22, 0.32, 6.5, 6, 0, 3.25, 0, '#5d4a38');
      g.ico(2.1, 0, 0, 7.6, 0, '#3f6e2a', 1.3, 0.7, 1.3);
      g.ico(1.4, 0, 1.2, 7.0, 0.5, '#4a7d31', 1.1, 0.7, 1.1);
      g.ico(1.3, 0, -1.1, 7.2, -0.6, '#36622a', 1.1, 0.7, 1.1);
      break;
    case 'banana': {
      g.cyl(0.14, 0.2, 2.2, 6, 0, 1.1, 0, '#7f8f4a');
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2;
        g.box(1.9, 0.04, 0.55, Math.cos(a) * 0.9, 2.35 - (k % 2) * 0.15, Math.sin(a) * 0.9, k % 2 ? '#6fae3a' : '#5c9a30', 0, -a, -0.45);
      }
      break;
    }
    case 'bamboo':
      // clump of tall bamboo culms arching outward
      for (let k = 0; k < 9; k++) {
        const a = (k / 9) * Math.PI * 2;
        const lean = 0.18 + (k % 3) * 0.06;
        g.cyl(0.05, 0.07, 7.5, 5, Math.cos(a) * (0.3 + lean * 3.7), 3.7, Math.sin(a) * (0.3 + lean * 3.7), '#8faa4a', Math.sin(a) * lean, 0, -Math.cos(a) * lean);
        g.ico(0.9, 0, Math.cos(a) * (0.3 + lean * 7.2), 7.0, Math.sin(a) * (0.3 + lean * 7.2), '#6e9a3a', 1.2, 0.6, 1.2);
      }
      break;
    case 'mango':
      g.cyl(0.25, 0.38, 2.2, 6, 0, 1.1, 0, '#5b4231');
      g.ico(2.6, 1, 0, 4.0, 0, '#2f5e26', 1.15, 0.85, 1.15);
      break;
    case 'silverOak':
      // tall slim shade tree of the tea gardens
      g.cyl(0.1, 0.18, 5.5, 5, 0, 2.75, 0, '#6b5a48');
      g.ico(1.0, 0, 0, 6.2, 0, '#5e7a4a', 0.9, 1.6, 0.9);
      g.ico(0.8, 0, 0.2, 8.0, 0.1, '#6c8a55', 0.8, 1.3, 0.8);
      break;
    case 'farSal':
      g.cyl(0.25, 0.3, 5, 5, 0, 2.5, 0, '#5d4a38');
      g.ico(2.4, 0, 0, 6.6, 0, '#3d6a2a', 1.2, 0.75, 1.2);
      break;
    case 'farJuniper':
      g.cone(1.3, 3.6, 5, 0, 1.9, 0, '#4a5a3a');
      break;
    case 'farBroad':
      g.ico(2.0, 0, 0, 3.2, 0, '#4a8034', 1.1, 1.0, 1.1);
      break;
    case 'pipal':
      // big sacred fig for the chautara
      g.cyl(0.55, 0.85, 4.5, 7, 0, 2.25, 0, '#6b4d33');
      g.cyl(0.25, 0.4, 3.5, 5, 1.2, 4.8, 0, '#6b4d33', 0, 0, -0.6);
      g.cyl(0.25, 0.4, 3.5, 5, -1.1, 4.9, 0.3, '#6b4d33', 0, 0, 0.6);
      g.ico(4.2, 1, 0, 8.2, 0, '#4a8a36', 1.3, 0.75, 1.3);
      g.ico(2.8, 0, 2.6, 7.6, 1.2, '#559a3d');
      g.ico(2.6, 0, -2.4, 7.4, -1.4, '#3f7a2f');
      g.ico(2.4, 0, 0.5, 9.8, -1.8, '#5aa040');
      break;
  }
  const geo = g.build();
  geos[kind] = geo;
  return geo;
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
    const im = new THREE.InstancedMesh(treeGeometry(kind), vertexColorMaterial(), items.length);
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
    im.name = 'trees-' + kind;
    group.add(im);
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
    if (rng.chance(0.08 + forest * 0.5)) {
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
    if (rng.chance(0.12 * (1 - vill))) {
      const d = hw + rng.range(2.0, 5);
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
    } else if (rng.chance(0.06 + forest * 0.42) && !(vill > 0.2 && e < 16)) {
      const d = -(hw + e);
      const y = nearHeight(path, i, d, out) - 0.25;
      const r = rng.next();
      const kind = nearKind(r, vill);
      place(near, kind, out.x, y, out.z, rng.range(0.8, 1.4), rng.range(0, 6.28), rng.range(0.42, 0.6), rng);
    }
  }
  // ---- far layer ----
  const span = chunk.i1 - chunk.i0;
  const attempts = 120;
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
