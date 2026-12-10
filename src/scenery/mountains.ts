import * as THREE from 'three';
import { Rng } from '../utils/rng';
import { activeMap } from '../game/maps';
import { noise2 } from '../utils/noise';

/**
 * Distant Himalaya + hazy foothill ridges. A backdrop that follows the camera
 * horizontally so the snow peaks are always on the horizon. Fog is disabled;
 * colours are blended toward the sky haze per vertex (bases hazier than summits)
 * for atmospheric depth. Each massif is a ridged radial mesh, not a plain cone,
 * and every map has a few named "hero" peaks in fixed directions.
 */
export interface HeroPeak {
  name: string;
  ang: number; // degrees: 0 = along the route, negative = valley (left) side
  dist: number;
  height: number;
  radius: number;
  fishtail?: boolean;
}

export interface PeakSet {
  count: number;
  heightMul: number;
  radius: number;
  snow: number;
  heroes: HeroPeak[];
}

/** Options for a scene that is not a route (the Pokhara Lakeside title scene). */
export interface MountainOpts {
  peaks?: PeakSet; // own peak layout instead of the active map's
  farB?: string; // foothill colour
  spread?: [number, number]; // arc (degrees) the regular range spreads over
  foothills?: boolean;
  detail?: number; // mesh resolution multiplier: 0.5 = low-end devices, 1 = full
  fill?: number; // sky fill on the peaks
  rugged?: number; // 0 = road backdrop, 1 = jagged close-up range
}

interface Parts {
  pos: number[];
  nrm: number[];
  col: number[];
  haze: number[];
  idx: number[];
}

interface Built {
  geo: THREE.BufferGeometry;
  base: Float32Array;
  haze: Float32Array; // per-vertex haze amount
}

/**
 * Distant snow in shadow is still bright (lit by the whole sky). Add a fill term
 * proportional to the vertex colour so shaded snow stays blue-white and rock stays dark.
 */
function skyFilled(m: THREE.MeshLambertMaterial, amount: number): THREE.MeshLambertMaterial {
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      #ifdef USE_COLOR
        totalEmissiveRadiance += vColor.rgb * vec3(${(amount * 0.92).toFixed(3)}, ${(amount * 0.96).toFixed(3)}, ${amount.toFixed(3)});
      #endif`,
    );
  };
  return m;
}

export class Mountains {
  group = new THREE.Group();
  private built: Built[] = [];
  private mat = skyFilled(new THREE.MeshLambertMaterial({ vertexColors: true, fog: false }), 0.3);
  private hillMat = skyFilled(new THREE.MeshLambertMaterial({ vertexColors: true, fog: false }), 0.3);

  private detail = 1;
  private rugged = 0;

  /** Pass a number for just `detail` (0.5 = low-end devices, 1 = full), or full options. */
  constructor(seed: number, optsOrDetail: number | MountainOpts = {}) {
    const opts: MountainOpts = typeof optsOrDetail === 'number' ? { detail: optsOrDetail } : optsOrDetail;
    this.detail = opts.detail ?? 1;
    this.rugged = opts.rugged ?? 0;
    if (opts.fill !== undefined) this.mat = skyFilled(new THREE.MeshLambertMaterial({ vertexColors: true, fog: false }), opts.fill);
    const rng = new Rng(seed + 99);
    const M = activeMap();
    const P = opts.peaks ?? M.peaks;
    const [from, to] = opts.spread ?? [-200, 45];
    const parts: Parts = { pos: [], nrm: [], col: [], haze: [], idx: [] };
    const baseY = -720;
    // regular range
    for (let k = 0; k < P.count; k++) {
      const ang = THREE.MathUtils.degToRad(from + (k / (P.count - 1)) * (to - from) + rng.range(-3, 3));
      const r = rng.range(P.radius - 500, P.radius + 700);
      const h = rng.range(1150, 1850) * P.heightMul;
      this.massif(parts, rng, Math.cos(ang) * r, baseY, Math.sin(ang) * r, h, h * rng.range(1.0, 1.4), P.snow, false);
    }
    // named hero peaks
    for (const hp of P.heroes) {
      const a = THREE.MathUtils.degToRad(hp.ang);
      this.massif(parts, rng, Math.cos(a) * hp.dist, baseY, Math.sin(a) * hp.dist, hp.height, hp.radius, P.snow - 0.08, !!hp.fishtail);
    }
    this.group.add(this.finish(parts, this.mat));

    if (opts.foothills !== false) {
      // foothill ridges: a full ring of humps that hide the mountain bases
      const hills: Parts = { pos: [], nrm: [], col: [], haze: [], idx: [] };
      const hc = new THREE.Color(opts.farB ?? M.palette.farB).multiplyScalar(0.85);
      for (let k = 0; k < 46; k++) {
        const ang = (k / 46) * Math.PI * 2 + rng.range(-0.04, 0.04);
        const r = rng.range(2500, 3100);
        const h = rng.range(330, 700);
        this.hump(hills, rng, h * 2.0, h, Math.cos(ang) * r, -420, Math.sin(ang) * r, hc);
      }
      this.group.add(this.finish(hills, this.hillMat));
    }
    this.group.renderOrder = -5;
    this.group.traverse((o) => (o.frustumCulled = false));
  }

