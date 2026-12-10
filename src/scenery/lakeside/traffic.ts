import * as THREE from 'three';
import { buildBus } from '../../bus/busModel';
import type { BusId } from '../../bus/busTypes';
import { buildVehicle, type VehicleKind } from '../../traffic/vehicles';
import { smoothstep } from '../../utils/noise';
import { BUS_Z, LAND_Y, ROAD_X } from './layout';
import { LOOP } from './cameraPath';
import type { Updater } from './life';

/**
 * Traffic on the Lakeside road while the camera looks at the street (the second half of the
 * loop): a local bus heading south with a micro van and a motorbike behind it, and a micro
 * van going north that pulls out round the waiting bus. Each vehicle drives only inside its
 * time window and is hidden outside it, while the camera looks away, so the shot still loops
 * seamlessly. Like the rest of the scene, the motion depends only on time.
 *
 * Road frame: north = -Z. Southbound keeps to the east lane, clear of the parked motorbikes.
 * Northbound shares the west lane with the waiting bus.
 */
const SOUTH_X = ROAD_X + 1.3;
const NORTH_X = ROAD_X - 1.9;
const SWERVE = 2.9; // sideways step that takes a northbound vehicle round the waiting bus

export interface Run {
  what: { bus: BusId } | { kind: VehicleKind; variant: number };
  /** +1 southbound (+Z), -1 northbound (-Z) */
  dir: 1 | -1;
  /** loop time (s) the run starts and ends; t1 may pass LOOP to wrap into the next loop */
  t0: number;
  t1: number;
  /** z at t0 */
  z0: number;
  speed: number;
  /** length and half-width, for the clearance check */
  len: number;
  halfW: number;
}

export const RUNS: Run[] = [
  { what: { bus: 'tata' }, dir: 1, t0: 18, t1: 40, z0: -170, speed: 11, len: 10.5, halfW: 1.25 },
  { what: { kind: 'micro', variant: 2 }, dir: 1, t0: 18, t1: 40, z0: -192, speed: 11, len: 5.2, halfW: 0.95 },
  { what: { kind: 'bike', variant: 1 }, dir: 1, t0: 22, t1: 40, z0: -200, speed: 13, len: 1.9, halfW: 0.35 },
  { what: { kind: 'micro', variant: 0 }, dir: -1, t0: 24, t1: 40, z0: 106, speed: 11, len: 5.2, halfW: 0.95 },
];

/** Where a run is at loop time t (x, z and heading), or null while it is off the road. */
export function runAt(r: Run, t: number): { x: number; z: number; yaw: number } | null {
  let tl = ((t % LOOP) + LOOP) % LOOP;
  if (tl < r.t0) tl += LOOP; // a window that wraps past the end of the loop
  if (tl < r.t0 || tl > r.t1) return null;
  const z = r.z0 + r.dir * r.speed * (tl - r.t0);
  const x = laneX(r.dir, z);
  // heading from the lane's slope: sideways drift per metre travelled (+X local is forward)
  const dx = (laneX(r.dir, z + r.dir * 0.5) - x) / 0.5;
  const yaw = Math.atan2(-r.dir, dx);
  return { x, z, yaw };
}

function laneX(dir: 1 | -1, z: number): number {
  if (dir > 0) return SOUTH_X;
  // pull out 30–15 m behind the waiting bus and back in 15–30 m past its nose
  const out = smoothstep(BUS_Z + 30, BUS_Z + 15, z) * smoothstep(BUS_Z - 30, BUS_Z - 15, z);
  return NORTH_X + out * SWERVE;
}

export function buildTraffic(): { group: THREE.Group; update: Updater } {
  const group = new THREE.Group();
  const actors = RUNS.map((r) => {
    let obj: THREE.Object3D;
    let wheels: THREE.Object3D[] = [];
    let radius = 0.5;
    if ('bus' in r.what) {
      const m = buildBus(r.what.bus);
      m.exterior.visible = true;
      m.interior.visible = false;
      m.root.traverse((o) => (o.userData.sharedMap = true)); // livery textures are shared caches
      obj = m.root;
      wheels = m.wheels;
    } else {
      obj = buildVehicle(r.what.kind, r.what.variant);
      // geometry and materials come from the game's traffic caches: never dispose them here
      obj.traverse((o) => (o.userData.sharedGeo = o.userData.sharedMat = true));
      radius = 0.35;
    }
    obj.traverse((o) => (o.castShadow = true));
    obj.visible = false;
    group.add(obj);
    return { r, obj, wheels, radius };
  });
  const update: Updater = (t) => {
    for (const a of actors) {
      const p = runAt(a.r, t);
      a.obj.visible = p !== null;
      if (!p) continue;
      a.obj.position.set(p.x, LAND_Y + 0.1, p.z);
      a.obj.rotation.y = p.yaw;
      const spin = -(a.r.speed * t) / a.radius;
      for (const w of a.wheels) w.rotation.z = spin;
    }
  };
  return { group, update };
}
