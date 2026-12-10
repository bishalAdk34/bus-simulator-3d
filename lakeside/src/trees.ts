import * as THREE from 'three';
import { rng, smooth, fbm } from './noise';
import { heightD, shoreDist, townAt, forestAt, ISLAND, islandDist, PAGODA, parkAt } from './geo';

/** Rounded tree crown with smooth normals and darker underside (fake AO). */
function crownGeometry(detail: number) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const col = new Float32Array(p.count * 3);
  const r = rng(7);
  for (let i = 0; i < p.count; i++) {
    // lumpy crown
    const v = new THREE.Vector3().fromBufferAttribute(p, i);
    const k = 1 + 0.2 * Math.sin(v.x * 6.1 + v.y * 4.3 + 1) * Math.cos(v.z * 5.7 - v.x * 2.1);
    v.multiplyScalar(k);
    if (v.y < -0.2) v.y = -0.2 + (v.y + 0.2) * 0.45; // flattened bottom
    p.setXYZ(i, v.x, v.y, v.z);
    const ao = 0.45 + 0.55 * smooth(-0.6, 0.8, v.y);
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = ao * (0.95 + 0.1 * r());
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  // smooth, outward normals read as a soft canopy
  const n = g.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(p, i).normalize();
    const m = new THREE.Vector3().fromBufferAttribute(n, i);
    m.lerp(v, 0.7).normalize();
    n.setXYZ(i, m.x, m.y, m.z);
  }
  return g;
}

