import * as THREE from 'three';
import { lumpyRock } from './rocks';
import type { RoadPath, SetPiece } from '../road/RoadPath';
import type { Chunk } from './World';
import { GeoBuilder, vertexColorMaterial } from '../utils/geo';
import { Rng } from '../utils/rng';
import { fbm2 } from '../utils/noise';
import { nearHeight } from './terrain';
import { groundH } from './ground';
import { textTexture } from './textures';
import { activeMap } from '../game/maps';
import { Person } from '../game/people';

/**
 * Scenery for each stretch's set piece (see RoadPath.setPieces):
 * road works, landslide, police check post, rock overhang, tree tunnel,
 * numbered ghumti ladder, school zone, khola bridge signs and the haat market.
 *
 * Local frame used by the builders: +x = along the road (direction of travel),
 * +z = toward the hill side (d > 0), y = up. Signs face the bus coming from -x.
 */
let _dsMat: THREE.MeshLambertMaterial | null = null;
const doubleSidedMat = () => (_dsMat ??= new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }));

const NE_DIGITS = '०१२३४५६७८९';
const neNum = (n: number) => String(n).replace(/[0-9]/g, (d) => NE_DIGITS[+d]);

const KHOLAS: [string, string][] = [
  ['माडी खोला', 'MADI KHOLA'],
  ['चेपे खोला', 'CHEPE KHOLA'],
  ['दरौंदी खोला', 'DARAUDI KHOLA'],
  ['रुद्रावती खोला', 'RUDRAWATI KHOLA'],
  ['आँधी खोला', 'ANDHI KHOLA'],
  ['मालेखु खोला', 'MALEKHU KHOLA'],
  ['सिर्दी खोला', 'SIRDI KHOLA'],
];

const SCHOOLS: [string, string][] = [
  ['श्री जनज्योति मा.वि.', 'SHREE JANAJYOTI SECONDARY SCHOOL'],
  ['श्री सरस्वती मा.वि.', 'SHREE SARASWATI SECONDARY SCHOOL'],
  ['श्री भगवती आ.वि.', 'SHREE BHAGAWATI BASIC SCHOOL'],
  ['श्री नवदुर्गा मा.वि.', 'SHREE NAVADURGA SECONDARY SCHOOL'],
];

/** Road-aligned frame at (s, d): world position (ground height) and yaw. */
function frame(path: RoadPath, s: number, d: number, onRoad = false): { pos: THREE.Vector3; yaw: number } {
  const i = path.idx(s);
  const out = { x: 0, z: 0 };
  let y: number;
  if (onRoad) {
    const p = path.pointAt(s, d, { x: 0, y: 0, z: 0 });
    out.x = p.x;
    out.z = p.z;
    y = p.y + 0.03;
  } else y = nearHeight(path, i, d, out);
  return { pos: new THREE.Vector3(out.x, y, out.z), yaw: -Math.atan2(path.tz[i], path.tx[i]) };
}

function placeAt<O extends THREE.Object3D>(obj: O, path: RoadPath, s: number, d: number, yawOff = 0, onRoad = false): O {
  const f = frame(path, s, d, onRoad);
  obj.position.copy(f.pos);
  obj.rotation.y = f.yaw + yawOff;
  return obj;
}

function shadowed<T extends THREE.Mesh>(m: T): T {
  m.castShadow = true;
  m.userData.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** Road sign on a post, valley side (the driver's side in Nepal), facing the bus. */
function roadSign(path: RoadPath, s: number, lines: { text: string; color?: string; size?: number }[], bg: string, border = '#111', w = 1.3, h = 0.85, side: 1 | -1 = -1): THREE.Group {
  const i = path.idx(s);
  const hw = path.width[i] * 0.5;
  const grp = new THREE.Group();
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.3, 0.08), new THREE.MeshLambertMaterial({ color: '#6d6d6d' }));
  post.position.y = 1.15;
  grp.add(post);
  const tex = textTexture(lines, bg, 256, Math.round((256 * h) / w), border);
  const board = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: tex }));
  board.position.set(-0.05, 2.3 + h / 2 - 0.3, 0);
  board.rotation.y = -Math.PI / 2;
  grp.add(board);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ color: '#8a8a8a' }));
  back.position.copy(board.position).x += 0.01;
  back.rotation.y = Math.PI / 2;
  grp.add(back);
  return placeAt(grp, path, s, side * (hw + 1.2));
}

