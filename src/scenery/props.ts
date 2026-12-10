import * as THREE from 'three';
import { lumpyRock, rockMaterial } from './rocks';
import type { RoadPath } from '../road/RoadPath';
import type { Chunk } from './World';
import { GeoBuilder, vertexColorMaterial } from '../utils/geo';
import { Rng } from '../utils/rng';
import { nearHeight } from './terrain';
import { textTexture } from './textures';
import { activeMap } from '../game/maps';

/** Shared time uniform for fluttering prayer flags. */
export const flagTime = { value: 0 };

const FLAG_COLORS = ['#1f5fd1', '#ffffff', '#d62828', '#2a9d3a', '#ffd21f'].map((c) => new THREE.Color(c));

let flagGeo: THREE.BufferGeometry | null = null;
let flagMat: THREE.MeshLambertMaterial | null = null;
let lineMat: THREE.LineBasicMaterial | null = null;

function flagResources() {
  if (!flagGeo) {
    flagGeo = new THREE.PlaneGeometry(0.34, 0.42, 1, 2);
    flagGeo.translate(0, -0.23, 0);
    flagMat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
    flagMat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = flagTime;
      sh.vertexShader =
        'uniform float uTime;\n' +
        sh.vertexShader.replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float ph = 0.0;
          #ifdef USE_INSTANCING
            ph = instanceMatrix[3].x * 0.9 + instanceMatrix[3].z * 0.7;
          #endif
          float amt = clamp(-position.y * 2.2, 0.0, 1.0);
          transformed.z += sin(uTime * 7.0 + ph + position.x * 5.0) * 0.13 * amt;
          transformed.x += sin(uTime * 4.0 + ph * 1.3) * 0.03 * amt;`,
        );
    };
    lineMat = new THREE.LineBasicMaterial({ color: '#2b2b2b' });
  }
  return { flagGeo: flagGeo!, flagMat: flagMat!, lineMat: lineMat! };
}

/** A string of prayer flags between two world points, sagging in the middle. */
export function addFlagString(group: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3, sag = 0.8, spacing = 0.42) {
  const { flagGeo, flagMat, lineMat } = flagResources();
  const len = a.distanceTo(b);
  const n = Math.max(2, Math.floor(len / spacing));
  const im = new THREE.InstancedMesh(flagGeo, flagMat, n);
  const dir = new THREE.Vector3().subVectors(b, a);
  dir.y = 0;
  if (dir.lengthSq() < 1e-6) dir.set(1, 0, 0);
  dir.normalize();
  const up = new THREE.Vector3(0, 1, 0);
  const z = new THREE.Vector3().crossVectors(dir, up).normalize();
  const m = new THREE.Matrix4().makeBasis(dir, up, z);
  const p = new THREE.Vector3();
  const pts: THREE.Vector3[] = [];
  for (let k = 0; k < n; k++) {
    const t = (k + 0.5) / n;
    p.lerpVectors(a, b, t);
    p.y -= sag * 4 * t * (1 - t);
    m.setPosition(p);
    im.setMatrixAt(k, m);
    im.setColorAt(k, FLAG_COLORS[k % 5]);
  }
  for (let k = 0; k <= 12; k++) {
    const t = k / 12;
    const q = new THREE.Vector3().lerpVectors(a, b, t);
    q.y -= sag * 4 * t * (1 - t);
    pts.push(q);
  }
  im.instanceMatrix.needsUpdate = true;
  if (im.instanceColor) im.instanceColor.needsUpdate = true;
  im.computeBoundingSphere();
  im.name = 'flags';
  group.add(im);
  group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), lineMat));
}

// ---------- shared geometries ----------
let wallGeo: THREE.BufferGeometry | null = null;
let postGeo: THREE.BufferGeometry | null = null;
let rockGeo: THREE.BufferGeometry | null = null;
let poleGeo: THREE.BufferGeometry | null = null;
let flagPoleGeo: THREE.BufferGeometry | null = null;
function geos() {
  if (!wallGeo) {
    const g = new GeoBuilder();
    g.box(2.05, 0.72, 0.45, 0, 0.36, 0, '#9b958c');
    g.box(2.1, 0.1, 0.5, 0, 0.75, 0, '#c9c4ba');
    wallGeo = g.build();
    const p = new GeoBuilder();
    p.box(0.2, 0.95, 0.2, 0, 0.47, 0, '#f2f2f2');
    p.box(0.21, 0.18, 0.21, 0, 0.62, 0, '#1a1a1a');
    p.box(0.21, 0.12, 0.21, 0, 0.88, 0, '#d62828');
    postGeo = p.build();
    rockGeo = lumpyRock(3);
    const pl = new GeoBuilder();
    pl.cyl(0.11, 0.15, 8.5, 6, 0, 4.25, 0, '#6b5a48');
    pl.box(1.6, 0.1, 0.1, 0, 7.9, 0, '#4a3c30');
    pl.box(0.08, 0.15, 0.08, -0.7, 8.02, 0, '#e8e8e8').box(0.08, 0.15, 0.08, 0.7, 8.02, 0, '#e8e8e8');
    poleGeo = pl.build();
    const fp = new GeoBuilder();
    fp.cyl(0.06, 0.08, 7.5, 5, 0, 3.75, 0, '#7a6a55');
    flagPoleGeo = fp.build();
  }
  return { wallGeo: wallGeo!, postGeo: postGeo!, rockGeo: rockGeo!, poleGeo: poleGeo!, flagPoleGeo: flagPoleGeo! };
}

function instanced(geo: THREE.BufferGeometry, mats: THREE.Matrix4[], cols: THREE.Color[] | null, shadow: boolean): THREE.InstancedMesh | null {
  if (!mats.length) return null;
  const im = new THREE.InstancedMesh(geo, vertexColorMaterial(), mats.length);
  mats.forEach((m, k) => {
    im.setMatrixAt(k, m);
    if (cols) im.setColorAt(k, cols[k]);
  });
  im.instanceMatrix.needsUpdate = true;
  if (im.instanceColor) im.instanceColor.needsUpdate = true;
  im.computeBoundingSphere();
  im.castShadow = shadow;
  im.receiveShadow = true;
  im.userData.castShadow = shadow;
  return im;
}

const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _s = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
function trs(x: number, y: number, z: number, yaw: number, sx = 1, sy = 1, sz = 1, extraQ?: THREE.Quaternion) {
  _q.setFromAxisAngle(_up, yaw);
  if (extraQ) _q.multiply(extraQ);
  return new THREE.Matrix4().compose(_v.set(x, y, z), _q, _s.set(sx, sy, sz));
}

export function decorateProps(path: RoadPath, chunk: Chunk) {
  const { wallGeo, postGeo, rockGeo, poleGeo, flagPoleGeo } = geos();
  const rng = new Rng(chunk.index * 104729 + 3);
  const walls: THREE.Matrix4[] = [];
  const wallCols: THREE.Color[] = [];
  const posts: THREE.Matrix4[] = [];
  const rocks: THREE.Matrix4[] = [];
  const rockCols: THREE.Color[] = [];
  const poles: THREE.Matrix4[] = [];
  const out = { x: 0, z: 0 };
  const L = path.length;

  for (let i = chunk.i0; i < chunk.i1; i++) {
    const s = path.sOf(i);
    const hw = path.width[i] * 0.5;
    const yaw = -Math.atan2(path.tz[i], path.tx[i]);
    const g = path.guard[i];
    if (g === 1 && i % 2 === 0 && path.crossMask[i] < 0.5) {
      const d = -(hw + 0.85);
      const x = path.px[i] - path.tz[i] * d;
      const z = path.pz[i] + path.tx[i] * d;
      walls.push(trs(x, path.py[i] - 0.05, z, yaw));
      wallCols.push(new THREE.Color().setScalar(0.85 + rng.next() * 0.25));
    } else if (g === 2 && i % 3 === 0) {
      const d = -(hw + 0.8);
      posts.push(trs(path.px[i] - path.tz[i] * d, path.py[i] - 0.05, path.pz[i] + path.tx[i] * d, yaw));
    }
    // dry-stone field walls lining the road through high-valley villages
    if (activeMap().houses === 'mustang' && i % 2 === 0 && path.villageMask[i] > 0.35 && !path.stops.some((st) => Math.abs(st.s - s) < 26)) {
      for (const d of [hw + 0.75, -(hw + 1.0)]) {
        const x = path.px[i] - path.tz[i] * d;
        const z = path.pz[i] + path.tx[i] * d;
        walls.push(trs(x, path.py[i] - 0.1, z, yaw, 1, 0.85, 1));
        wallCols.push(new THREE.Color().setRGB(0.95 + rng.next() * 0.1, 0.86 + rng.next() * 0.08, 0.74 + rng.next() * 0.08));
      }
    }
    // landslide rocks
    if (path.slideMask[i] > 0.2 && rng.chance(0.9 * path.slideMask[i])) {
      for (let k = 0; k < 2; k++) {
        const e = rng.chance(0.15) ? rng.range(0.9, 1.5) : rng.range(2, 32);
        const d = hw + e;
        const y = nearHeight(path, i, d, out);
        const sc = e < 2 ? rng.range(0.15, 0.35) : rng.range(0.3, 1.4);
        rocks.push(trs(out.x, y + sc * 0.3, out.z, rng.range(0, 6), sc * rng.range(0.8, 1.4), sc * rng.range(0.6, 1), sc));
        rockCols.push(new THREE.Color().setHSL(0.08, 0.15, rng.range(0.55, 0.8)));
      }
    }
    // occasional boulders
    if (rng.chance(0.03)) {
      const side = rng.chance(0.5) ? 1 : -1;
      const d = side * (hw + rng.range(4, 40));
      const y = nearHeight(path, i, d, out);
      const sc = rng.range(0.5, 1.6);
      rocks.push(trs(out.x, y + sc * 0.2, out.z, rng.range(0, 6), sc, sc * 0.7, sc));
      rockCols.push(new THREE.Color().setHSL(0.1, 0.1, rng.range(0.6, 0.85)));
    }
    // utility poles on the hill side every ~45 m
    if (activeMap().poles && Math.round(s) % 45 === 0) {
      const d = hw + 1.9;
      const y = nearHeight(path, i, d, out);
      poles.push(trs(out.x, y - 0.3, out.z, yaw));
    }
  }
  const add = (o: THREE.Object3D | null) => o && chunk.near.add(o);
  add(instanced(wallGeo, walls, wallCols, true));
  add(instanced(postGeo, posts, null, false));
  const rk = instanced(rockGeo, rocks, rockCols, true);
  if (rk) rk.material = rockMaterial();
  add(rk);
  const poleMesh = instanced(poleGeo, poles, null, true);
  add(poleMesh);
  // wires between poles (to the next pole, may cross into next chunk → compute there too)
  if (poles.length) {
    const wirePts: THREE.Vector3[] = [];
    const tops: THREE.Vector3[] = poles.map((m) => new THREE.Vector3().setFromMatrixPosition(m));
    // extend with next chunk's first pole
    const nextS = Math.ceil((path.sOf(chunk.i1) + 1) / 45) * 45;
    const ni = path.idx(nextS);
    if (ni < path.n - 1) {
      const d = path.width[ni] * 0.5 + 1.9;
      const y = nearHeight(path, ni, d, out);
      tops.push(new THREE.Vector3(out.x, y - 0.3, out.z));
    }
    for (let k = 0; k < tops.length - 1; k++) {
      for (const off of [-0.7, 0.7]) {
        const a = tops[k].clone();
        const b = tops[k + 1].clone();
        // offset along local crossbar (perpendicular-ish to road): approximate with direction normal
        const dir = new THREE.Vector3().subVectors(b, a).setY(0).normalize();
        const n = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(off);
        a.add(n).setY(a.y + 8.0);
        b.add(n).setY(b.y + 8.0);
        let prev = a;
        for (let q = 1; q <= 8; q++) {
          const t = q / 8;
          const p = new THREE.Vector3().lerpVectors(a, b, t);
          p.y -= 0.9 * 4 * t * (1 - t);
          wirePts.push(prev, p);
          prev = p;
        }
      }
    }
    const { lineMat } = flagResources();
    chunk.near.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(wirePts), lineMat));
  }

  // ---- milestones (every km) ----
  const s0 = path.sOf(chunk.i0);
  const s1 = path.sOf(chunk.i1);
  const dest = path.stops[path.stops.length - 1];
  for (let km = 0; km * 1000 < L; km++) {
    const ms = km * 1000 + 40;
    if (ms < s0 || ms >= s1) continue;
    const remain = Math.max(0, Math.round(dest.km - path.realKmAt(ms)));
    const i = path.idx(ms);
    const hw = path.width[i] * 0.5;
    const d = hw + 0.35;
    const y = nearHeight(path, i, Math.min(d, hw + 0.6), out);
    const g = new GeoBuilder();
    g.box(0.45, 0.55, 0.2, 0, 0.28, 0, '#f5f5f0');
    g.add(new THREE.CylinderGeometry(0.225, 0.225, 0.2, 10, 1, false, 0, Math.PI), '#ffc61a', new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 0.55, 0));
    const stone = new THREE.Mesh(g.build(), vertexColorMaterial());
    stone.position.set(out.x, y, out.z);
    stone.rotation.y = -Math.atan2(path.tz[i], path.tx[i]) + Math.PI / 2;
    const tex = textTexture(
      [
        { text: activeMap().destShort[0], size: 30, color: '#111' },
        { text: `${remain} कि.मि.`, size: 34, color: '#c0392b' },
        { text: `${activeMap().destShort[1]} ${remain}`, size: 20, color: '#111' },
      ],
      '#f5f5f0',
      128,
      128,
    );
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.42), new THREE.MeshLambertMaterial({ map: tex }));
    // face toward the approaching bus (negative road direction)
    plate.position.set(0, 0.32, -0.105);
    plate.rotation.y = Math.PI;
    stone.add(plate);
    chunk.near.add(stone);
  }

  // ---- horn signs before blind corners ----
  const hornTex = textTexture(
    [
      { text: 'HORN', size: 40, color: '#111' },
      { text: 'हर्न बजाउनुहोस्', size: 22, color: '#c0392b' },
    ],
    '#ffd21f',
    192,
    128,
    '#d62828',
  );
  for (const bc of path.blindCorners) {
    const ss = bc.s0 - 35;
    if (ss < s0 || ss >= s1) continue;
    const i = path.idx(ss);
    const hw = path.width[i] * 0.5;
    const d = -(hw + 1.25);
    const pt = path.pointAt(ss, d, { x: 0, y: 0, z: 0 });
    const grp = new THREE.Group();
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.2, 0.08), new THREE.MeshLambertMaterial({ color: '#666' }));
    post.position.y = 1.1;
    const board = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 0.7), new THREE.MeshLambertMaterial({ map: hornTex }));
    board.position.y = 2.25;
    // plain grey back so the text never shows mirrored
    const back = new THREE.Mesh(new THREE.PlaneGeometry(1.05, 0.7), new THREE.MeshLambertMaterial({ color: '#8a8a8a' }));
    back.position.y = 2.25;
    back.rotation.y = Math.PI;
    grp.add(post, board, back);
    grp.position.set(pt.x, pt.y - 0.05, pt.z);
    // face the approaching bus: board normal (+Z local) should point to -tangent
    grp.rotation.y = Math.atan2(-path.tx[i], -path.tz[i]) + 0.35;
    chunk.near.add(grp);
  }

  // ---- prayer flags across the road ----
  const flagSpots: number[] = [];
  for (const st of path.stops) flagSpots.push(st.s - 28, st.s + 30);
  const fe = activeMap().flagEvery;
  for (let s = 180; s < L; s += fe) flagSpots.push(s + (((s * 7919) % 60) - 30));
  for (const fs of flagSpots) {
    if (fs < s0 || fs >= s1) continue;
    const i = path.idx(fs);
    const hw = path.width[i] * 0.5;
    const yaw = -Math.atan2(path.tz[i], path.tx[i]);
    const ends: THREE.Vector3[] = [];
    for (const d of [hw + 2.0, -(hw + 1.45)]) {
      const y = d > 0 ? nearHeight(path, i, d, out) : path.py[i];
      const pm = trs(out.x, y, out.z, yaw);
      if (d < 0) {
        out.x = path.px[i] - path.tz[i] * d;
        out.z = path.pz[i] + path.tx[i] * d;
        pm.setPosition(out.x, y, out.z);
      }
      const pole = new THREE.Mesh(flagPoleGeo, vertexColorMaterial());
      pole.applyMatrix4(pm);
      chunk.near.add(pole);
      ends.push(new THREE.Vector3(out.x, y + 7.3, out.z));
    }
    addFlagString(chunk.near, ends[0], ends[1], 1.2);
  }
  // a few flag strings up the hillside between trees
  for (let k = 0; k < 2; k++) {
    if (!rng.chance(0.35)) continue;
    const i = chunk.i0 + Math.floor(rng.next() * (chunk.i1 - chunk.i0 - 15));
    const hw = path.width[i] * 0.5;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    let y = nearHeight(path, i, hw + 7, out);
    a.set(out.x, y + 4.5, out.z);
    y = nearHeight(path, i + 12, hw + 13, out);
    b.set(out.x, y + 5, out.z);
    addFlagString(chunk.near, a, b, 0.6);
  }
}
