import * as THREE from 'three';
import { rng, simplex, smooth } from './noise';
import { heightD, shoreDist, townAt, LAKE } from './geo';

const srgb = (h: string) => new THREE.Color(h);

// walls: mostly white and cream with pastel and brick accents (Lakeside aerial photo)
const WALLS: [string, number][] = [
  ['#f3f0ea', 18], ['#ece3cf', 12], ['#e6e1d8', 10], ['#efe2b0', 6], ['#f0cba8', 5], ['#e9a98e', 3], ['#bcd5e8', 5],
  ['#93badf', 3], ['#cfe0b6', 3], ['#f3c8d2', 3], ['#b8b3ab', 8], ['#b4664c', 4], ['#df8443', 3], ['#d9c9a3', 5],
];
const ROOFS: [string, number][] = [
  ['#a7a39c', 42], ['#8f8b85', 14], ['#c9c5bd', 10], ['#b8412f', 10], ['#3b6fb6', 6], ['#4f8a4a', 3], ['#7d2f2a', 4], ['#3f8f94', 3], ['#c86a2c', 3],
];
function pick(list: [string, number][], r: number) {
  const tot = list.reduce((a, b) => a + b[1], 0);
  let x = r * tot;
  for (const [c, w] of list) {
    x -= w;
    if (x <= 0) return srgb(c);
  }
  return srgb(list[0][0]);
}

/** Facades with windows, floor bands and shop fronts, computed in the shader from world position. */
function buildingMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85, metalness: 0 });
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec3 aRoof;
        attribute float aBase;
        attribute float aSeed;
        varying vec3 vRoof; varying float vBase; varying float vSeed;
        varying vec3 vBWp; varying vec3 vBN;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 bw = vec4(transformed,1.0);
        #ifdef USE_INSTANCING
          bw = instanceMatrix * bw;
          vBN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
        #else
          vBN = normalize(mat3(modelMatrix) * objectNormal);
        #endif
        vBWp = (modelMatrix * bw).xyz;
        vRoof = aRoof; vBase = aBase; vSeed = aSeed;`,
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vRoof; varying float vBase; varying float vSeed;
        varying vec3 vBWp; varying vec3 vBN;
        float bh(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float winMask = 0.0;
        if (vBN.y > 0.5) {
          // roof: concrete or painted sheet, with a darker parapet line
          diffuseColor.rgb = vRoof * (0.9 + 0.12*bh(floor(vBWp.xz*0.7)));
        } else if (vBN.y < -0.5) {
          diffuseColor.rgb *= 0.3;
        } else {
          vec2 t = normalize(vec2(-vBN.z, vBN.x) + vec2(1e-5));
          float u = dot(vBWp.xz, t);
          float v = vBWp.y - vBase;
          float fl = 2.95 + 0.25*vSeed;
          float fy = fract(v / fl);
          float floorI = floor(v / fl);
          float sp = 2.6 + 0.9*fract(vSeed*7.0);
          float fx = fract(u / sp + vSeed*3.0);
          float colI = floor(u / sp + vSeed*3.0);
          // windows
          float wx = step(0.24, fx) * step(fx, 0.76);
          float wy = step(0.32, fy) * step(fy, 0.8);
          float lit = bh(vec2(colI, floorI) + vSeed*13.0);
          winMask = wx * wy * step(1.0, floorI) * step(0.12, lit);
          // floor slab band and a shadow line under it
          float band = smoothstep(0.0, 0.04, fy) * (1.0 - smoothstep(0.93, 1.0, fy));
          diffuseColor.rgb *= 0.86 + 0.14*band;
          // ground floor: shop shutters / dark openings
          float shop = (1.0 - step(1.0, floorI)) * step(0.06, fy) * step(fy, 0.82) * step(0.1, fx) * step(fx, 0.9);
          vec3 shutter = mix(vec3(0.12,0.11,0.1), vec3(0.45,0.42,0.38), bh(vec2(colI, 3.0)+vSeed));
          diffuseColor.rgb = mix(diffuseColor.rgb, shutter, shop * 0.85);
          vec3 glass = mix(vec3(0.05,0.065,0.08), vec3(0.16,0.2,0.24), lit);
          diffuseColor.rgb = mix(diffuseColor.rgb, glass, winMask);
          // grime towards the ground (fake AO)
          diffuseColor.rgb *= 0.72 + 0.28*smoothstep(0.0, 4.0, v);
          // weathering streaks
          diffuseColor.rgb *= 0.93 + 0.07*bh(vec2(floor(u*1.5), vSeed));
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.18, winMask);`,
      );
  };
  return m;
}

export interface TownStats { buildings: number; tanks: number }

/**
 * Lakeside and Pokhara: tens of thousands of 2–7 storey concrete houses on
 * street grids that follow the shore, with painted roofs, rooftop water tanks
 * and stair huts.
 */