/** Simple standing figure (worker, policeman, flagman). */
function figure(g: GeoBuilder, m: THREE.Matrix4, shirt: string, pants: string, hat: string | null, skin = '#9a6644') {
  const add = (geo: THREE.BufferGeometry, color: string, x: number, y: number, z: number) => g.add(geo, color, m.clone().multiply(new THREE.Matrix4().makeTranslation(x, y, z)));
  add(new THREE.BoxGeometry(0.14, 0.85, 0.16), pants, 0, 0.42, -0.1);
  add(new THREE.BoxGeometry(0.14, 0.85, 0.16), pants, 0, 0.42, 0.1);
  add(new THREE.BoxGeometry(0.26, 0.62, 0.42), shirt, 0, 1.15, 0);
  add(new THREE.BoxGeometry(0.1, 0.58, 0.1), shirt, 0, 1.12, -0.27);
  add(new THREE.BoxGeometry(0.1, 0.58, 0.1), shirt, 0, 1.12, 0.27);
  add(new THREE.IcosahedronGeometry(0.14, 0), skin, 0, 1.62, 0);
  if (hat) add(new THREE.CylinderGeometry(0.16, 0.17, 0.12, 8), hat, 0, 1.76, 0);
}

const T = (x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));

/** World matrix for a road-aligned frame at (s, d), times a local transform. */
/** Lower a placed footprint (half sizes hx, hz in its local frame) to the lowest ground under it. */
function sinkToGround(path: RoadPath, m: THREE.Matrix4, hx: number, hz: number) {
  const p = new THREE.Vector3();
  const base = new THREE.Vector3().setFromMatrixPosition(m);
  let lo = Infinity;
  for (const [x, z] of [[hx, hz], [hx, -hz], [-hx, hz], [-hx, -hz], [0, 0]]) {
    p.set(x, 0, z).applyMatrix4(m);
    lo = Math.min(lo, groundH(path, p.x, p.z, path.nearest(p.x, p.z, 60)?.i ?? 0));
  }
  if (lo < base.y) m.elements[13] -= base.y - lo;
}

function W(path: RoadPath, s: number, d: number, local = new THREE.Matrix4(), onRoad = false): THREE.Matrix4 {
  const f = frame(path, s, d, onRoad);
  return new THREE.Matrix4().compose(f.pos, new THREE.Quaternion().setFromEuler(new THREE.Euler(0, f.yaw, 0)), new THREE.Vector3(1, 1, 1)).multiply(local);
}

