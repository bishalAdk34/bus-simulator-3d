import * as THREE from 'three';
import type { RoadPath } from '../road/RoadPath';
import type { Chunk } from './World';
import { nearHeight } from './terrain';

/**
 * Ilam-style tea gardens: neat rows of clipped tea bushes running along the
 * contours on both sides of the road. Each row is one continuous rounded hedge
 * strip (a triangular prism hugging the ground); a whole chunk is one mesh.
 */
const TOP = new THREE.Color('#5f9c3c');
const MID = new THREE.Color('#467f2e');
const BASE = new THREE.Color('#2b5222');

let _mat: THREE.MeshLambertMaterial | null = null;
const teaMat = () => (_mat ??= new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }));

export function decorateTea(path: RoadPath, chunk: Chunk) {
  let any = false;
  for (let i = chunk.i0; i < chunk.i1; i += 10) if (path.teaMask[i] > 0.45) any = true;
  if (!any) return;
  const pos: number[] = [];
  const col: number[] = [];
  const out = { x: 0, z: 0 };
  const rowsHill: number[] = [];
  const rowsValley: number[] = [];
  for (let e = 3.4; e < 56; e += 1.75) rowsHill.push(e);
  for (let e = 3.0; e < 66; e += 1.75) rowsValley.push(e);
  const c = new THREE.Color();
  for (const [sign, rows] of [
    [1, rowsHill],
    [-1, rowsValley],
  ] as [number, number[]][]) {
    rows.forEach((e, ri) => {
      let prev: { t: THREE.Vector3; l: THREE.Vector3; r: THREE.Vector3 } | null = null;
      const shade = 0.9 + ((ri * 37) % 10) * 0.02;
      for (let i = chunk.i0; i <= chunk.i1; i += 2) {
        const ok = path.teaMask[i] > 0.45 && path.villageMask[i] < 0.45 && path.slideMask[i] < 0.2;
        if (!ok) {
          prev = null;
          continue;
        }
        const hw = path.width[i] * 0.5;
        const d0 = sign * (hw + e - 0.42);
        const d1 = sign * (hw + e + 0.42);
        const dm = sign * (hw + e);
        const yl = nearHeight(path, i, d0, out);
        const l = new THREE.Vector3(out.x, yl + 0.05, out.z);
        const yr = nearHeight(path, i, d1, out);
        const r = new THREE.Vector3(out.x, yr + 0.05, out.z);
        const ym = nearHeight(path, i, dm, out);
        const bump = 0.68 + Math.sin(i * 0.9 + ri) * 0.07;
        const t = new THREE.Vector3(out.x, Math.max(yl, yr, ym) + bump, out.z);
        if (prev) {
          // two sloped faces between consecutive cross-sections
          const quads: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3][] = [
            [prev.l, l, t, prev.t],
            [prev.t, t, r, prev.r],
          ];
          for (const [a, b, cc, dd] of quads) {
            for (const v of [a, b, cc, a, cc, dd]) {
              pos.push(v.x, v.y, v.z);
              const isTop = v === t || v === prev.t;
              c.copy(isTop ? TOP : (v === l || v === r || v === prev.l || v === prev.r) ? BASE : MID).multiplyScalar(shade);
              col.push(c.r, c.g, c.b);
            }
          }
        }
        prev = { t, l, r };
      }
    });
  }
  if (!pos.length) return;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, teaMat());
  m.receiveShadow = true;
  m.name = 'tea-rows';
  chunk.near.add(m);
}
