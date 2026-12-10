import * as THREE from 'three';
import type { RoadPath } from '../road/RoadPath';
import { clamp, fbm2, lerp, smoothstep } from '../utils/noise';
import { activeMap } from '../game/maps';

/**
 * Terrain = two layers built per road chunk:
 *  - NEAR layer: exact ribbon hugging the road (cut hillside, ditch, valley drop,
 *    terraces, village ledges).
 *  - FAR layer: wide ribbon around a heavily smoothed "valley axis": the big
 *    mountainside above, the deep valley with the river and the opposite bank.
 * Heights are always min(own profile, profile from the nearest road point), which
 * makes overlapping hairpin arms carve consistently (a heightfield in disguise).
 */

/** Riverbed depth under the long bridges on the plains. */
export const CROSS_DEPTH = 3.4;

export const NEAR_HILL_E = [0, 0.7, 1.15, 1.6, 2.6, 4, 6, 8.5, 11.5, 15, 19, 24, 30, 37, 45, 54, 64];
export const NEAR_VALLEY_E = (() => {
  const a = [0, 1.3, 2.6, 4, 5.5];
  for (let e = 7; e <= 76; e += 3) a.push(e);
  return a;
})();
const FAR_D = [-950, -760, -600, -480, -400, -340, -300, -275, -258, -245, -233, -222, -210, -195, -175, -150, -120, -95, -70, -45, -20, 5, 30, 60, 95, 140, 195, 260, 340, 440, 560, 700, 860];

const NEAR_ROW_STEP = 2;
const FAR_ROW_STEP = 8;

/** Nominal cross-section profile relative to road sample i (any distance), with chowk lanes cut in. */
export function profile(path: RoadPath, i: number, d: number): number {
  let h = profileRaw(path, i, d);
  // road works: the crew has cut a flat bench into the hillside for the excavator and materials
  if (d > 0 && d < path.width[i] * 0.5 + 16) {
    const sp = path.pieceAt(path.sOf(i), 24);
    if (sp && sp.kind === 'roadworks') {
      const hw = path.width[i] * 0.5;
      const e = d - hw;
      const sIn = Math.max(sp.s0 - 12 - path.sOf(i), path.sOf(i) - sp.s1 - 12, 0); // metres outside the span (blends out by 22 m)
      const w = (1 - smoothstep(0, 10, sIn)) * (1 - smoothstep(9, 15, e));
      if (w > 0 && e > 0) h = lerp(h, path.py[i] - 0.06, w);
    }
  }
  const ck = path.chowkNear(i);
  if (!ck || (ck.side !== 0 && Math.sign(d) !== ck.side)) return h;
  const hw = path.width[i] * 0.5;
  const e = Math.abs(d) - hw;
  if (e <= 0) return h;
  const lane = laneHeight(path, ck, e);
  // flat lane bed, banks blending into the natural ground; the lane fades out past its end
  const ds = Math.abs(path.sOf(i) - ck.s);
  // the lane ends in a hamlet yard: wider flat ground near the end, carried past it for the end house
  const half = ck.laneW / 2 + HAMLET_HALF * smoothstep(ck.len - 16, ck.len - 8, e);
  const w = (1 - smoothstep(half + 0.4, half + 6, ds)) * (1 - smoothstep(ck.len + HAMLET_DEPTH, ck.len + HAMLET_DEPTH + 10, e));
  return w > 0 ? lerp(h, lane, w) : h;
}

/** Extra flat half-width (m) of the hamlet yard at a chowk lane's end, and how far past the end it reaches. */
export const HAMLET_HALF = 9;
export const HAMLET_DEPTH = 14;

/** Height of a chowk lane bed at e metres from the road edge. */
export function laneHeight(path: RoadPath, ck: { s: number; grade: number; len: number }, e: number): number {
  const y0 = path.heightAt(ck.s);
  // level for the first few metres (the junction apron), then the lane's grade
  const run = Math.max(0, Math.min(e, ck.len) - 4); // level yard from the lane end on
  return y0 - 0.04 + ck.grade * run;
}

