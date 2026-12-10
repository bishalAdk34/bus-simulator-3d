import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Smooth organic shapes (animal bodies, limbs, people): an elliptical tube
 * swept along a Catmull-Rom spine with per-section radii, closed at both
 * ends, with smooth normals and per-vertex colour from a callback.
 */
export interface Section {
  p: [number, number, number]; // centre
  a: number; // radius along the "side" axis (z for a body running along x)
  b: number; // radius along the "up" axis
}

/**
 * Global detail multiplier for everything built here (1 = as written). Builders
 * set it while making a lower-detail copy of a model (LOD) and reset it after.
 */
let detail = 1;
export function setDetail(f: number) {
  detail = f;
}
const segs = (n: number, min = 4) => Math.max(min, Math.round(n * detail));

export type Colorer = (pos: THREE.Vector3, nrm: THREE.Vector3, u: number, v: number, out: THREE.Color) => void;

const _t = new THREE.Vector3();
const _side = new THREE.Vector3();
const _up = new THREE.Vector3();
const _p = new THREE.Vector3();
const _n = new THREE.Vector3();
const _c = new THREE.Color();

function cr(p0: number, p1: number, p2: number, p3: number, t: number) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

/** Densify sections with Catmull-Rom so the surface is smooth between them. */
function smoothSections(secs: Section[], sub: number): Section[] {
  const out: Section[] = [];
  const n = secs.length;
  for (let k = 0; k < n - 1; k++) {
    const s0 = secs[Math.max(0, k - 1)];
    const s1 = secs[k];
    const s2 = secs[k + 1];
    const s3 = secs[Math.min(n - 1, k + 2)];
    for (let q = 0; q < sub; q++) {
      const t = q / sub;
      out.push({
        p: [cr(s0.p[0], s1.p[0], s2.p[0], s3.p[0], t), cr(s0.p[1], s1.p[1], s2.p[1], s3.p[1], t), cr(s0.p[2], s1.p[2], s2.p[2], s3.p[2], t)],
        a: Math.max(0.0005, cr(s0.a, s1.a, s2.a, s3.a, t)),
        b: Math.max(0.0005, cr(s0.b, s1.b, s2.b, s3.b, t)),
      });
    }
  }
  out.push(secs[n - 1]);
  return out;
}

/**
 * Sweep an ellipse along the sections. `upHint` picks which way is "up" for the
 * cross sections (for a body along x use +y; for a leg hanging down use +x).
 * `flat` (0..1) flattens the underside a little (bellies, soles).
 */
