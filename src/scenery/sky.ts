import * as THREE from 'three';

export interface TimePreset {
  top: string;
  horizon: string;
  bottom: string;
  fog: string;
  sun: string;
  sunIntensity: number;
  sunElev: number; // degrees
  sunAzim: number; // degrees, relative to world
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  haze: string; // tint for distant backdrops
  headlights: boolean;
}

export const PRESETS: Record<'day' | 'evening', TimePreset> = {
  day: {
    top: '#3f7fcf',
    horizon: '#d4e6ee',
    bottom: '#b9cdc8',
    fog: '#c8dbe3',
    sun: '#fff0d8',
    sunIntensity: 2.3,
    sunElev: 48,
    sunAzim: -60,
    hemiSky: '#d6e9ff',
    hemiGround: '#5b6b3c',
    hemiIntensity: 1.05,
    haze: '#b9cfdc',
    headlights: false,
  },
  evening: {
    top: '#2c3d78',
    horizon: '#f3b47e',
    bottom: '#c49a86',
    fog: '#d6a68c',
    sun: '#ffad6a',
    sunIntensity: 1.9,
    sunElev: 9,
    sunAzim: -110,
    hemiSky: '#f2c3a8',
    hemiGround: '#3b3530',
    hemiIntensity: 0.75,
    haze: '#cf9f8f',
    headlights: true,
  },
};

/** Pre-dawn glow (east) and a moonlit night. */
export const DAWN: TimePreset = {
  top: '#3a4f8a',
  horizon: '#f0b38e',
  bottom: '#a8908a',
  fog: '#c9a99a',
  sun: '#ffb27a',
  sunIntensity: 1.5,
  sunElev: 7,
  sunAzim: 70,
  hemiSky: '#e6c1b0',
  hemiGround: '#3a3632',
  hemiIntensity: 0.7,
  haze: '#c7a8a0',
  headlights: true,
};
export const NIGHT: TimePreset = {
  top: '#070d22',
  horizon: '#1e2840',
  bottom: '#121826',
  fog: '#141b2b',
  sun: '#9fb4ff', // moonlight
  sunIntensity: 0.32,
  sunElev: 38,
  sunAzim: 30,
  hemiSky: '#43527a',
  hemiGround: '#0c0f16',
  hemiIntensity: 0.32,
  haze: '#1f2a42',
  headlights: true,
};

const _a = new THREE.Color();
const _b = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);
const SNAP_R = new THREE.Vector3();
const SNAP_U = new THREE.Vector3();
const SNAP_P = new THREE.Vector3();
const COLOR_KEYS = ['top', 'horizon', 'bottom', 'fog', 'sun', 'hemiSky', 'hemiGround', 'haze'] as const;

/** Linear blend of two presets (colours in sRGB, good enough for a sky). */
export function blendPreset(a: TimePreset, b: TimePreset, t: number): TimePreset {
  const out = { ...a };
  for (const k of COLOR_KEYS) out[k] = '#' + _a.set(a[k]).lerp(_b.set(b[k]), t).getHexString();
  out.sunIntensity = a.sunIntensity + (b.sunIntensity - a.sunIntensity) * t;
  out.sunElev = a.sunElev + (b.sunElev - a.sunElev) * t;
  out.sunAzim = a.sunAzim + (b.sunAzim - a.sunAzim) * t;
  out.hemiIntensity = a.hemiIntensity + (b.hemiIntensity - a.hemiIntensity) * t;
  out.headlights = t < 0.5 ? a.headlights : b.headlights;
  return out;
}

/**
 * Sky for a clock time (hours, 0..24), with a landscape's own day / evening
 * colours. Also returns how dark it is (0 = day, 1 = full night) for lights.
 */
export function skyAt(hour: number, day: TimePreset, evening: TimePreset): { preset: TimePreset; night: number } {
  const h = ((hour % 24) + 24) % 24;
  const keys: [number, TimePreset, number][] = [
    [0, NIGHT, 1],
    [5.0, NIGHT, 1],
    [6.1, DAWN, 0.55],
    [7.6, day, 0],
    [16.4, day, 0],
    [18.0, evening, 0.4],
    [19.3, NIGHT, 1],
    [24, NIGHT, 1],
  ];
  for (let k = 0; k < keys.length - 1; k++) {
    const [h0, p0, n0] = keys[k];
    const [h1, p1, n1] = keys[k + 1];
    if (h >= h0 && h <= h1) {
      const t = h1 > h0 ? (h - h0) / (h1 - h0) : 0;
      return { preset: blendPreset(p0, p1, t), night: n0 + (n1 - n0) * t };
    }
  }
  return { preset: day, night: 0 };
}

