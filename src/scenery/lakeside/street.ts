import * as THREE from 'three';
import { GeoBuilder } from '../../utils/geo';
import { Rng } from '../../utils/rng';
import { textTexture } from '../textures';
import { barkMaterial, treeGeometry, type TreeKind } from '../trees';
import { foliageMaterial } from '../foliage';
import { addFlagString } from '../props';
import { buildBus, type BusModel } from '../../bus/busModel';
import type { BusId } from '../../bus/busTypes';
import { BUS_Z, GHAT_Z, LAND_Y, ROAD_W, ROAD_X, ROAD_Z, SHORE_X, STREET_X0 } from './layout';

/**
 * The Lakeside strip, from the street photo: grey asphalt with no markings and a grey curb,
 * 3–5 storey concrete buildings in orange, brick, cream, pink and pale blue with blue trim,
 * balconies, rooftop water tanks, white awnings over the shops, lots of signboards,
 * concrete power poles with tangled wires and a row of parked motorbikes.
 * On the lake side: a paved promenade under big trees, a chautara, and the Barahi ghat.
 */
const Y = LAND_Y;
const FACADE = ['#d9662f', '#b5533a', '#efe2c4', '#f2b8b0', '#a9c6dd', '#f4f0e6', '#e8c45a', '#cfd6c0', '#e79a5b'];
const TRIM = ['#2f6fb3', '#f4f0e6', '#2a8a7a', '#8e2f2a'];
// invented shop names in the spirit of the photo (no real businesses)
const SIGNS: [string, string, string][] = [
  ['LAKESIDE CAFÉ', 'ताल किनार क्याफे', '#7a1f1f'],
  ['HOTEL PHEWA VIEW', 'होटल फेवा भ्यु', '#1d4f91'],
  ['ANNAPURNA TREKS', 'ट्रेकिङ', '#1f6b3a'],
  ['MOMO HOUSE', 'मःम घर', '#b8321f'],
  ['FISHTAIL BAKERY', 'बेकरी', '#6b3d1f'],
  ['BOOK SHOP', 'किताब पसल', '#2b2b2b'],
  ['PARAGLIDING', 'प्याराग्लाइडिङ', '#d9661a'],
  ['MONEY EXCHANGE', 'मनी एक्सचेन्ज', '#0f6f5f'],
  ['ROOFTOP RESTAURANT', 'रेस्टुरेन्ट', '#8a1f4f'],
  ['HIMALAYAN GEAR', 'हिमालयन गियर', '#24406b'],
  ['PASHMINA', 'पश्मिना', '#7b2d6b'],
  ['GUEST HOUSE', 'गेस्ट हाउस', '#2f5f2f'],
  ['TIBETAN CRAFTS', 'तिब्बती हस्तकला', '#a3361f'],
  ['JUICE BAR', 'जुस', '#e0a21a'],
  ['TRAVEL & TOURS', 'ट्राभल्स', '#1f5f8f'],
  ['PARCEL SERVICE', 'पार्सल सेवा', '#3a3a3a'],
];

function lambert(opts: THREE.MeshLambertMaterialParameters = {}) {
  return new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, ...opts });
}

export interface Street {
  group: THREE.Group;
  bus: BusModel;
  setBus(id: BusId): void;
}

