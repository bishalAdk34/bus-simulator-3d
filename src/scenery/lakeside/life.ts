import * as THREE from 'three';
import { GeoBuilder } from '../../utils/geo';
import { Rng } from '../../utils/rng';
import { softDotTexture } from '../textures';
import { GHAT_Z, ISLAND, LAKE, SHORE_X, heightAt, lakeDist } from './layout';

/**
 * Everything that moves: doonga boats (bobbing at the ghat, a few being rowed across),
 * paragliders spiralling down from Sarangkot, a few birds, and morning mist on the water.
 * All motion is a pure function of time, so a recording is identical frame for frame.
 */
export type Updater = (t: number) => void;

// ---------------- doonga ----------------
interface BoatLook {
  paint: string;
  rim: string;
  canopy?: string;
}

const hullCache = new Map<string, THREE.BufferGeometry>();

/** One quad strip between two rails of points (each rail runs bow to stern). */
function strip(a: THREE.Vector3[], b: THREE.Vector3[]): THREE.BufferGeometry {
  const pos: number[] = [];
  for (let i = 0; i < a.length - 1; i++) {
    const p = [a[i], b[i], b[i + 1], a[i], b[i + 1], a[i + 1]];
    for (const v of p) pos.push(v.x, v.y, v.z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * Long, narrow wooden rowboat: a lofted hull (sections bow to stern, pointed ends
 * that rise), a coloured body with a darker rim band, plank benches across and an
 * optional canopy on four posts — like the boats in the dusk photo.
 */
function doongaGeometry(look: BoatLook): THREE.BufferGeometry {
  const key = look.paint + look.rim + (look.canopy ?? '');
  if (hullCache.has(key)) return hullCache.get(key)!;
  const L = 6.6;
  const W = 1.15;
  const N = 12;
  const rails: THREE.Vector3[][] = [[], [], [], [], [], []]; // topR, rimR, botR, botL, rimL, topL
  const hwAt = (t: number) => (W / 2) * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(t), 2.2)), 0.55) + 0.015;
  for (let i = 0; i <= N; i++) {
    const t = (i / N) * 2 - 1;
    const x = (t * L) / 2;
    const hw = hwAt(t);
    const top = 0.55 + 0.38 * Math.pow(Math.abs(t), 4);
    const bot = 0.04 + 0.28 * Math.pow(Math.abs(t), 3);
    rails[0].push(new THREE.Vector3(x, top, hw));
    rails[1].push(new THREE.Vector3(x, top - 0.13, hw * 0.98));
    rails[2].push(new THREE.Vector3(x, bot, hw * 0.55));
    rails[3].push(new THREE.Vector3(x, bot, -hw * 0.55));
    rails[4].push(new THREE.Vector3(x, top - 0.13, -hw * 0.98));
    rails[5].push(new THREE.Vector3(x, top, -hw));
  }
  const g = new GeoBuilder();
  const paint = new THREE.Color(look.paint);
  const under = paint.clone().multiplyScalar(0.7);
  g.add(strip(rails[0], rails[1]), look.rim);
  g.add(strip(rails[1], rails[2]), paint);
  g.add(strip(rails[2], rails[3]), under);
  g.add(strip(rails[3], rails[4]), paint);
  g.add(strip(rails[4], rails[5]), look.rim);
  // floor boards and benches
  g.box(L * 0.72, 0.05, W * 0.62, 0, 0.2, 0, paint.clone().lerp(new THREE.Color('#ffffff'), 0.25));
  for (const bx of [-1.7, -0.55, 0.6, 1.75]) g.box(0.32, 0.06, hwAt((bx * 2) / L) * 1.9, bx, 0.44, 0, look.paint === '#e8e8e4' ? '#7a5a3a' : paint.clone().lerp(new THREE.Color('#ffffff'), 0.35));
  if (look.canopy) {
    for (const px of [-1.2, 1.2]) for (const pz of [-0.42, 0.42]) g.cyl(0.03, 0.03, 1.35, 4, px, 1.2, pz, '#d8d4ca');
    g.box(2.9, 0.06, 0.62, 0, 1.92, 0.27, look.canopy, 0.28, 0, 0);
    g.box(2.9, 0.06, 0.62, 0, 1.92, -0.27, look.canopy, -0.28, 0, 0);
  }
  const geo = g.build();
  hullCache.set(key, geo);
  return geo;
}

