import * as THREE from 'three';
import type { RoadPath, StopInfo } from '../road/RoadPath';
import type { Chunk } from './World';
import { GeoBuilder, mat, vertexColorMaterial } from '../utils/geo';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Rng } from '../utils/rng';
import { farSmooth, nearHeight } from './terrain';
import { barkMaterial, treeGeometry } from './trees';
import { foliageMaterial } from './foliage';
import { stupaEyesTexture, textTexture } from './textures';
import { addFlagString } from './props';
import { activeMap } from '../game/maps';
import { obstacles } from '../game/obstacles';
import type { VillageStyle } from '../game/legs';
import { civicGeometry, villageCivics, villageLooks, type VillageLook } from './villageLook';
import { SERVICE_SPOTS, serviceStops } from '../game/services';

/**
 * Traditional hill villages: 2–3 storey red-brown brick/mud houses with a
 * white/ochre lower band, carved dark wooden windows, tin or slate roofs,
 * balconies; a tea shop with a bench, a stupa or shrine, a chautara under a
 * pipal tree, and a bus-stop shelter.
 */

const WALLS = ['#9a3f2c', '#8c4a32', '#a65a3a', '#b4623c', '#93432f'];
const BANDS = ['#f1ece0', '#d9a441', '#e9dfc6', '#c98b3c'];
const TIN = ['#8f9ca6', '#3f6fa8', '#a8392f', '#4f8a4a', '#9aa3a8'];
const WOOD = '#3b2416';
const WOOD_DARK = '#160d07';
const WOOD_LIGHT = '#6b4426';

function windowAt(g: GeoBuilder, x: number, y: number, z: number, face: 'front' | 'side', sign = 1) {
  const fw = 0.95;
  const fh = 1.05;
  if (face === 'front') {
    g.box(fw, fh, 0.12, x, y, z + 0.02, WOOD);
    g.box(0.7, 0.8, 0.13, x, y, z + 0.03, WOOD_DARK);
    g.box(0.05, 0.8, 0.15, x - 0.17, y, z + 0.04, WOOD_LIGHT);
    g.box(0.05, 0.8, 0.15, x + 0.17, y, z + 0.04, WOOD_LIGHT);
    g.box(0.7, 0.05, 0.15, x, y, z + 0.04, WOOD_LIGHT);
    g.box(1.2, 0.13, 0.18, x, y + 0.6, z + 0.05, '#2d1a0f');
    g.box(1.05, 0.09, 0.2, x, y - 0.56, z + 0.05, '#2d1a0f');
  } else {
    g.box(0.12, fh, fw, x + sign * 0.02, y, z, WOOD);
    g.box(0.13, 0.8, 0.7, x + sign * 0.03, y, z, WOOD_DARK);
    g.box(0.15, 0.05, 0.7, x + sign * 0.04, y, z, WOOD_LIGHT);
    g.box(0.15, 0.13, 1.2, x + sign * 0.05, y + 0.6, z, '#2d1a0f');
  }
}

export function houseGeometry(rng: Rng, opts: { shop?: boolean; thatch?: boolean; floors3?: number; look?: VillageLook } = {}): { geo: THREE.BufferGeometry; w: number; d: number } {
  const look = opts.look;
  const g = new GeoBuilder();
  const floors = opts.thatch ? (rng.chance(0.5) ? 1 : 2) : rng.chance(opts.floors3 ?? 0.35) ? 3 : 2;
  const fh = 2.45;
  const w = rng.range(5.2, 7.2);
  const d = rng.range(4.3, 5.4);
  const H = floors * fh;
  const wall = look?.walls ? rng.pick(look.name.startsWith('Painted') && activeMap().wallPalette ? activeMap().wallPalette! : look.walls) : opts.thatch ? rng.pick(['#b5562f', '#c2703c', '#a84c2c']) : rng.pick(activeMap().wallPalette ?? WALLS);
  const band = rng.pick(look?.bands ?? BANDS);
  g.box(w + 0.25, 3.2, d + 0.25, 0, -1.46, 0, '#7d756a'); // stone plinth, reaches down into sloping ground
  g.box(w, H, d, 0, H / 2, 0, wall);
  g.box(w + 0.05, 0.95, d + 0.05, 0, 0.75, 0, band);
  for (let f = 1; f < floors; f++) g.box(w + 0.1, 0.15, d + 0.1, 0, f * fh, 0, WOOD);
  const nWin = Math.max(2, Math.floor(w / 1.7));
  for (let f = 0; f < floors; f++) {
    const y = f * fh + 1.35;
    for (let k = 0; k < nWin; k++) {
      const x = -w / 2 + (w / nWin) * (k + 0.5);
      if (f === 0 && Math.abs(x) < w / nWin / 2 + 0.01) continue; // door here
      if (f === 0 && opts.shop) continue;
      windowAt(g, x, y, d / 2, 'front');
    }
    for (const s of [-1, 1]) windowAt(g, s * (w / 2), y, 0, 'side', s);
  }
  // door
  if (!opts.shop) {
    g.box(1.0, 2.0, 0.12, 0, 1.0 + 0.28, d / 2 + 0.02, WOOD);
    g.box(0.38, 1.7, 0.13, -0.21, 1.1, d / 2 + 0.03, '#5a3420');
    g.box(0.38, 1.7, 0.13, 0.21, 1.1, d / 2 + 0.03, '#5a3420');
    g.box(1.3, 0.16, 0.18, 0, 2.38, d / 2 + 0.05, '#2d1a0f');
  } else {
    // open shop front with goods
    g.box(w - 0.6, 2.0, 0.1, 0, 1.25, d / 2 - 0.4, '#2a1c14');
    const goods = ['#e74c3c', '#f1c40f', '#3498db', '#2ecc71', '#e67e22', '#9b59b6'];
    for (let k = 0; k < 10; k++) g.box(0.35, 0.3, 0.3, -w / 2 + 0.7 + k * ((w - 1.4) / 9), 0.9 + (k % 2) * 0.55, d / 2 - 0.2, goods[k % goods.length]);
    g.box(w - 0.4, 0.8, 0.5, 0, 0.68, d / 2 + 0.05, '#7a5a3a'); // counter
    // tin awning
    g.box(w + 0.4, 0.06, 1.6, 0, 2.55, d / 2 + 0.75, rng.pick(TIN), -0.25);
  }
  // balcony
  if (floors >= 2 && rng.chance(look?.balcony ?? 0.5)) {
    const bw = w * 0.72;
    const by = fh + 0.08;
    g.box(bw, 0.12, 0.95, 0, by, d / 2 + 0.47, '#4a2e1c');
    g.box(bw, 0.07, 0.07, 0, by + 0.95, d / 2 + 0.92, WOOD);
    for (let x = -bw / 2; x <= bw / 2 + 0.01; x += 0.3) g.box(0.05, 0.9, 0.05, x, by + 0.5, d / 2 + 0.92, WOOD_LIGHT);
    for (const x of [-bw / 2, bw / 2]) g.box(0.1, fh * 0.9, 0.1, x, by - fh * 0.45, d / 2 + 0.92, WOOD);
  }
  // roof
  const over = 0.6;
  if (opts.thatch) {
    // thick golden thatch, hipped, deep overhang (Magar / Gurung village houses)
    const rh = 2.3;
    const m = mat(0, H + rh / 2 - 0.1, 0, 0, Math.PI / 4, 0).multiply(new THREE.Matrix4().makeScale((w + 1.8) / Math.SQRT2, rh, (d + 1.8) / Math.SQRT2));
    g.add(new THREE.ConeGeometry(1, 1, 4), rng.pick(['#b8923f', '#a8843a', '#c29c4a']), m);
    const m2 = mat(0, H - 0.05, 0, 0, Math.PI / 4, 0).multiply(new THREE.Matrix4().makeScale((w + 1.9) / Math.SQRT2, 0.22, (d + 1.9) / Math.SQRT2));
    g.add(new THREE.CylinderGeometry(0.98, 1, 1, 4), '#8f6e2c', m2); // thatch eave edge
    g.cyl(0.08, 0.08, 0.5, 5, 0, H + rh - 0.1, 0, '#6b4a2a');
  } else if (look ? look.roof === 'tin' : rng.chance(0.6)) {
    // gable roof, tin
    const a = 0.42;
    const half = d / 2 + over;
    const L = half / Math.cos(a);
    const rise = Math.tan(a) * half;
    const col = rng.pick(look?.roofCols?.length ? look.roofCols : TIN);
    g.box(w + 1.0, 0.1, L, 0, H + rise / 2, half / 2, col, a);
    g.box(w + 1.0, 0.1, L, 0, H + rise / 2, -half / 2, col, -a);
    g.box(w + 1.04, 0.12, 0.28, 0, H + rise + 0.02, 0, '#5d666c');
    // gable fill (attic)
    g.box(w - 0.05, rise * 0.55, d * 0.55, 0, H + rise * 0.27, 0, wall);
    g.box(w - 0.1, rise * 0.28, d * 0.25, 0, H + rise * 0.6, 0, wall);
  } else {
    // hipped slate roof (4-sided pyramid)
    const rh = 1.5;
    const m = mat(0, H + rh / 2, 0, 0, Math.PI / 4, 0).multiply(new THREE.Matrix4().makeScale((w + 1.1) / Math.SQRT2, rh, (d + 1.1) / Math.SQRT2));
    g.add(new THREE.ConeGeometry(1, 1, 4), look?.roofCols?.length ? rng.pick(look.roofCols) : rng.chance(0.5) ? '#5d5d63' : '#6f6a64', m);
  }
  // little extras: firewood stack / flower pots
  if (rng.chance(0.5)) g.box(1.2, 0.6, 0.5, w / 2 - 0.8, 0.58, d / 2 + 0.4, '#7b5a36');
  if (rng.chance(0.6)) for (let k = 0; k < 3; k++) g.cyl(0.14, 0.1, 0.25, 6, -w / 2 + 0.5 + k * 0.4, 0.4, d / 2 + 0.25, '#b5562f');
  return { geo: g.build(), w, d };
}