export function canopyMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
  // leaf clumps: perturb the normal with world-space noise so crowns look textured
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLeafP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLeafP = position * 3.0;');
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vLeafP;
        vec3 lh(vec3 p){ p = fract(p*vec3(.1031,.1030,.0973)); p += dot(p,p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx)-0.5; }`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        vec3 q = floor(vLeafP*2.2);
        normal = normalize(normal + 0.55*lh(q) + 0.3*lh(floor(vLeafP*5.0)));`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        diffuseColor.rgb *= 0.82 + 0.36*(lh(floor(vLeafP*3.0)).x+0.5);`,
      );
  };
  return m;
}

const GREENS = ['#2f4a1c', '#3a5622', '#2a4219', '#46602a', '#55692e', '#334d20', '#3f5a25', '#5a7234', '#26391a'].map((c) =>
  new THREE.Color(c),
);

interface TreeSpot { x: number; y: number; z: number; r: number; tint: number }

/** Scatter crowns over the forests of the near terrain. */
export function buildForest(focus: { x: number; z: number; r: number }[]) {
  const R = rng(4242);
  const fine: TreeSpot[] = [];
  const coarse: TreeSpot[] = [];
  const nearFocus = (x: number, z: number) => {
    let best = 1e9;
    for (const f of focus) best = Math.min(best, Math.hypot(x - f.x, z - f.z) - f.r);
    return best;
  };
  for (const [step, list, x0, x1, z0, z1] of [
    [6.2, fine, -4700, 4700, -4500, 4300],
  ] as [number, TreeSpot[], number, number, number, number][]) {
    for (let z = z0; z < z1; z += step) {
      for (let x = x0; x < x1; x += step) {
        const nf = nearFocus(x, z);
        // far from the camera: one big crown per 3×3 cells
        const far = nf > 0;
        if (far && ((Math.round(x / step) % 2) !== 0 || (Math.round(z / step) % 2) !== 0)) continue;
        const px = x + (R() - 0.5) * step * (far ? 1.8 : 0.9);
        const pz = z + (R() - 0.5) * step * (far ? 1.8 : 0.9);
        const d = shoreDist(px, pz);
        if (d < 3) continue;
        if (islandDist(px, pz) < 4) continue;
        if (Math.hypot(px - PAGODA.x, pz - PAGODA.z) < 60) continue;
        const h = heightD(px, pz, d);
        if (h > 2400) continue;
        let f = forestAt(px, pz, d, h);
        const t = townAt(px, pz, d);
        // shade trees inside town and along the promenade
        const shore = d > 4 && d < 22 && pz > -1500 && pz < 480 && px > -60 ? 0.28 : 0;
        f = Math.max(f * (1 - smooth(0.05, 0.3, t)), t * 0.07, shore, parkAt(px, pz) * 0.12);
        if (R() > f) continue;
        const r = (far ? 5.6 : 2.6) + R() * (far ? 2.6 : 2.4);
        (far ? coarse : list).push({ x: px, y: h, z: pz, r, tint: R() });
      }
    }
  }
  const group = new THREE.Group();
  const mat = canopyMaterial();
  const make = (spots: TreeSpot[], detail: number) => {
    const im = new THREE.InstancedMesh(crownGeometry(detail), mat, spots.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const c = new THREE.Color();
    spots.forEach((s, i) => {
      const trunk = 3 + s.r * 0.8;
      e.set(0, s.tint * 6.28, 0);
      q.setFromEuler(e);
      m.compose(new THREE.Vector3(s.x, s.y + trunk, s.z), q, new THREE.Vector3(s.r, s.r * (0.75 + s.tint * 0.3), s.r));
      im.setMatrixAt(i, m);
      c.copy(GREENS[Math.floor(s.tint * GREENS.length)]);
      // drier, lighter crowns now and then
      const lv = fbm(s.x / 300, s.z / 300, 2);
      c.offsetHSL(0.01 * lv, 0.02 * lv, 0.03 * lv);
      im.setColorAt(i, c);
    });
    im.castShadow = true;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    return im;
  };
  group.add(make(fine, 1), make(coarse, 0));
  group.name = 'forest';
  return { group, count: fine.length + coarse.length };
}

/** A full tree with a trunk, limbs and a leafy crown of many small clumps (for close shots). */
export function bigTree(x: number, y: number, z: number, h: number, seed: number) {
  const R = rng(seed);
  const g = new THREE.Group();
  const bark = new THREE.MeshStandardMaterial({ color: '#4a3d30', roughness: 1 });
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.65, h * 0.5, 8), bark);
  trunk.position.y = h * 0.25;
  g.add(trunk);
  // a few limbs
  for (let i = 0; i < 4; i++) {
    const a = R() * 6.28;
    const limb = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.25, h * 0.32, 6), bark);
    limb.position.set(Math.cos(a) * h * 0.08, h * 0.5, Math.sin(a) * h * 0.08);
    limb.rotation.set(Math.sin(a) * 0.7, 0, -Math.cos(a) * 0.7);
    g.add(limb);
  }
  const N = 80 + Math.floor(R() * 30);
  const crown = new THREE.InstancedMesh(crownGeometry(1), canopyMaterial(), N);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
  const base = new THREE.Color(['#4f7a2e', '#5d8636', '#46702a', '#557d30'][Math.floor(R() * 4)]);
  const rx = h * 0.42, ry = h * 0.27, cy = h * 0.68;
  for (let i = 0; i < N; i++) {
    // points in an ellipsoid shell, denser at the top and outside
    let px = 0, py = 0, pz = 0;
    do { px = R() * 2 - 1; py = R() * 2 - 1; pz = R() * 2 - 1; } while (px * px + py * py + pz * pz > 1);
    const k = 0.55 + 0.45 * Math.sqrt(px * px + py * py + pz * pz);
    const s = h * (0.06 + 0.045 * R());
    q.setFromEuler(new THREE.Euler(R(), R() * 6, R()));
    m.compose(new THREE.Vector3(px * rx * k, cy + py * ry * k, pz * rx * k), q, new THREE.Vector3(s, s * 0.85, s));
    crown.setMatrixAt(i, m);
    c.copy(base).offsetHSL((R() - 0.5) * 0.03, (R() - 0.5) * 0.1, (R() - 0.5) * 0.08 + py * 0.04);
    crown.setColorAt(i, c);
  }
  g.add(crown);
  g.traverse((o) => { o.castShadow = true; o.receiveShadow = true; });
  g.position.set(x, y, z);
  return g;
}

export { ISLAND };
