import * as THREE from 'three';
import { Sky, PRESETS, type TimePreset } from '../sky';
import { Mountains, type PeakSet } from '../mountains';
import { Rng } from '../../utils/rng';
import type { Quality } from '../../game/config';
import type { BusId } from '../../bus/busTypes';
import { buildTerrain, buildForest, buildHouses } from './terrain';
import { Water } from './water';
import { buildTaalBarahi, buildPeacePagoda, buildShikhara } from './landmarks';
import { buildStreet, disposeTree, type Street } from './street';
import { buildBoats, buildParagliders, buildBirds, buildMist, type Updater } from './life';
import { CameraPath, LOOP } from './cameraPath';
import { buildTraffic } from './traffic';

/**
 * Pokhara Lakeside: the scene behind the title menu, and the source of the recorded video.
 * Its own THREE.Scene, sky and lights, independent of the road world. It is built in
 * layers ("stages") so the making-of can show the scene growing one step at a time.
 */
export const STAGES = [
  { n: 1, name: 'Blockout', ne: 'खाका', what: 'Terrain heightfield and the lake basin, with flat water' },
  { n: 2, name: 'Water', ne: 'पानी', what: 'Mirror water: a second, upside-down render with ripples' },
  { n: 3, name: 'Himalaya', ne: 'हिमाल', what: 'Machhapuchhre and the Annapurna range' },
  { n: 4, name: 'Forests & villages', ne: 'वन र गाउँ', what: 'Thousands of instanced trees and houses' },
  { n: 5, name: 'Landmarks', ne: 'चिनारी', what: 'Tal Barahi temple, the World Peace Pagoda, the red shikhara' },
  { n: 6, name: 'Lakeside street', ne: 'लेकसाइड', what: 'Shops, signboards, wires, motorbikes and the bus' },
  { n: 7, name: 'Life', ne: 'चहलपहल', what: 'Doonga boats, passing buses, paragliders, birds, prayer flags' },
  { n: 8, name: 'Light & atmosphere', ne: 'उज्यालो', what: 'Golden morning light, haze and mist on the water' },
] as const;
export const FINAL_STAGE = 8;

/** Early-morning light: low sun from the east, pink-gold on the snow, warm haze. */
const GOLDEN: TimePreset = {
  top: '#5296dc',
  horizon: '#f8e7d0',
  bottom: '#c9b9a6',
  fog: '#e3d5c6',
  sun: '#ffd4a0',
  sunIntensity: 2.6,
  sunElev: 17,
  sunAzim: 15,
  hemiSky: '#cfe0f5',
  hemiGround: '#55603e',
  hemiIntensity: 1.0,
  haze: '#cfcad3',
  headlights: false,
};

/** The Annapurna range as seen from Lakeside (0° = east, -90° = north). */
const PEAKS: PeakSet = {
  count: 16,
  heightMul: 0.62,
  radius: 7000,
  snow: 0.5,
  // summits ~11–13° above the horizon, like the real view (Machhapuchhre looks tallest: it is closest)
  heroes: [
    { name: 'Machhapuchhre', ang: -88, dist: 5600, height: 2100, radius: 820, fishtail: true },
    { name: 'Annapurna South', ang: -122, dist: 6500, height: 2050, radius: 2300 },
    { name: 'Hiunchuli', ang: -112, dist: 6000, height: 1650, radius: 1300 },
    { name: 'Annapurna I', ang: -118, dist: 8200, height: 2250, radius: 2500 },
    { name: 'Gangapurna', ang: -78, dist: 7600, height: 1950, radius: 1800 },
    { name: 'Annapurna III', ang: -70, dist: 7000, height: 2050, radius: 2000 },
    { name: 'Annapurna IV', ang: -60, dist: 7200, height: 1950, radius: 1900 },
    { name: 'Annapurna II', ang: -52, dist: 7800, height: 2150, radius: 2300 },
    { name: 'Lamjung Himal', ang: -40, dist: 7400, height: 1850, radius: 1900 },
  ],
};

export interface LakesideOptions {
  quality: Quality;
  mobile: boolean;
  bus: BusId;
  width: number;
  height: number;
  shadows: boolean;
  stage?: number;
}

export type Shot = 'path' | 'aerial';

export class LakesideScene {
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  time = 0;
  shot: Shot = 'path';
  readonly quality: Quality;
  readonly stage: number;
  private sky: Sky;
  private mountains: Mountains | null = null;
  private water: Water;
  private street: Street | null = null;
  private updaters: Updater[] = [];
  private path = new CameraPath();
  private focus = new THREE.Vector3();
  private _d = new THREE.Vector3();

