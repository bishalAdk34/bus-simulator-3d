/**
 * Geography of Pokhara as one height function.
 * Units are metres; x = east, z = south (north is -z), y = up, lake surface y = 0.
 * Origin is Barahi ghat on the Lakeside shore. Bearings and distances of the
 * peaks follow the real ones seen from Lakeside; the near layout follows the
 * real lake (Lakeside on the east shore, Rani Ban ridge with the Peace Pagoda
 * on the south shore, Sarangkot to the north-west, the dam channel to the SE).
 */
import { fbm, ridged, simplex, smooth, clamp } from './noise';

// ---------------------------------------------------------------- lake outline
export const LAKE: [number, number][] = [
  [90, -1500], [55, -1250], [30, -1000], [12, -760], [4, -520], [-2, -300], [-10, -120], [-12, 40],
  [0, 200], [30, 330], [75, 420], [150, 480], [260, 520], [420, 560], [600, 610], [800, 680], [1000, 760],
  [1130, 820], [1150, 880], [1080, 880], [900, 800], [700, 730], [500, 680], [320, 650], [160, 640],
  [20, 650], [-160, 660], [-380, 655], [-640, 630], [-900, 600], [-1180, 590], [-1450, 585], [-1750, 560],
  [-2050, 520], [-2350, 470], [-2650, 410], [-2950, 330], [-3250, 230], [-3520, 100], [-3720, -60],
  [-3820, -260], [-3760, -460], [-3560, -600], [-3280, -720], [-2980, -840], [-2660, -960], [-2320, -1080],
  [-1980, -1190], [-1640, -1300], [-1300, -1410], [-960, -1520], [-640, -1610], [-360, -1660], [-120, -1650],
];

export const ISLAND = { x: -255, z: 30, hx: 42, hz: 19 };

// precomputed segment data for the signed distance
const SEG = LAKE.map((p, i) => {
  const q = LAKE[(i + 1) % LAKE.length];
  const dx = q[0] - p[0], dz = q[1] - p[1];
  return { ax: p[0], az: p[1], dx, dz, inv: 1 / (dx * dx + dz * dz) };
});

/** Signed distance to the lake shore: negative in the water, positive on land. */
export function shoreDist(x: number, z: number): number {
  let best = 1e12;
  let inside = false;
  for (const s of SEG) {
    const px = x - s.ax, pz = z - s.az;
    const t = clamp((px * s.dx + pz * s.dz) * s.inv, 0, 1);
    const ex = px - s.dx * t, ez = pz - s.dz * t;
    const d2 = ex * ex + ez * ez;
    if (d2 < best) best = d2;
    // crossing test
    const zi = s.az, zj = s.az + s.dz;
    if ((zi > z) !== (zj > z)) {
      const xc = s.ax + ((z - zi) / (zj - zi)) * s.dx;
      if (x < xc) inside = !inside;
    }
  }
  const d = Math.sqrt(best);
  return inside ? -d : d;
}

export function islandDist(x: number, z: number) {
  const u = (x - ISLAND.x) / ISLAND.hx, v = (z - ISLAND.z) / ISLAND.hz;
  // rounded rectangle-ish (superellipse), in metres roughly
  const r = Math.pow(Math.pow(Math.abs(u), 4) + Math.pow(Math.abs(v), 4), 0.25);
  return (r - 1) * ISLAND.hz;
}

// ---------------------------------------------------------------- regions
/** Pokhara valley floor (the city), 1 inside, 0 in the hills. */
export function valleyE(x: number, z: number) {
  const wx = x + 600 * simplex(x / 5200, z / 5200);
  const wz = z + 600 * simplex(z / 5200 + 7, x / 5200 - 3);
  return ((wx - 3400) / 4300) ** 2 + ((wz + 1700) / 4800) ** 2;
}
export function valley(x: number, z: number) {
  return 1 - smooth(0.62, 1.12, valleyE(x, z));
}

/** Rani Ban ridge (south shore) — the Peace Pagoda stands on it. */
function raniBan(x: number, z: number) {
  const zc = 1060 + 110 * Math.sin(x / 650) + 60 * Math.sin(x / 260 + 1);
  const along = smooth(-3600, -2600, x) * (1 - smooth(1200, 2400, x));
  const crest = 300 + 55 * Math.sin(x / 900 + 0.4) - 120 * smooth(200, 1800, x);
  const w = z < zc ? 330 : 520;
  return crest * along * Math.exp(-(((z - zc) / w) ** 2));
}