/** A strip painted on the road surface between s0..s1 across [dA, dB] (follows bumps). */
function roadDecal(path: RoadPath, s0: number, s1: number, dA: number, dB: number, tex: THREE.Texture, lift = 0.05): THREE.Mesh {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const steps = Math.max(2, Math.ceil((s1 - s0) / 0.5));
  for (let r = 0; r <= steps; r++) {
    const s = s0 + ((s1 - s0) * r) / steps;
    for (const [d, u] of [
      [dA, 0],
      [dB, 1],
    ] as [number, number][]) {
      const p = path.pointAt(s, d, { x: 0, y: 0, z: 0 });
      pos.push(p.x, p.y + lift, p.z);
      uv.push(u, r / steps);
    }
    if (r > 0) {
      const a = (r - 1) * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
  m.receiveShadow = true;
  return m;
}

const stripeCache = new Map<string, THREE.Texture>();
function stripes(kind: 'zebra' | 'hump'): THREE.Texture {
  let t = stripeCache.get(kind);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const g = c.getContext('2d')!;
  if (kind === 'zebra') {
    g.clearRect(0, 0, 128, 64);
    g.fillStyle = 'rgba(245,245,240,0.92)';
    for (let x = 4; x < 128; x += 16) g.fillRect(x, 0, 9, 64);
  } else {
    g.fillStyle = '#1d1d1d';
    g.fillRect(0, 0, 128, 64);
    g.fillStyle = '#ffd21f';
    for (let x = -64; x < 128; x += 24) {
      g.beginPath();
      g.moveTo(x, 64);
      g.lineTo(x + 12, 64);
      g.lineTo(x + 76, 0);
      g.lineTo(x + 64, 0);
      g.fill();
    }
  }
  t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  stripeCache.set(kind, t);
  return t;
}

// ---------------------------------------------------------------------------

export function decorateSetPieces(path: RoadPath, chunk: Chunk) {
  const cs0 = path.sOf(chunk.i0);
  const cs1 = path.sOf(chunk.i1);
  for (const sp of path.setPieces) {
    if (sp.s1 + 120 < cs0 || sp.s0 - 120 >= cs1) continue;
    const ctx: Ctx = { path, sp, chunk, cs0, cs1, inChunk: (s: number) => s >= cs0 && s < cs1, rng: new Rng(Math.floor(sp.s0) * 13 + 5) };
    BUILD[sp.kind]?.(ctx);
  }
}

interface Ctx {
  path: RoadPath;
  sp: SetPiece;
  chunk: Chunk;
  cs0: number;
  cs1: number;
  inChunk: (s: number) => boolean;
  rng: Rng;
}

const BUILD: Partial<Record<SetPiece['kind'], (c: Ctx) => void>> = {
  roadworks: buildRoadworks,
  landslide: buildLandslide,
  checkpost: buildCheckpost,
  overhang: buildOverhang,
  treeTunnel: buildTreeTunnel,
  ladder: buildLadder,
  school: buildSchool,
  bridge: buildBridgeSigns,
  haat: buildHaat,
};

function addGeo(c: Ctx, g: GeoBuilder, double = false) {
  if (!g.size) return; // nothing of this set piece falls in this chunk
  const geo = g.build();
  const m = shadowed(new THREE.Mesh(geo, double ? doubleSidedMat() : vertexColorMaterial()));
  c.chunk.near.add(m);
}

function maybeSign(c: Ctx, s: number, lines: { text: string; color?: string; size?: number }[], bg: string, border?: string, w?: number, h?: number) {
  if (c.inChunk(s)) c.chunk.near.add(roadSign(c.path, s, lines, bg, border, w, h));
}

// ---------------- road works ----------------
function buildRoadworks(c: Ctx) {
  const { path, sp, rng } = c;
  maybeSign(c, sp.s0 - 75, [{ text: 'सडक निर्माण', size: 34, color: '#111' }, { text: 'ROAD WORK AHEAD', size: 22, color: '#111' }], '#ff9f1c', '#111');
  maybeSign(c, sp.s0 - 35, [{ text: 'बिस्तारै', size: 36, color: '#c0392b' }, { text: 'SLOW · 20', size: 26, color: '#111' }], '#ffffff', '#c0392b', 1.0, 0.85);
  const g = new GeoBuilder();
  // cones along both edges
  for (let s = sp.s0 - 8; s <= sp.s1 + 8; s += 4.5) {
    if (!c.inChunk(s)) continue;
    const hw = path.widthAt(s) * 0.5;
    for (const side of [-1, 1]) {
      const m = W(path, s, side * (hw - 0.12), new THREE.Matrix4(), true);
      g.add(new THREE.CylinderGeometry(0.2, 0.2, 0.04, 8), '#222', m.clone().multiply(T(0, 0.02, 0)));
      g.add(new THREE.ConeGeometry(0.15, 0.62, 8), '#ff6a13', m.clone().multiply(T(0, 0.33, 0)));
      g.add(new THREE.CylinderGeometry(0.09, 0.11, 0.1, 8), '#f4f4f4', m.clone().multiply(T(0, 0.38, 0)));
    }
  }
  const mid = (sp.s0 + sp.s1) / 2;
  // excavator on the hill shoulder
  const ex = mid + 14;
  if (c.inChunk(ex)) {
    const hw = path.widthAt(ex) * 0.5;
    const m = W(path, ex, hw + 3.6, T(0, 0, 0, 0, 0.5, 0));
    sinkToGround(path, m, 2.2, 1.6); // tracks sit on the ground, never hang off a slope
    const Y = '#f2b705';
    g.add(new THREE.BoxGeometry(3.4, 0.7, 2.4), '#2a2a2a', m.clone().multiply(T(0, 0.35, 0)));
    g.add(new THREE.BoxGeometry(2.6, 1.0, 2.2), Y, m.clone().multiply(T(-0.3, 1.2, 0)));
    g.add(new THREE.BoxGeometry(1.1, 1.2, 1.0), Y, m.clone().multiply(T(0.5, 2.3, -0.5)));
    g.add(new THREE.BoxGeometry(0.9, 0.8, 0.05), '#9fc4d6', m.clone().multiply(T(0.5, 2.4, 0.02)));
    g.add(new THREE.BoxGeometry(2.6, 0.32, 0.32), Y, m.clone().multiply(T(2.0, 2.6, 0.4, 0, 0, 0.45)));
    g.add(new THREE.BoxGeometry(2.0, 0.28, 0.28), Y, m.clone().multiply(T(3.6, 2.2, 0.4, 0, 0, -0.9)));
    g.add(new THREE.BoxGeometry(0.8, 0.6, 0.9), '#444', m.clone().multiply(T(4.2, 1.2, 0.4, 0, 0, 0.3)));
  }
  // gravel heap and a stack of pipes
  const gh = mid - 18;
  if (c.inChunk(gh)) {
    const hw = path.widthAt(gh) * 0.5;
    g.add(new THREE.ConeGeometry(2.2, 1.5, 9), '#9c9384', W(path, gh, hw + 3, T(0, 0.7, 0)));
    for (let k = 0; k < 3; k++) g.add(new THREE.CylinderGeometry(0.3, 0.3, 3, 10), '#8a8f94', W(path, gh + 6, hw + 2.4 + k * 0.62, T(0, 0.3, 0, 0, 0, Math.PI / 2)));
  }
  // flagman at the start, workers with shovels
  if (c.inChunk(sp.s0 - 6)) {
    const hw = path.widthAt(sp.s0 - 6) * 0.5;
    const m = W(path, sp.s0 - 6, -(hw + 0.7), T(0, 0, 0, 0, -Math.PI / 2, 0));
    figure(g, m, '#ff7a00', '#2c3e50', '#ffd21f');
    g.add(new THREE.CylinderGeometry(0.02, 0.02, 1.1, 4), '#555', m.clone().multiply(T(0.25, 1.35, 0.3)));
    g.add(new THREE.CylinderGeometry(0.24, 0.24, 0.04, 14), '#d62828', m.clone().multiply(T(0.25, 1.95, 0.3, Math.PI / 2, 0, 0)));
  }
  for (let k = 0; k < 3; k++) {
    const s = mid - 20 + k * 16 + rng.range(-3, 3);
    if (!c.inChunk(s)) continue;
    const hw = path.widthAt(s) * 0.5;
    const m = W(path, s, hw + 1.4 + rng.range(0, 1.5), T(0, 0, 0, 0, rng.range(0, Math.PI * 2), 0));
    figure(g, m, rng.pick(['#ff7a00', '#2e86de', '#7f8c8d']), '#34495e', rng.chance(0.5) ? '#f4f4f4' : null);
    g.add(new THREE.CylinderGeometry(0.025, 0.025, 1.3, 4), '#6b4426', m.clone().multiply(T(0.3, 0.9, 0.2, 0, 0, 0.5)));
  }
  addGeo(c, g);
}

// ---------------- landslide ----------------
function buildLandslide(c: Ctx) {
  const { path, sp, rng } = c;
  maybeSign(c, sp.s0 - 80, [{ text: 'पहिरो क्षेत्र', size: 36, color: '#c0392b' }, { text: 'LANDSLIDE AREA', size: 22, color: '#111' }], '#ffd21f', '#c0392b');
  maybeSign(c, sp.s0 - 38, [{ text: 'बिस्तारै चलाउनुहोस्', size: 26, color: '#111' }, { text: 'DRIVE SLOWLY', size: 24, color: '#c0392b' }], '#ffffff', '#c0392b');
  const g = new GeoBuilder();
  const rock = activeMap().palette.rock;
  const mud = activeMap().palette.slide;
  // big boulders on the hill shoulder, smaller stones at the road edge
  for (let k = 0; k < 14; k++) {
    const s = rng.range(sp.s0 - 5, sp.s1 + 5);
    const big = k < 8;
    if (!c.inChunk(s)) continue;
    const hw = path.widthAt(s) * 0.5;
    const d = big ? hw + rng.range(1.2, 6) : hw - rng.range(0.1, 0.6);
    const r = big ? rng.range(0.6, 2.0) : rng.range(0.18, 0.4);
    g.add(lumpyRock(k % 5, 1).clone().scale(r, r, r), k % 3 ? rock : mud, W(path, s, d, T(0, r * 0.4, 0, 0, rng.range(0, 3), 0), !big));
  }
  // mud fans spilling down onto the road edge
  for (let s = sp.s0; s < sp.s1; s += 9) {
    if (!c.inChunk(s)) continue;
    const hw = path.widthAt(s) * 0.5;
    const geo = new THREE.IcosahedronGeometry(1, 1);
    geo.scale(4.5, 0.55, 2.2);
    g.add(geo, mud, W(path, s, hw + 1.2, T(0, 0.05, 0, 0, rng.range(-0.3, 0.3), 0)));
  }
  // a fallen tree
  const ft = (sp.s0 + sp.s1) / 2 + 10;
  if (c.inChunk(ft)) {
    const hw = path.widthAt(ft) * 0.5;
    g.add(new THREE.CylinderGeometry(0.22, 0.3, 7, 7), '#5a3b25', W(path, ft, hw + 3.5, T(0, 0.5, 0, 0.2, 0.6, Math.PI / 2 - 0.15)));
    g.add(new THREE.IcosahedronGeometry(1.4, 0), activeMap().palette.forest, W(path, ft + 3, hw + 1.8, T(0, 0.8, 0)));
  }
  addGeo(c, g);
}

// ---------------- police check post ----------------
function buildCheckpost(c: Ctx) {
  const { path, sp } = c;
  const booth = sp.at[0];
  maybeSign(c, booth - 95, [{ text: 'प्रहरी चेकपोस्ट', size: 34, color: '#fff' }, { text: 'POLICE CHECK POST AHEAD', size: 18, color: '#fff' }], '#1f4fa0', '#ffffff', 1.5, 0.85);
  maybeSign(c, booth - 32, [{ text: 'रोक्नुहोस्', size: 40, color: '#fff' }, { text: 'STOP', size: 34, color: '#fff' }], '#c0392b', '#ffffff', 1.0, 0.9);
  const g = new GeoBuilder();
  if (c.inChunk(booth)) {
    const hw = path.widthAt(booth) * 0.5;
    // booth (hill side)
    const m = W(path, booth + 3, hw + 2.6);
    g.add(new THREE.BoxGeometry(2.8, 0.2, 2.6), '#8d8780', m.clone().multiply(T(0, 0.1, 0)));
    g.add(new THREE.BoxGeometry(2.4, 2.3, 2.2), '#e9eef2', m.clone().multiply(T(0, 1.35, 0)));
    g.add(new THREE.BoxGeometry(2.45, 0.5, 2.25), '#1f4fa0', m.clone().multiply(T(0, 0.45, 0)));
    g.add(new THREE.BoxGeometry(1.4, 0.8, 0.05), '#9fc4d6', m.clone().multiply(T(0, 1.6, -1.12)));
    g.add(new THREE.BoxGeometry(3.2, 0.15, 3.0), '#1f4fa0', m.clone().multiply(T(0, 2.6, -0.1, 0.06, 0, 0)));
    // barrier: post + raised red/white boom
    const bm = W(path, booth, hw + 0.5);
    g.add(new THREE.BoxGeometry(0.3, 1.1, 0.3), '#555', bm.clone().multiply(T(0, 0.55, 0)));
    const boom = bm.clone().multiply(T(0, 1.05, 0, 1.25, 0, 0));
    for (let k = 0; k < 8; k++) g.add(new THREE.BoxGeometry(0.12, 0.12, 0.62), k % 2 ? '#ffffff' : '#d62828', boom.clone().multiply(T(0, 0, -0.32 - k * 0.62)));
    // striped drums and sandbags at both edges
    for (const side of [-1, 1]) {
      const dm = W(path, booth - 8, side * (hw + 0.5));
      g.add(new THREE.CylinderGeometry(0.3, 0.3, 0.9, 10), '#d62828', dm.clone().multiply(T(0, 0.45, 0)));
      g.add(new THREE.CylinderGeometry(0.31, 0.31, 0.2, 10), '#ffffff', dm.clone().multiply(T(0, 0.55, 0)));
      for (let k = 0; k < 4; k++) g.add(new THREE.BoxGeometry(0.6, 0.25, 0.4), '#b8a27a', dm.clone().multiply(T(1.0 + (k % 2) * 0.6, 0.13 + Math.floor(k / 2) * 0.25, 0)));
    }
    // policeman at the road edge, facing the traffic
    figure(g, W(path, booth - 5, hw + 0.4, T(0, 0, 0, 0, Math.PI, 0)), '#2c5aa0', '#1f3a66', '#1f3a66');
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(2.2, 0.55),
      new THREE.MeshLambertMaterial({ map: textTexture([{ text: 'नेपाल प्रहरी · NEPAL POLICE', size: 22, color: '#fff' }], '#1f4fa0', 256, 64, '#ffffff') }),
    );
    sign.applyMatrix4(m.clone().multiply(T(0, 2.95, -1.2, 0, Math.PI, 0)));
    c.chunk.near.add(sign);
  }
  addGeo(c, g);
}

// ---------------- rock overhang ----------------
function buildOverhang(c: Ctx) {
  const { path, sp } = c;
  maybeSign(c, sp.s0 - 70, [{ text: 'ढुङ्गा खस्न सक्छ', size: 30, color: '#111' }, { text: 'FALLING ROCKS', size: 26, color: '#c0392b' }], '#ffd21f', '#111');
  const a = Math.max(sp.s0 - 18, c.cs0);
  const b = Math.min(sp.s1 + 18, c.cs1);
  if (b <= a) return;
  const rockC = new THREE.Color(activeMap().palette.rock);
  const dark = rockC.clone().multiplyScalar(0.62);
  const moss = new THREE.Color('#4f6b3a');
  const STEP = 2;
  const first = Math.floor(a / STEP) * STEP;
  const rows: { p: THREE.Vector3[]; c: THREE.Color[] }[] = [];
  for (let s = first; s <= b + STEP; s += STEP) {
    const i = path.idx(s);
    const hw = path.width[i] * 0.5;
    const y0 = path.py[i];
    // how far the lip reaches over the road (tapers in/out at the ends)
    const t = Math.min(1, Math.max(0, Math.min(s - (sp.s0 - 18), sp.s1 + 18 - s) / 16));
    const n = (k: number) => fbm2(s * 0.08, k * 1.7, 2);
    const lip = hw - 0.4 - t * (hw * 1.25 + 0.6 * n(1));
    const prof: [number, number, THREE.Color][] = [
      [hw + 0.7, -0.2, rockC],
      [hw + 0.5 + 0.3 * n(2), 3.0, rockC],
      [hw - 0.2 + 0.4 * n(3) - t * 0.6, 5.2, dark],
      [lip, 6.1 + 0.5 * n(4), dark],
      [lip + 0.4, 7.3 + 0.4 * n(5), rockC],
      [hw + 3.5, 9.6 + n(6), rockC],
      [hw + 9, 12.5, moss],
    ];
    const p: THREE.Vector3[] = [];
    const cols: THREE.Color[] = [];
    for (const [d, h, col] of prof) {
      const w = path.pointAt(s, d, { x: 0, y: 0, z: 0 });
      p.push(new THREE.Vector3(w.x, y0 + h, w.z));
      cols.push(col);
    }
    rows.push({ p, c: cols });
  }
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const per = rows[0].p.length;
  rows.forEach((r, ri) => {
    r.p.forEach((v, k) => {
      pos.push(v.x, v.y, v.z);
      const cc = r.c[k];
      const j = 0.9 + 0.2 * (((ri * 7 + k * 13) % 5) / 5);
      col.push(cc.r * j, cc.g * j, cc.b * j);
    });
    if (ri > 0) {
      const A = (ri - 1) * per;
      const B = ri * per;
      for (let k = 0; k < per - 1; k++) idx.push(A + k, B + k, A + k + 1, A + k + 1, B + k, B + k + 1);
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  c.chunk.near.add(shadowed(new THREE.Mesh(geo, doubleSidedMat())));
  // ferns hanging from the lip
  const g = new GeoBuilder();
  for (let s = Math.ceil(a / 5) * 5; s < b; s += 5) {
    if (s < sp.s0 || s > sp.s1) continue;
    const i = path.idx(s);
    const hw = path.width[i] * 0.5;
    const geoF = new THREE.ConeGeometry(0.35, 1.2, 5);
    geoF.rotateX(Math.PI);
    g.add(geoF, '#3f6b2a', W(path, s, hw - 0.4 - (hw * 1.25) * 0.9, T(0, 0, 0), true).multiply(T(0, 5.6, 0)));
  }
  addGeo(c, g);
}

// ---------------- tree tunnel ----------------
function buildTreeTunnel(c: Ctx) {
  const { path, sp, rng } = c;
  const g = new GeoBuilder();
  const leaf = new THREE.Color(activeMap().palette.forest);
  for (let s = sp.s0; s <= sp.s1; s += rng.range(5, 8)) {
    for (const side of [-1, 1] as const) {
      const ss = s + rng.range(-1.5, 1.5) + (side > 0 ? 3 : 0);
      if (!c.inChunk(ss)) continue;
      const hw = path.widthAt(ss) * 0.5;
      const d = side * (hw + rng.range(0.9, 1.8));
      const H = rng.range(6.5, 9);
      const lean = -side * rng.range(0.16, 0.28); // lean over the road
      const m = W(path, ss, d, T(0, 0, 0, lean, 0, 0));
      g.add(new THREE.CylinderGeometry(0.22, 0.36, H, 7), '#4a3524', m.clone().multiply(T(0, H / 2, 0)));
      const shade = () => leaf.clone().multiplyScalar(rng.range(0.7, 1.1)).getStyle();
      g.add(new THREE.IcosahedronGeometry(1, 1).scale(2.6, 1.6, 2.6), shade(), m.clone().multiply(T(0, H, 0)));
      // branch reaching across the road
      g.add(new THREE.IcosahedronGeometry(1, 1).scale(2.4, 1.3, 2.8), shade(), m.clone().multiply(T(rng.range(-1, 1), H + 0.2, -side * rng.range(2.2, 3.4))));
      g.add(new THREE.IcosahedronGeometry(1, 0).scale(1.6, 1.2, 1.6), shade(), m.clone().multiply(T(0, H * 0.65, side * 0.9)));
    }
  }
  addGeo(c, g, true);
}

// ---------------- ghumti ladder ----------------
function buildLadder(c: Ctx) {
  const { path, sp } = c;
  const n = sp.at.length;
  maybeSign(c, sp.s0 - 60, [{ text: `अगाडि ${neNum(n)} घुम्ती`, size: 34, color: '#111' }, { text: `${n} HAIRPIN BENDS AHEAD`, size: 20, color: '#111' }], '#ffd21f', '#111', 1.4, 0.85);
  sp.at.forEach((apex, k) => {
    const turnRight = path.curvAt(apex) > 0;
    // numbered sign before each ghumti
    maybeSign(c, apex - 32, [{ text: `घुम्ती नं. ${neNum(k + 1)}`, size: 34, color: '#fff' }, { text: `HAIRPIN ${k + 1}/${n}`, size: 24, color: '#ffd21f' }], '#1d6f42', '#ffffff', 1.1, 0.75);
    // chevron boards on the outside of the bend
    const tex = textTexture([{ text: turnRight ? '❯ ❯ ❯' : '❮ ❮ ❮', size: 64, color: '#111' }], '#ffd21f', 192, 128, '#111');
    const mat = new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide });
    for (const off of [-12, -6, 0, 6, 12]) {
      const s = apex + off;
      if (!c.inChunk(s)) continue;
      const hw = path.widthAt(s) * 0.5;
      const d = (turnRight ? -1 : 1) * (hw + 0.9);
      const grp = new THREE.Group();
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.4, 0.07), new THREE.MeshLambertMaterial({ color: '#666' }));
      post.position.y = 0.7;
      const board = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 0.5), mat);
      board.position.y = 1.35;
      board.rotation.y = -Math.PI / 2;
      grp.add(post, board);
      c.chunk.near.add(placeAt(grp, path, s, d));
    }
  });
}

