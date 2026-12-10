import * as THREE from 'three';
import { fbm, simplex, smooth, ridged } from './noise';
import { heightD, shoreDist, townAt, forestAt, valley, parkAt, PAGODA } from './geo';

const lin = (r: number, g: number, b: number): [number, number, number] => [r ** 2.2, g ** 2.2, b ** 2.2];

const C = {
  bed: lin(0.36, 0.34, 0.26),
  sand: lin(0.46, 0.43, 0.36),
  town: lin(0.56, 0.53, 0.48),
  road: lin(0.42, 0.41, 0.4),
  grass: lin(0.35, 0.44, 0.2),
  field: lin(0.5, 0.52, 0.29),
  fallow: lin(0.56, 0.47, 0.33),
  forest: lin(0.13, 0.21, 0.085),
  forest2: lin(0.19, 0.28, 0.11),
  dry: lin(0.5, 0.4, 0.29),
  rock: lin(0.4, 0.38, 0.36),
  rockDark: lin(0.26, 0.25, 0.25),
  alpine: lin(0.36, 0.34, 0.24),
  snow: lin(0.93, 0.95, 0.99),
};

function mix3(o: number[], a: readonly number[], b: readonly number[], t: number) {
  o[0] = a[0] + (b[0] - a[0]) * t;
  o[1] = a[1] + (b[1] - a[1]) * t;
  o[2] = a[2] + (b[2] - a[2]) * t;
}

/** Ground colour from position, height and steepness (ny = normal.y). */
function groundColor(out: number[], x: number, z: number, h: number, d: number, ny: number, nearMesh: boolean) {
  if (d < 0) {
    mix3(out, C.bed, C.sand, smooth(-40, 0, d));
    return;
  }
  const steep = 1 - ny; // 0 flat .. ~0.5 cliff
  const n1 = fbm(x / 180, z / 180, 3);
  const n2 = simplex(x / 37, z / 37);
  if (h < 2600) {
    // fields: patchwork in cells
    const cx = Math.floor((x + 40 * simplex(z / 300, x / 300)) / 70), cz = Math.floor((z + 40 * simplex(x / 300, z / 300)) / 45);
    const cell = Math.abs(Math.sin(cx * 12.9898 + cz * 78.233) * 43758.5453) % 1;
    mix3(out, C.grass, cell < 0.4 ? C.field : cell < 0.65 ? C.grass : C.fallow, 0.65);
    // terraces on gentle hill slopes: thin banded stripes
    const terr = smooth(0.02, 0.08, steep) * (1 - smooth(0.25, 0.4, steep)) * smooth(15, 60, h);
    if (terr > 0) {
      const band = 0.5 + 0.5 * Math.sin(h * 1.6 + n2);
      const tmp = [0, 0, 0];
      mix3(tmp, out, C.dry, 0.25 * band);
      mix3(out, out, tmp, terr);
    }
    // forest
    const f = forestAt(x, z, d, h);
    const tmp = [0, 0, 0];
    mix3(tmp, C.forest, C.forest2, 0.5 + 0.5 * n1);
    mix3(out, out, tmp, smooth(0.25, 0.6, f));
    // dry winter hills in the far south and east
    const dryAmt = smooth(4000, 9000, Math.hypot(x - 2000, z - 2500)) * smooth(-0.1, 0.4, fbm(x / 2500, z / 2500, 3)) * 0.35;
    mix3(out, out, C.dry, dryAmt);
    // bare earth on steep slopes
    mix3(out, out, C.dry, smooth(0.4, 0.6, steep) * 0.35);
    // town
    const t = townAt(x, z, d);
    if (t > 0) {
      mix3(tmp, C.town, C.road, 0.5 + 0.5 * n2);
      // far away (no buildings modelled) the town gets a speckled roof texture
      if (!nearMesh || Math.hypot(x - 700, z + 500) > 3000) {
        const sp = Math.abs(Math.sin(Math.floor(x / 11) * 91.7 + Math.floor(z / 11) * 47.3) * 9631.7) % 1;
        const roof = sp < 0.45 ? lin(0.74, 0.72, 0.68) : sp < 0.6 ? lin(0.6, 0.3, 0.24) : sp < 0.7 ? lin(0.33, 0.45, 0.6) : lin(0.5, 0.48, 0.44);
        mix3(tmp, tmp, roof, 0.75);
      }
      mix3(out, out, tmp, smooth(0.15, 0.5, t));
    }
    // lawns along the shore
    const pg = Math.hypot(x - PAGODA.x, z - PAGODA.z);
    if (pg < 75) mix3(out, out, lin(0.4, 0.5, 0.26), smooth(75, 55, pg));
    const pk = parkAt(x, z);
    if (pk > 0) mix3(out, out, lin(0.42, 0.6, 0.24), pk);
    // shore stone and sand
    mix3(out, out, C.sand, smooth(6, 1.5, d) * smooth(4, 2, h));
    // high forest fades into alpine scrub
    mix3(out, out, C.alpine, smooth(1800, 2600, h));
    return;
  }
  // high mountains: alpine, rock, snow
  const snowLine = 3900 + 450 * fbm(x / 3000, z / 3000, 3);
  mix3(out, C.alpine, C.rock, smooth(2600, 3600, h));
  mix3(out, out, C.rockDark, smooth(0.45, 0.75, steep) * 0.8);
  const r = ridged(x / 700, z / 700, 3);
  // ice and snow plaster even steep Himalayan faces; only the steepest ribs show rock
  const snowy = smooth(snowLine - 250, snowLine + 450, h + 500 * (ny - 0.5) + 350 * r) * (1 - smooth(0.68, 0.86, steep + 0.12 * n2));
  mix3(out, out, C.snow, Math.max(snowy, smooth(5200, 6200, h) * (1 - smooth(0.78, 0.92, steep)) * 0.95));
}

