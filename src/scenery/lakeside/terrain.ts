import * as THREE from 'three';
import { Rng } from '../../utils/rng';
import { fbm2, noise2 } from '../../utils/noise';
import type { TreeKind } from '../trees';
import { treeParts } from './street';
import { TERRAIN, heightAt, inStreet, lakeDist, slopeAt, ISLAND, SHORE_X } from './layout';

/**
 * Valley terrain: one heightfield whose grid is denser near the camera's flight path
 * (cells ~9 m there, ~60 m at the rim), vertex-coloured by height and slope:
 * mud banks, green flats, forested slopes, and terrace bands on the gentler hillsides
 * (the stepped fields behind Tal Barahi in the photo).
 */
export function buildTerrain(rng: Rng): THREE.Mesh {
  const N = 200;
  const { cx, cz, half } = TERRAIN;
  const warp = (t: number) => half * (0.3 * t + 0.7 * t * t * t);
  const pos = new Float32Array((N + 1) * (N + 1) * 3);
  const col = new Float32Array((N + 1) * (N + 1) * 3);
  const c = new THREE.Color();
  const C = {
    bed: new THREE.Color('#4e5d47'),
    mud: new THREE.Color('#8a7d5e'),
    grassA: new THREE.Color('#7aa24a'),
    grassB: new THREE.Color('#628f3c'),
    town: new THREE.Color('#8f9a5a'),
    forestA: new THREE.Color('#2d5426'),
    forestB: new THREE.Color('#3d6c2f'),
    terA: new THREE.Color('#8bb150'),
    terB: new THREE.Color('#6a963c'),
    rim: new THREE.Color('#3a5c33'),
  };
  for (let j = 0; j <= N; j++) {
    const z = cz + warp((j / N) * 2 - 1);
    for (let i = 0; i <= N; i++) {
      const x = cx + warp((i / N) * 2 - 1);
      const h = heightAt(x, z);
      const k = (j * (N + 1) + i) * 3;
      pos[k] = x;
      pos[k + 1] = h;
      pos[k + 2] = z;
      const n = noise2(x * 0.02, z * 0.02) * 0.5 + 0.5;
      if (h < 0.05) c.copy(C.bed);
      else if (h < 1.0) c.copy(C.mud).lerp(C.grassB, h);
      else {
        const s = slopeAt(x, z);
        const terraceMask = fbm2(x * 0.003 + 7, z * 0.003) > -0.05 && h > 14 && h < 320 && s > 0.1 && s < 0.55;
        if (terraceMask) c.copy(Math.floor(h / 4.5) % 2 ? C.terA : C.terB).lerp(C.forestB, n * 0.25);
        else if (s > 0.18 || h > 40) c.copy(C.forestA).lerp(C.forestB, n);
        else if (x > 380) c.copy(C.town).lerp(C.grassB, n * 0.6);
        else c.copy(C.grassA).lerp(C.grassB, n);
        if (h > 330) c.lerp(C.rim, 0.5);
      }
      col[k] = c.r;
      col[k + 1] = c.g;
      col[k + 2] = c.b;
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < N; j++)
    for (let i = 0; i < N; i++) {
      const a = j * (N + 1) + i;
      const b = a + 1;
      const d = a + N + 1;
      const e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
  mesh.receiveShadow = true;
  void rng;
  return mesh;
}

/** A random point, denser near the middle of the valley. */
function samplePoint(rng: Rng, out: { x: number; z: number }) {
  const a = rng.range(0, Math.PI * 2);
  const r = TERRAIN.half * 0.95 * Math.pow(rng.next(), 1.35);
  out.x = TERRAIN.cx + Math.cos(a) * r;
  out.z = TERRAIN.cz + Math.sin(a) * r;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

/** Forests: instanced broadleaf on the slopes, pines on the high ridges. */
export function buildForest(rng: Rng, density: number): THREE.InstancedMesh[] {
  const target = Math.round(5200 * density);
  // [broad, pine, farBroad, farPine]: beyond ~800 m a tree is a single ico or cone (4–8× fewer triangles)
  const sets: THREE.Matrix4[][] = [[], [], [], []];
  const tint: THREE.Color[][] = [[], [], [], []];
  let placed = 0;
  const p = { x: 0, z: 0 };
  for (let tries = 0; tries < target * 6 && placed < target; tries++) {
    samplePoint(rng, p);
    if (inStreet(p.x, p.z)) continue;
    if (lakeDist(p.x, p.z) < 5) continue;
    const h = heightAt(p.x, p.z);
    const s = slopeAt(p.x, p.z);
    const mask = fbm2(p.x * 0.004, p.z * 0.004) + s * 1.6 + (h > 40 ? 0.45 : 0) - (p.x > 380 ? 0.35 : 0);
    if (mask < 0.18) continue;
    // far trees are drawn bigger: a hillside a kilometre away should read as forest, not dots
    const far = Math.hypot(p.x - 150, p.z + 100);
    const big = rng.range(2.2, 3.4) * Math.min(2.2, 1 + far / 1100);
    _q.setFromAxisAngle(_up, rng.range(0, Math.PI * 2));
    _s.set(big, big * rng.range(0.85, 1.15), big);
    _p.set(p.x, h - 0.3, p.z);
    _m.compose(_p, _q, _s);
    const isPine = h > 200 && rng.chance(0.55);
    const set = (isPine ? 1 : 0) + (far > 800 ? 2 : 0);
    sets[set].push(_m.clone());
    placed++;
    // instance colour multiplies the tree's own vertex colours: keep it near white
    const v = rng.range(0.72, 1.08);
    tint[set].push(new THREE.Color(v * rng.range(0.85, 1.08), v * rng.range(0.92, 1.1), v * rng.range(0.75, 0.98)));
  }
  const out: THREE.InstancedMesh[] = [];
  const make = (kind: TreeKind, mats: THREE.Matrix4[], cols: THREE.Color[]) => {
    if (!mats.length) return;
    for (const part of treeParts(kind)) {
      const im = new THREE.InstancedMesh(part.geo, part.mat, mats.length);
      mats.forEach((m, k) => {
        im.setMatrixAt(k, m);
        im.setColorAt(k, cols[k]);
      });
      im.castShadow = true;
      im.userData.sharedGeo = im.userData.sharedMat = true;
      out.push(im);
    }
  };
  make('broad', sets[0], tint[0]);
  make('pine', sets[1], tint[1]);
  make('farBroad', sets[2], tint[2]);
  make('farPine', sets[3], tint[3]);
  return out;
}

/** Scattered houses: Pokhara town on the flats, white farmhouses dotted on the hills. */
export function buildHouses(rng: Rng, density: number): THREE.Group {
  const target = Math.round(520 * density);
  const walls = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), new THREE.MeshLambertMaterial({ flatShading: true }), target);
  // pyramid roofs (a 4-sided cone turned 45°) so they read as houses, not dice
  const roofGeo = new THREE.ConeGeometry(0.76, 1, 4).rotateY(Math.PI / 4).translate(0, 0.5, 0);
  const roofs = new THREE.InstancedMesh(roofGeo, new THREE.MeshLambertMaterial({ flatShading: true }), target);
  const WALL = ['#f4f1ea', '#efe4cc', '#f2d2c4', '#d9e4ee', '#f0c27a', '#e7e7e0'];
  const ROOF = ['#7d8088', '#b2412e', '#2f62a8', '#3f7a46', '#9a9a95'];
  const p = { x: 0, z: 0 };
  let n = 0;
  for (let tries = 0; tries < target * 12 && n < target; tries++) {
    samplePoint(rng, p);
    if (inStreet(p.x, p.z) || lakeDist(p.x, p.z) < 14) continue;
    if (Math.hypot(p.x - ISLAND.x, p.z - ISLAND.z) < 60) continue;
    const h = heightAt(p.x, p.z);
    const s = slopeAt(p.x, p.z);
    const town = p.x > SHORE_X + 60 || (p.z < -480 && p.x > -250); // Pokhara town and the north shore
    const chance = town ? 0.75 : s < 0.45 && h < 280 ? 0.12 : 0;
    if (!rng.chance(chance)) continue;
    const w = rng.range(6, 11);
    const d = rng.range(6, 10);
    const tall = town ? rng.range(5, 12) : rng.range(4, 6.5);
    const ry = rng.range(0, Math.PI * 2);
    _q.setFromAxisAngle(_up, ry);
    _p.set(p.x, h - 0.4, p.z);
    _s.set(w, tall, d);
    _m.compose(_p, _q, _s);
    walls.setMatrixAt(n, _m);
    walls.setColorAt(n, new THREE.Color(rng.pick(WALL)));
    _p.y = h - 0.4 + tall;
    _s.set(w + 0.8, town ? rng.range(1.2, 2.2) : rng.range(2, 3), d + 0.8);
    _m.compose(_p, _q, _s);
    roofs.setMatrixAt(n, _m);
    roofs.setColorAt(n, new THREE.Color(rng.pick(ROOF)));
    n++;
  }
  walls.count = roofs.count = n;
  walls.castShadow = roofs.castShadow = true;
  const g = new THREE.Group();
  g.add(walls, roofs);
  return g;
}
