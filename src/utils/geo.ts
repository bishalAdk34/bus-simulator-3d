import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Build low-poly models as ONE merged geometry with vertex colors so each model
 * costs a single draw call. Swap-in point for real .glb models later: anything
 * that returns a THREE.BufferGeometry / Object3D can replace these builders.
 */
export class GeoBuilder {
  private parts: THREE.BufferGeometry[] = [];

  add(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, matrix?: THREE.Matrix4): this {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (matrix) g.applyMatrix4(matrix);
    const c = new THREE.Color(color);
    const n = g.attributes.position.count;
    const cols = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      cols[i * 3] = c.r;
      cols[i * 3 + 1] = c.g;
      cols[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    for (const k of Object.keys(g.attributes)) {
      if (k !== 'position' && k !== 'normal' && k !== 'color') g.deleteAttribute(k);
    }
    this.parts.push(g);
    return this;
  }

  box(w: number, h: number, d: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, rx = 0, ry = 0, rz = 0): this {
    return this.add(new THREE.BoxGeometry(w, h, d), color, mat(x, y, z, rx, ry, rz));
  }

  cyl(rTop: number, rBot: number, h: number, seg: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, rx = 0, ry = 0, rz = 0): this {
    return this.add(new THREE.CylinderGeometry(rTop, rBot, h, seg), color, mat(x, y, z, rx, ry, rz));
  }

  cone(r: number, h: number, seg: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, ry = 0): this {
    return this.add(new THREE.ConeGeometry(r, h, seg), color, mat(x, y, z, 0, ry, 0));
  }

  ico(r: number, detail: number, x: number, y: number, z: number, color: THREE.ColorRepresentation, sx = 1, sy = 1, sz = 1): this {
    const m = mat(x, y, z).multiply(new THREE.Matrix4().makeScale(sx, sy, sz));
    return this.add(new THREE.IcosahedronGeometry(r, detail), color, m);
  }

  /** Number of parts added so far (0 = nothing to build). */
  get size(): number {
    return this.parts.length;
  }

  build(): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts, false)!;
    g.computeBoundingSphere();
    g.computeBoundingBox();
    this.parts.forEach((p) => p.dispose());
    this.parts = [];
    return g;
  }
}

export function mat(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  m.makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ'));
  m.setPosition(x, y, z);
  return m;
}

/** Shared material for all vertex-colored low-poly models. */
let _vcMat: THREE.MeshLambertMaterial | null = null;
export function vertexColorMaterial(): THREE.MeshLambertMaterial {
  if (!_vcMat) _vcMat = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  return _vcMat;
}