  /**
   * Ridged mountain: a polar grid from summit to base, displaced by ridged noise
   * (sharp aretes, gullies between them), smooth normals, snow that clings to
   * the gentler faces and slides off the steep rock, rock strata, and bluish
   * glacier ice in the shade.
   */
  private massif(out: Parts, rng: Rng, x: number, baseY: number, z: number, height: number, radius: number, snow: number, fishtail: boolean) {
    const S = Math.round(44 * this.detail);
    const R = Math.round(20 * this.detail);
    const ridges = rng.int(3, 6);
    const ph = rng.range(0, 6.28);
    const lean = rng.range(-0.12, 0.12) * radius;
    const seed = rng.range(0, 100);
    const pos: number[] = [];
    const idx: number[] = [];
    const hf: number[] = [];
    for (let j = 0; j <= R; j++) {
      const t = j / R; // 0 summit .. 1 base
      for (let i = 0; i < S; i++) {
        const th = (i / S) * Math.PI * 2;
        // main ridgelines (aretes) + ridged multifractal detail
        const ridge = 0.68 + 0.6 * Math.pow(Math.abs(Math.cos(th * ridges * 0.5 + ph)), 2.5);
        let rn = 0;
        let amp = 0.2;
        let fq = 2.2;
        for (let o = 0; o < 4; o++) {
          rn += (1 - Math.abs(noise2(th * fq + seed + o * 7.3, t * fq * 1.6 + seed))) * amp;
          amp *= 0.5;
          fq *= 2.1;
        }
        const r = radius * Math.pow(t, 0.85) * (ridge + rn * (0.55 + this.rugged * 0.25) - 0.12);
        // concave flanks, a jagged summit block
        let y = baseY + height * (1 - Math.pow(t, 1.15));
        y += (noise2(th * 6 + seed, t * 9) * 0.5 + noise2(th * 15 + seed, t * 21) * 0.25) * height * 0.05 * Math.min(1, t * 3) * (1 + this.rugged * 1.5);
        pos.push(x + Math.cos(th) * r + lean * (1 - t), y, z + Math.sin(th) * r);
        hf.push((y - baseY) / height);
      }
    }
    for (let j = 0; j < R; j++) {
      for (let i = 0; i < S; i++) {
        const i2 = (i + 1) % S;
        const a = j * S + i;
        const b = j * S + i2;
        const c = (j + 1) * S + i;
        const d = (j + 1) * S + i2;
        idx.push(a, c, d, a, d, b);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const nrm = geo.attributes.normal as THREE.BufferAttribute;
    // the grid winds so normals may point inward: make them face up / out
    let flip = 0;
    for (let v = 0; v < nrm.count; v++) flip += nrm.getY(v);
    const sgn = flip < 0 ? -1 : 1;
    if (sgn < 0) {
      for (let k = 0; k < idx.length; k += 3) [idx[k + 1], idx[k + 2]] = [idx[k + 2], idx[k + 1]];
      geo.setIndex(idx);
      geo.computeVertexNormals();
    }
    const snowC = new THREE.Color('#f4f8ff');
    const iceC = new THREE.Color('#c9d8ec');
    const rockA = new THREE.Color('#5e6168');
    const rockB = new THREE.Color('#3f434b');
    const rockW = new THREE.Color('#7a7064'); // warm, lower slopes
    const c = new THREE.Color();
    const base = out.pos.length / 3;
    for (let v = 0; v < nrm.count; v++) {
      const px = pos[v * 3];
      const py = pos[v * 3 + 1];
      const pz = pos[v * 3 + 2];
      const ny = nrm.getY(v);
      const h = hf[v];
      // rock: strata bands, darker in gullies, warmer lower down
      const strata = 0.5 + 0.5 * Math.sin(py * 0.035 + noise2(px * 0.002 + seed, pz * 0.002) * 3);
      c.copy(rockA).lerp(rockB, 0.35 + strata * 0.45 + noise2(px * 0.01, pz * 0.01) * 0.2);
      c.lerp(rockW, THREE.MathUtils.clamp((0.45 - h) * 1.6, 0, 0.6));
      // snow: above the line, more on gentle slopes, streaks down the gullies
      const wob = noise2(px * 0.004 + seed, pz * 0.004) * 0.1 + noise2(px * 0.02, pz * 0.02) * 0.04;
      const line = snow + wob;
      const flatness = THREE.MathUtils.smoothstep(ny, 0.45, 0.78);
      const above = THREE.MathUtils.smoothstep(h, line - 0.04, line + 0.06);
      const sn = Math.min(1, above * (0.1 + 0.9 * flatness) + THREE.MathUtils.smoothstep(h, line + 0.3, line + 0.42) * 0.45);
      if (sn > 0) {
        const snowCol = snowC.clone().lerp(iceC, THREE.MathUtils.clamp(0.6 - ny, 0, 0.6));
        c.lerp(snowCol, sn);
      }
      out.pos.push(px, py, pz);
      out.col.push(c.r, c.g, c.b);
      out.nrm.push(nrm.getX(v), nrm.getY(v), nrm.getZ(v));
      out.haze.push(0.16 + (1 - Math.min(1, h)) * 0.5);
    }
    const gi = geo.index!.array;
    for (let k = 0; k < gi.length; k++) out.idx.push(base + gi[k]);
    geo.dispose();
    if (fishtail) {
      // Machhapuchhre's twin summit: a slimmer second horn beside the first
      this.massif(out, rng, x + radius * 0.16, baseY, z + radius * 0.05, height * 0.94, radius * 0.45, snow - 0.05, false);
    }
  }

  private hump(out: Parts, rng: Rng, radius: number, height: number, x: number, y: number, z: number, color: THREE.Color) {
    const g = new THREE.SphereGeometry(1, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    const p = g.attributes.position as THREE.BufferAttribute;
    const sx = radius * rng.range(0.8, 1.4);
    const seed = rng.range(0, 50);
    for (let i = 0; i < p.count; i++) {
      const j = 1 + noise2(p.getX(i) * 3 + seed, p.getZ(i) * 3) * 0.18;
      p.setXYZ(i, p.getX(i) * sx + x, p.getY(i) * height * j + y, p.getZ(i) * radius + z);
    }
    g.computeVertexNormals();
    const base = out.pos.length / 3;
    const c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      c.copy(color).multiplyScalar(0.88 + noise2(p.getX(i) * 0.01, p.getZ(i) * 0.01) * 0.2);
      out.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      const n = g.attributes.normal as THREE.BufferAttribute;
      out.nrm.push(n.getX(i), n.getY(i), n.getZ(i));
      out.col.push(c.r, c.g, c.b);
      out.haze.push(0.6);
    }
    const gi = g.index!.array;
    for (let k = 0; k < gi.length; k++) out.idx.push(base + gi[k]);
    g.dispose();
  }

  private finish(parts: Parts, mat: THREE.Material): THREE.Mesh {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(parts.pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(parts.nrm, 3));
    const base = Float32Array.from(parts.col);
    geo.setAttribute('color', new THREE.BufferAttribute(Float32Array.from(parts.col), 3));
    geo.setIndex(parts.idx);
    this.built.push({ geo, base, haze: Float32Array.from(parts.haze) });
    return new THREE.Mesh(geo, mat);
  }

  /** Re-tint toward the haze colour of the current time of day. */
  setHaze(haze: THREE.ColorRepresentation) {
    const h = new THREE.Color(haze);
    for (const b of this.built) {
      const col = b.geo.attributes.color as THREE.BufferAttribute;
      const arr = col.array as Float32Array;
      for (let v = 0; v < b.haze.length; v++) {
        const k = b.haze[v];
        const i = v * 3;
        arr[i] = b.base[i] + (h.r - b.base[i]) * k;
        arr[i + 1] = b.base[i + 1] + (h.g - b.base[i + 1]) * k;
        arr[i + 2] = b.base[i + 2] + (h.b - b.base[i + 2]) * k;
      }
      col.needsUpdate = true;
    }
  }

  update(camera: THREE.Camera) {
    this.group.position.x = camera.position.x;
    this.group.position.z = camera.position.z;
    this.group.position.y = camera.position.y * 0.85;
  }
}