function profileRaw(path: RoadPath, i: number, d: number): number {
  const y0 = path.py[i];
  const hw = path.width[i] * 0.5;
  const v = path.villageMask[i];
  const s = path.sOf(i);
  if (d >= 0) {
    const e = d - hw;
    if (e < 0) return y0;
    if (e < 0.7) return y0 - 0.05;
    if (e < 1.6) return y0 - 0.05 - 0.38 * Math.sin((Math.PI * (e - 0.7)) / 0.9);
    let ee = Math.max(0, e - 1.6 - v * 12);
    ee = Math.min(ee, 170);
    const slope = activeMap().hillSlope - 0.55 * v - 0.25 * path.slideMask[i];
    let rise = slope * ee - 0.0032 * ee * ee;
    // ridge legs: a small bank then the ground falls away on this side too
    const hs = path.hillScale[i];
    if (hs < 0.999) rise = rise * hs + (1 - hs) * (1.2 + 0.3 * ee - 0.012 * ee * ee);
    // plains: flat fields stretching away (just a little noise)
    const pl = path.plainMask[i];
    if (pl > 0.001) rise = lerp(rise, 0.1 + fbm2(s * 0.02, ee * 0.03 + 5.5, 2) * Math.min(ee * 0.03, 0.6), pl);
    const cut = Math.max(activeMap().cliffCut, path.cutMask[i]) * (1 - v) * (1 - pl);
    if (cut > 0) {
      // road blasted into conglomerate: a near-vertical rock face, then scree above
      const cutH = 5 + 5 * (0.5 + 0.5 * fbm2(s * 0.012, 3.1, 2));
      const cutW = cutH / 4.5;
      const rc = Math.min(ee, cutW) * (cutH / cutW) + Math.max(0, ee - cutW) * slope * 0.85 - 0.0025 * ee * ee;
      rise = lerp(rise, rc, cut);
    }
    const n = fbm2(s * 0.03, ee * 0.06 + 11.3, 3) * Math.min(ee * 0.35, 10) * (1 - 0.6 * path.slideMask[i]) * (1 - 0.95 * pl);
    return y0 - 0.05 + rise + n - CROSS_DEPTH * path.crossMask[i] * Math.min(1, e / 1.5);
  }
  const e = -d - hw;
  if (e < 1.3) return y0 - 0.05;
  const ee = Math.max(0, e - 1.3 - v * 11);
  const t = path.terraceMask[i];
  const slope = lerp(activeMap().valleySlope * (1 + 0.6 * path.cutMask[i]), 0.52, t);
  let drop = slope * ee + fbm2(s * 0.025, ee * 0.05 + 4.1, 3) * Math.min(ee * 0.25, 7) * (1 - t * 0.8);
  if (t > 0.02 && ee > 1) {
    const stepH = 2.3;
    const q = Math.floor(drop / stepH) * stepH;
    drop = lerp(drop, q, t);
  }
  let h = y0 - 0.05 - drop - CROSS_DEPTH * path.crossMask[i] * Math.min(1, e / 1.5);
  h = Math.max(h, path.riverY[i] + (path.floorMask[i] > 0.5 ? 0.3 : 4));
  return h;
}

/** Height from the nearest road point anywhere (carving). +Infinity if far from road. */
export function carve(path: RoadPath, x: number, z: number, radius = 130): number {
  const nr = path.nearest(x, z, radius);
  if (!nr) return Infinity;
  // rises steeply before the search radius so min(farSmooth, carve) stays continuous
  return profile(path, nr.i, nr.d) + Math.max(0, nr.dist - 75) * 9;
}

/** Far-layer smooth surface at far-axis sample iF, lateral dF. */
export function farSmooth(path: RoadPath, iF: number, dF: number): number {
  return farSmoothRaw(path, iF, dF) - CROSS_DEPTH * path.crossMask[iF];
}