// ---------------- school zone ----------------
function buildSchool(c: Ctx) {
  const { path, sp, rng } = c;
  const mid = (sp.s0 + sp.s1) / 2;
  maybeSign(c, sp.s0 - 60, [{ text: 'विद्यालय क्षेत्र', size: 32, color: '#111' }, { text: 'SCHOOL ZONE · SLOW', size: 22, color: '#c0392b' }], '#ffd21f', '#111');
  maybeSign(c, sp.at[0] - 25, [{ text: 'गतिअवरोधक', size: 30, color: '#111' }, { text: 'SPEED BREAKER', size: 22, color: '#111' }], '#ffffff', '#c0392b');
  // speed breakers and the zebra crossing painted on the road
  for (const h of sp.at) {
    if (!c.inChunk(h)) continue;
    const hw = path.widthAt(h) * 0.5;
    c.chunk.near.add(roadDecal(path, h - 2.1, h + 2.1, -hw, hw, stripes('hump'), 0.06));
  }
  if (c.inChunk(mid)) {
    const hw = path.widthAt(mid) * 0.5;
    c.chunk.near.add(roadDecal(path, mid - 1.6, mid + 1.6, -hw + 0.2, hw - 0.2, stripes('zebra'), 0.05));
  }
  // the school building, set back on the hill side behind a wall
  const g = new GeoBuilder();
  const bs = mid + 6;
  if (c.inChunk(bs)) {
    const hw = path.widthAt(bs) * 0.5;
    const m = W(path, bs, hw + 11);
    g.add(new THREE.BoxGeometry(16, 6.4, 6.4), '#8d8780', m.clone().multiply(T(0, -3, 0))); // stone foundation into the slope
    g.add(new THREE.BoxGeometry(16, 0.4, 6), '#a39a8c', m.clone().multiply(T(0, 0.2, 0)));
    g.add(new THREE.BoxGeometry(15, 3.0, 5.4), '#f1ece0', m.clone().multiply(T(0, 1.9, 0)));
    g.add(new THREE.BoxGeometry(15.05, 0.9, 5.45), '#2e6fb5', m.clone().multiply(T(0, 0.85, 0)));
    for (let k = 0; k < 5; k++) {
      g.add(new THREE.BoxGeometry(1.0, 1.9, 0.06), '#7a4a2a', m.clone().multiply(T(-6 + k * 3, 1.35, -2.73)));
      g.add(new THREE.BoxGeometry(1.0, 0.9, 0.06), '#9fc4d6', m.clone().multiply(T(-4.5 + k * 3, 2.1, -2.73)));
    }
    g.add(new THREE.BoxGeometry(16, 0.12, 6.6), '#3d6fa8', m.clone().multiply(T(0, 3.6, -0.3, 0.12, 0, 0)));
    // boundary wall with a gate gap, flag pole
    for (const x of [-7, 7]) g.add(new THREE.BoxGeometry(5.5, 1.2, 0.3), '#e8e1d2', m.clone().multiply(T(x - Math.sign(x) * -0.5, 0.6, -6.5)));
    g.add(new THREE.CylinderGeometry(0.05, 0.05, 6, 6), '#bbb', m.clone().multiply(T(-2.5, 3, -5)));
    g.add(new THREE.ConeGeometry(0.5, 1.1, 3).rotateZ(Math.PI / 2), '#c8102e', m.clone().multiply(T(-1.95, 5.4, -5)));
    const board = new THREE.Mesh(
      new THREE.PlaneGeometry(7, 1.1),
      new THREE.MeshLambertMaterial({ map: textTexture([{ text: SCHOOLS[Math.floor(sp.s0) % SCHOOLS.length][0], size: 28, color: '#fff' }, { text: SCHOOLS[Math.floor(sp.s0) % SCHOOLS.length][1], size: 15, color: '#ffd21f' }], '#1f4fa0', 384, 64, '#ffffff') }),
    );
    board.applyMatrix4(m.clone().multiply(T(0, 3.1, -2.85, 0, Math.PI, 0)));
    c.chunk.near.add(board);
  }
  addGeo(c, g);
  // children in the yard and at the crossing
  for (let k = 0; k < 9; k++) {
    const s = mid + rng.range(-10, 14);
    if (!c.inChunk(s)) continue;
    const hw = path.widthAt(s) * 0.5;
    const p = new Person(rng);
    p.group.scale.setScalar(rng.range(0.6, 0.75));
    const d = k < 3 ? hw + rng.range(0.8, 2) : hw + rng.range(5, 9);
    placeAt(p.group, path, s, d, rng.range(-Math.PI, Math.PI));
    c.chunk.near.add(p.group);
  }
}