/** Sarangkot and the ridges north of the lake. */
function sarangkot(x: number, z: number) {
  const zc = -3700 + 350 * Math.sin(x / 2300);
  const along = smooth(-9000, -5000, x) * (1 - smooth(900, 2400, x));
  // Sarangkot top stands north of Lakeside; the ridge sinks to the west so Annapurna South shows over it
  const crest = 300 + 520 * Math.exp(-(((x - 350) / 1500) ** 2));
  return crest * along * Math.exp(-(((z - zc) / 1100) ** 2));
}

/** Middle hills between Pokhara and the Himalaya. */
function foothills(x: number, z: number) {
  const north = smooth(-5200, -12000, z) * (1 - smooth(-24000, -28000, z));
  if (north <= 0) return 0;
  const r = 0.5 * ridged(x / 6500, z / 6500, 4) + 0.5 * (0.5 + 0.5 * fbm(x / 4800, z / 4800, 4));
  const base = 650 + 1350 * smooth(-6000, -21000, z);
  return north * base * (0.4 + 0.85 * r);
}

interface Peak { x: number; z: number; h: number; r: number; sharp: number }
export const PEAKS: (Peak & { name: string })[] = [
  { name: 'Annapurna South', x: -12740, z: -31520, h: 6480, r: 10500, sharp: 1.05 },
  { name: 'Annapurna South W', x: -15600, z: -32300, h: 6150, r: 7000, sharp: 1.1 },
  { name: 'Hiunchuli', x: -8150, z: -29600, h: 5650, r: 6200, sharp: 1.15 },
  { name: 'Annapurna I', x: -11000, z: -40500, h: 7350, r: 7000, sharp: 1.2 },
  { name: 'Machhapuchhre', x: 3760, z: -26740, h: 6250, r: 5200, sharp: 1.85 },
  { name: 'Machhapuchhre N', x: 3460, z: -27500, h: 6030, r: 3200, sharp: 1.9 },
  { name: 'Gangapurna', x: 3310, z: -37850, h: 6700, r: 8000, sharp: 1.1 },
  { name: 'Annapurna III', x: 9580, z: -35740, h: 6800, r: 8000, sharp: 1.15 },
  { name: 'Annapurna IV', x: 13860, z: -34300, h: 6780, r: 7600, sharp: 1.1 },
  { name: 'Annapurna II', x: 18300, z: -34440, h: 7200, r: 8600, sharp: 1.12 },
  { name: 'Lamjung Himal', x: 24400, z: -29100, h: 5750, r: 8000, sharp: 1.1 },
  { name: 'Dhaulagiri foot', x: -31000, z: -36000, h: 5200, r: 9000, sharp: 1.2 },
];

function himalaya(x: number, z: number) {
  if (z > -14000) return 0;
  const zc = -32500 + 2200 * Math.sin(x / 8000) + 1500 * Math.sin(x / 3100 + 2);
  const span = 1 - smooth(30000, 40000, Math.abs(x));
  let h = 5100 * span * Math.exp(-(((z - zc) / (z > zc ? 6200 : 9000)) ** 2));
  for (const p of PEAKS) {
    const dx = x - p.x, dz = z - p.z;
    const d = Math.sqrt(dx * dx + dz * dz);
    if (d < p.r) h = Math.max(h, p.h * Math.pow(1 - d / p.r, p.sharp));
  }
  if (h < 200) return h;
  // erosion: sharp ridges and gullies, scaled with height
  const r = ridged(x / 3600, z / 3600, 5);
  const k = smooth(1500, 5000, h);
  h = h * (0.86 + 0.18 * r * k + 0.1 * (1 - k) * r) + 90 * fbm(x / 1400, z / 1400, 3) * k;
  return h;
}

/** Ground height without the man-made plateau (Peace Pagoda clearing). */
function rawHeight(x: number, z: number, d: number): number {
  if (d < 0) {
    // lake bed
    return -(1.2 + 22 * smooth(0, 450, -d));
  }
  const e = valleyE(x, z);
  const V = 1 - smooth(0.62, 1.12, e);
  const hillAmp = smooth(0.85, 2.4, e);
  // valley floor rising gently away from the lake and northwards (city side)
  let floor = 1.6 + Math.min(d, 2400) * 0.004 + Math.max(0, -(z + 900)) * 0.022 * V + 1.4 * fbm(x / 400, z / 400, 3);
  // Seti gorge-ish depression through the city, purely visual
  const rb = smooth(-3800, -3000, x) * (1 - smooth(1400, 2200, x)) * smooth(500, 700, z) * (1 - smooth(1500, 2100, z));
  const hills = hillAmp * (1 - 0.85 * rb) * (80 + 300 * (0.45 * ridged(x / 3400, z / 3400, 4) + 0.55 * (0.5 + 0.5 * fbm(x / 2600, z / 2600, 4)))) * (0.5 + 0.5 * smooth(1500, 5000, d)) * smooth(30, 900, d);
  let h = floor + hills + raniBan(x, z) + sarangkot(x, z) + foothills(x, z) + himalaya(x, z);
  // keep the banks gentle at the water's edge
  const wild = z > 520 && x < 1800 ? 1 : 0;
  const bank = 0.75 + (0.06 - 0.75) * smooth(0.5, 0.8, V) * (1 - wild);
  h = Math.min(h, 1.4 + d * bank + Math.max(0, d - 140) * 3);
  return h;
}