function farSmoothRaw(path: RoadPath, iF: number, dF: number): number {
  const y0 = path.fy[iF];
  const s = path.sOf(iF);
  if (dF >= 0) {
    const mountain =
      y0 - 22 + 1.0 * dF + 0.00085 * dF * dF +
      70 * Math.sin(s / 260 + dF / 410) * smoothstep(60, 320, dF) +
      fbm2(s / 150, dF / 150 + 2.2, 3) * Math.min(dF * 0.16, 48);
    const plf = path.plainFar[iF];
    const hs = path.hillScaleFar[iF];
    if (plf > 0.001) {
      const flat = y0 - 1.3 + fbm2(s / 200, dF / 200 + 2.2, 2) * Math.min(dF * 0.01, 3) + smoothstep(500, 860, dF) * 40; // Churia foothills far off
      if (plf > 0.999) return flat;
      return lerp(hs > 0.999 ? mountain : lerp(y0 - 8 - 0.42 * dF, mountain, Math.min(1, hs)), flat, plf);
    }
    if (hs > 0.999) return mountain;
    // ridge road: the far side falls away into the next valley
    const fall = y0 - 8 - 0.42 * dF + 0.00012 * dF * dF + fbm2(s / 150, dF / 150 + 2.2, 3) * Math.min(dF * 0.1, 30);
    return lerp(fall, mountain, Math.min(1, hs));
  }
  const e = -dF;
  const rE = path.riverE[iF];
  const rY = path.riverY[iF];
  const V = activeMap().valley;
  const fl = path.floorMask[iF];
  const flatBed = Math.max(V.bedHalf, 45);
  const floorH = () => {
    // wide valley floor: flats right below the road, then the valley wall
    if (e < rE + flatBed) return rY + 0.3 + fbm2(s / 45, e / 30, 2) * 0.9;
    const ee = e - rE - flatBed;
    return rY + V.bankSlope * ee + 0.0006 * ee * ee + fbm2(s / 150, ee / 140 + 3.3, 3) * Math.min(ee * 0.2, 90);
  };
  if (fl > 0.98) return floorH();
  const g = gorgeH(path, s, e, rE, rY, y0, V.bedHalf);
  return fl < 0.02 ? g : lerp(g, floorH(), fl);
}

function gorgeH(path: RoadPath, s: number, e: number, rE: number, rY: number, y0: number, bed: number): number {
  void path;
  const a = rE - bed;
  if (e < a) {
    const t = e / a;
    const top = y0 - 26;
    return top - (top - rY) * (1 - Math.pow(1 - t, 1.7)) + fbm2(s / 120, e / 110 + 7.7, 3) * Math.min(e * 0.12, 20) * (1 - t);
  }
  if (e < rE + bed) return rY + Math.max(0, Math.abs(e - rE) - (bed - 4)) * 0.6 + (bed > 30 ? fbm2(s / 40, e / 25, 2) * 0.8 : 0);
  const ee = e - rE - bed;
  return rY + 2.4 + 0.45 * ee + 0.0001 * ee * ee + fbm2(s / 170, ee / 160 + 3.3, 3) * Math.min(ee * 0.16, 55);
}

export function farHeightAt(path: RoadPath, x: number, z: number, hint: number): number {
  const p = path.projectFar(x, z, hint);
  const fs = farSmooth(path, p.i, p.d);
  return Math.min(fs, carve(path, x, z));
}

const _p = { x: 0, z: 0 };