const PAINTS = ['#2c63b8', '#2c63b8', '#2c63b8', '#3f86d0', '#2c63b8', '#3a9a4a', '#c23a2e', '#e2b736', '#e8e8e4', '#3f86d0'];
const RIMS = ['#6b2f22', '#1f2a44', '#6b2f22', '#2c63b8'];
const CANOPY = ['#c8342a', '#f2f2ee', '#d9e7f4'];

function rower(): THREE.BufferGeometry {
  const g = new GeoBuilder();
  g.box(0.42, 0.55, 0.32, 0, 0.75, 0, '#c8372d'); // life jacket
  g.ico(0.15, 0, 0, 1.18, 0, '#8a5a3c');
  g.box(0.1, 0.05, 2.6, 0.25, 0.85, 0, '#6b4a2c'); // oar across the boat
  return g.build();
}

/** `avoid`: camera-path points; boats keep clear of the low part of the flight. */
export function buildBoats(rng: Rng, density: number, lam: THREE.Material, avoid: THREE.Vector3[] = []): { group: THREE.Group; update: Updater } {
  const low = avoid.filter((p) => p.y < 8);
  const group = new THREE.Group();
  const boats: { m: THREE.Object3D; base: THREE.Vector3; yaw: number; ph: number }[] = [];
  const placed: { x: number; z: number }[] = [];
  const free = (x: number, z: number, d: number) => placed.every((p) => Math.hypot(p.x - x, p.z - z) > d);
  const addBoat = (x: number, z: number, yaw: number) => {
    const look: BoatLook = { paint: rng.pick(PAINTS), rim: rng.pick(RIMS), canopy: rng.chance(0.22) ? rng.pick(CANOPY) : undefined };
    if (look.canopy === '#c8342a') look.paint = '#3a9a4a'; // the green boat with the red canopy
    const m = new THREE.Mesh(doongaGeometry(look), lam);
    m.castShadow = true;
    m.userData.sharedGeo = true;
    m.position.set(x, 0, z);
    m.rotation.y = yaw;
    group.add(m);
    placed.push({ x, z });
    boats.push({ m, base: new THREE.Vector3(x, 0, z), yaw, ph: rng.range(0, 6.3) });
  };
  // the crowd of boats at Barahi ghat, loosely parallel, drifting at different angles
  const n = Math.round(34 * density);
  for (let k = 0, tries = 0; k < n && tries < 600; tries++) {
    const x = SHORE_X - rng.range(9, 70);
    const z = GHAT_Z + rng.range(-120, 110);
    if (!free(x, z, 4.6) || lakeDist(x, z) > -4) continue;
    if (low.some((p) => Math.hypot(p.x - x, p.z - z) < 7)) continue;
    addBoat(x, z, rng.range(-0.5, 0.5) + (rng.chance(0.3) ? Math.PI / 2 : 0));
    k++;
  }
  // a few tied up at Tal Barahi's jetty
  for (let k = 0; k < 4; k++) addBoat(ISLAND.x + ISLAND.r + 4 + k * 0.1, ISLAND.z + 3 + k * 2.1, rng.range(-0.06, 0.06));

  // rowed boats crossing the lake on slow loops
  const rgeo = rower();
  const movers: { m: THREE.Group; cx: number; cz: number; rx: number; rz: number; w: number; ph: number }[] = [];
  for (let k = 0; k < 4; k++) {
    const m = new THREE.Group();
    const hull = new THREE.Mesh(doongaGeometry({ paint: rng.pick(PAINTS), rim: rng.pick(RIMS), canopy: k === 1 ? '#c8342a' : undefined }), lam);
    hull.userData.sharedGeo = true;
    const who = new THREE.Mesh(rgeo, lam);
    who.position.set(-1.9, 0.2, 0);
    m.add(hull, who);
    m.traverse((o) => (o.castShadow = true));
    group.add(m);
    movers.push({ m, cx: rng.range(-320, -120), cz: rng.range(-280, -60), rx: rng.range(90, 170), rz: rng.range(50, 110), w: rng.range(0.012, 0.022) * (rng.chance(0.5) ? 1 : -1), ph: rng.range(0, 6.3) });
  }
  const update: Updater = (t) => {
    for (const b of boats) {
      b.m.position.y = Math.sin(t * 1.1 + b.ph) * 0.04 - 0.05;
      b.m.rotation.z = Math.sin(t * 0.9 + b.ph) * 0.02;
      b.m.rotation.x = Math.sin(t * 0.7 + b.ph * 1.7) * 0.03;
      b.m.rotation.y = b.yaw + Math.sin(t * 0.05 + b.ph) * 0.08;
    }
    for (const v of movers) {
      const a = t * v.w + v.ph;
      const x = v.cx + Math.cos(a) * v.rx;
      const z = v.cz + Math.sin(a) * v.rz;
      const dx = -Math.sin(a) * v.rx * Math.sign(v.w);
      const dz = Math.cos(a) * v.rz * Math.sign(v.w);
      v.m.position.set(x, Math.sin(t * 1.4 + v.ph) * 0.04 - 0.05, z);
      v.m.rotation.set(0, Math.atan2(-dz, dx), Math.sin(t * 1.6 + v.ph) * 0.03);
      const oar = v.m.children[1];
      oar.rotation.y = Math.sin(t * 2.2 + v.ph) * 0.45;
    }
  };
  return { group, update };
}

