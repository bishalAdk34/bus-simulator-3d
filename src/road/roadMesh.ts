import * as THREE from 'three';
import type { RoadPath } from './RoadPath';
import { gravelRoadTexture, roadBumpTexture, roadTexture } from '../scenery/textures';
import { activeMap } from '../game/maps';

let _roadMat: THREE.MeshLambertMaterial | null = null;
export function roadMaterial(): THREE.MeshLambertMaterial {
  if (!_roadMat) {
    _roadMat = new THREE.MeshLambertMaterial({
      map: activeMap().surface === 'gravel' ? gravelRoadTexture() : roadTexture(),
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      vertexColors: true, // tint: loose gravel / mud on road-works and landslide stretches
    });
    _roadMat.userData.rough = activeMap().surface === 'gravel' ? 0.96 : 0.9; // dry, worn asphalt
    _roadMat.userData.env = 0.55; // …that should not mirror the blue sky
    if (activeMap().surface !== 'gravel') {
      _roadMat.bumpMap = roadBumpTexture();
      _roadMat.bumpScale = 1.2;
    }
  }
  return _roadMat;
}

/** Road surface ribbon for samples [i0, i1], with small skirts at the edges. */
export function buildRoadGeometry(path: RoadPath, i0: number, i1: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const step = 2;
  const mud = activeMap().surface === 'gravel' ? [0.86, 0.78, 0.66] : [0.78, 0.66, 0.5];
  let r = 0;
  const cols = 4; // skirtL, edgeL, edgeR, skirtR
  for (let i = i0; ; i += step) {
    const ii = Math.min(i, i1);
    const hw = path.width[ii] * 0.5;
    const x = path.px[ii];
    const z = path.pz[ii];
    const y = path.py[ii] + 0.03;
    const rx = -path.tz[ii];
    const rz = path.tx[ii];
    const v = path.sOf(ii) / 16;
    const ds = [-hw - 0.05, -hw, hw, hw + 0.05];
    const ys = [y - 0.35, y, y, y - 0.35];
    const r0 = path.roughMask[ii];
    for (let c = 0; c < cols; c++) {
      pos.push(x + rx * ds[c], ys[c], z + rz * ds[c]);
      uv.push(c <= 1 ? 0 : 1, v);
      // patchy: rougher toward the edges
      const k = Math.min(1, r0 * (c === 1 || c === 2 ? 0.9 + 0.1 * Math.sin(ii * 0.7 + c) : 1));
      col.push(1 + (mud[0] - 1) * k, 1 + (mud[1] - 1) * k, 1 + (mud[2] - 1) * k);
    }
    if (r > 0) {
      const b = (r - 1) * cols;
      for (let c = 0; c < cols - 1; c++) {
        const a = b + c;
        idx.push(a, a + 1, a + cols, a + 1, a + cols + 1, a + cols);
      }
    }
    r++;
    if (ii >= i1) break;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}
