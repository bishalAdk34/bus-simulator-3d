import * as THREE from 'three';

/**
 * The flythrough: one closed spline for the camera and one for where it looks,
 * keyed together so the shot loops seamlessly every LOOP seconds.
 *
 *   0  low over the boats at Barahi ghat, Tal Barahi ahead
 *   1  gliding out between the boats
 *   2  close past the island and its pagoda
 *   3  swing west of the island, tilt up toward Sarangkot
 *   4  rise: Machhapuchhre and the Annapurnas, mirrored in the lake
 *   5  turn back east toward the Lakeside shore
 *   6  approach the street and the waiting bus
 *   7  drift along the promenade, then back down to the boats
 */
export const LOOP = 40;

const KEYS: [number[], number[]][] = [
  [[240, 2.6, 30], [90, 8, -200]],
  [[186, 3.2, -48], [85, 10, -205]],
  [[140, 4.2, -138], [80, 12, -215]],
  [[74, 6.5, -140], [-150, 90, -800]],
  [[28, 17, -84], [-120, 260, -2400]],
  [[92, 25, 8], [280, 10, -40]],
  [[192, 14, 80], [300, 5, 30]],
  [[228, 5, 104], [290, 4, -10]],
];

export class CameraPath {
  private pos = new THREE.CatmullRomCurve3(
    KEYS.map(([p]) => new THREE.Vector3(...p)),
    true,
    'centripetal',
  );
  private look = new THREE.CatmullRomCurve3(
    KEYS.map(([, l]) => new THREE.Vector3(...l)),
    true,
    'centripetal',
  );
  private _l = new THREE.Vector3();

  /** Place the camera for time t (seconds). Returns the look-at point. */
  apply(camera: THREE.PerspectiveCamera, t: number): THREE.Vector3 {
    const u = (((t % LOOP) + LOOP) % LOOP) / LOOP;
    this.pos.getPoint(u, camera.position);
    this.look.getPoint(u, this._l);
    // a little hand-held breathing so it does not feel like a rail
    camera.position.y += Math.sin(t * 0.9) * 0.12;
    camera.position.x += Math.sin(t * 0.53) * 0.25;
    camera.lookAt(this._l);
    return this._l;
  }

  /** Points along the path, for the making-of diagram. */
  sample(n: number): THREE.Vector3[] {
    return this.pos.getPoints(n);
  }
}