// Peace Pagoda: find the crest of Rani Ban south-west of Lakeside
export const PAGODA = (() => {
  const x = -430;
  let best = -1e9, bz = 1000;
  for (let z = 750; z < 1400; z += 5) {
    const h = rawHeight(x, z, shoreDist(x, z));
    if (h > best) { best = h; bz = z; }
  }
  return { x, z: bz, y: best };
})();

export function heightAt(x: number, z: number): number {
  const d = shoreDist(x, z);
  return heightD(x, z, d);
}

export function heightD(x: number, z: number, d: number): number {
  let h = rawHeight(x, z, d);
  // island platform
  const id = islandDist(x, z);
  if (id < 6) h = Math.max(h, 1.3 - Math.max(0, id) * 0.6);
  // pagoda clearing
  const pd = Math.hypot(x - PAGODA.x, z - PAGODA.z);
  if (pd < 110) h = h + (PAGODA.y - h) * smooth(110, 45, pd);
  return h;
}

// ---------------------------------------------------------------- land use
/** Lawns and open ground along the Lakeside shore (as in the aerial photo). */
const PARKS = [
  { x: 45, z: -10, r: 48 },
  { x: 35, z: -690, r: 45 },
  { x: 85, z: 320, r: 50 },
  { x: 160, z: 470, r: 55 },
  { x: 30, z: -1180, r: 40 },
];
export function parkAt(x: number, z: number): number {
  let p = 0;
  for (const k of PARKS) p = Math.max(p, smooth(k.r, k.r * 0.6, Math.hypot(x - k.x, (z - k.z) * 0.7)));
  return p;
}

/** Lakeside town / Pokhara city density 0..1. */
export function townAt(x: number, z: number, d: number): number {
  if (d < 14) return 0;
  if (parkAt(x, z) > 0.5) return 0;
  // Lakeside strip: packed right up to the promenade
  const lake = smooth(-1550, -1300, z) * (1 - smooth(380, 470, z)) * (1 - smooth(1100, 1500, x)) * smooth(-40, 10, x);
  const V = valley(x, z);
  const city = smooth(0.55, 0.85, V) * (0.55 + 0.45 * smooth(-0.3, 0.3, fbm(x / 1400, z / 1400, 3)));
  let t = Math.max(lake, city * 0.95);
  // fields and parks break the city up
  t *= smooth(-0.55, -0.2, fbm(x / 650 + 3, z / 650, 3));
  // only on the valley floor, never up the hillsides
  const floorH = 1.6 + Math.min(d, 2400) * 0.004 + Math.max(0, -(z + 900)) * 0.022 * V;
  t *= 1 - smooth(10, 32, heightD(x, z, d) - floorH);
  // keep the channel's south bank (Rani Ban) wild
  if (z > 500 && x < 1700) t *= 1 - smooth(560, 700, z);
  return clamp(t, 0, 1);
}

/** Forest density 0..1 (before town is removed). */
export function forestAt(x: number, z: number, d: number, h: number): number {
  if (d < 2) return 0;
  const V = valley(x, z);
  const floorH = 1.6 + Math.min(d, 2400) * 0.004 + Math.max(0, -(z + 900)) * 0.022 * V;
  const excess = h - floorH;
  const n = fbm(x / 520, z / 520, 4);
  // hillsides: forest with clearings for terraced fields on the lower slopes
  let f = smooth(8, 40, excess) * smooth(-0.45, 0.05, n + (excess - 140) / 420);
  // Rani Ban is a protected forest: dense all the way down to the water
  const rb = z > 560 && x < 1400 && x > -3600 ? 1 : 0;
  f = Math.max(f, rb * smooth(0, 6, d));
  // a few groves in the valley
  f = Math.max(f, V * smooth(0.35, 0.6, fbm(x / 260 - 5, z / 260, 3)) * 0.8);
  return clamp(f, 0, 1);
}