export function buildStreet(rng: Rng, density: number, busId: BusId): Street {
  const group = new THREE.Group();
  const g = new GeoBuilder(); // static concrete, wood and stone, one draw call
  const z0 = ROAD_Z[0];
  const z1 = ROAD_Z[1];
  const len = z1 - z0;
  const zc = (z0 + z1) / 2;

  // road, curb and sidewalk
  g.box(ROAD_W, 0.1, len, ROAD_X, Y + 0.05, zc, '#5c5e62');
  g.box(0.3, 0.28, len, ROAD_X + ROAD_W / 2 + 0.15, Y + 0.14, zc, '#b9b6ad');
  g.box(STREET_X0 - (ROAD_X + ROAD_W / 2) - 0.3, 0.22, len, (STREET_X0 + ROAD_X + ROAD_W / 2 + 0.3) / 2, Y + 0.11, zc, '#9d998f');
  g.box(0.3, 0.2, len, ROAD_X - ROAD_W / 2 - 0.15, Y + 0.1, zc, '#a9a69d');
  // lake promenade: paving, a low stone wall along the water
  g.box(5, 0.12, len, SHORE_X + 7, Y + 0.06, zc, '#a59d88');
  g.box(0.5, 0.7, len, SHORE_X + 0.6, Y + 0.2, zc, '#8c887d');

  // Barahi ghat: wooden landing with steps down to the boats
  g.box(10, 0.3, 14, SHORE_X - 3, 0.55, GHAT_Z, '#7a5a3a');
  for (let k = 0; k < 4; k++) g.box(1.2, 0.3, 10, SHORE_X + 1.5 + k * 1.2, 0.7 + k * 0.28, GHAT_Z, '#8d897e');
  for (let k = 0; k < 5; k++) for (const s of [-1, 1]) g.cyl(0.14, 0.14, 1.6, 5, SHORE_X - 7.5 + k * 2.2, 0, GHAT_Z + s * 6.8, '#4f3a28');
  // ticket booth for the boats
  g.box(3, 2.6, 3, SHORE_X + 10, Y + 1.3, GHAT_Z - 9, '#2f6fb3');
  g.box(3.6, 0.2, 3.6, SHORE_X + 10, Y + 2.7, GHAT_Z - 9, '#b2412e');

  // chautara: two-step stone platform round a pipal tree, by the ghat
  const chz = GHAT_Z + 22;
  g.box(7, 0.5, 7, SHORE_X + 13, Y + 0.25, chz, '#8b8578');
  g.box(5.2, 0.5, 5.2, SHORE_X + 13, Y + 0.75, chz, '#9a9487');

  // street lamps along the promenade
  for (let z = z0 + 20; z < z1; z += 38) {
    g.cyl(0.07, 0.1, 4.2, 6, SHORE_X + 10, Y + 2.1, z, '#2d3035');
    g.box(0.9, 0.08, 0.08, SHORE_X + 10.4, Y + 4.15, z, '#2d3035');
    g.box(0.35, 0.22, 0.3, SHORE_X + 10.85, Y + 4.05, z, '#f6eccc');
  }

  // ---------- buildings on the east side of the road ----------
  const signMeshes: THREE.Mesh[] = [];
  let z = z0;
  let si = rng.int(0, SIGNS.length - 1);
  while (z < z1) {
    const w = rng.range(8, 13);
    if (rng.chance(0.12)) {
      z += rng.range(4, 6); // a lane between buildings
      continue;
    }
    const floors = rng.pick([2, 3, 3, 4, 4, 4, 5]);
    const fh = 3.1;
    const H = floors * fh;
    const D = rng.range(12, 16);
    const x0 = STREET_X0 + rng.range(0, 1.2);
    const mz = z + w / 2;
    const facade = rng.pick(FACADE);
    const trim = rng.pick(TRIM);
    g.box(D, H, w - 0.2, x0 + D / 2, Y + H / 2, mz, facade);
    // floor bands
    for (let f = 1; f <= floors; f++) g.box(0.35, 0.22, w, x0 - 0.1, Y + f * fh, mz, trim);
    // ground floor shop: dark opening, shutters, white awning, signboard
    g.box(0.12, 2.6, w * 0.78, x0 - 0.05, Y + 1.35, mz, '#2f2b28');
    if (rng.chance(0.4)) g.box(0.14, 1.0, w * 0.76, x0 - 0.07, Y + 2.15, mz, '#8d9196'); // half-open shutter
    const awn = rng.pick(['#f3f3ee', '#f3f3ee', '#f3f3ee', '#2f6fb3', '#d9661a', '#3f8a46']);
    g.box(2.2, 0.08, w * 0.85, x0 - 1.0, Y + 2.75, mz, awn, 0, 0, -0.32);
    // windows (and balconies) on the upper floors
    const nWin = Math.max(2, Math.floor(w / 2.7));
    for (let f = 1; f < floors; f++) {
      const wy = Y + f * fh + 1.55;
      const balcony = rng.chance(0.45);
      for (let k = 0; k < nWin; k++) {
        const wz = z + ((k + 0.5) / nWin) * w;
        g.box(0.1, 1.45, 1.25, x0 - 0.04, wy, wz, '#26303a');
        g.box(0.14, 0.12, 1.45, x0 - 0.06, wy - 0.78, wz, trim);
      }
      if (balcony) {
        g.box(1.2, 0.15, w * 0.7, x0 - 0.6, Y + f * fh + 0.12, mz, '#d8d4ca');
        g.box(0.08, 0.9, w * 0.7, x0 - 1.15, Y + f * fh + 0.6, mz, trim);
      }
    }
    // roof: parapet, stair hut, water tank, sometimes a red tin roof or a rooftop terrace
    g.box(D, 0.7, w - 0.2, x0 + D / 2, Y + H + 0.35, mz, facade);
    g.box(D - 0.8, 0.75, w - 1.0, x0 + D / 2, Y + H + 0.4, mz, '#a8a49a');
    if (rng.chance(0.6)) g.box(3, 2.6, 3, x0 + D - 3, Y + H + 1.3, mz + rng.range(-w / 4, w / 4), facade);
    g.cyl(0.8, 0.8, 1.6, 10, x0 + D - 2.5, Y + H + 3.0, mz - w / 4, rng.pick(['#22262b', '#2d63b0', '#22262b']));
    if (rng.chance(0.3)) g.box(D * 0.6, 0.15, w * 0.9, x0 + D * 0.45, Y + H + 2.5, mz, '#b2412e', 0, 0, 0.12);
    if (rng.chance(0.3)) {
      // rooftop restaurant umbrellas
      for (let k = 0; k < 2; k++) {
        const uz = z + (k + 1) * (w / 3);
        g.cyl(0.05, 0.05, 2.2, 5, x0 + 2, Y + H + 1.5, uz, '#d8d4ca');
        g.cone(1.5, 0.6, 8, x0 + 2, Y + H + 2.7, uz, rng.pick(['#d9661a', '#2f6fb3', '#3f8a46', '#b2412e']));
      }
    }

    // signboard above the awning (its own small mesh: a canvas texture)
    const [en, ne, bg] = SIGNS[si++ % SIGNS.length];
    const tex = textTexture(
      [
        { text: en, color: '#fff', size: 34, font: 'Arial Black, Arial, sans-serif' },
        { text: ne, color: '#ffe9a8', size: 22 },
      ],
      bg,
      320,
      96,
      '#f4f0e6',
    );
    const sw = Math.min(w * 0.8, 7.5);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(sw, sw * 0.3), new THREE.MeshLambertMaterial({ map: tex }));
    sign.rotation.y = -Math.PI / 2;
    sign.position.set(x0 - 0.2, Y + 3.35 + sw * 0.15, mz);
    sign.userData.sharedMap = true;
    signMeshes.push(sign);
    // tall hotels get a vertical sign too
    if (floors >= 4 && rng.chance(0.5)) {
      const [ven, , vbg] = SIGNS[si++ % SIGNS.length];
      const vt = textTexture([{ text: ven.split(' ')[0], color: '#fff', size: 30, font: 'Arial Black, Arial, sans-serif' }], vbg, 256, 64, '#fff');
      const vs = new THREE.Mesh(new THREE.PlaneGeometry(5.5, 1.3), new THREE.MeshLambertMaterial({ map: vt, side: THREE.DoubleSide }));
      vs.rotation.set(0, 0, Math.PI / 2);
      vs.position.set(x0 - 0.9, Y + H - 3.2, z + 0.6);
      vs.userData.sharedMap = true;
      signMeshes.push(vs);
    }
    z += w;
  }

  // ---------- concrete power poles and their tangle of wires ----------
  const wire: number[] = [];
  const poleX = ROAD_X - ROAD_W / 2 - 1.0;
  const poles: number[] = [];
  for (let pz = z0 + 8; pz < z1; pz += rng.range(28, 36)) poles.push(pz);
  const sagLine = (a: THREE.Vector3, b: THREE.Vector3, sag: number) => {
    const n = 10;
    for (let k = 0; k < n; k++) {
      const t0 = k / n;
      const t1 = (k + 1) / n;
      const p0 = a.clone().lerp(b, t0);
      const p1 = a.clone().lerp(b, t1);
      p0.y -= Math.sin(t0 * Math.PI) * sag;
      p1.y -= Math.sin(t1 * Math.PI) * sag;
      wire.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
    }
  };
  poles.forEach((pz, k) => {
    g.cyl(0.13, 0.2, 9, 6, poleX, Y + 4.5, pz, '#a3a09a');
    g.box(0.15, 0.15, 1.8, poleX, Y + 8.2, pz, '#a3a09a');
    if (rng.chance(0.3)) g.box(0.6, 0.9, 0.5, poleX + 0.3, Y + 6.2, pz, '#7b7f86'); // transformer box
    const next = poles[k + 1];
    if (next !== undefined) {
      for (const [dz, h, s] of [
        [-0.8, 8.25, 0.55],
        [0, 8.25, 0.6],
        [0.8, 8.25, 0.55],
        [0.2, 7.2, 0.9],
        [-0.3, 6.6, 1.1],
      ])
        sagLine(new THREE.Vector3(poleX, Y + h, pz + dz), new THREE.Vector3(poleX, Y + h, next + dz), s);
    }
    // service drops across the road to the buildings
    for (let d = 0; d < 3; d++) sagLine(new THREE.Vector3(poleX, Y + 7 - d * 0.4, pz), new THREE.Vector3(STREET_X0 - 0.2, Y + rng.range(5, 8), pz + rng.range(-8, 8)), rng.range(0.6, 1.4));
  });
  const wgeo = new THREE.BufferGeometry();
  wgeo.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
  const wires = new THREE.LineSegments(wgeo, new THREE.LineBasicMaterial({ color: '#25272a' }));
  wires.userData.noReflect = true;
  group.add(wires);
  for (const sm of signMeshes) sm.userData.noReflect = true;

  const statics = new THREE.Mesh(g.build(), lambert());
  statics.castShadow = statics.receiveShadow = true;
  group.add(statics, ...signMeshes);

  // ---------- trees on the promenade (and the chautara pipal) ----------
  const tm: THREE.Matrix4[] = [];
  for (let tz = z0 + 6; tz < z1; tz += rng.range(10, 18)) {
    if (Math.abs(tz - GHAT_Z) < 9) continue;
    const s = rng.range(1.5, 2.3);
    tm.push(new THREE.Matrix4().compose(new THREE.Vector3(SHORE_X + rng.range(2.5, 4.5), Y, tz), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rng.range(0, 6.3)), new THREE.Vector3(s, s, s)));
  }
  for (const part of treeParts('broad')) {
    const trees = new THREE.InstancedMesh(part.geo, part.mat, tm.length);
    tm.forEach((m, k) => trees.setMatrixAt(k, m));
    trees.castShadow = true;
    trees.userData.sharedGeo = trees.userData.sharedMat = true;
    group.add(trees);
  }
  for (const part of treeParts('pipal')) {
    const pipal = new THREE.Mesh(part.geo, part.mat);
    pipal.position.set(SHORE_X + 13, Y + 1, chz);
    pipal.scale.setScalar(2.4);
    pipal.castShadow = true;
    pipal.userData.sharedGeo = pipal.userData.sharedMat = true;
    group.add(pipal);
  }

  // ---------- parked motorbikes ----------
  const bike = new GeoBuilder();
  for (const x of [-0.65, 0.65]) bike.cyl(0.3, 0.3, 0.1, 10, x, 0.3, 0, '#1b1c1e', Math.PI / 2, 0, 0);
  bike.box(1.15, 0.32, 0.26, 0, 0.62, 0, '#ffffff');
  bike.box(0.45, 0.22, 0.3, 0.12, 0.85, 0, '#ffffff');
  bike.box(0.6, 0.1, 0.3, -0.3, 0.86, 0, '#1b1c1e');
  bike.box(0.08, 0.6, 0.08, 0.58, 0.85, 0, '#55585c', 0, 0, -0.3);
  bike.box(0.06, 0.06, 0.7, 0.66, 1.15, 0, '#1b1c1e');
  const bikeGeo = bike.build();
  const nb = Math.round(70 * density);
  const bikes = new THREE.InstancedMesh(bikeGeo, lambert(), nb);
  const BIKE = ['#c22a22', '#1d4f91', '#1b1c1e', '#e8e8e4', '#9aa0a6', '#2f7a3a'];
  let bz = z0 + 10;
  let k = 0;
  while (k < nb && bz < z1) {
    const run = rng.int(3, 9);
    for (let j = 0; j < run && k < nb; j++, k++) {
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(ROAD_X + ROAD_W / 2 - 0.9, Y + 0.1, bz),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI * 0.62 + rng.range(-0.15, 0.15)),
        new THREE.Vector3(1, 1, 1),
      );
      bikes.setMatrixAt(k, m);
      bikes.setColorAt(k, new THREE.Color(rng.pick(BIKE)));
      bz += 1.0;
    }
    bz += rng.range(12, 30);
    if (Math.abs(bz - BUS_Z) < 14) bz += 28;
  }
  bikes.count = k;
  bikes.castShadow = true;
  bikes.userData.noReflect = true;
  group.add(bikes);

  // prayer flags: across the ghat and from poles to the buildings
  addFlagString(group, new THREE.Vector3(SHORE_X - 7, 4.2, GHAT_Z - 6.8), new THREE.Vector3(SHORE_X + 13, Y + 7.5, chz), 1.4, 0.55);
  for (const pz of poles.filter((_, i) => i % 5 === 2)) addFlagString(group, new THREE.Vector3(poleX, Y + 7.6, pz), new THREE.Vector3(STREET_X0 - 0.2, Y + 8.5, pz + 6), 1.1, 0.5);

  // ---------- the bus, waiting in the left lane ----------
  const street: Street = {
    group,
    bus: placeBus(busId),
    setBus(id: BusId) {
      group.remove(street.bus.root);
      disposeTree(street.bus.root);
      street.bus = placeBus(id);
      group.add(street.bus.root);
    },
  };
  group.add(street.bus.root);
  return street;
}

