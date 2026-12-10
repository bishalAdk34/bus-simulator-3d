import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { noise2 } from '../utils/noise';

/**
 * Natural boulder: a subdivided icosahedron pushed around by noise (flattened
 * underneath), smooth normals, and vertex colours with darker cracks and pale
 * lichen. Shared per seed.
 */
const cache = new Map<number, THREE.BufferGeometry>();

export function lumpyRock(seed = 0, detail = 2): THREE.BufferGeometry {
  const key = seed * 10 + detail;
  if (cache.has(key)) return cache.get(key)!;
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const p = g.attributes.position as THREE.BufferAttribute;
  const col = new Float32Array(p.count * 3);
  const base = new THREE.Color('#8f877c');
  const dark = new THREE.Color('#57524b');
  const lichen = new THREE.Color('#a6a585');
  const c = new THREE.Color();
  const sx = 1 + (noise2(seed * 3.1, 1.7) - 0.5) * 0.6;
  const sz = 1 + (noise2(seed * 1.3, 4.2) - 0.5) * 0.6;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
    const n = noise2(x * 1.7 + seed, z * 1.7 + y) * 0.5 + noise2(x * 4.1 + seed, y * 4.1 - z) * 0.25;
    const r = 0.78 + n * 0.45;
    // flat-bottomed, a bit squat
    const yy = y < -0.2 ? -0.2 - (y + 0.2) * 0.25 : y * 0.8;
    p.setXYZ(i, x * r * sx, yy * r, z * r * sz);
    const crack = noise2(x * 6 + seed, z * 6 + y * 3);
    c.copy(base).lerp(dark, Math.max(0, 0.5 - crack) * 1.2 + (y < 0 ? 0.25 : 0));
    if (y > 0.1 && noise2(x * 3 - seed, z * 3) > 0.62) c.lerp(lichen, 0.6);
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  cache.set(key, g);
  return g;
}

let rockMat: THREE.MeshLambertMaterial | null = null;
export function rockMaterial(): THREE.MeshLambertMaterial {
  if (!rockMat) rockMat = new THREE.MeshLambertMaterial({ vertexColors: true });
  return rockMat;
}