/** Height of the NEAR terrain at nominal (i, d) — same value the mesh uses. */
export function nearHeight(path: RoadPath, i: number, d: number, outXZ?: { x: number; z: number }): number {
  const w = path.nearWorld(i, d, outXZ ?? _p);
  // heights follow the *effective* (compressed) offset so tight bends never form walls
  let h = profile(path, i, path.effOffset(i, d));
  const hw = path.width[i] * 0.5;
  const e = Math.abs(d) - hw;
  if (e > 5) {
    if (path.hasNeighbourArm(i)) h = Math.min(h, carve(path, w.x, w.z, 110));
    const b0 = d > 0 ? 28 : 34;
    const b1 = d > 0 ? NEAR_HILL_E[NEAR_HILL_E.length - 1] : NEAR_VALLEY_E[NEAR_VALLEY_E.length - 1];
    const bt = smoothstep(b0, b1, e);
    if (bt > 0) h = lerp(h, farHeightAt(path, w.x, w.z, i) - 0.8, bt);
  }
  return h;
}

// ---------- colours ----------
const C_DIRT = new THREE.Color();
const C_GRASS_A = new THREE.Color();
const C_GRASS_B = new THREE.Color();
const C_FOREST = new THREE.Color();
const C_ROCK = new THREE.Color();
const C_SLIDE = new THREE.Color();
const C_RICE = new THREE.Color();
const C_MILLET = new THREE.Color();
const C_RISER = new THREE.Color();
const C_LEDGE = new THREE.Color();
const C_GRAVEL = new THREE.Color();
const C_SNOW = new THREE.Color();
const C_WETROCK = new THREE.Color();
const C_FAR_A = new THREE.Color();
const C_FAR_B = new THREE.Color();
const tmpC = new THREE.Color();
let paletteFor = '';
/** Copy the active map's palette into the shared colour objects. */
function syncPalette() {
  const m = activeMap();
  if (paletteFor === m.id) return;
  paletteFor = m.id;
  const P = m.palette;
  C_DIRT.set(P.dirt);
  C_GRASS_A.set(P.grassA);
  C_GRASS_B.set(P.grassB);
  C_FOREST.set(P.forest);
  C_ROCK.set(P.rock);
  C_SLIDE.set(P.slide);
  C_RICE.set(P.fieldA);
  C_MILLET.set(P.fieldB);
  C_RISER.set(P.riser);
  C_LEDGE.set(P.ledge);
  C_GRAVEL.set(P.gravel);
  C_SNOW.set(P.snow);
  C_WETROCK.set(P.wetRock);
  C_FAR_A.set(P.farA);
  C_FAR_B.set(P.farB);
}