// ---------------- paragliders over Sarangkot ----------------
export function buildParagliders(rng: Rng, lam: THREE.Material): { group: THREE.Group; update: Updater } {
  const group = new THREE.Group();
  const COLS = ['#e63b2e', '#f5c518', '#1e88e5', '#ff7a1a', '#7cb342', '#e91e63', '#ffffff'];
  const fliers: { o: THREE.Group; cx: number; cz: number; r: number; ph: number; period: number }[] = [];
  for (let k = 0; k < 6; k++) {
    const o = new THREE.Group();
    // canopy: an arc of a cylinder, axis along the flight direction (+Z local), bulging up
    const arc = new THREE.CylinderGeometry(5, 5, 2.6, 12, 1, true, -1.0, 2.0);
    arc.rotateX(-Math.PI / 2);
    arc.translate(0, -5, 0);
    const g = new GeoBuilder().add(arc, rng.pick(COLS)).box(0.5, 0.9, 0.5, 0, -6.2, 0, '#2b2b30');
    const mesh = new THREE.Mesh(g.build(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, flatShading: true }));
    const lines = new THREE.LineSegments(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-4.2, -2.3, 0), new THREE.Vector3(0, -5.8, 0), new THREE.Vector3(4.2, -2.3, 0), new THREE.Vector3(0, -5.8, 0)]),
      new THREE.LineBasicMaterial({ color: '#444' }),
    );
    o.add(mesh, lines);
    o.scale.setScalar(1.25); // a little bigger than life so they read as specks of colour from the lake
    group.add(o);
    fliers.push({ o, cx: rng.range(-1100, -350), cz: rng.range(-1450, -1150), r: rng.range(50, 120), ph: rng.range(0, 1), period: rng.range(70, 110) });
  }
  void lam;
  const update: Updater = (t) => {
    for (const f of fliers) {
      const u = (t / f.period + f.ph) % 1; // 0 = launch at the top, 1 = landing by the lake
      const ground = heightAt(f.cx, f.cz);
      const y = Math.max(ground, 60) + (1 - u) * 300 + 40;
      const a = t * 0.11 * (f.r > 85 ? 1 : -1) + f.ph * 6.28;
      const drift = u * 420; // drift south toward the lake as they come down
      const x = f.cx + Math.cos(a) * f.r;
      const z = f.cz + drift + Math.sin(a) * f.r;
      f.o.position.set(x, y, z);
      const dir = f.r > 85 ? 1 : -1;
      f.o.rotation.set(0, -a - (dir > 0 ? 0 : Math.PI), 0.28 * dir);
    }
  };
  return { group, update };
}