const PLASTER = ['#dcd6c8', '#ece6d4', '#c8c2b4', '#b9c6cb', '#ead8a4', '#d9b9a2', '#a9c2a6', '#f2f0ea', '#c9b7d6'];
const FRAMES = ['#1f4c8c', '#2e7d4f', '#3a3a3a', '#8c1f1f', '#2a6f8f'];

/**
 * Modern highway-bazaar building (Muglin, Malekhu, Kalanki…): 3–4 storey RCC
 * frame, plaster in pastel colours, floor-slab bands, wide glass windows with
 * coloured frames, rolling shutters on the ground floor, flat roof with a
 * parapet, a black water tank and the usual rebar sticking up for the next floor.
 */
export function concreteHouseGeometry(rng: Rng, shop: boolean): { geo: THREE.BufferGeometry; w: number; d: number } {
  const g = new GeoBuilder();
  const floors = rng.chance(0.45) ? 4 : 3;
  const fh = 2.95;
  const w = rng.range(6.0, 9.0);
  const d = rng.range(6.5, 8.5);
  const H = floors * fh;
  const wall = rng.pick(PLASTER);
  const frame = rng.pick(FRAMES);
  const fz = d / 2;
  g.box(w + 0.3, 0.3, d + 0.3, 0, 0.15, 0, '#8a857c'); // plinth
  g.box(w, H, d, 0, H / 2, 0, wall);
  if (rng.chance(0.4)) g.box(0.06, H - 0.3, d - 0.4, (rng.chance(0.5) ? -1 : 1) * (w / 2 + 0.02), H / 2, 0, '#a5553a'); // bare brick side wall
  for (let f = 1; f <= floors; f++) g.box(w + 0.35, 0.22, d + 0.35, 0, f * fh, 0, '#d8d4cc'); // slab bands
  const bays = Math.max(2, Math.round(w / 2.6));
  const bw = w / bays;
  for (let f = 0; f < floors; f++) {
    const y = f * fh;
    for (let k = 0; k < bays; k++) {
      const x = -w / 2 + bw * (k + 0.5);
      if (f === 0) {
        if (shop || rng.chance(0.6)) {
          // rolling shutter bay, half of them open with goods inside
          const open = rng.chance(0.55);
          g.box(bw - 0.35, 2.35, 0.1, x, 1.35, fz + 0.04, open ? '#2a2522' : '#7b8085');
          if (!open) for (let l = 0; l < 6; l++) g.box(bw - 0.4, 0.03, 0.12, x, 0.4 + l * 0.35, fz + 0.06, '#5f6468');
          else for (let q = 0; q < 4; q++) g.box(0.4, 0.35, 0.3, x - bw / 2 + 0.5 + q * ((bw - 1) / 3), 0.75 + (q % 2) * 0.5, fz - 0.15, rng.pick(['#e74c3c', '#f1c40f', '#3498db', '#2ecc71', '#e67e22']));
        } else {
          g.box(1.0, 2.2, 0.1, x, 1.4, fz + 0.04, '#5a3a24'); // door
        }
      } else {
        g.box(bw - 0.7, 1.45, 0.1, x, y + 1.55, fz + 0.04, '#2b3640'); // glass
        g.box(bw - 0.6, 0.1, 0.14, x, y + 2.3, fz + 0.06, frame);
        g.box(bw - 0.6, 0.1, 0.14, x, y + 0.82, fz + 0.06, frame);
        g.box(0.08, 1.45, 0.14, x, y + 1.55, fz + 0.06, frame);
      }
    }
    // cantilever balcony with a steel railing on some floors
    if (f > 0 && rng.chance(0.45)) {
      g.box(w * 0.8, 0.14, 1.1, 0, y + 0.07, fz + 0.55, '#d0ccc4');
      g.box(w * 0.8, 0.06, 0.06, 0, y + 1.05, fz + 1.08, '#333');
      for (let x = -w * 0.4; x <= w * 0.4 + 0.01; x += 0.45) g.box(0.04, 0.95, 0.04, x, y + 0.55, fz + 1.08, '#333');
    }
  }
  // shop awning (tin) over the ground floor
  if (shop) g.box(w + 0.3, 0.06, 1.5, 0, 2.75, fz + 0.72, rng.pick(TIN), -0.18);
  // roof: parapet, water tank, rebar, sometimes a tin-roofed room on top
  g.box(w, 0.7, 0.12, 0, H + 0.35, fz - 0.06, wall);
  g.box(w, 0.7, 0.12, 0, H + 0.35, -fz + 0.06, wall);
  g.box(0.12, 0.7, d, -w / 2 + 0.06, H + 0.35, 0, wall);
  g.box(0.12, 0.7, d, w / 2 - 0.06, H + 0.35, 0, wall);
  g.cyl(0.55, 0.55, 1.2, 10, w / 2 - 1.0, H + 0.6 + 0.8, -fz + 1.2, '#1c1c1c'); // water tank
  g.box(1.2, 0.8, 1.2, w / 2 - 1.0, H + 0.4, -fz + 1.2, '#8a857c');
  if (rng.chance(0.55)) {
    for (const x of [-w / 2 + 0.3, 0, w / 2 - 0.3]) for (const z of [-fz + 0.3, fz - 0.3]) g.box(0.05, 1.1, 0.05, x, H + 0.55, z, '#5a4a3a'); // rebar
  } else if (rng.chance(0.6)) {
    g.box(w * 0.55, 2.3, d * 0.5, -w * 0.18, H + 1.15, -d * 0.2, wall);
    g.box(w * 0.6, 0.08, d * 0.56, -w * 0.18, H + 2.35, -d * 0.2, rng.pick(TIN), 0.08);
  }
  return { geo: g.build(), w, d };
}

/** Thakali / Mustang house: whitewashed stone, flat roof stacked with firewood. */
export function mustangHouseGeometry(rng: Rng, shop: boolean, look?: VillageLook): { geo: THREE.BufferGeometry; w: number; d: number } {
  const g = new GeoBuilder();
  const floors = rng.chance(0.6) ? 2 : 1;
  const fh = 2.6;
  const w = rng.range(6, 8.5);
  const d = rng.range(5, 6.4);
  const H = floors * fh;
  const wall = rng.pick(look?.walls ?? ['#f2eee5', '#efe9dd', '#f4f1ea', '#d8c3a0', '#b9ab98']);
  g.box(w + 0.3, 0.3, d + 0.3, 0, 0.15, 0, '#8f877b'); // stone plinth
  g.box(w, H, d, 0, H / 2, 0, wall);
  g.box(w + 0.04, 0.7, d + 0.04, 0, 0.55, 0, '#9e968a'); // stone base band
  g.box(w + 0.06, 0.32, d + 0.06, 0, H - 0.16, 0, '#7a2e22'); // red-brown band under the roof
  // flat roof + parapet
  g.box(w + 0.35, 0.22, d + 0.35, 0, H + 0.11, 0, '#8a7b6a');
  for (const s of [-1, 1]) {
    g.box(w + 0.35, 0.35, 0.22, 0, H + 0.38, s * (d / 2 + 0.06), wall);
    g.box(0.22, 0.35, d + 0.35, s * (w / 2 + 0.06), H + 0.38, 0, wall);
  }
  // firewood stacked along the roof edges (wealth, and winter fuel)
  for (let k = 0; k < 9; k++) {
    const x = -w / 2 + 0.5 + k * ((w - 1) / 8);
    if (rng.chance(0.75)) g.box(0.65, rng.range(0.45, 0.8), 0.7, x, H + 0.75, -d / 2 + 0.45, rng.pick(['#6b4a2e', '#7a5636', '#5c3f27']));
  }
  for (let k = 0; k < 5; k++) if (rng.chance(0.6)) g.box(0.7, rng.range(0.4, 0.7), 0.65, w / 2 - 0.45, H + 0.7, -d / 2 + 0.9 + k * ((d - 1.4) / 4), '#6e4c2f');
  // small black-framed windows with red lintels
  const nWin = Math.max(2, Math.floor(w / 2.1));
  for (let f = 0; f < floors; f++) {
    const y = f * fh + 1.5;
    for (let k = 0; k < nWin; k++) {
      const x = -w / 2 + (w / nWin) * (k + 0.5);
      if (f === 0 && Math.abs(x) < w / nWin / 2 + 0.01) continue;
      if (f === 0 && shop) continue;
      g.box(0.9, 0.95, 0.1, x, y, d / 2 + 0.02, '#151515');
      g.box(0.62, 0.7, 0.11, x, y, d / 2 + 0.03, '#2d3a40');
      g.box(0.05, 0.7, 0.12, x, y, d / 2 + 0.04, '#6b4426');
      g.box(1.15, 0.14, 0.16, x, y + 0.56, d / 2 + 0.05, '#8a2a1e');
      g.box(1.0, 0.12, 0.08, x, y + 0.7, d / 2 + 0.06, '#3a2416'); // little awning
    }
    for (const s of [-1, 1]) {
      g.box(0.1, 0.8, 0.75, s * (w / 2 + 0.02), y, 0, '#151515');
      g.box(0.11, 0.55, 0.5, s * (w / 2 + 0.03), y, 0, '#2d3a40');
    }
  }
  if (shop) {
    g.box(w - 0.8, 2.0, 0.1, 0, 1.3, d / 2 - 0.3, '#2a1c14');
    const goods = ['#e74c3c', '#f1c40f', '#3498db', '#2ecc71', '#e67e22'];
    for (let k = 0; k < 8; k++) g.box(0.35, 0.3, 0.3, -w / 2 + 0.8 + k * ((w - 1.6) / 7), 0.95 + (k % 2) * 0.55, d / 2 - 0.1, goods[k % goods.length]);
    g.box(w + 0.3, 0.08, 1.5, 0, 2.6, d / 2 + 0.7, '#8a2a1e', -0.2);
  } else {
    g.box(1.05, 2.05, 0.12, 0, 1.33, d / 2 + 0.02, '#151515');
    g.box(0.8, 1.85, 0.13, 0, 1.25, d / 2 + 0.03, '#6b4426');
    g.box(1.3, 0.16, 0.18, 0, 2.42, d / 2 + 0.05, '#8a2a1e');
  }
  // darchok: tall prayer-flag pole on a roof corner
  g.cyl(0.05, 0.06, 3.2, 5, w / 2 - 0.3, H + 1.6 + 0.2, d / 2 - 0.3, '#d8d0c0');
  g.box(0.04, 1.6, 0.5, w / 2 - 0.3, H + 2.4, d / 2 + 0.0, rng.pick(['#1f5fd1', '#d62828', '#2a9d3a', '#ffd21f', '#ffffff']));
  return { geo: g.build(), w, d };
}