export function loft(secsIn: Section[], segIn: number, upHint: THREE.Vector3, color: Colorer, subIn = 3): THREE.BufferGeometry {
  const seg = segs(segIn);
  const sub = Math.max(1, Math.round(subIn * Math.min(1, detail * 1.2)));
  const secs = smoothSections(secsIn, sub);
  const rows = secs.length;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  for (let r = 0; r < rows; r++) {
    const s = secs[r];
    const a = secs[Math.max(0, r - 1)].p;
    const b = secs[Math.min(rows - 1, r + 1)].p;
    _t.set(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    _side.crossVectors(_t, upHint);
    if (_side.lengthSq() < 1e-6) _side.set(0, 0, 1);
    _side.normalize();
    _up.crossVectors(_side, _t).normalize();
    for (let k = 0; k <= seg; k++) {
      const th = (k / seg) * Math.PI * 2;
      const cs = Math.cos(th);
      const sn = Math.sin(th);
      _p.set(s.p[0], s.p[1], s.p[2]).addScaledVector(_up, cs * s.b).addScaledVector(_side, sn * s.a);
      pos.push(_p.x, _p.y, _p.z);
    }
  }
  for (let r = 0; r < rows - 1; r++) {
    for (let k = 0; k < seg; k++) {
      const i0 = r * (seg + 1) + k;
      const i1 = i0 + 1;
      const i2 = i0 + seg + 1;
      const i3 = i2 + 1;
      idx.push(i0, i1, i2, i1, i3, i2);
    }
  }
  // end caps (fans to the end centres)
  const capA = pos.length / 3;
  pos.push(...secs[0].p);
  const capB = capA + 1;
  pos.push(...secs[rows - 1].p);
  for (let k = 0; k < seg; k++) {
    idx.push(capA, k + 1, k);
    const o = (rows - 1) * (seg + 1);
    idx.push(capB, o + k, o + k + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  // the seam column shares positions but not indices: average its normals
  const nrm = g.attributes.normal as THREE.BufferAttribute;
  for (let r = 0; r < rows; r++) {
    const i0 = r * (seg + 1);
    const i1 = i0 + seg;
    _n.set(nrm.getX(i0) + nrm.getX(i1), nrm.getY(i0) + nrm.getY(i1), nrm.getZ(i0) + nrm.getZ(i1)).normalize();
    nrm.setXYZ(i0, _n.x, _n.y, _n.z);
    nrm.setXYZ(i1, _n.x, _n.y, _n.z);
  }
  const cnt = pos.length / 3;
  for (let i = 0; i < cnt; i++) {
    _p.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    _n.set(nrm.getX(i), nrm.getY(i), nrm.getZ(i));
    const r = i < rows * (seg + 1) ? Math.floor(i / (seg + 1)) : i === capA ? 0 : rows - 1;
    const k = i < rows * (seg + 1) ? i % (seg + 1) : 0;
    color(_p, _n, r / (rows - 1), k / seg, _c);
    col.push(_c.r, _c.g, _c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** Smooth ellipsoid with colour. */
export function blob(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, color: Colorer | THREE.ColorRepresentation, rot?: THREE.Euler, seg = 14): THREE.BufferGeometry {
  const sg = segs(seg, 5);
  const g = new THREE.SphereGeometry(1, sg, Math.max(4, Math.round(sg * 0.7)));
  g.deleteAttribute('uv');
  g.scale(rx, ry, rz);
  if (rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(rot));
  g.translate(cx, cy, cz);
  g.computeVertexNormals();
  paint(g, color);
  return g;
}

/** Curved horn / tail: a tapering tube along points. */
export function tube(pts: [number, number, number][], r0: number, r1: number, color: Colorer | THREE.ColorRepresentation, seg = 7): THREE.BufferGeometry {
  const secs: Section[] = pts.map((p, k) => {
    const t = k / (pts.length - 1);
    const r = r0 + (r1 - r0) * t;
    return { p, a: r, b: r };
  });
  // pick an up hint not parallel to the tube
  const d = new THREE.Vector3(pts[pts.length - 1][0] - pts[0][0], pts[pts.length - 1][1] - pts[0][1], pts[pts.length - 1][2] - pts[0][2]).normalize();
  const hint = Math.abs(d.y) > 0.8 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  return loft(secs, seg, hint, typeof color === 'function' ? color : solid(color), 3);
}

export function solid(c: THREE.ColorRepresentation): Colorer {
  const cc = new THREE.Color(c);
  return (_p, _n, _u, _v, out) => out.copy(cc);
}

export function paint(g: THREE.BufferGeometry, color: Colorer | THREE.ColorRepresentation) {
  const f = typeof color === 'function' ? color : solid(color);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nrm = g.attributes.normal as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    _p.set(pos.getX(i), pos.getY(i), pos.getZ(i));
    _n.set(nrm.getX(i), nrm.getY(i), nrm.getZ(i));
    f(_p, _n, 0, 0, _c);
    col[i * 3] = _c.r;
    col[i * 3 + 1] = _c.g;
    col[i * 3 + 2] = _c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
}

/** Merge parts (all indexed, position/normal/color). */
export function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  for (const p of parts) for (const k of Object.keys(p.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'color') p.deleteAttribute(k);
  const g = mergeGeometries(parts, false)!;
  parts.forEach((p) => p.dispose());
  g.computeBoundingSphere();
  return g;
}
