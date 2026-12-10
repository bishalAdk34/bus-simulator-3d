import { fbm2, lerp, smoothstep } from '../../utils/noise';

/**
 * Pokhara Lakeside, laid out from the reference photos (refs/pokhara-lakeside/).
 *
 * Scene frame: 1 unit = 1 m, water level y = 0, north = -Z, east = +X.
 * Phewa Tal stretches west from the Lakeside shore (a straight bank at x = SHORE_X).
 * Tal Barahi sits ~160 m off the shore. The forested Rani Ban ridge (with the World Peace
 * Pagoda) rises straight out of the south shore, Sarangkot climbs north-west, and the
 * Annapurna range stands behind everything to the north.
 */
export const LAND_Y = 1.6; // Lakeside flats, metres above the water
export const SHORE_X = 250;
export const LAKE = { cx: -700, cz: -120, rx: 1100, rz: 430 };
export const ISLAND = { x: 90, z: -200, r: 20 };
export const ROAD_X = 276; // centre of the Lakeside road (runs north-south)
export const ROAD_W = 8;
export const ROAD_Z: [number, number] = [-700, 520];
export const STREET_X0 = 285; // building fronts on the east side of the road
export const PAGODA = { x: -450, z: 395 };
export const GHAT_Z = -150; // Barahi ghat: boat landing opposite the island
export const BUS_Z = 40;
/** Centre and half-size of the terrain grid. */
export const TERRAIN = { cx: -150, cz: -100, half: 3000 };

/** Approximate signed distance (m) to the lake shore: negative on the water. */
export function lakeDist(x: number, z: number): number {
  const lx = Math.abs(x - LAKE.cx) / LAKE.rx;
  const lz = Math.abs(z - LAKE.cz) / LAKE.rz;
  // squarish (superellipse) basin so the Lakeside bank runs straight for ~600 m
  let d = (Math.cbrt(lx * lx * lx + lz * lz * lz) - 1) * LAKE.rz;
  // ragged shores everywhere except the built-up Lakeside bank
  d += fbm2(x * 0.0045 + 3.1, z * 0.0045 - 1.7) * 55 * (1 - smoothstep(SHORE_X - 260, SHORE_X - 60, x));
  return Math.max(d, x - SHORE_X);
}

/** Land height before the lake is cut out. */
function landHeight(x: number, z: number): number {
  let h = LAND_Y;
  // Pokhara town: the valley floor rises gently to the east
  h += smoothstep(380, 1700, x) * 28;
  // Rani Ban: steep forested ridge straight out of the south shore
  const fadeR = 1 - smoothstep(-350, 40, x);
  h += 215 * Math.exp(-(((z - 410) / 200) ** 2)) * fadeR * (0.85 + 0.3 * fbm2(x * 0.002, 4.2));
  // Sarangkot: the big ridge to the north-west (paragliders launch from its top)
  const fadeS = 1 - smoothstep(-300, 300, x);
  const zs = -1500 - (x + 800) * 0.1;
  h += 300 * Math.exp(-(((z - zs) / 380) ** 2)) * fadeS * (0.8 + 0.4 * fbm2(x * 0.0018, 9.3));
  // the hills that ring the valley (hide the edge of the world)
  const r = Math.hypot((x + 300) / 1.15, z + 100);
  // lower to the north, so the Annapurnas stand clear above the foothills
  const north = smoothstep(-600, -1800, z);
  h += smoothstep(1700, 2800, r) * (360 + fbm2(x * 0.0015, z * 0.0015) * 300) * (1 - 0.55 * north);
  // rougher the higher it gets, the flats stay flat
  h += fbm2(x * 0.012, z * 0.012, 3) * Math.min(1, Math.max(0, h - LAND_Y) / 40) * 16;
  return h;
}

/** Ground height at (x, z), including the lake bed. */
export function heightAt(x: number, z: number): number {
  const d = lakeDist(x, z);
  if (d < 0) return lerp(0.15, -5, smoothstep(0, -30, d));
  const L = landHeight(x, z);
  const bankW = 6 + Math.max(0, L - LAND_Y) * 0.6; // steep hills get a wider bank
  return lerp(0.15, L, smoothstep(0, bankW, d));
}

/** Rough slope magnitude (rise / run). */
export function slopeAt(x: number, z: number): number {
  const e = 3;
  const dx = heightAt(x + e, z) - heightAt(x - e, z);
  const dz = heightAt(x, z + e) - heightAt(x, z - e);
  return Math.hypot(dx, dz) / (2 * e);
}

/** True where the Lakeside street, its buildings and promenade stand (keep scatter out). */
export function inStreet(x: number, z: number): boolean {
  return x > SHORE_X - 6 && x < STREET_X0 + 22 && z > ROAD_Z[0] - 10 && z < ROAD_Z[1] + 10;
}