/** Mustang-style chorten: whitewashed base, red/ochre body, striped. */
function chortenGeometry(scale = 1): THREE.BufferGeometry {
  const g = new GeoBuilder();
  const S = scale;
  g.box(3.2 * S, 0.8 * S, 3.2 * S, 0, 0.4 * S, 0, '#ece6da');
  g.box(2.6 * S, 0.6 * S, 2.6 * S, 0, 1.1 * S, 0, '#f3efe6');
  g.box(2.2 * S, 1.1 * S, 2.2 * S, 0, 1.95 * S, 0, '#9a3a24');
  // white / grey / red vertical stripes like Mustang chortens
  for (const [x, c] of [
    [-0.75, '#f3efe6'],
    [0, '#8f8a84'],
    [0.75, '#f3efe6'],
  ] as [number, string][]) {
    g.box(0.28 * S, 1.1 * S, 0.04, x * S, 1.95 * S, 1.11 * S, c);
    g.box(0.28 * S, 1.1 * S, 0.04, x * S, 1.95 * S, -1.11 * S, c);
  }
  g.add(new THREE.CylinderGeometry(0.75 * S, 1.05 * S, 0.9 * S, 10), '#f3efe6', mat(0, 2.95 * S, 0));
  g.box(0.9 * S, 0.45 * S, 0.9 * S, 0, 3.62 * S, 0, '#9a3a24');
  for (let k = 0; k < 6; k++) g.cyl((0.42 - k * 0.05) * S, (0.45 - k * 0.05) * S, 0.18 * S, 8, 0, (3.95 + k * 0.2) * S, 0, k % 2 ? '#d4a017' : '#e3b52a');
  g.cone(0.3 * S, 0.4 * S, 8, 0, 5.4 * S, 0, '#d4a017');
  return g.build();
}

/** Mani wall: long low stone wall topped with carved prayer stones. */
function maniWallGeometry(rng: Rng): THREE.BufferGeometry {
  const g = new GeoBuilder();
  const L = rng.range(9, 14);
  g.box(L, 1.1, 1.2, 0, 0.55, 0, '#8f877b');
  g.box(L + 0.2, 0.12, 1.35, 0, 1.12, 0, '#a59d90');
  // carved stones leaning on both faces
  for (let x = -L / 2 + 0.35; x < L / 2 - 0.3; x += 0.42) {
    for (const s of [-1, 1]) {
      const h = rng.range(0.35, 0.6);
      g.box(0.36, h, 0.08, x, 1.18 + h / 2, s * 0.35, rng.pick(['#4f4c48', '#5d5a55', '#6b6762', '#3f3c38']), s * 0.15);
    }
    if (rng.chance(0.3)) g.box(0.3, 0.06, 0.09, x, 1.4, 0.4, '#ece6da'); // painted mantra
  }
  for (const s of [-1, 1]) g.box(1.3, 1.6, 1.4, s * (L / 2 + 0.6), 0.8, 0, '#ece6da');
  return g.build();
}

/** Steel-cable suspension footbridge from the road-side bank to the far bank, hung with prayer flags. */
function suspensionBridge(path: RoadPath, s: number): THREE.Group {
  const grp = new THREE.Group();
  const i = path.idx(s);
  const hw = path.width[i] * 0.5;
  const out = { x: 0, z: 0 };
  const yA = nearHeight(path, i, -(hw + 5), out);
  const A = new THREE.Vector3(out.x, yA, out.z);
  const V = activeMap().valley;
  const dB = -(path.riverE[i] + V.bedHalf + 14);
  const de = path.farWorld(i, dB, out);
  const B = new THREE.Vector3(out.x, farSmooth(path, i, de), out.z);
  const len = A.distanceTo(B);
  const dir = new THREE.Vector3().subVectors(B, A).setY(0).normalize();
  const side = new THREE.Vector3(-dir.z, 0, dir.x);
  const sag = Math.min(9, len * 0.05);
  const g = new GeoBuilder();
  const deckAt = (t: number) => new THREE.Vector3().lerpVectors(A, B, t).setY(A.y + (B.y - A.y) * t + 1.2 - sag * 4 * t * (1 - t));
  const yaw = Math.atan2(-dir.z, dir.x);
  const n = Math.max(20, Math.floor(len / 1.1));
  for (let k = 0; k < n; k++) {
    const p0 = deckAt(k / n);
    const p1 = deckAt((k + 1) / n);
    const mid = p0.clone().add(p1).multiplyScalar(0.5);
    const pitch = Math.atan2(p1.y - p0.y, p0.distanceTo(p1));
    g.box(1.15, 0.06, 1.3, mid.x, mid.y, mid.z, k % 2 ? '#7a6a58' : '#6b5d4d', 0, yaw, pitch);
  }
  // towers at both ends
  for (const end of [A, B]) {
    for (const sg of [-1, 1]) {
      const p = end.clone().addScaledVector(side, sg * 0.8);
      g.box(0.2, 5.5, 0.2, p.x, end.y + 2.75 + 1.2, p.z, '#3d4a55');
    }
    g.box(0.25, 0.25, 1.8, end.x, end.y + 6.2, end.z, '#3d4a55', 0, yaw, 0);
    g.box(2.2, 1.2, 2.2, end.x, end.y + 0.6, end.z, '#8f877b');
  }
  const mesh = new THREE.Mesh(g.build(), vertexColorMaterial());
  mesh.castShadow = true;
  grp.add(mesh);
  // cables + prayer flags along the handrails
  const lineMat = new THREE.LineBasicMaterial({ color: '#2b2f33' });
  for (const sg of [-1, 1]) {
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 40; k++) {
      const t = k / 40;
      pts.push(deckAt(t).addScaledVector(side, sg * 0.7).setY(deckAt(t).y + 1.0 + 4.8 * Math.pow(Math.abs(t - 0.5) * 2, 2)));
    }
    grp.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lineMat));
    const rail: THREE.Vector3[] = [];
    for (let k = 0; k <= 40; k++) rail.push(deckAt(k / 40).addScaledVector(side, sg * 0.7).setY(deckAt(k / 40).y + 1.0));
    grp.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(rail), lineMat));
  }
  const fa = deckAt(0.04).addScaledVector(side, 0.7).setY(A.y + 1.2 + 4.8);
  const fb = deckAt(0.96).addScaledVector(side, 0.7).setY(B.y + 1.2 + 4.8);
  addFlagString(grp, fa, fb, sag + 4.2, 0.6);
  return grp;
}

const SHOP_NAMES: [string, string, string][] = [
  ['किराना पसल', 'KIRANA STORE', '#c0392b'],
  ['मेडिकल', 'MEDICAL', '#1e8449'],
  ['होटल तथा लज', 'HOTEL & LODGE', '#1f4fa0'],
  ['स्टेशनरी', 'STATIONERY', '#8e44ad'],
  ['मोबाइल पसल', 'MOBILE SHOP', '#d35400'],
  ['मिठाई पसल', 'SWEETS', '#b7950b'],
  ['कपडा पसल', 'CLOTH STORE', '#117a65'],
];

/** Painted shop board above a shop front (child of the house, faces the road). */
function shopSign(rng: Rng, depth: number, mustang: boolean): THREE.Mesh {
  const [ne, en, bg] = rng.pick(SHOP_NAMES);
  const tex = textTexture([{ text: ne, size: 38, color: '#ffffff' }, { text: en, size: 20, color: '#ffe14d' }], bg, 320, 110, '#ffffff');
  const m = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 1.0), new THREE.MeshLambertMaterial({ map: tex }));
  m.position.set(0, mustang ? 2.75 : 2.95, depth / 2 + (mustang ? 0.12 : 0.85));
  return m;
}

type MeshMaker = (geo: THREE.BufferGeometry) => THREE.Mesh;

