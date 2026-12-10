import type { RoadPath } from '../road/RoadPath';
import { farHeightAt, nearHeight, NEAR_HILL_E, NEAR_VALLEY_E } from './terrain';

/**
 * Height of the drivable ground (road surface or terrain) at any world XZ point,
 * matching what the road and terrain meshes draw. Used by the bus physics once
 * it leaves the tarmac and by the wreck simulation.
 */
export interface GroundHit {
  h: number;
  /** road sample index, arc length and lateral offset of the point */
  i: number;
  s: number;
  d: number;
  /** metres beyond the road edge (<= 0 on the tarmac) */
  e: number;
  onRoad: boolean;
}

const _xz = { x: 0, z: 0 };
const hit: GroundHit = { h: 0, i: 0, s: 0, d: 0, e: 0, onRoad: true };

/** Shoulder (metres past the edge) still counted as road surface. */
export const SHOULDER = 0.7;

export function groundAt(path: RoadPath, x: number, z: number, hint: number, out: GroundHit = hit): GroundHit {
  let pr = path.project(x, z, hint, 60);
  let hw = path.width[pr.i] * 0.5;
  // well off the road: another arm of the road (below a hairpin) may be closer
  if (Math.abs(pr.d) > hw + 3) {
    const nr = path.nearest(x, z, Math.abs(pr.d));
    if (nr && nr.dist + 0.5 < Math.abs(pr.d) && Math.abs(nr.i - pr.i) > 30) {
      pr = path.project(x, z, nr.i, 4);
      hw = path.width[pr.i] * 0.5;
    }
  }
  const i = pr.i;
  const d = pr.d;
  const e = Math.abs(d) - hw;
  out.i = i;
  out.s = pr.s;
  out.d = d;
  out.e = e;
  out.onRoad = e <= SHOULDER;
  if (out.onRoad) {
    out.h = path.heightAt(pr.s);
    return out;
  }
  // the terrain mesh squeezes its columns on the inside of tight bends: undo that
  const edge = hw + 2;
  const a = Math.abs(d);
  let nom = a;
  if (a > edge) {
    const k = Math.max(0.04, d > 0 ? path.compHill[i] : path.compValley[i]);
    nom = edge + (a - edge) / k;
  }
  const maxE = d > 0 ? NEAR_HILL_E[NEAR_HILL_E.length - 1] : NEAR_VALLEY_E[NEAR_VALLEY_E.length - 1];
  if (nom - hw >= maxE) out.h = farHeightAt(path, x, z, i);
  else out.h = nearHeight(path, i, Math.sign(d) * nom, _xz);
  return out;
}

/** Height only. */
export function groundH(path: RoadPath, x: number, z: number, hint: number): number {
  return groundAt(path, x, z, hint).h;
}