export function buildTown(center: { x: number; z: number }, radius: number) {
  const R = rng(99);
  type B = { x: number; z: number; y: number; w: number; d: number; h: number; rot: number; wall: THREE.Color; roof: THREE.Color; pitched: boolean; seed: number };
  const list: B[] = [];
  const cell = 13;
  for (let gz = center.z - radius; gz < center.z + radius; gz += cell) {
    for (let gx = center.x - radius; gx < center.x + radius; gx += cell) {
      if (Math.hypot(gx - center.x, gz - center.z) > radius) continue;
      // street grid orientation by district
      const rot = 0.06 + 0.35 * smooth(300, 1600, gx) + 0.15 * simplex(gx / 2500, gz / 2500);
      const c = Math.cos(rot), s = Math.sin(rot);
      // streets: every few cells is a road (in the rotated frame)
      const u = gx * c - gz * s, v = gx * s + gz * c;
      const lu = Math.floor(u / cell), lv = Math.floor(v / cell);
      if (((lu % 8) + 8) % 8 === 0 || ((lv % 5) + 5) % 5 === 0) continue;
      const x = gx + (R() - 0.5) * 2, z = gz + (R() - 0.5) * 2;
      const d = shoreDist(x, z);
      const t = townAt(x, z, d);
      if (R() > t * 1.3) continue;
      const y = heightD(x, z, d);
      const lakeside = d < 700 && z > -1600 && z < 500 && x < 1200;
      const floors = lakeside ? 2 + Math.floor(R() * R() * 5.5) + (d < 120 ? 1 : 0) : 1 + Math.floor(R() * R() * 4.2) + 1;
      const h = floors * 3.05 + 0.6 + R() * 0.6;
      const w = cell * (0.8 + R() * 0.22), dd = cell * (0.78 + R() * 0.24);
      const pitched = R() < (lakeside ? 0.16 : 0.24);
      // Lakeside hotels: bigger blocks, a floor or two taller
      const big = lakeside && R() < 0.22 ? 1 : 0;
      list.push({ x, z, y: y - 0.6, w: w * (1 + big * 0.55), d: dd * (1 + big * 0.4), h: h + big * 3.05 * (1 + Math.floor(R() * 2)), rot: -rot + (R() < 0.1 ? R() * 0.4 : 0), wall: pick(WALLS, R()), roof: pick(ROOFS, R()), pitched, seed: R() });
    }
  }

  const group = new THREE.Group();
  const box = new THREE.BoxGeometry(1, 1, 1);
  box.translate(0, 0.5, 0);
  const n = list.length;
  const bodies = new THREE.InstancedMesh(box, buildingMaterial(), n);
  const aRoof = new Float32Array(n * 3), aBase = new Float32Array(n), aSeed = new Float32Array(n);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  list.forEach((b, i) => {
    q.setFromAxisAngle(up, b.rot);
    m.compose(new THREE.Vector3(b.x, b.y, b.z), q, new THREE.Vector3(b.w, b.h, b.d));
    bodies.setMatrixAt(i, m);
    bodies.setColorAt(i, b.wall);
    const rc = b.pitched ? b.wall.clone().multiplyScalar(0.85) : b.roof;
    aRoof.set([rc.r, rc.g, rc.b], i * 3);
    aBase[i] = b.y + 0.6;
    aSeed[i] = b.seed;
  });
  box.setAttribute('aRoof', new THREE.InstancedBufferAttribute(aRoof, 3));
  box.setAttribute('aBase', new THREE.InstancedBufferAttribute(aBase, 1));
  box.setAttribute('aSeed', new THREE.InstancedBufferAttribute(aSeed, 1));
  bodies.castShadow = bodies.receiveShadow = true;
  bodies.computeBoundingSphere();
  group.add(bodies);

  // pitched sheet-metal roofs (hip roofs as flattened pyramids)
  const pitchedList = list.filter((b) => b.pitched);
  const pyr = new THREE.CylinderGeometry(0, Math.SQRT1_2, 1, 4, 1);
  pyr.rotateY(Math.PI / 4);
  pyr.translate(0, 0.5, 0);
  const roofs = new THREE.InstancedMesh(pyr, new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0.25, flatShading: true }), pitchedList.length);
  pitchedList.forEach((b, i) => {
    q.setFromAxisAngle(up, b.rot);
    m.compose(new THREE.Vector3(b.x, b.y + b.h, b.z), q, new THREE.Vector3(b.w * 1.12, 1.6 + b.w * 0.12, b.d * 1.12));
    roofs.setMatrixAt(i, m);
    roofs.setColorAt(i, b.roof.r + b.roof.g + b.roof.b > 2.2 ? srgb('#b8412f') : b.roof);
  });
  roofs.castShadow = roofs.receiveShadow = true;
  group.add(roofs);

  // rooftop clutter: black/blue water tanks, stair huts, solar heaters
  const flat = list.filter((b) => !b.pitched);
  const tankGeo = new THREE.CylinderGeometry(0.62, 0.62, 1.35, 10);
  tankGeo.translate(0, 0.67, 0);
  const tanksSpots: { x: number; y: number; z: number; c: THREE.Color }[] = [];
  const huts: { b: B; ox: number; oz: number }[] = [];
  for (const b of flat) {
    const k = R();
    const cr = Math.cos(b.rot), sr = Math.sin(b.rot);
    const place = (fx: number, fz: number) => {
      const lx = fx * b.w * 0.5, lz = fz * b.d * 0.5;
      return { x: b.x + lx * cr + lz * sr, z: b.z - lx * sr + lz * cr };
    };
    if (k < 0.7) {
      const nt = 1 + Math.floor(R() * 2.4);
      for (let t = 0; t < nt; t++) {
        const p = place(0.55 - t * 0.4, 0.55);
        const c = R() < 0.72 ? srgb('#1d1d1f') : R() < 0.6 ? srgb('#2f5fa8') : srgb('#e9e6df');
        tanksSpots.push({ x: p.x, y: b.y + b.h + (R() < 0.4 ? 1.2 : 0), z: p.z, c });
      }
    }
    if (R() < 0.38) huts.push({ b, ox: -0.45 + R() * 0.3, oz: -0.4 + R() * 0.2 });
  }
  const tanks = new THREE.InstancedMesh(tankGeo, new THREE.MeshStandardMaterial({ roughness: 0.5 }), tanksSpots.length);
  tanksSpots.forEach((t, i) => {
    m.makeTranslation(t.x, t.y, t.z);
    tanks.setMatrixAt(i, m);
    tanks.setColorAt(i, t.c);
  });
  tanks.castShadow = true;
  group.add(tanks);

  const hutBox = new THREE.BoxGeometry(1, 1, 1);
  hutBox.translate(0, 0.5, 0);
  const hutMesh = new THREE.InstancedMesh(hutBox, new THREE.MeshStandardMaterial({ roughness: 0.85 }), huts.length);
  huts.forEach(({ b, ox, oz }, i) => {
    const cr = Math.cos(b.rot), sr = Math.sin(b.rot);
    const lx = ox * b.w, lz = oz * b.d;
    q.setFromAxisAngle(up, b.rot);
    m.compose(new THREE.Vector3(b.x + lx * cr + lz * sr, b.y + b.h, b.z - lx * sr + lz * cr), q, new THREE.Vector3(3.2, 2.6, 3.4));
    hutMesh.setMatrixAt(i, m);
    hutMesh.setColorAt(i, b.wall.clone().multiplyScalar(0.92));
  });
  hutMesh.castShadow = hutMesh.receiveShadow = true;
  group.add(hutMesh);
  group.name = 'town';
  return { group, stats: { buildings: n, tanks: tanksSpots.length } as TownStats };
}