// ---------------- khola bridge (the bridge itself is built in water.ts) ----------------
function buildBridgeSigns(c: Ctx) {
  const { sp } = c;
  const [ne, en] = KHOLAS[Math.floor(sp.s0) % KHOLAS.length];
  maybeSign(c, sp.at[0] - 70, [{ text: 'अगाडि पुल', size: 34, color: '#111' }, { text: 'NARROW BRIDGE AHEAD', size: 20, color: '#111' }], '#ffd21f', '#111');
  maybeSign(c, sp.at[0] - 36, [{ text: ne, size: 34, color: '#fff' }, { text: en, size: 22, color: '#fff' }], '#1d6f42', '#ffffff', 1.4, 0.8);
}

// ---------------- haat bazaar ----------------
function buildHaat(c: Ctx) {
  const { path, sp, rng } = c;
  maybeSign(c, sp.s0 - 70, [{ text: 'हाट बजार', size: 38, color: '#fff' }, { text: 'WEEKLY HAAT MARKET', size: 20, color: '#ffd21f' }], '#8e44ad', '#ffffff');
  const g = new GeoBuilder();
  const tarps = ['#2e86de', '#e67e22', '#c0392b', '#16a085', '#f1c40f', '#8e44ad'];
  const goods = ['#e74c3c', '#f39c12', '#27ae60', '#f1c40f', '#d35400', '#7f8c8d', '#ecf0f1'];
  for (let s = sp.s0; s <= sp.s1; s += rng.range(6, 9)) {
    for (const side of [-1, 1] as const) {
      if (rng.chance(0.25)) continue;
      const ss = s + rng.range(-1, 1);
      if (!c.inChunk(ss)) continue;
      const hw = path.widthAt(ss) * 0.5;
      const m = W(path, ss, side * (hw + 2.4));
      // tarp on four poles, low table of goods
      for (const [x, z] of [
        [-1.3, -1.1],
        [1.3, -1.1],
        [-1.3, 1.1],
        [1.3, 1.1],
      ])
        g.add(new THREE.CylinderGeometry(0.04, 0.04, 2.2, 4), '#6b4426', m.clone().multiply(T(x, 1.1, z)));
      g.add(new THREE.BoxGeometry(3.0, 0.06, 2.6), rng.pick(tarps), m.clone().multiply(T(0, 2.25, 0, side * 0.12, 0, 0)));
      g.add(new THREE.BoxGeometry(2.4, 0.5, 1.4), '#7a5a3a', m.clone().multiply(T(0, 0.25, -side * 0.2)));
      for (let q = 0; q < 6; q++) g.add(new THREE.IcosahedronGeometry(rng.range(0.15, 0.3), 0), rng.pick(goods), m.clone().multiply(T(-0.9 + q * 0.36, 0.6, -side * 0.2 + rng.range(-0.3, 0.3))));
    }
  }
  // goats wandering about
  for (let k = 0; k < 4; k++) {
    const s = rng.range(sp.s0, sp.s1);
    if (!c.inChunk(s)) continue;
    const hw = path.widthAt(s) * 0.5;
    const m = W(path, s, rng.pick([-1, 1]) * (hw + rng.range(0.3, 1.2)), T(0, 0, 0, 0, rng.range(0, 6), 0));
    const col = rng.pick(['#3b2a20', '#f2efe6', '#8a6a4a']);
    g.add(new THREE.BoxGeometry(0.9, 0.45, 0.35), col, m.clone().multiply(T(0, 0.6, 0)));
    g.add(new THREE.BoxGeometry(0.3, 0.3, 0.25), col, m.clone().multiply(T(0.55, 0.85, 0)));
    for (const [x, z] of [
      [-0.35, -0.12],
      [0.35, -0.12],
      [-0.35, 0.12],
      [0.35, 0.12],
    ])
      g.add(new THREE.BoxGeometry(0.07, 0.4, 0.07), col, m.clone().multiply(T(x, 0.2, z)));
  }
  addGeo(c, g);
  // shoppers and sellers
  for (let k = 0; k < 14; k++) {
    const s = rng.range(sp.s0, sp.s1);
    if (!c.inChunk(s)) continue;
    const hw = path.widthAt(s) * 0.5;
    const p = new Person(rng);
    placeAt(p.group, path, s, rng.pick([-1, 1]) * (hw + rng.range(0.4, 3.5)), rng.range(-Math.PI, Math.PI));
    c.chunk.near.add(p.group);
  }
  // banner across the road
  const bn = sp.s0 - 4;
  if (c.inChunk(bn)) {
    const hw = path.widthAt(bn) * 0.5;
    const grp = new THREE.Group();
    for (const side of [-1, 1]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 6, 6), new THREE.MeshLambertMaterial({ color: '#6b4426' }));
      pole.position.set(0, 3, side * (hw + 0.6));
      grp.add(pole);
    }
    const ban = new THREE.Mesh(
      new THREE.PlaneGeometry(hw * 2 + 0.8, 0.9),
      new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, map: textTexture([{ text: 'हाट बजारमा स्वागत छ · WELCOME TO THE HAAT', size: 22, color: '#fff' }], '#c0392b', 512, 64, '#ffd21f') }),
    );
    ban.position.set(0, 5.3, 0);
    ban.rotation.y = -Math.PI / 2;
    grp.add(ban);
    c.chunk.near.add(placeAt(grp, path, bn, 0, 0, true));
  }
}