/** Things that make each village different: pond, water spout, school, stalls, gate, bridge, flags. */
function buildVillageExtras(path: RoadPath, chunk: Chunk, stop: StopInfo, vs: VillageStyle, rng: Rng, inChunk: (s: number) => boolean, mesh: MeshMaker) {
  const mustang = activeMap().houses === 'mustang';
  const span = stop.kind !== 'stop' ? 105 : 62;
  // prayer flags strung across the road
  for (let q = 0; q < vs.flagStrings; q++) {
    const fs = stop.s - span * 0.8 + ((q + 0.5) / vs.flagStrings) * span * 1.6 + rng.range(-6, 6);
    if (!inChunk(fs) || Math.abs(fs - stop.s) < 10) continue;
    const i = path.idx(fs);
    const hw = path.width[i] * 0.5;
    const out = { x: 0, z: 0 };
    const ya = nearHeight(path, i, hw + 3, out) + 6.5;
    const a = new THREE.Vector3(out.x, ya, out.z);
    const yb = nearHeight(path, path.idx(fs + rng.range(-8, 8)), -(hw + 4), out) + 6.5;
    addFlagString(chunk.near, a, new THREE.Vector3(out.x, yb, out.z), 1.1);
  }
  if (vs.extras.includes('pond')) {
    // the town's pokhari: a stone-edged pond with steps (ghat) on the valley-side ledge
    const ps = stop.s - 45;
    if (inChunk(ps)) {
      const g = new GeoBuilder();
      g.cyl(6.4, 6.6, 0.5, 18, 0, 0.1, 0, '#8f877b');
      for (let k = 0; k < 3; k++) g.box(3, 0.2, 0.7, 0, 0.3 - k * 0.15, 6.4 - k * 0.6, '#a59d90');
      g.cyl(0.5, 0.6, 1.4, 6, 4.2, 0.7, -4.2, '#ece6da'); // small shrine by the water
      const m = mesh(g.build());
      placeFacingRoad(path, m, ps, -1, 10);
      chunk.near.add(m);
      const water = new THREE.Mesh(new THREE.CircleGeometry(5.9, 24), new THREE.MeshLambertMaterial({ color: '#4f8f86' }));
      water.rotation.x = -Math.PI / 2;
      water.position.y = 0.3;
      m.add(water);
    }
  }
  if (vs.extras.includes('dhara')) {
    // stone water spout where villagers fill pots
    const ds = stop.s - 22;
    if (inChunk(ds)) {
      const g = new GeoBuilder();
      g.box(3.0, 1.6, 0.6, 0, 0.8, -0.6, '#8f877b');
      g.box(3.4, 0.25, 2.2, 0, 0.12, 0.3, '#a59d90');
      g.cyl(0.06, 0.06, 0.45, 6, 0, 1.0, -0.15, '#b08a2c', Math.PI / 2);
      for (let k = 0; k < 3; k++) g.cyl(0.18, 0.13, 0.35, 8, -0.8 + k * 0.6, 0.42, 0.7, k === 1 ? '#c0c4c8' : '#b5562f'); // gagri pots
      const m = mesh(g.build());
      placeFacingRoad(path, m, ds, 1, 3.4);
      chunk.near.add(m);
    }
  }
  if (vs.extras.includes('school')) {
    const ss = stop.s + 55;
    if (inChunk(ss)) {
      const g = new GeoBuilder();
      const L = 16;
      g.box(L, 3, 6, 0, 1.5, 0, mustang ? '#f2eee5' : '#e8eef5');
      g.box(L + 0.1, 0.9, 6.1, 0, 0.45, 0, '#2f6fb5');
      for (let x = -L / 2 + 1.5; x < L / 2; x += 2.6) {
        g.box(1.2, 1.1, 0.1, x, 1.8, 3.02, '#2c3e48');
        g.box(1.3, 0.08, 0.14, x, 2.4, 3.05, '#2f6fb5');
      }
      g.box(L + 1, 0.12, 7.4, 0, 3.15, 0, '#3f6fa8', 0.06);
      g.cyl(0.05, 0.05, 6, 5, L / 2 + 2, 3, 3, '#cccccc'); // flag pole
      // Nepal's double-pennant flag
      g.add(new THREE.ConeGeometry(0.55, 1.0, 3), '#d62828', mat(L / 2 + 2.45, 5.6, 3, 0, 0, -Math.PI / 2));
      g.add(new THREE.ConeGeometry(0.5, 0.9, 3), '#d62828', mat(L / 2 + 2.4, 4.85, 3, 0, 0, -Math.PI / 2));
      const m = mesh(g.build());
      placeFacingRoad(path, m, ss, 1, 6 + 3);
      chunk.near.add(m);
      const tex = textTexture([{ text: 'श्री जनता माध्यमिक विद्यालय', size: 26, color: '#fff' }], '#2f6fb5', 512, 64);
      const board = new THREE.Mesh(new THREE.PlaneGeometry(6, 0.75), new THREE.MeshLambertMaterial({ map: tex }));
      board.position.set(0, 2.75, 3.08);
      m.add(board);
    }
  }
  if (vs.extras.includes('stalls')) {
    // roadside market: tarps on poles with fruit, vegetables and cloth
    for (let q = 0; q < 5; q++) {
      const st = stop.s + 20 + q * 6.5;
      if (!inChunk(st)) continue;
      const g = new GeoBuilder();
      const tarp = rng.pick(['#2f6fd6', '#d62828', '#e0a526', '#2a9d3a']);
      for (const x of [-1.2, 1.2]) for (const z of [-0.8, 0.8]) g.box(0.06, 2.1, 0.06, x, 1.05, z, '#6b4a2a');
      g.box(2.8, 0.05, 2.0, 0, 2.15, 0, tarp, 0.15);
      g.box(2.4, 0.08, 1.4, 0, 0.75, 0, '#7a5a3a');
      for (let k = 0; k < 8; k++) g.ico(0.14, 0, -1.0 + (k % 4) * 0.65, 0.9, -0.3 + Math.floor(k / 4) * 0.6, rng.pick(['#e74c3c', '#f39c12', '#27ae60', '#f1c40f', '#8e44ad']));
      const m = mesh(g.build());
      placeFacingRoad(path, m, st, 1, 2.2);
      chunk.near.add(m);
    }
  }
  if (vs.extras.includes('gate')) {
    // welcome gate over the road (kani gate in the high valley)
    const gs = stop.s - span - 8;
    if (inChunk(gs)) {
      const i = path.idx(gs);
      const hw = path.width[i] * 0.5;
      const g = new GeoBuilder();
      const W = hw * 2 + 2.6;
      for (const z of [-W / 2, W / 2]) g.box(1.0, 5.2, 1.0, 0, 2.6, z, mustang ? '#ece6da' : '#c0392b');
      g.box(1.4, 0.8, W + 1.2, 0, 5.6, 0, mustang ? '#9a3a24' : '#d4a017');
      if (mustang) for (const z of [-W / 4, 0, W / 4]) g.cone(0.45, 0.9, 6, 0, 6.4, z, '#f3efe6');
      else g.add(new THREE.ConeGeometry(1.4, 1.0, 4), '#7a2e22', mat(0, 6.5, 0, 0, Math.PI / 4, 0));
      const m = mesh(g.build());
      m.position.set(path.px[i], path.py[i], path.pz[i]);
      m.rotation.y = -Math.atan2(path.tz[i], path.tx[i]);
      chunk.near.add(m);
      const tex = textTexture([{ text: `${stop.nameNe}मा स्वागत छ`, size: 30, color: '#fff' }, { text: `WELCOME TO ${stop.name.toUpperCase()}`, size: 18, color: '#ffe14d' }], mustang ? '#7a2e22' : '#1f4fa0', 512, 96);
      const board = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.8, 0.75), new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide }));
      board.position.set(-0.72, 5.6, 0);
      board.rotation.y = -Math.PI / 2;
      m.add(board);
    }
  }
  if (vs.extras.includes('bridge') && !mustang) {
    const bs = stop.s + 40;
    if (inChunk(bs)) chunk.near.add(suspensionBridge(path, bs));
  }
}

/** Tharu house of the Terai: long, single storey, mud walls painted with motifs, low thick thatch, veranda. */
export function tharuHouseGeometry(rng: Rng, shop: boolean, look?: VillageLook): { geo: THREE.BufferGeometry; w: number; d: number } {
  const g = new GeoBuilder();
  const w = rng.range(7.5, 10.5);
  const d = rng.range(5, 6.2);
  const H = 2.4;
  const mud = rng.pick(look?.walls ?? ['#c99d6b', '#bf8f5c', '#d2a877']);
  g.box(w + 0.4, 0.3, d + 0.4, 0, 0.15, 0, '#a8875f'); // raised mud plinth
  g.box(w, H, d - 1.4, 0, H / 2 + 0.3, -0.7, mud);
  g.box(w + 0.02, 0.7, d - 1.38, 0, 0.65, -0.7, rng.pick(look?.bands ?? ['#f1ece0', '#b5562f'])); // painted lower band
  // painted motifs (white diamonds / red stripes)
  for (let x = -w / 2 + 0.6; x < w / 2 - 0.4; x += 0.9) g.box(0.32, 0.32, 0.04, x, 1.6, (d - 1.4) / 2 - 0.68, rng.chance(0.5) ? '#f4f0e6' : '#b5562f', 0, 0, Math.PI / 4);
  // door + small windows
  g.box(0.9, 1.7, 0.1, -w * 0.15, 1.15, (d - 1.4) / 2 - 0.66, '#5a3a22');
  for (const x of [w * 0.2, w * 0.38]) g.box(0.6, 0.5, 0.1, x, 1.55, (d - 1.4) / 2 - 0.66, '#2a1c14');
  // veranda posts
  for (let x = -w / 2 + 0.4; x <= w / 2 - 0.3; x += (w - 0.7) / 4) g.cyl(0.08, 0.1, 2.2, 6, x, 1.4, d / 2 - 0.3, '#6b4a2a');
  // low, deep thatched roof
  const rh = 2.0;
  const m = mat(0, H + 0.3 + rh / 2 - 0.25, 0, 0, Math.PI / 4, 0).multiply(new THREE.Matrix4().makeScale((w + 1.6) / Math.SQRT2, rh, (d + 1.4) / Math.SQRT2));
  if (look?.roof === 'tin') {
    // newer houses: low gable of corrugated tin
    const col = rng.pick(look.roofCols ?? ['#8f9ca6']);
    const half = (d + 1.0) / 2;
    g.box(w + 0.8, 0.08, half / Math.cos(0.3), 0, H + 0.3 + Math.tan(0.3) * half * 0.5, half / 2 - 0.4, col, 0.3);
    g.box(w + 0.8, 0.08, half / Math.cos(0.3), 0, H + 0.3 + Math.tan(0.3) * half * 0.5, -half / 2 - 0.4, col, -0.3);
  } else g.add(new THREE.ConeGeometry(1, 1, 4), rng.pick(look?.roofCols?.length ? look.roofCols : ['#b8923f', '#a8843a', '#c29c4a']), m);
  // grain store (kuthi) and bamboo fence
  g.cyl(0.45, 0.55, 1.4, 8, w / 2 + 1.2, 1.0, -0.5, '#b08a5a');
  g.cone(0.6, 0.5, 8, w / 2 + 1.2, 1.95, -0.5, '#a8843a');
  for (let x = -w / 2; x < w / 2; x += 0.5) g.box(0.06, 0.9, 0.06, x, 0.45, d / 2 + 1.6, '#9a8a50');
  g.box(w, 0.05, 0.05, 0, 0.75, d / 2 + 1.6, '#9a8a50');
  if (shop) g.box(w * 0.5, 0.8, 0.6, -w * 0.2, 0.7, d / 2 + 0.3, '#7a5a3a');
  return { geo: g.build(), w, d: d + 1.6 };
}