function placeBus(id: BusId): BusModel {
  const m = buildBus(id);
  m.root.position.set(ROAD_X - 1.9, Y + 0.1, BUS_Z);
  m.root.rotation.y = Math.PI / 2; // bus +X → north (-Z), on the left of the road
  m.exterior.visible = true;
  m.interior.visible = false;
  m.root.traverse((o) => {
    o.castShadow = true;
    o.userData.sharedMap = true; // livery textures are cached and shared with the game's bus
  });
  return m;
}

/** A tree kind's bark and leaf-card geometries with the game's shared materials (never dispose either). */
export function treeParts(kind: TreeKind): { geo: THREE.BufferGeometry; mat: THREE.Material }[] {
  const tg = treeGeometry(kind);
  const out: { geo: THREE.BufferGeometry; mat: THREE.Material }[] = [];
  if (tg.trunk) out.push({ geo: tg.trunk, mat: barkMaterial() });
  if (tg.leaves) out.push({ geo: tg.leaves, mat: foliageMaterial() });
  return out;
}

/** Free geometry and materials (textures here are shared caches, so leave them). */
export function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.geometry) return;
    if ((mesh as THREE.InstancedMesh).isInstancedMesh) (mesh as THREE.InstancedMesh).dispose();
    if (!o.userData.sharedGeo) mesh.geometry.dispose();
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) if (m && !o.userData.sharedMat) m.dispose();
  });
}