export function buildNearTerrain(path: RoadPath, i0: number, i1: number): THREE.BufferGeometry {
  syncPalette();
  const rk = activeMap().rockiness;
  const rockT = 0.62 + 0.08 * (rk - 1);
  const rows: number[] = [];
  for (let i = i0; i < i1; i += NEAR_ROW_STEP) rows.push(i);
  rows.push(Math.min(i1, path.n - 1));
  const sides: { list: number[]; sign: number }[] = [
    { list: NEAR_HILL_E, sign: 1 },
    { list: NEAR_VALLEY_E, sign: -1 },
  ];
  const pos: number[] = [];
  const meta: number[] = []; // per vertex: sign*e, row i
  const idx: number[] = [];
  const out = { x: 0, z: 0 };
  let base = 0;
  for (const side of sides) {
    const cols = side.list.length;
    for (const i of rows) {
      const hw = path.width[i] * 0.5;
      for (let c = 0; c < cols; c++) {
        const e = side.list[c];
        const d = side.sign * (hw + e);
        const h = nearHeight(path, i, d, out);
        pos.push(out.x, h, out.z);
        meta.push(side.sign * e, i);
      }
    }
    for (let r = 0; r < rows.length - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const a = base + r * cols + c;
        const b = a + 1;
        const cc = a + cols;
        const dd = cc + 1;
        // winding so normals face up for both sides
        if (side.sign > 0) idx.push(a, b, cc, b, dd, cc);
        else idx.push(a, cc, b, b, cc, dd);
      }
    }
    base += rows.length * cols;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // colours
  const nrm = g.attributes.normal as THREE.BufferAttribute;
  const col = new Float32Array(pos.length);
  for (let v = 0; v < pos.length / 3; v++) {
    const se = meta[v * 2];
    const i = meta[v * 2 + 1];
    const e = Math.abs(se);
    const ny = nrm.getY(v);
    const s = path.sOf(i);
    const nz = fbm2(s * 0.05, se * 0.08, 2);
    const vm = path.villageMask[i];
    const plN = path.plainMask[i];
    const teaN = path.teaMask[i];
    if (e < 1.7) tmpC.copy(C_DIRT);
    else if (plN > 0.4 && e > 2.4 && path.villageMask[i] < 0.5) {
      // Terai patchwork: paddy, mustard, fallow and vegetable plots with bunds
      const fx = Math.floor((s + se * 0.25) / 24);
      const fz = Math.floor(e / 17) * (se > 0 ? 1 : -1);
      const hsh = Math.abs(Math.sin(fx * 12.9898 + fz * 78.233) * 43758.5453) % 1;
      tmpC.copy(hsh < 0.45 ? C_RICE : hsh < 0.7 ? C_MILLET : hsh < 0.85 ? C_RISER : C_GRASS_B);
      if (e % 17 < 0.9) tmpC.lerp(C_DIRT, 0.6);
    } else if (teaN > 0.4 && e > 3 && path.villageMask[i] < 0.6) {
      tmpC.copy(C_FOREST).lerp(C_RISER, 0.25 + nz * 0.15); // soil between tea rows
    }
    else if (se > 0) {
      tmpC.copy(C_GRASS_A).lerp(C_GRASS_B, 0.5 + nz);
      if (e > 20) tmpC.lerp(C_FOREST, path.forestMask[i] * 0.7);
      if (ny < rockT) tmpC.lerp(C_ROCK, clamp((rockT - ny) * 3 * rk, 0, 0.9));
      const sl = path.slideMask[i] * (1 - smoothstep(25, 40, e));
      if (sl > 0) tmpC.lerp(C_SLIDE, sl * 0.9);
      if (vm > 0 && e < 14) tmpC.lerp(C_LEDGE, vm * 0.6);
      const wet = path.wetMask[i];
      if (wet > 0) tmpC.lerp(C_WETROCK, Math.min(1, wet * 1.6));
    } else {
      const t = path.terraceMask[i];
      tmpC.copy(C_GRASS_A).lerp(C_GRASS_B, 0.5 + nz);
      if (t > 0.3 && e > 3) {
        const level = Math.floor((pos[v * 3 + 1] - path.py[i]) / 2.3);
        const paddy = (level & 1) === 0 ? C_RICE : C_MILLET;
        tmpC.lerp(ny > 0.9 ? paddy : C_RISER, t * 0.85);
      } else if (ny < rockT) tmpC.lerp(C_ROCK, clamp((rockT - ny) * 3 * rk, 0, 0.85));
      if (vm > 0 && e < 13) tmpC.lerp(C_LEDGE, vm * 0.65);
      // gravel river flats where the valley floor is reached
      if (path.floorMask[i] > 0.5 && pos[v * 3 + 1] < path.riverY[i] + 1.4 && e > 2) tmpC.copy(C_GRAVEL).multiplyScalar(0.94 + nz * 0.12);
    }
    col[v * 3] = tmpC.r;
    col[v * 3 + 1] = tmpC.g;
    col[v * 3 + 2] = tmpC.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

export function buildFarTerrain(path: RoadPath, i0: number, i1: number): THREE.BufferGeometry {
  syncPalette();
  const M = activeMap();
  const rows: number[] = [];
  for (let i = i0; i < i1; i += FAR_ROW_STEP) rows.push(i);
  rows.push(Math.min(i1, path.n - 1));
  const cols = FAR_D.length;
  const pos: number[] = [];
  const meta: number[] = [];
  const out = { x: 0, z: 0 };
  for (const i of rows) {
    for (let c = 0; c < cols; c++) {
      const d = FAR_D[c];
      const de = path.farWorld(i, d, out);
      let h = farSmooth(path, i, de);
      h = Math.min(h, carve(path, out.x, out.z));
      // The far mesh is coarse (8 m x ~25 m cells), so a vertex up the hill would be
      // interpolated across the road. Clamp it well under the road corridor; the cap
      // rises steeply again before the near layer ends (~64 m) so the layers still meet.
      const nr = path.nearest(out.x, out.z, 80);
      if (nr) {
        const cap = path.py[nr.i] - 5 + Math.max(0, nr.dist - 10) * 0.6 + Math.max(0, nr.dist - 45) * 4;
        h = Math.min(h, cap);
      }
      pos.push(out.x, h, out.z);
      meta.push(d, i);
    }
  }
  const idx: number[] = [];
  for (let r = 0; r < rows.length - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = r * cols + c;
      idx.push(a, a + 1, a + cols, a + 1, a + cols + 1, a + cols);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const nrm = g.attributes.normal as THREE.BufferAttribute;
  const col = new Float32Array(pos.length);
  for (let v = 0; v < pos.length / 3; v++) {
    const d = meta[v * 2];
    const i = meta[v * 2 + 1];
    const ny = nrm.getY(v);
    const h = pos[v * 3 + 1];
    const rel = h - path.fy[i];
    const nz = fbm2(path.sOf(i) / 90, d / 90, 2);
    tmpC.copy(C_FAR_A).lerp(C_FAR_B, 0.5 + nz * 0.8);
    if (path.plainFar[i] > 0.5 && rel < 6) {
      const hsh = Math.abs(Math.sin(Math.floor(path.sOf(i) / 40) * 12.9898 + Math.floor(d / 35) * 78.233) * 43758.5453) % 1;
      tmpC.copy(hsh < 0.45 ? C_RICE : hsh < 0.7 ? C_MILLET : hsh < 0.82 ? C_RISER : C_FAR_A);
    }
    if (d < 0 && Math.abs(-d - path.riverE[i]) < M.valley.bedHalf + 1) tmpC.copy(C_GRAVEL).multiplyScalar(0.92 + nz * 0.15);
    const rt = 0.6 + 0.06 * (M.rockiness - 1);
    if (ny < rt) tmpC.lerp(C_ROCK, clamp((rt - ny) * 2.5 * M.rockiness, 0, 0.92));
    if (rel > M.snowRel * 0.62) tmpC.lerp(C_ROCK, clamp((rel - M.snowRel * 0.62) / 200, 0, 0.8));
    if (rel > M.snowRel && ny > 0.45) tmpC.lerp(C_SNOW, clamp((rel - M.snowRel) / 80, 0, 1));
    col[v * 3] = tmpC.r;
    col[v * 3 + 1] = tmpC.g;
    col[v * 3 + 2] = tmpC.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}

export function buildRiver(path: RoadPath, i0: number, i1: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const out = { x: 0, z: 0 };
  const V = activeMap().valley;
  // a wide gravel bed gets braided channels; a gorge gets one river
  const channels: [number, number][] = V.bedHalf > 30 ? [[-18, V.riverHalf], [12, V.riverHalf * 0.7], [33, V.riverHalf * 0.45]] : [[0, V.riverHalf]];
  let base = 0;
  for (const [off, half] of channels) {
    let r = 0;
    for (let i = i0; ; i += FAR_ROW_STEP) {
      const ii = Math.min(i, i1, path.n - 1);
      const rE = path.riverE[ii];
      const wig = V.bedHalf > 30 ? Math.sin(path.sOf(ii) / 70 + off) * 6 : 0;
      for (const k of [-1, 1]) {
        path.farWorld(ii, -rE + off + wig + k * half, out);
        pos.push(out.x, path.riverY[ii] + 0.9, out.z);
        uv.push(k < 0 ? 0 : 1, path.sOf(ii) / 30);
      }
      if (r > 0) {
        const a = base + (r - 1) * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      r++;
      if (ii >= i1 || ii >= path.n - 1) break;
    }
    base += r * 2;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}