export const SKY_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vDir = normalize(wp.xyz - cameraPosition);
  gl_Position = projectionMatrix * viewMatrix * wp;
  gl_Position.z = gl_Position.w; // push to far plane
}`;

export const SKY_FRAG = /* glsl */ `
uniform vec3 top; uniform vec3 horizon; uniform vec3 bottom;
uniform vec3 sunDir; uniform vec3 sunColor;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = h > 0.0 ? mix(horizon, top, pow(clamp(h * 1.6, 0.0, 1.0), 0.6)) : mix(horizon, bottom, clamp(-h * 5.0, 0.0, 1.0));
  float s = max(dot(d, sunDir), 0.0);
  col += sunColor * (pow(s, 900.0) * 3.0 + pow(s, 40.0) * 0.25 + pow(s, 6.0) * 0.12);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

export class Sky {
  mesh: THREE.Mesh;
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  uniforms: Record<string, THREE.IUniform>;
  sunDir = new THREE.Vector3();
  preset: TimePreset = PRESETS.day;
  /** the realistic look lights with an environment map, so it turns the flat hemisphere fill down */
  hemiScale = 1;
  sunScale = 1;

  constructor(scene: THREE.Scene) {
    this.uniforms = {
      top: { value: new THREE.Color() },
      horizon: { value: new THREE.Color() },
      bottom: { value: new THREE.Color() },
      sunDir: { value: new THREE.Vector3(0, 1, 0) },
      sunColor: { value: new THREE.Color() },
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: this.uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(4000, 24, 12), mat);
    this.mesh.renderOrder = -10;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);

    this.hemi = new THREE.HemisphereLight('#ffffff', '#445533', 1);
    scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight('#ffffff', 2);
    this.sun.shadow.camera.left = -45;
    this.sun.shadow.camera.right = 45;
    this.sun.shadow.camera.top = 45;
    this.sun.shadow.camera.bottom = -45;
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 300;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.04;
    scene.add(this.sun);
    scene.add(this.sun.target);
  }

  apply(p: TimePreset, scene: THREE.Scene) {
    this.preset = p;
    (this.uniforms.top.value as THREE.Color).set(p.top);
    (this.uniforms.horizon.value as THREE.Color).set(p.horizon);
    (this.uniforms.bottom.value as THREE.Color).set(p.bottom);
    (this.uniforms.sunColor.value as THREE.Color).set(p.sun);
    const el = THREE.MathUtils.degToRad(p.sunElev);
    const az = THREE.MathUtils.degToRad(p.sunAzim);
    this.sunDir.set(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az)).normalize();
    (this.uniforms.sunDir.value as THREE.Vector3).copy(this.sunDir);
    this.sun.color.set(p.sun);
    this.sun.intensity = p.sunIntensity * this.sunScale;
    this.hemi.color.set(p.hemiSky);
    this.hemi.groundColor.set(p.hemiGround);
    this.hemi.intensity = p.hemiIntensity * this.hemiScale;
    if (scene.fog) (scene.fog as THREE.Fog).color.set(p.fog);
    if (scene.background instanceof THREE.Color) scene.background.set(p.horizon);
    else scene.background = new THREE.Color(p.horizon);
  }

  /** Keep sky centred on camera and the shadow frustum around the focus point. */
  update(camera: THREE.Camera, focus: THREE.Vector3) {
    this.mesh.position.copy(camera.position);
    // Snap the shadow frustum to whole shadow-map texels (in light space) so shadows
    // don't crawl and shimmer as the bus moves.
    const sc = this.sun.shadow.camera;
    const texel = (sc.right - sc.left) / this.sun.shadow.mapSize.x;
    const r = SNAP_R.crossVectors(UP, this.sunDir);
    if (r.lengthSq() < 1e-6) r.set(1, 0, 0);
    r.normalize();
    const u = SNAP_U.crossVectors(this.sunDir, r).normalize();
    const fr = Math.round(focus.dot(r) / texel) * texel;
    const fu = Math.round(focus.dot(u) / texel) * texel;
    const fd = focus.dot(this.sunDir);
    const snapped = SNAP_P.copy(r).multiplyScalar(fr).addScaledVector(u, fu).addScaledVector(this.sunDir, fd);
    this.sun.position.copy(snapped).addScaledVector(this.sunDir, 150);
    this.sun.target.position.copy(snapped);
  }
}