/** Stone promenade along the Lakeside shore with a low wall at the water. */
export function buildPromenade() {
  const pts: THREE.Vector2[] = [];
  // walk the lake outline, keep the Lakeside stretch
  for (let i = 0; i < LAKE.length; i++) {
    const [x, z] = LAKE[i];
    if (x > -40 && z > -1520 && z < 470) pts.push(new THREE.Vector2(x, z));
  }
  pts.sort((a, b) => a.y - b.y);
  const curve = new THREE.SplineCurve(pts);
  const N = 500;
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const stone = srgb('#cbbf9f'), edge = srgb('#9d9480');
  for (let i = 0; i <= N; i++) {
    const p = curve.getPoint(i / N);
    const t = curve.getTangent(i / N);
    const nx = t.y, nz = -t.x; // points onto land (east)
    const o1 = 2.5, o2 = 9;
    const a = new THREE.Vector3(p.x + nx * o1, 0, p.y + nz * o1);
    const b = new THREE.Vector3(p.x + nx * o2, 0, p.y + nz * o2);
    a.y = Math.max(heightD(a.x, a.z, shoreDist(a.x, a.z)), 0.9) + 0.25;
    b.y = Math.max(heightD(b.x, b.z, shoreDist(b.x, b.z)), 0.9) + 0.25;
    pos.push(a.x, a.y, a.z, b.x, b.y, b.z);
    const c = stone.clone().multiplyScalar(0.92 + 0.08 * Math.sin(i * 1.7));
    col.push(edge.r, edge.g, edge.b, c.r, c.g, c.b);
    if (i < N) {
      const k = i * 2;
      idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }));
  mesh.receiveShadow = true;
  mesh.name = 'promenade';
  return mesh;
}