/** Newar townhouse: tall narrow brick, carved wooden windows, terracotta tile roof on struts. */
export function newarHouseGeometry(rng: Rng, shop: boolean, look?: VillageLook): { geo: THREE.BufferGeometry; w: number; d: number } {
  const g = new GeoBuilder();
  const floors = rng.chance(0.5) ? 4 : 3;
  const fh = 2.3;
  const w = rng.range(4.6, 6.2);
  const d = rng.range(5.5, 7);
  const H = floors * fh;
  const brick = rng.pick(look?.walls ?? ['#9c3d26', '#a3442a', '#8f3822', '#a84a2e']);
  const wood = '#2b1a10';
  const carve = '#5e3a20';
  g.box(w, H, d, 0, H / 2, 0, brick);
  for (let f = 1; f < floors; f++) g.box(w + 0.08, 0.16, d + 0.08, 0, f * fh, 0, '#6e2a18'); // moulded brick bands
  const z = d / 2;
  // ground floor: shop shutter or door
  if (shop) {
    g.box(w - 0.6, 1.9, 0.08, 0, 1.0, z - 0.1, '#3a2a1f');
    g.box(w - 0.4, 0.12, 0.3, 0, 2.0, z + 0.1, wood);
  } else {
    g.box(0.9, 1.8, 0.1, 0, 0.9, z + 0.02, wood);
    g.box(1.2, 0.18, 0.16, 0, 1.9, z + 0.04, carve);
  }
  for (let f = 1; f < floors; f++) {
    const y = f * fh + 1.15;
    if (f === floors - 1 || (f === 2 && floors === 4)) {
      // sanjhya: the wide carved triple window
      g.box(2.6, 1.05, 0.14, 0, y, z + 0.03, wood);
      for (const x of [-0.85, 0, 0.85]) {
        g.box(0.7, 0.8, 0.15, x, y, z + 0.04, '#1a120c');
        g.box(0.06, 0.8, 0.17, x, y, z + 0.06, carve);
        g.box(0.7, 0.06, 0.17, x, y, z + 0.06, carve);
      }
      g.box(2.9, 0.16, 0.2, 0, y + 0.62, z + 0.07, carve);
      g.box(2.8, 0.12, 0.2, 0, y - 0.6, z + 0.07, carve);
    } else {
      for (const x of [-w * 0.27, w * 0.27]) {
        g.box(0.7, 0.85, 0.12, x, y, z + 0.02, wood);
        g.box(0.5, 0.65, 0.13, x, y, z + 0.03, '#1a120c');
        g.box(0.86, 0.12, 0.16, x, y + 0.5, z + 0.05, carve);
      }
    }
  }
  // tile roof with deep eaves on carved struts
  const a = 0.48;
  const half = d / 2 + 0.9;
  const L = half / Math.cos(a);
  const rise = Math.tan(a) * half;
  const tile = rng.pick(['#8c3f26', '#7a3622', '#96482c']);
  g.box(w + 0.6, 0.14, L, 0, H + rise / 2, half / 2, tile, a);
  g.box(w + 0.6, 0.14, L, 0, H + rise / 2, -half / 2, tile, -a);
  g.box(w + 0.62, 0.16, 0.3, 0, H + rise, 0, '#5e2a18');
  g.box(w - 0.05, rise * 0.55, d * 0.55, 0, H + rise * 0.27, 0, brick);
  for (const x of [-w / 2 + 0.3, 0, w / 2 - 0.3]) g.box(0.1, 0.9, 0.1, x, H - 0.25, z + 0.45, carve, -0.7);
  return { geo: g.build(), w, d };
}

/** Three-tier Newar pagoda temple on a stepped brick plinth. */
function pagodaGeometry(): THREE.BufferGeometry {
  const g = new GeoBuilder();
  for (let k = 0; k < 4; k++) g.box(8 - k * 1.3, 0.6, 8 - k * 1.3, 0, 0.3 + k * 0.6, 0, k % 2 ? '#a3442a' : '#8f3822');
  let y = 2.4;
  const tiers = [
    [3.4, 2.6, 4.8],
    [2.6, 1.6, 3.7],
    [1.9, 1.3, 2.7],
  ];
  for (const [cw, ch, rw] of tiers) {
    g.box(cw, ch, cw, 0, y + ch / 2, 0, '#9c3d26');
    g.box(0.9, ch * 0.7, 0.1, 0, y + ch * 0.4, cw / 2 + 0.02, '#2b1a10');
    y += ch;
    const m = mat(0, y + 0.55, 0, 0, Math.PI / 4, 0).multiply(new THREE.Matrix4().makeScale(rw, 1.1, rw));
    g.add(new THREE.ConeGeometry(1, 1, 4), '#4a3626', m);
    for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) g.box(0.1, 1.0, 0.1, x * cw * 0.55, y - 0.3, z * cw * 0.55, '#5e3a20', z * 0.6, 0, -x * 0.6);
    y += 0.5;
  }
  g.cone(0.35, 1.2, 8, 0, y + 0.9, 0, '#d4a017');
  g.ico(0.22, 0, 0, y + 1.6, 0, '#e3b52a');
  // big bell and stone lions at the steps
  g.cyl(0.3, 0.45, 0.6, 8, 3, 2.9, 3, '#b08a2c');
  for (const x of [-1.1, 1.1]) g.box(0.5, 0.9, 0.7, x, 0.75, 4.4, '#8f877b');
  return g.build();
}

/** Nagarkot viewpoint tower: concrete legs, platforms and stairs. */
function viewTowerGeometry(): THREE.BufferGeometry {
  const g = new GeoBuilder();
  const H = 16;
  for (const x of [-1.6, 1.6]) for (const z of [-1.6, 1.6]) g.box(0.35, H, 0.35, x, H / 2, z, '#c9c6bf');
  for (let y = 4; y <= H; y += 4) {
    g.box(4, 0.25, 4, 0, y, 0, '#b8b5ad');
    for (const s of [-1, 1]) {
      g.box(4, 0.9, 0.06, 0, y + 0.55, s * 2, '#d6332a');
      g.box(0.06, 0.9, 4, s * 2, y + 0.55, 0, '#d6332a');
    }
  }
  for (let k = 0; k < 16; k++) g.box(0.9, 0.12, 0.3, 2.3, 0.4 + k * 1.0, -1.5 + (k % 4) * 1.0, '#9a978f');
  g.box(4.6, 0.12, 4.6, 0, H + 2.2, 0, '#2f6fb5', 0.05);
  for (const x of [-2, 2]) for (const z of [-2, 2]) g.box(0.1, 2.2, 0.1, x, H + 1.1, z, '#888');
  return g.build();
}

/** White shikhara-style Shiva temple of the Terai with a saffron flag. */
function shivaTempleGeometry(): THREE.BufferGeometry {
  const g = new GeoBuilder();
  g.box(5, 0.6, 5, 0, 0.3, 0, '#d8d2c4');
  g.box(3.2, 2.6, 3.2, 0, 1.9, 0, '#f4f1ea');
  g.box(1.0, 1.8, 0.1, 0, 1.5, 1.62, '#c0392b');
  for (let k = 0; k < 6; k++) g.cyl(1.55 - k * 0.24, 1.7 - k * 0.24, 0.75, 4, 0, 3.6 + k * 0.72, 0, k % 2 ? '#f4f1ea' : '#ebe6da', 0, Math.PI / 4, 0);
  g.ico(0.42, 0, 0, 8.2, 0, '#e3b52a');
  g.cyl(0.03, 0.03, 2.4, 4, 0, 9.4, 0, '#666');
  g.box(0.9, 0.5, 0.03, 0.45, 10.2, 0, '#ff8c1a');
  // trident and bull (Nandi) in front
  g.box(0.5, 0.6, 1.0, 0, 0.9, 3.2, '#8f877b');
  return g.build();
}

export function teaShopGeometry(): THREE.BufferGeometry {
  const g = new GeoBuilder();
  const w = 4.6;
  const d = 3.6;
  const H = 2.5;
  g.box(w + 0.2, 0.25, d + 0.2, 0, 0.12, 0, '#7d756a');
  g.box(w, H, 0.25, 0, H / 2, -d / 2, '#a65a3a');
  g.box(0.25, H, d, -w / 2, H / 2, 0, '#a65a3a');
  g.box(0.25, H, d, w / 2, H / 2, 0, '#a65a3a');
  g.box(w + 0.05, 0.9, d, 0, 0.45, -0.01, '#f1ece0').box(w * 0.98, 0.9, 0.02, 0, 0.45, d / 2 - 0.02, '#f1ece0');
  g.box(w - 0.4, 0.9, 0.5, 0, 0.7, 0.6, '#7a5a3a'); // counter
  g.cyl(0.18, 0.2, 0.35, 8, -0.8, 1.32, 0.6, '#1d1d1d'); // kettle
  g.cyl(0.03, 0.03, 0.25, 4, -0.6, 1.38, 0.6, '#1d1d1d', 0, 0, 1.0);
  for (let k = 0; k < 5; k++) g.cyl(0.05, 0.04, 0.1, 6, 0.2 + k * 0.18, 1.2, 0.6, '#f5f0e0');
  // shelves with jars
  for (let k = 0; k < 6; k++) g.cyl(0.12, 0.12, 0.3, 6, -1.6 + k * 0.6, 1.6, -d / 2 + 0.3, ['#e67e22', '#f1c40f', '#c0392b'][k % 3]);
  // lean-to tin roof sloping to the front
  g.box(w + 1.0, 0.08, d + 2.2, 0, H + 0.3, 0.6, '#8f9ca6', 0.16);
  for (const x of [-w / 2 - 0.3, w / 2 + 0.3]) g.box(0.12, H, 0.12, x, H / 2, d / 2 + 1.3, WOOD);
  // bench in front
  g.box(2.4, 0.08, 0.45, 0, 0.48, d / 2 + 1.6, '#6b4426');
  for (const x of [-1.0, 1.0]) g.box(0.08, 0.45, 0.4, x, 0.23, d / 2 + 1.6, WOOD);
  // stools
  g.cyl(0.18, 0.18, 0.4, 6, 1.7, 0.2, d / 2 + 0.6, '#6b4426');
  return g.build();
}