// ---------------- birds ----------------
export function buildBirds(rng: Rng): { group: THREE.Group; update: Updater } {
  const group = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({ color: '#2b2b2e', side: THREE.DoubleSide });
  const wing = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, -0.15), new THREE.Vector3(0, 0, 0.15), new THREE.Vector3(0.9, 0, 0.05)]);
  const birds: { o: THREE.Group; l: THREE.Mesh; r: THREE.Mesh; ph: number; off: THREE.Vector3 }[] = [];
  for (let k = 0; k < 11; k++) {
    const o = new THREE.Group();
    const l = new THREE.Mesh(wing, mat);
    const r = new THREE.Mesh(wing, mat);
    r.scale.x = -1;
    o.add(l, r);
    group.add(o);
    birds.push({ o, l, r, ph: rng.range(0, 6.3), off: new THREE.Vector3(rng.range(-9, 9), rng.range(-3, 3), rng.range(-9, 9)) });
  }
  const update: Updater = (t) => {
    // a loose flock circling over the water between the ghat and the island
    const a = t * 0.12;
    const cx = 150 + Math.cos(a) * 70;
    const cz = -150 + Math.sin(a) * 55;
    for (const b of birds) {
      const flap = Math.sin(t * 9 + b.ph) * 0.7;
      b.l.rotation.z = flap;
      b.r.rotation.z = -flap;
      b.o.position.set(cx + b.off.x + Math.sin(t * 0.7 + b.ph) * 2, 22 + b.off.y + Math.sin(t * 0.5 + b.ph) * 1.5, cz + b.off.z);
      b.o.rotation.y = -a;
      b.o.scale.setScalar(1.3);
    }
  };
  return { group, update };
}

// ---------------- mist on the water ----------------
export function buildMist(rng: Rng): { group: THREE.Group; update: Updater } {
  const N = 110;
  const pos = new Float32Array(N * 3);
  const base = new Float32Array(N * 3);
  for (let k = 0; k < N; k++) {
    let x = 0;
    let z = 0;
    for (let tries = 0; tries < 20; tries++) {
      x = rng.range(LAKE.cx - LAKE.rx, SHORE_X - 20);
      z = rng.range(LAKE.cz - LAKE.rz, LAKE.cz + LAKE.rz);
      if (lakeDist(x, z) < -20) break;
    }
    base[k * 3] = x;
    base[k * 3 + 1] = rng.range(2, 9);
    base[k * 3 + 2] = z;
  }
  pos.set(base);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ map: softDotTexture(), size: 70, transparent: true, opacity: 0.13, depthWrite: false, color: '#fff3e6', sizeAttenuation: true }));
  pts.userData.sharedMap = true;
  pts.frustumCulled = false;
  const group = new THREE.Group();
  group.add(pts);
  const span = SHORE_X - 20 - (LAKE.cx - LAKE.rx); // wrap before reaching the Lakeside bank
  const update: Updater = (t) => {
    for (let k = 0; k < N; k++) {
      let x = base[k * 3] + t * 1.6; // a slow drift east
      x = LAKE.cx - LAKE.rx + ((((x - (LAKE.cx - LAKE.rx)) % span) + span) % span);
      pos[k * 3] = x;
      pos[k * 3 + 1] = base[k * 3 + 1] + Math.sin(t * 0.2 + k) * 0.6;
    }
    geo.attributes.position.needsUpdate = true;
  };
  return { group, update };
}