  constructor(opts: LakesideOptions) {
    this.quality = opts.quality;
    this.stage = opts.stage ?? FINAL_STAGE;
    const S = this.stage;
    const density = opts.quality === 'low' ? 0.45 : opts.quality === 'medium' ? 0.75 : 1;
    const rng = new Rng(4242);
    this.camera = new THREE.PerspectiveCamera(50, opts.width / opts.height, 0.3, 14000);

    // 8 · light and atmosphere (decided first: everything else is lit by it)
    const golden = S >= 8;
    const preset = golden ? GOLDEN : PRESETS.day;
    this.scene.fog = golden ? new THREE.Fog(GOLDEN.fog, 300, 3200) : new THREE.Fog('#ffffff', 1e5, 1e6);
    this.sky = new Sky(this.scene);
    this.sky.apply(preset, this.scene);
    const sun = this.sky.sun;
    sun.castShadow = opts.shadows;
    if (opts.shadows) {
      const c = sun.shadow.camera;
      c.left = c.bottom = -140;
      c.right = c.top = 140;
      c.far = 700;
      sun.shadow.mapSize.set(2048, 2048);
      sun.shadow.bias = -0.0008;
    }

    // 1 · terrain   2 · water
    this.scene.add(buildTerrain(rng));
    const mirror = S >= 2 && (opts.quality === 'high' || (opts.quality === 'medium' && !opts.mobile));
    this.water = new Water(mirror, { w: opts.width, h: opts.height }, preset.horizon);
    this.scene.add(this.water.mesh);

    // 3 · Himalaya
    if (S >= 3) {
      this.mountains = new Mountains(7, { peaks: PEAKS, farB: '#3f6e33', spread: [-150, -25], foothills: false, detail: 0.85, fill: 0.3, rugged: 1 }); // the valley's own hills stand in for the foothills
      this.mountains.setHaze(preset.haze);
      this.scene.add(this.mountains.group);
    }
    // 4 · forests and houses
    if (S >= 4) {
      this.scene.add(...buildForest(new Rng(11), density));
      const houses = buildHouses(new Rng(12), density);
      houses.userData.noReflect = true;
      this.scene.add(houses);
    }
    // 5 · landmarks
    if (S >= 5) this.scene.add(buildTaalBarahi(new Rng(13)), buildPeacePagoda(), buildShikhara());
    // 6 · the Lakeside street and the bus
    if (S >= 6) {
      this.street = buildStreet(new Rng(14), density, opts.bus);
      this.street.bus.root.userData.busId = opts.bus;
      this.scene.add(this.street.group);
    }
    // 7 · life
    if (S >= 7) {
      const lam = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
      const parts = [buildBoats(new Rng(15), density, lam, this.path.sample(400)), buildParagliders(new Rng(16), lam), buildBirds(new Rng(17)), buildTraffic()];
      parts[1].group.userData.noReflect = parts[2].group.userData.noReflect = parts[3].group.userData.noReflect = true; // paragliders, birds, traffic
      for (const p of parts) {
        this.scene.add(p.group);
        this.updaters.push(p.update);
      }
    }
    // 8 · mist (skipped on low quality and phones)
    if (golden && opts.quality !== 'low' && !opts.mobile) {
      const m = buildMist(new Rng(18));
      m.group.userData.noReflect = true;
      this.scene.add(m.group);
      this.updaters.push(m.update);
    }
    this.scene.traverse((o) => {
      if (o.userData.noReflect) this.water.hideInMirror.push(o);
    });
    this.update(0);
  }

  get busId(): BusId | null {
    return this.street ? (this.street.bus.root.userData.busId as BusId) : null;
  }

  setBus(id: BusId) {
    if (!this.street) return;
    this.street.setBus(id);
    this.street.bus.root.userData.busId = id;
  }

  /** Advance the animation by dt seconds. */
  update(dt: number) {
    this.time += dt;
    const t = this.time;
    if (this.shot === 'aerial') {
      this.camera.position.set(720, 560, 640);
      this.focus.set(-220, 0, -260);
      this.camera.lookAt(this.focus);
    } else {
      this.path.apply(this.camera, t);
      // the shadow box follows the ground ~70 m ahead of the camera
      this.camera.getWorldDirection(this._d);
      this.focus.copy(this.camera.position).addScaledVector(this._d, 70);
      this.focus.y = 0;
    }
    for (const u of this.updaters) u(t);
    this.water.update(t);
    this.sky.update(this.camera, this.focus);
    this.sky.sun.position.copy(this.focus).addScaledVector(this.sky.sunDir, 350);
    this.mountains?.update(this.camera);
  }

  /** Jump to time t (seconds, wraps every LOOP). */
  setTime(t: number) {
    this.time = t - 0.0001;
    this.update(0.0001);
  }

  render(renderer: THREE.WebGLRenderer) {
    // the mirror re-renders the scene: draw the shadow map only once per frame
    const auto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    renderer.render(this.scene, this.camera);
    renderer.shadowMap.autoUpdate = auto;
  }

  resize(w: number, h: number) {
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.water.resize(w, h);
  }

  dispose() {
    this.scene.remove(this.water.mesh);
    this.water.dispose();
    this.sky.sun.shadow.map?.dispose();
    disposeTree(this.scene);
    this.scene.clear();
    this.updaters = [];
  }

  static readonly LOOP = LOOP;
}
