import * as THREE from 'three';
import { PAGODA, ISLAND } from './geo';

/**
 * 40-second flight, each beat matching one of the reference photos:
 *  0–9 s   high over Lakeside looking south: town, promenade, lake, Rani Ban (aerial photo 1)
 *  9–20 s  across the lake to the Peace Pagoda, stupa below, lake and city beyond (photo 2)
 *  20–31 s down to the water, low toward Tal Barahi with Annapurna South behind (photo 3)
 *  31–40 s past the island and up, the whole range mirrored in the lake
 */
type Key = { t: number; p: [number, number, number]; l: [number, number, number]; fov: number };

const P = PAGODA;
const I = ISLAND;
export const DURATION = 40;

export const KEYS: Key[] = [
  { t: 0, p: [1050, 560, -2050], l: [-200, 0, -250], fov: 46 },
  { t: 5, p: [820, 440, -1350], l: [-300, 10, 250], fov: 46 },
  { t: 10, p: [430, 330, -420], l: [P.x + 100, 0, P.z - 380], fov: 46 },
  { t: 15, p: [-140, P.y + 170, P.z - 360], l: [P.x - 60, P.y - 60, P.z + 60], fov: 46 },
  { t: 19.5, p: [P.x - 150, P.y + 120, P.z + 140], l: [P.x + 560, 30, P.z - 1150], fov: 48 },
  { t: 24, p: [I.x + 80, 70, I.z + 520], l: [I.x - 300, 60, I.z - 1600], fov: 40 },
  { t: 28.5, p: [I.x + 50, 6, I.z + 160], l: [I.x - 900, 330, I.z - 3000], fov: 31 },
  { t: 33, p: [I.x + 100, 5, I.z + 85], l: [-5600, 1050, -7000], fov: 31 },
  { t: 37, p: [I.x + 10, 30, I.z - 120], l: [-9000, 2600, -30000], fov: 36 },
  { t: 40, p: [I.x - 60, 75, I.z - 330], l: [-10500, 3000, -30000], fov: 34 },
];

function hermite(keys: Key[], pick: (k: Key) => number[], t: number, out: number[]) {
  const n = keys.length;
  let i = 0;
  while (i < n - 2 && t > keys[i + 1].t) i++;
  const k0 = keys[i], k1 = keys[i + 1];
  const h = k1.t - k0.t;
  const s = Math.min(1, Math.max(0, (t - k0.t) / h));
  const tangent = (j: number) => {
    const a = keys[Math.max(0, j - 1)], b = keys[Math.min(n - 1, j + 1)];
    const pa = pick(a), pb = pick(b);
    const dt = b.t - a.t;
    return pa.map((v, c) => (pb[c] - v) / dt);
  };
  const m0 = tangent(i), m1 = tangent(i + 1);
  const p0 = pick(k0), p1 = pick(k1);
  const s2 = s * s, s3 = s2 * s;
  const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
  for (let c = 0; c < p0.length; c++) out[c] = h00 * p0[c] + h10 * h * m0[c] + h01 * p1[c] + h11 * h * m1[c];
  return out;
}

const tmpP = [0, 0, 0], tmpL = [0, 0, 0], tmpF = [0];
export function cameraAt(t: number, cam: THREE.PerspectiveCamera) {
  const tt = Math.min(DURATION, Math.max(0, t));
  hermite(KEYS, (k) => k.p, tt, tmpP);
  hermite(KEYS, (k) => k.l, tt, tmpL);
  hermite(KEYS, (k) => [k.fov], tt, tmpF);
  // tiny handheld drift so it feels filmed, not computed
  const sway = 0.35;
  cam.position.set(tmpP[0] + Math.sin(tt * 0.7) * sway, tmpP[1] + Math.sin(tt * 0.53 + 1) * sway * 0.6, tmpP[2] + Math.cos(tt * 0.61) * sway);
  cam.lookAt(tmpL[0], tmpL[1], tmpL[2]);
  if (cam.fov !== tmpF[0]) {
    cam.fov = tmpF[0];
    cam.updateProjectionMatrix();
  }
  return new THREE.Vector3(tmpL[0], tmpL[1], tmpL[2]);
}
