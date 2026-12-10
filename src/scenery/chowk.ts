import * as THREE from 'three';
import type { Chowk, RoadPath } from '../road/RoadPath';
import type { Chunk } from './World';
import { Rng } from '../utils/rng';
import { smoothstep } from '../utils/noise';
import { GeoBuilder, vertexColorMaterial } from '../utils/geo';
import { gravelRoadTexture, roadTexture, textTexture } from './textures';
import { laneHeight } from './terrain';
import { obstacles } from '../game/obstacles';
import { houseGeometry, placeFacingRoad, signBoard, teaShopGeometry } from './village';
import { Person, randomLook } from '../game/people';
import { activeMap } from '../game/maps';

/**
 * Chowks: where a side road or village lane meets the highway. The lane bed is
 * cut into the terrain (terrain.ts profile); here we lay its surface with a
 * flared junction apron, paint a zebra crossing and give-way line, put up a
 * direction board, corner shops on open-road junctions and a traffic
 * policeman on the town ones.
 */
let tarMat: THREE.MeshLambertMaterial | null = null;
let dirtMat: THREE.MeshLambertMaterial | null = null;
let paintMat: THREE.MeshLambertMaterial | null = null;
function mats() {
  if (!tarMat) {
    tarMat = new THREE.MeshLambertMaterial({ map: roadTexture(), polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    dirtMat = new THREE.MeshLambertMaterial({ map: gravelRoadTexture(), color: '#d8c8aa', polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    paintMat = new THREE.MeshLambertMaterial({ color: '#f2f0e8', polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
  }
  return { tar: tarMat, dirt: dirtMat!, paint: paintMat! };
}

export function decorateChowks(path: RoadPath, chunk: Chunk) {
  const s0 = path.sOf(chunk.i0);
  const s1 = path.sOf(chunk.i1);
  for (const c of path.chowks) {
    if (c.s < s0 || c.s >= s1) continue;
    buildChowk(path, chunk, c);
  }
}

function buildChowk(path: RoadPath, chunk: Chunk, c: Chowk) {
  const rng = new Rng(Math.floor(c.s) * 17 + 3);
  const M = mats();
  const sides: (1 | -1)[] = c.side === 0 ? [1, -1] : [c.side];
  const gravel = activeMap().surface === 'gravel';
  for (const side of sides) {
    const lane = new THREE.Mesh(laneGeometry(path, c, side), c.dirt || gravel ? M.dirt : M.tar);
    lane.receiveShadow = true;
    lane.name = 'chowk-lane';
    chunk.near.add(lane);
    buildHamlet(path, chunk, c, side, rng);
    // give-way line across the lane mouth
    chunk.near.add(new THREE.Mesh(paintStrip(path, c.s, side * (path.widthAt(c.s) / 2 + 1.4), c.laneW * 0.5, 0.25, true), M.paint));
  }
  // zebra crossing just before the junction (the side the bus arrives from)
  const zs = c.s - c.laneW / 2 - 3.2;
  if (c.town || path.villageAt(c.s) > 0.2 || rng.chance(0.5)) chunk.near.add(new THREE.Mesh(zebra(path, zs), M.paint));

  // direction board on the corner
  const boardSide = sides[0];
  const [en, ne] = c.to;
  const km = rng.int(2, 28);
  const tex = textTexture(
    [
      { text: `${boardSide > 0 ? '↑' : '↓'} ${ne}`, size: 34, color: '#fff' },
      { text: `${en}  ${km} km`, size: 24, color: '#fff' },
    ],
    '#1d5fa8',
    300,
    128,
    '#ffffff',
  );
  chunk.near.add(signBoard(path, c.s + c.laneW / 2 + 2.2, boardSide, 1.3, tex, 1.9, 0.82, 1.9));

  const inVillage = path.villageAt(c.s) > 0.3;
  if (!inVillage) {
    // a couple of shops and a tea stall on the corners
    for (const side of sides) {
      for (const dir of [-1, 1]) {
        if (rng.chance(0.3)) continue;
        const shop = dir > 0 || rng.chance(0.5);
        const g = shop ? houseGeometry(rng, { shop: true }) : { geo: teaShopGeometry(), w: 3.4, d: 3 };
        const mesh = new THREE.Mesh(g.geo, vertexColorMaterial());
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.userData.castShadow = true;
        const s = c.s + dir * (c.laneW / 2 + g.w / 2 + 2.2);
        placeFacingRoad(path, mesh, s, side, 3.4 + g.d / 2, rng.range(-0.05, 0.05));
        chunk.near.add(mesh);
      }
    }
  }

  // town junction: a traffic policeman on his platform with a sun umbrella
  if (c.town) {
    const grp = new THREE.Group();
    const gb = new GeoBuilder();
    gb.cyl(0.75, 0.85, 0.35, 14, 0, 0.17, 0, '#d9d4c8');
    gb.cyl(0.05, 0.05, 2.3, 6, 0, 1.3, 0, '#555');
    gb.cone(1.15, 0.55, 12, 0, 2.6, 0, '#c62828');
    gb.box(0.9, 0.06, 0.06, 0, 0.36, 0.7, '#f2c40f');
    const plat = new THREE.Mesh(gb.build(), vertexColorMaterial());
    plat.castShadow = true;
    grp.add(plat);
    const look = randomLook(rng);
    Object.assign(look, { woman: false, top: '#2b4a7a', bottom: '#1d2f52', hat: 'topi', hatColor: '#1d2f52', bag: null });
    const cop = new Person(rng, look);
    cop.group.position.y = 0.35;
    cop.group.rotation.y = Math.PI / 2;
    grp.add(cop.group);
    placeFacingRoad(path, grp, c.s - c.laneW / 2 - 2.5, sides[0], 1.4);
    chunk.near.add(grp);
    cop.signal(); // hand signal up the road
  }
}

/** The lane ends in a turning yard this much wider than the lane, reaching YARD_END m past c.len. */
const YARD_W = 9;
const YARD_END = 7;

/**
 * Where the side road goes: a small hamlet round a turning yard at its end, so
 * the lane visibly arrives somewhere. One house closes the end, facing back
 * down the lane; a couple more stand either side of the yard facing in.
 */
function buildHamlet(path: RoadPath, chunk: Chunk, c: Chowk, side: 1 | -1, rng: Rng) {
  const i = path.idx(c.s);
  const hw = path.width[i] * 0.5;
  const tx = path.tx[i];
  const tz = path.tz[i];
  // a = out along the lane, t = across it
  const ax = side * -tz;
  const az = side * tx;
  const put = (mesh: THREE.Object3D, e: number, lat: number, fx: number, fz: number) => {
    mesh.position.set(0, 0, 0);
    mesh.rotation.set(0, 0, 0);
    mesh.updateMatrixWorld(true);
    _hb.setFromObject(mesh);
    const x = path.px[i] + ax * (hw + e) + tx * lat;
    const z = path.pz[i] + az * (hw + e) + tz * lat;
    const yaw = Math.atan2(fx, fz) + rng.range(-0.04, 0.04);
    mesh.position.set(x, laneHeight(path, c, e), z);
    mesh.rotation.y = yaw;
    chunk.near.add(mesh);
    if (!_hb.isEmpty()) {
      const hx = (_hb.max.x - _hb.min.x) / 2;
      const hz = (_hb.max.z - _hb.min.z) / 2;
      const cx = (_hb.max.x + _hb.min.x) / 2;
      const cz = (_hb.max.z + _hb.min.z) / 2;
      obstacles.add({ x: x + cx * Math.cos(yaw) + cz * Math.sin(yaw), z: z - cx * Math.sin(yaw) + cz * Math.cos(yaw), hx, hz, yaw, kind: 'building' });
    }
  };
  const house = (shop: boolean) => {
    const g = houseGeometry(rng, { shop, floors3: c.town ? 0.5 : 0.2 });
    const mesh = new THREE.Mesh(g.geo, vertexColorMaterial());
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.castShadow = true;
    return { mesh, w: g.w, d: g.d };
  };
  const yardHalf = c.laneW / 2 + YARD_W / 2;
  // the end house, square across the lane, facing the road
  const endH = house(rng.chance(0.4));
  put(endH.mesh, c.len + YARD_END + endH.d / 2 + 0.4, rng.range(-1, 1), -ax, -az);
  // either side of the yard, facing in
  for (const lr of [-1, 1]) {
    const n = c.town ? 2 : rng.chance(0.7) ? 1 : 2;
    let e = c.len + YARD_END - 1;
    for (let k = 0; k < n; k++) {
      const h = house(k === 0 && rng.chance(0.5));
      e -= h.w / 2;
      if (e - h.w / 2 < c.len - 14) break;
      put(h.mesh, e, lr * (yardHalf + h.d / 2 + 0.6), -lr * tx, -lr * tz);
      e -= h.w / 2 + 1.2;
    }
  }
  // a tea stall on the yard corner by the lane
  if (rng.chance(0.6)) {
    const lr = rng.chance(0.5) ? 1 : -1;
    const ts = new THREE.Mesh(teaShopGeometry(), vertexColorMaterial());
    ts.castShadow = ts.receiveShadow = true;
    ts.userData.castShadow = true;
    put(ts, c.len - 11, lr * (c.laneW / 2 + 3), -lr * tx, -lr * tz);
  }
}
const _hb = new THREE.Box3();

/** Lane surface: a strip straight out from the road edge, flared at the mouth. */
function laneGeometry(path: RoadPath, c: Chowk, side: 1 | -1): THREE.BufferGeometry {
  const i = path.idx(c.s);
  const hw = path.width[i] * 0.5;
  const x0 = path.px[i];
  const z0 = path.pz[i];
  const tx = path.tx[i];
  const tz = path.tz[i];
  const rx = -tz;
  const rz = tx;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const cols = 4; // skirt, edge, edge, skirt
  let r = 0;
  const end = c.len + YARD_END;
  for (let e = -0.6; ; e += 1.5) {
    const ee = Math.min(e, end);
    const d = side * (hw + ee);
    const cx = x0 + rx * d;
    const cz = z0 + rz * d;
    // junction apron at the mouth, turning yard at the far end
    const w = c.laneW + 6 * (1 - smoothstep(0, 6, ee)) + YARD_W * smoothstep(c.len - 8, c.len - 1, ee);
    const y = laneHeight(path, c, Math.max(0, ee)) + 0.05;
    const ws = [-w / 2 - 0.05, -w / 2, w / 2, w / 2 + 0.05];
    const ys = [y - 0.3, y, y, y - 0.3];
    for (let k = 0; k < cols; k++) {
      pos.push(cx + tx * ws[k], ys[k], cz + tz * ws[k]);
      // plain asphalt part of the road texture (no lane markings)
      uv.push(0.14 + (k <= 1 ? 0 : 0.26), ee / 12);
    }
    if (r > 0) {
      const b = (r - 1) * cols;
      for (let k = 0; k < cols - 1; k++) {
        const a = b + k;
        if (side > 0) idx.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1);
        else idx.push(a, a + 1, a + cols, a + 1, a + cols + 1, a + cols);
      }
    }
    r++;
    if (ee >= end) break;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A painted line across (across=true) or along the road at (s, d). */
function paintStrip(path: RoadPath, s: number, d: number, halfLen: number, halfW: number, across: boolean): THREE.BufferGeometry {
  const i = path.idx(s);
  const tx = path.tx[i];
  const tz = path.tz[i];
  const rx = -tz;
  const rz = tx;
  const cx = path.px[i] + rx * d;
  const cz = path.pz[i] + rz * d;
  const y = path.heightAt(s) + 0.06;
  // across = the line runs along the road tangent at a lane mouth
  const [ax, az, bx, bz] = across ? [tx * halfLen, tz * halfLen, rx * halfW, rz * halfW] : [rx * halfLen, rz * halfLen, tx * halfW, tz * halfW];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([cx - ax - bx, y, cz - az - bz, cx + ax - bx, y, cz + az - bz, cx + ax + bx, y, cz + az + bz, cx - ax + bx, y, cz - az + bz], 3));
  g.setIndex([0, 2, 1, 0, 3, 2]);
  g.computeVertexNormals();
  if ((g.attributes.normal as THREE.BufferAttribute).getY(0) < 0) g.setIndex([0, 1, 2, 0, 2, 3]);
  g.computeVertexNormals();
  return g;
}

/** Zebra crossing across the whole road at s. */
function zebra(path: RoadPath, s: number): THREE.BufferGeometry {
  const hw = path.widthAt(s) / 2 - 0.3;
  const parts: THREE.BufferGeometry[] = [];
  for (let d = -hw + 0.25; d <= hw - 0.25; d += 0.9) parts.push(paintStrip(path, s, d, 1.5, 0.24, true));
  // merge
  const pos: number[] = [];
  const idx: number[] = [];
  for (const p of parts) {
    const base = pos.length / 3;
    pos.push(...(p.attributes.position.array as Float32Array));
    for (const k of Array.from(p.index!.array)) idx.push(base + k);
    p.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