function stupaParts(): THREE.Group {
  const grp = new THREE.Group();
  const g = new GeoBuilder();
  g.box(6.5, 0.6, 6.5, 0, 0.3, 0, '#e9e5d8');
  g.box(5.4, 0.5, 5.4, 0, 0.85, 0, '#f3f1ea');
  g.box(4.5, 0.4, 4.5, 0, 1.3, 0, '#f6f4ee');
  g.add(new THREE.SphereGeometry(2.1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), '#f8f7f2', mat(0, 1.5, 0));
  // spire rings
  for (let k = 0; k < 9; k++) g.cyl(0.62 - k * 0.055, 0.66 - k * 0.055, 0.22, 8, 0, 4.85 + k * 0.24, 0, k % 2 ? '#d4a017' : '#e3b52a');
  g.cone(0.55, 0.5, 8, 0, 7.15, 0, '#d4a017');
  g.cyl(0.04, 0.04, 0.8, 4, 0, 7.7, 0, '#d4a017');
  // small prayer wheels along base
  for (let k = 0; k < 8; k++) g.cyl(0.18, 0.18, 0.4, 8, -2.8 + k * 0.8, 0.85, 3.05, '#d4a017');
  const base = new THREE.Mesh(g.build(), vertexColorMaterial());
  base.castShadow = true;
  base.userData.castShadow = true;
  grp.add(base);
  const eyes = stupaEyesTexture();
  const gold = new THREE.MeshLambertMaterial({ color: '#d4a017' });
  const em = new THREE.MeshLambertMaterial({ map: eyes });
  const harmika = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.1, 1.3), [em, em, gold, gold, em, em]);
  harmika.position.y = 4.15;
  grp.add(harmika);
  return grp;
}

function shrineGeometry(): THREE.BufferGeometry {
  const g = new GeoBuilder();
  g.box(4.2, 0.35, 4.2, 0, 0.17, 0, '#8a8580');
  g.box(3.6, 0.35, 3.6, 0, 0.52, 0, '#97928c');
  g.box(2.2, 2.2, 2.2, 0, 1.8, 0, '#9a3f2c');
  g.box(0.9, 1.5, 0.1, 0, 1.45, 1.12, WOOD);
  g.box(1.3, 0.2, 0.15, 0, 2.3, 1.14, '#d4a017');
  // two-tier pagoda roof
  const r1 = mat(0, 3.35, 0, 0, Math.PI / 4, 0).multiply(new THREE.Matrix4().makeScale(2.6, 1.0, 2.6));
  g.add(new THREE.ConeGeometry(1, 1, 4), '#4a3424', r1);
  g.box(1.4, 0.7, 1.4, 0, 4.1, 0, '#9a3f2c');
  const r2 = mat(0, 4.85, 0, 0, Math.PI / 4, 0).multiply(new THREE.Matrix4().makeScale(1.7, 0.8, 1.7));
  g.add(new THREE.ConeGeometry(1, 1, 4), '#4a3424', r2);
  g.cone(0.22, 0.7, 6, 0, 5.55, 0, '#d4a017');
  g.ico(0.14, 0, 0, 5.95, 0, '#e3b52a');
  // bell + struts
  g.box(0.06, 0.6, 0.06, 1.2, 2.5, 1.2, WOOD).cyl(0.12, 0.2, 0.25, 7, 1.2, 2.1, 1.2, '#b08a2c');
  // red tika / flowers at the door
  g.box(0.5, 0.06, 0.4, 0, 0.73, 1.4, '#ff8c1a');
  return g.build();
}

function chautaraGeometry(): THREE.BufferGeometry {
  const g = new GeoBuilder();
  g.box(7.2, 0.75, 7.2, 0, 0.37, 0, '#8d8780');
  g.box(5.2, 0.6, 5.2, 0, 1.05, 0, '#9c968e');
  // stone coping
  g.box(7.4, 0.12, 0.4, 0, 0.8, 3.5, '#b0aaa2').box(7.4, 0.12, 0.4, 0, 0.8, -3.5, '#b0aaa2');
  g.box(0.4, 0.12, 7.4, 3.5, 0.8, 0, '#b0aaa2').box(0.4, 0.12, 7.4, -3.5, 0.8, 0, '#b0aaa2');
  // steps
  g.box(1.6, 0.35, 0.6, 0, 0.17, 3.9, '#8d8780');
  return g.build();
}

/**
 * Roadside petrol pump and mechanic: a concrete forecourt, a white canopy on
 * four posts over two dispensers, a tall price-board pole, and a tin lean-to
 * workshop with tyres and oil drums. Local +z faces the road; x runs along it.
 */
function pumpGeometry(): THREE.BufferGeometry {
  const g = new GeoBuilder();
  g.box(21, 0.18, 8, 0, 0.09, 0, '#8d8a84'); // forecourt
  g.box(21, 0.2, 0.25, 0, 0.12, 3.95, '#d9d4c8'); // kerb at the road
  // canopy: posts, roof slab, coloured fascia band
  for (const x of [-8, 0]) for (const z of [-1.8, 1.8]) g.box(0.35, 4.6, 0.35, x, 2.3, z, '#e8e6e0');
  g.box(10, 0.45, 7, -4, 4.8, 0, '#f4f2ec');
  g.box(10.1, 0.5, 7.1, -4, 4.6, 0, '#1d6f42');
  g.box(10.12, 0.12, 7.12, -4, 4.38, 0, '#ffd21f');
  // islands with dispensers
  for (const x of [-6.5, -1.5]) {
    g.box(2.6, 0.3, 1.1, x, 0.3, 0, '#d9d4c8');
    g.box(0.9, 1.7, 0.6, x, 1.3, 0, '#f2f0ea');
    g.box(0.92, 0.35, 0.62, x, 2.0, 0, '#1d6f42');
    g.box(0.6, 0.35, 0.02, x, 1.55, 0.31, '#1a2a24'); // display
    g.box(0.6, 0.35, 0.02, x, 1.55, -0.31, '#1a2a24');
    g.cyl(0.03, 0.03, 0.9, 4, x + 0.5, 1.1, 0.3, '#111', 0.4); // hose
    g.box(0.12, 0.3, 0.12, x + 0.5, 1.5, 0.35, '#c0392b'); // nozzle
  }
  // kiosk at the back of the forecourt
  g.box(3, 2.6, 2.2, -4, 1.3, -2.8, '#f1ece0');
  g.box(1.8, 1.0, 0.05, -4, 1.6, -1.68, '#3a4a5a');
  // tall price-board pole
  g.box(0.25, 5.6, 0.25, -10.2, 2.8, 4.4, '#555');
  // mechanic: tin lean-to workshop open to the road
  const sx = 6.5;
  g.box(6, 3.2, 0.2, sx, 1.6, -2.6, '#7d756a');
  for (const x of [sx - 3, sx + 3]) g.box(0.2, 3.2, 3.6, x, 1.6, -0.9, '#7d756a');
  g.box(6.8, 0.1, 4.6, sx, 3.3, -0.6, '#9aa3a8', 0.12); // tin roof sloping to the front
  g.box(4.5, 0.08, 1.4, sx, 0.2, 1.8, '#2b2b2b'); // oil-stained pit cover
  g.box(2.4, 0.9, 0.7, sx + 1.4, 0.45, -2.0, '#5a3d2a'); // workbench
  for (let k = 0; k < 5; k++) g.cyl(0.42, 0.42, 0.24, 12, sx - 2.2, 0.12 + k * 0.25, -1.6, '#1b1b1b'); // tyre stack
  for (let k = 0; k < 3; k++) g.cyl(0.42, 0.42, 0.24, 12, sx - 1.2, 0.42, 1.1 + k * 0.6, '#1b1b1b', Math.PI / 2); // tyres on edge
  g.cyl(0.32, 0.32, 0.9, 10, sx + 2.4, 0.45, 0.9, '#2f6fb5'); // oil drums
  g.cyl(0.32, 0.32, 0.9, 10, sx + 2.4, 0.45, 1.6, '#c0392b');
  return g.build();
}

function shelterGeometry(roof = '#3f6fa8'): THREE.BufferGeometry {
  const g = new GeoBuilder();
  for (const x of [-1.8, 1.8]) for (const z of [-0.9, 0.9]) g.box(0.12, 2.4, 0.12, x, 1.2, z, '#2f4f6f');
  g.box(4.2, 0.08, 2.4, 0, 2.45, 0, roof, 0.12);
  g.box(3.4, 0.08, 0.45, 0, 0.5, -0.6, '#6b4426');
  for (const x of [-1.4, 1.4]) g.box(0.08, 0.5, 0.4, x, 0.25, -0.6, WOOD);
  g.box(3.6, 0.6, 0.06, 0, 0.9, -0.95, '#2f4f6f');
  return g.build();
}

const _o = { x: 0, z: 0 };

/** Houses on ground falling away more than this (m) are skipped rather than stilted over a cliff. */
const MAX_FOUNDATION = 9;