export interface GridSpec {
  x0: number; x1: number; z0: number; z1: number; nx: number; nz: number;
  /** extra height offset (e.g. sink a coarse mesh under a finer one) */
  sink?: (x: number, z: number) => number;
  near?: boolean;
  skirt?: number;
}

export function buildTerrain(spec: GridSpec, material: THREE.Material) {
  const { x0, x1, z0, z1, nx, nz } = spec;
  const W = nx + 1, H = nz + 1;
  const pos = new Float32Array(W * H * 3);
  const dists = new Float32Array(W * H);
  for (let j = 0; j < H; j++) {
    const z = z0 + ((z1 - z0) * j) / nz;
    for (let i = 0; i < W; i++) {
      const x = x0 + ((x1 - x0) * i) / nx;
      const d = Math.abs(x) < 9000 && Math.abs(z) < 9000 ? shoreDist(x, z) : 5000;
      let h = heightD(x, z, d);
      if (spec.sink) h -= spec.sink(x, z);
      const k = (j * W + i) * 3;
      pos[k] = x; pos[k + 1] = h; pos[k + 2] = z;
      dists[j * W + i] = d;
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const a = j * W + i, b = a + 1, c = a + W, e = c + 1;
      idx.push(a, c, b, b, c, e);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const nrm = g.getAttribute('normal') as THREE.BufferAttribute;
  const col = new Float32Array(W * H * 3);
  const o = [0, 0, 0];
  for (let v = 0; v < W * H; v++) {
    const x = pos[v * 3], h = pos[v * 3 + 1] + (spec.sink ? spec.sink(x, pos[v * 3 + 2]) : 0), z = pos[v * 3 + 2];
    groundColor(o, x, z, h, dists[v], nrm.getY(v), !!spec.near);
    // tiny per-vertex jitter breaks banding
    const j = 1 + 0.06 * simplex(x / 23, z / 23);
    col[v * 3] = o[0] * j; col[v * 3 + 1] = o[1] * j; col[v * 3 + 2] = o[2] * j;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (spec.skirt) addSkirt(g, W, H, spec.skirt);
  g.computeBoundingSphere();
  const mesh = new THREE.Mesh(g, material);
  mesh.receiveShadow = true;
  return mesh;
}

/** A vertical strip around the border hides cracks against a coarser mesh. */
function addSkirt(g: THREE.BufferGeometry, W: number, H: number, depth: number) {
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const c = g.getAttribute('color') as THREE.BufferAttribute;
  const n = g.getAttribute('normal') as THREE.BufferAttribute;
  const ring: number[] = [];
  for (let i = 0; i < W; i++) ring.push(i);
  for (let j = 1; j < H; j++) ring.push(j * W + W - 1);
  for (let i = W - 2; i >= 0; i--) ring.push((H - 1) * W + i);
  for (let j = H - 2; j > 0; j--) ring.push(j * W);
  const base = p.count;
  const np = new Float32Array((base + ring.length) * 3);
  const nc = new Float32Array((base + ring.length) * 3);
  const nn = new Float32Array((base + ring.length) * 3);
  np.set(p.array as Float32Array); nc.set(c.array as Float32Array); nn.set(n.array as Float32Array);
  ring.forEach((v, k) => {
    const o = (base + k) * 3;
    np[o] = p.getX(v); np[o + 1] = p.getY(v) - depth; np[o + 2] = p.getZ(v);
    nc[o] = c.getX(v); nc[o + 1] = c.getY(v); nc[o + 2] = c.getZ(v);
    nn[o] = n.getX(v); nn[o + 1] = n.getY(v); nn[o + 2] = n.getZ(v);
  });
  const idx = Array.from(g.getIndex()!.array as ArrayLike<number>);
  for (let k = 0; k < ring.length; k++) {
    const a = ring[k], b = ring[(k + 1) % ring.length];
    const a2 = base + k, b2 = base + ((k + 1) % ring.length);
    idx.push(a, b, a2, b, b2, a2);
  }
  g.setAttribute('position', new THREE.BufferAttribute(np, 3));
  g.setAttribute('color', new THREE.BufferAttribute(nc, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nn, 3));
  g.setIndex(idx);
}

export function terrainMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, side: THREE.FrontSide });
  // micro-detail: break up flat vertex colour with world-space noise in the fragment shader
  m.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWp;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWp = (modelMatrix * vec4(transformed,1.0)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWp;
        float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
        float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float dn = vn(vWp.xz*0.35)*0.5 + vn(vWp.xz*1.3)*0.3 + vn(vWp.xz*0.06)*0.2;
        diffuseColor.rgb *= 0.78 + 0.44*dn;`,
      );
  };
  return m;
}

/** Near (Lakeside), mid (valley and foothills) and Himalaya meshes. */
export function buildAllTerrain() {
  const mat = terrainMaterial();
  const NEAR = { x0: -4800, x1: 4800, z0: -4600, z1: 4400 };
  const near = buildTerrain({ ...NEAR, nx: 720, nz: 675, near: true, skirt: 30 }, mat);
  const inNear = (x: number, z: number) =>
    Math.min(smooth(NEAR.x0, NEAR.x0 + 300, x), 1 - smooth(NEAR.x1 - 300, NEAR.x1, x), smooth(NEAR.z0, NEAR.z0 + 300, z), 1 - smooth(NEAR.z1 - 300, NEAR.z1, z));
  const mid = buildTerrain(
    {
      x0: -26000, x1: 26000, z0: -21000, z1: 16000, nx: 520, nz: 370,
      sink: (x, z) => 30 * Math.max(0, inNear(x, z)) + 40 * smooth(-19000, -20500, z),
    },
    mat,
  );
  const hima = buildTerrain({ x0: -40000, x1: 40000, z0: -46000, z1: -19000, nx: 1100, nz: 380 }, mat);
  near.name = 'terrain-near';
  mid.name = 'terrain-mid';
  hima.name = 'terrain-himalaya';
  mid.receiveShadow = false;
  hima.receiveShadow = false;
  return { near, mid, hima, valley };
}