/** Height of the footprint centre above the lowest footprint corner (0 on flat or rising ground). */
function footprintDrop(path: RoadPath, s: number, side: 1 | -1, e: number, w: number, d: number): number {
  const hw = path.width[path.idx(s)] * 0.5;
  const yc = nearHeight(path, path.idx(s), side * (hw + e));
  let lo = yc;
  for (const ds of [-w / 2, 0, w / 2]) {
    const i = path.idx(s + ds);
    const h = path.width[i] * 0.5;
    for (const de of [-d / 2, d / 2]) lo = Math.min(lo, nearHeight(path, i, side * (h + e + de)));
  }
  return yc - lo;
}

/** Add a stone foundation reaching `drop` (+ margin) below the house floor. Disposes `geo`. */
function withFoundation(geo: THREE.BufferGeometry, w: number, d: number, drop: number): THREE.BufferGeometry {
  const H = drop + 1.2;
  const f = new GeoBuilder()
    .box(w + 0.35, H, d + 0.35, 0, -H / 2 + 0.05, 0, '#6f685e')
    .box(w + 0.5, 0.22, d + 0.5, 0, 0.0, 0, '#8a8277') // capping course under the floor
    .build();
  const merged = mergeGeometries([geo, f], false);
  f.dispose();
  if (!merged) return geo;
  geo.dispose();
  merged.computeBoundingSphere();
  merged.computeBoundingBox();
  return merged;
}

/** Put an object on the ground at (s, side*(hw+e)) facing the road. */
export function placeFacingRoad(path: RoadPath, obj: THREE.Object3D, s: number, side: 1 | -1, e: number, yawOffset = 0, lift = 0) {
  const i = path.idx(s);
  const hw = path.width[i] * 0.5;
  const d = side * (hw + e);
  // footprint in the object's own frame (before it is placed), so the bus can crash into it off-road
  obj.position.set(0, 0, 0);
  obj.rotation.set(0, 0, 0);
  obj.updateMatrixWorld(true);
  _box.setFromObject(obj);
  const y = nearHeight(path, i, d, _o);
  obj.position.set(_o.x, y + lift, _o.z);
  // direction toward road = -side * right
  const rx = -path.tz[i];
  const rz = path.tx[i];
  const dx = -side * rx;
  const dz = -side * rz;
  obj.rotation.y = Math.atan2(dx, dz) + yawOffset;
  if (!_box.isEmpty()) {
    const hx = (_box.max.x - _box.min.x) / 2;
    const hz = (_box.max.z - _box.min.z) / 2;
    const tall = _box.max.y - _box.min.y > 0.9;
    if (tall && hx > 0.25 && hz > 0.25) {
      // box centre offset, rotated into the world
      const cx = (_box.max.x + _box.min.x) / 2;
      const cz = (_box.max.z + _box.min.z) / 2;
      const yaw = obj.rotation.y;
      const wx = _o.x + cx * Math.cos(yaw) + cz * Math.sin(yaw);
      const wz = _o.z - cx * Math.sin(yaw) + cz * Math.cos(yaw);
      obstacles.add({ x: wx, z: wz, hx, hz, yaw, kind: hx * hz > 2 ? 'building' : 'prop' });
    }
  }
  return obj;
}
const _box = new THREE.Box3();

export function signBoard(path: RoadPath, s: number, side: 1 | -1, e: number, tex: THREE.Texture, w: number, h: number, postH: number): THREE.Group {
  const grp = new THREE.Group();
  const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, postH, 0.1), new THREE.MeshLambertMaterial({ color: '#555' }));
  post.position.y = postH / 2;
  grp.add(post);
  const board = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ map: tex }));
  board.position.set(0, postH + h / 2 - 0.1, 0.06);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshLambertMaterial({ color: '#8a8a8a' }));
  back.position.set(0, postH + h / 2 - 0.1, 0.055);
  back.rotation.y = Math.PI;
  grp.add(board, back);
  placeFacingRoad(path, grp, s, side, e);
  // turn the board to face oncoming bus traffic a little
  grp.rotation.y += side < 0 ? 0.5 : -0.5;
  return grp;
}

export function decorateVillages(path: RoadPath, chunk: Chunk) {
  const s0 = path.sOf(chunk.i0);
  const s1 = path.sOf(chunk.i1);
  path.stops.forEach((stop, k) => buildVillagePart(path, chunk, stop, k, s0, s1));
  mergeStatic(chunk.near);
}

/**
 * Merge all vertex-coloured static meshes tagged `mergeable` into ONE mesh
 * (one draw call for every house in the chunk). Textured parts stay separate.
 */
function mergeStatic(group: THREE.Group) {
  const parts: THREE.BufferGeometry[] = [];
  const victims: THREE.Mesh[] = [];
  group.updateMatrixWorld(true);
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || !m.userData.mergeable) return;
    const g = m.geometry.clone().applyMatrix4(m.matrixWorld);
    parts.push(g);
    victims.push(m);
  });
  if (parts.length < 2) return;
  for (const v of victims) {
    // keep textured children (signs, stupa eyes) by re-parenting them to the group
    for (const ch of [...v.children]) {
      if (!(ch as THREE.Mesh).userData?.mergeable) group.attach(ch);
    }
    v.parent?.remove(v);
  }
  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  if (!merged) return;
  merged.computeBoundingSphere();
  const mesh = new THREE.Mesh(merged, vertexColorMaterial());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.castShadow = true;
  mesh.name = 'village-merged';
  group.add(mesh);
}

function buildVillagePart(path: RoadPath, chunk: Chunk, stop: StopInfo, k: number, s0: number, s1: number) {
  const town = stop.kind !== 'stop';
  const span = town ? 105 : 62;
  if (stop.s + span + 30 < s0 || stop.s - span - 30 >= s1) return;
  const rng = new Rng(Math.floor(stop.s) * 31 + 7);
  const inChunk = (s: number) => s >= s0 && s < s1;
  const shadowMesh = (geo: THREE.BufferGeometry) => {
    const m = new THREE.Mesh(geo, vertexColorMaterial());
    m.castShadow = true;
    m.userData.castShadow = true;
    m.userData.mergeable = true;
    m.receiveShadow = true;
    return m;
  };

  const vs = path.villageStyles[k] ?? { kind: 'hamlet', density: 0.6, shops: 0.1, thatch: 0, floors3: 0.2, flagStrings: 1, extras: [] };
  const mustang = activeMap().houses === 'mustang';
  const look = villageLooks(path)[k];
  const L = look.layout;
  const pumpHere = serviceStops(path).some((x) => x.index === k && x.fuel);
  const pumpS = stop.s + SERVICE_SPOTS.pump;
  // houses (deterministic per village; each chunk only adds the ones inside it)
  // rows: hill side, a second row behind it (cluster), valley side
  const rows: { side: 1 | -1; back: number }[] = [{ side: 1, back: 0 }];
  if (L === 'cluster') rows.push({ side: 1, back: 8.5 });
  rows.push({ side: -1, back: 0 });
  for (const { side, back } of rows) {
    let s = stop.s - span + (back ? 3 : 0);
    while (s < stop.s + span) {
      const shop = !back && rng.chance(vs.shops * (L === 'scattered' ? 0.3 : 1));
      const thatch = !mustang && !shop && (look.roof ? look.roof === 'thatch' : rng.chance(vs.thatch));
      const style = activeMap().houses;
      const { geo, w, d } = mustang
        ? mustangHouseGeometry(rng, shop, look)
        : style === 'tharu' && !(look.modern && rng.chance(look.modern))
          ? tharuHouseGeometry(rng, shop, look)
          : style === 'newar' && !(look.modern && rng.chance(look.modern))
            ? newarHouseGeometry(rng, shop, look)
            : (vs.modern ?? look.modern ?? 0) && rng.chance(vs.modern ?? look.modern ?? 0)
              ? concreteHouseGeometry(rng, shop)
              : houseGeometry(rng, { shop, thatch, floors3: look.floors3 ?? vs.floors3, look: activeMap().houses === 'hill' ? look : undefined });
      const gap = rng.range(2.0, 4.5) / vs.density + (vs.density < 0.6 ? rng.range(2, 9) : 0) + (L === 'scattered' ? rng.range(6, 14) : 0) + (back ? rng.range(1, 4) : 0);
      const sc = s + w / 2;
      const nearStop = Math.abs(sc - stop.s) < 14;
      const sideSkip = vs.kind === 'pass' ? 0.35 : vs.density > 1.2 ? 0.08 : town ? 0.2 : 0.4;
      const layoutSkip = (L === 'oneSide' && side < 0 && rng.chance(0.85)) || (L === 'cluster' && side < 0 && rng.chance(0.5));
      const skip = layoutSkip || path.blocksChowk(sc, w / 2 + 1, side) || (side < 0 && (nearStop || (pumpHere && Math.abs(sc - pumpS) < SERVICE_SPOTS.pumpHalf + w / 2 + 2) || rng.chance(sideSkip))) || (side > 0 && (Math.abs(sc - (stop.s + 16)) < 5 || (!!stop.break && sc > stop.s + 19 && sc < stop.s + 44))) || rng.chance(vs.density < 0.6 ? 0.25 : 0.06);
      const e = (side > 0 ? 3.2 : 3.6) + d / 2 + rng.range(0, side > 0 ? 3 : 1.5) * (vs.density > 1.2 ? 0.3 : 1) + back + (L === 'scattered' ? rng.range(2, 9) : 0);
      // how far the ground falls away under the footprint (valley-side houses sit on steep drops)
      const drop = !skip && inChunk(sc) ? footprintDrop(path, sc, side, e, w, d) : 0;
      if (!skip && inChunk(sc) && drop <= MAX_FOUNDATION) {
        // a tall dry-stone foundation down to the lowest corner, so the house never hangs in the air
        const built = drop > 1.4 ? withFoundation(geo, w, d, drop) : geo;
        const m = shadowMesh(built);
        placeFacingRoad(path, m, sc, side, e, rng.range(-0.06, 0.06));
        chunk.near.add(m);
        if (shop && vs.extras.includes('signs')) m.add(shopSign(rng, d, mustang));
      } else geo.dispose();
      s += w + gap;
    }
  }
  buildVillageExtras(path, chunk, stop, vs, rng, inChunk, shadowMesh);

  // tea shop with bench (hill side, just past the stop)
  const ts = stop.s + 16;
  if (inChunk(ts)) {
    const m = shadowMesh(teaShopGeometry());
    placeFacingRoad(path, m, ts, 1, 4.6);
    chunk.near.add(m);
    const lodge = activeMap().houses === 'mustang';
    const tex = stop.hotel
      ? textTexture([{ text: stop.hotel[0], size: 30, color: '#fff' }, { text: stop.hotel[1], size: 18, color: '#ffe14d' }], '#a3201b', 256, 128, '#ffe14d')
      : lodge
        ? textTexture([{ text: 'होटल', size: 44, color: '#fff' }, { text: 'LODGE & BAKERY', size: 22, color: '#ffe14d' }], '#7a2e22', 256, 128, '#ffe14d')
        : textTexture([{ text: 'चिया पसल', size: 44, color: '#fff' }, { text: 'TEA SHOP', size: 24, color: '#ffe14d' }], '#1d6f42', 256, 128, '#ffe14d');
    const board = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.3), new THREE.MeshLambertMaterial({ map: tex }));
    board.position.set(0, 3.4, 3.4);
    board.rotation.x = -0.1;
    m.add(board);
  }
  // hotel stops: a row of roadside eateries where the whole bus has tea / khana
  if (stop.break) {
    const menus: [string, string, string][] = [
      ['दाल भात तरकारी', 'KHANA · DAL BHAT', '#1f4fa0'],
      ['चिया · समोसा · जेरी', 'TEA & SNACKS', '#1d6f42'],
      ['माछा · मासु · भात', 'FISH · MEAT · RICE', '#8e44ad'],
    ];
    for (let q = 0; q < 2; q++) {
      const hs = stop.s + 27 + q * 10;
      if (!inChunk(hs)) continue;
      const m = shadowMesh(teaShopGeometry());
      placeFacingRoad(path, m, hs, 1, 4.6, rng.range(-0.05, 0.05));
      chunk.near.add(m);
      const [ne, en, bg] = menus[(k + q) % menus.length];
      const tex = textTexture([{ text: ne, size: 28, color: '#fff' }, { text: en, size: 18, color: '#ffe14d' }], bg, 256, 128, '#ffffff');
      const board = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.3), new THREE.MeshLambertMaterial({ map: tex }));
      board.position.set(0, 3.4, 3.4);
      board.rotation.x = -0.1;
      m.add(board);
    }
  }

  // petrol pump with a roadside mechanic (valley side, just past the stop box)
  if (pumpHere && inChunk(pumpS)) {
    const m = shadowMesh(pumpGeometry());
    placeFacingRoad(path, m, pumpS, -1, 6);
    chunk.near.add(m);
    const fuelTex = textTexture([{ text: 'पेट्रोल पम्प', size: 40, color: '#fff' }, { text: 'PETROL · DIESEL', size: 24, color: '#ffe14d' }], '#1d6f42', 256, 128, '#ffe14d');
    const fasc = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.0), new THREE.MeshLambertMaterial({ map: fuelTex }));
    fasc.position.set(-4, 4.95, 3.56); // on the canopy edge facing the road
    m.add(fasc);
    const pole = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.1), new THREE.MeshLambertMaterial({ map: fuelTex, side: THREE.DoubleSide }));
    pole.position.set(-10.2, 6.1, 4.4); // tall price-board pole at the road end
    pole.rotation.y = 0.6;
    m.add(pole);
    const mechTex = textTexture([{ text: 'मर्मत', size: 44, color: '#fff' }, { text: 'MECHANIC · TYRE', size: 22, color: '#ffe14d' }], '#a3201b', 256, 128, '#ffe14d');
    const mb = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.2), new THREE.MeshLambertMaterial({ map: mechTex }));
    mb.position.set(6.5, 3.55, 1.25);
    m.add(mb);
  }

  // bus stop shelter + signs (valley side at the stop)
  if (inChunk(stop.s)) {
    const sh = shadowMesh(shelterGeometry(look.shelter));
    placeFacingRoad(path, sh, stop.s - 3, -1, 2.9);
    chunk.near.add(sh);
    const t1 = textTexture(
      [
        { text: stop.nameNe, size: 40, color: '#fff' },
        { text: stop.name, size: 30, color: '#fff' },
      ],
      '#1f4fa0',
      320,
      140,
      '#ffffff',
    );
    chunk.near.add(signBoard(path, stop.s + 9, -1, 1.6, t1, 2.4, 1.05, 2.2));
    const t2 = textTexture([{ text: 'बस बिसौनी', size: 34, color: '#111' }, { text: 'BUS STOP', size: 26, color: '#c0392b' }], '#ffd21f', 200, 120, '#111');
    chunk.near.add(signBoard(path, stop.s - 9, -1, 1.4, t2, 1.2, 0.72, 2.0));
  }

  // landmark: stupa / shrine / chautara
  const kinds = activeMap().landmarks;
  const lk = kinds[k % kinds.length];
  const ls = stop.s - (town ? 70 : 36);
  if (inChunk(ls)) {
    if (lk === 'stupa') {
      const st = stupaParts();
      placeFacingRoad(path, st, ls, 1, 6.5);
      chunk.near.add(st);
      // prayer flags radiating from the spire
      const top = new THREE.Vector3(0, 7.6, 0);
      st.updateMatrixWorld(true);
      const topW = top.clone().applyMatrix4(st.matrixWorld);
      for (let q = 0; q < 4; q++) {
        const a = (q / 4) * Math.PI * 2 + Math.PI / 4;
        const end = new THREE.Vector3(Math.cos(a) * 7, 1.2, Math.sin(a) * 7).applyMatrix4(st.matrixWorld);
        addFlagString(chunk.near, topW, end, 0.5);
      }
    } else if (lk === 'chorten') {
      const m = shadowMesh(chortenGeometry());
      placeFacingRoad(path, m, ls, 1, 4.6);
      chunk.near.add(m);
      // flags from the chorten top down to the roadside
      m.updateMatrixWorld(true);
      const top = new THREE.Vector3(0, 5.6, 0).applyMatrix4(m.matrixWorld);
      for (const a of [-0.9, 0.9]) addFlagString(chunk.near, top, new THREE.Vector3(Math.sin(a) * 7, 0.6, Math.cos(a) * 6).applyMatrix4(m.matrixWorld), 0.5);
    } else if (lk === 'pagoda') {
      const m = shadowMesh(pagodaGeometry());
      placeFacingRoad(path, m, ls, 1, 7.5);
      chunk.near.add(m);
    } else if (lk === 'tower') {
      const m = shadowMesh(viewTowerGeometry());
      placeFacingRoad(path, m, ls, 1, 7);
      chunk.near.add(m);
    } else if (lk === 'shiva') {
      const m = shadowMesh(shivaTempleGeometry());
      placeFacingRoad(path, m, ls, -1, 5.5);
      chunk.near.add(m);
    } else if (lk === 'mani') {
      const m = shadowMesh(maniWallGeometry(rng));
      placeFacingRoad(path, m, ls, -1, 2.4);
      chunk.near.add(m);
      const c = shadowMesh(chortenGeometry(0.55));
      placeFacingRoad(path, c, ls + 8.5, -1, 2.6);
      chunk.near.add(c);
    } else if (lk === 'shrine') {
      const m = shadowMesh(shrineGeometry());
      placeFacingRoad(path, m, ls, 1, 5.0);
      chunk.near.add(m);
    } else {
      const m = shadowMesh(chautaraGeometry());
      placeFacingRoad(path, m, ls, -1, 5.6);
      chunk.near.add(m);
      const tg = treeGeometry('pipal');
      for (const [geo, mat] of [
        [tg.trunk, barkMaterial()],
        [tg.leaves, foliageMaterial()],
      ] as const) {
        if (!geo) continue;
        const tree = new THREE.Mesh(geo, mat);
        tree.position.y = 1.3;
        tree.castShadow = true;
        tree.receiveShadow = true;
        tree.userData.castShadow = true;
        m.add(tree);
      }
    }
  }
  // a long suspension footbridge over the river near some high-valley villages
  if (activeMap().houses === 'mustang' && (k === 2 || k === 5)) {
    const bs = stop.s + 48;
    if (inChunk(bs)) chunk.near.add(suspensionBridge(path, bs));
  }
  // the one civic building only this village has
  const civ = civicGeometry(villageCivics(path)[k], new Rng(Math.floor(stop.s) * 17 + 3));
  if (civ) {
    const cs = stop.s + (town ? 60 : 44) * (civ.side > 0 ? -1 : 1) + (civ.side > 0 ? -6 : 0);
    if (inChunk(cs)) {
      const m = shadowMesh(civ.geo);
      placeFacingRoad(path, m, cs, civ.side, civ.e);
      chunk.near.add(m);
      if (civ.sign) chunk.near.add(signBoard(path, cs + 7, civ.side, 1.4, textTexture([{ text: civ.sign[0], size: 32, color: '#fff' }, { text: civ.sign[1], size: 18, color: '#ffe14d' }], civ.sign[2], 256, 112, '#ffffff'), 1.7, 0.75, 1.6));
    } else civ.geo.dispose();
  }
  // haystacks on the valley terraces (farming villages)
  for (let q = 0; q < (look.hay ? (town ? 4 : 6) : 0); q++) {
    const hs = stop.s + rng.range(-span, span);
    const e = rng.range(8, 11);
    if (!inChunk(hs)) continue;
    const g = new GeoBuilder();
    g.cyl(0.05, 0.05, 3.2, 4, 0, 1.6, 0, '#5a3b25');
    g.cone(1.2, 2.6, 8, 0, 1.3, 0, '#c9a24a');
    g.cone(0.5, 0.6, 8, 0, 2.8, 0, '#b08a3a');
    const m = shadowMesh(g.build());
    placeFacingRoad(path, m, hs, -1, e);
    chunk.near.add(m);
  }
}
