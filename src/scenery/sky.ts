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

const vert = /* glsl */ `
varying vec3 vDir;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vDir = normalize(wp.xyz - cameraPosition);
  gl_Position = projectionMatrix * viewMatrix * wp;
  gl_Position.z = gl_Position.w; // push to far plane
}`;

const frag = /* glsl */ `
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

  constructor(scene: THREE.Scene) {
    this.uniforms = {
      top: { value: new THREE.Color() },
      horizon: { value: new THREE.Color() },
      bottom: { value: new THREE.Color() },
      sunDir: { value: new THREE.Vector3(0, 1, 0) },
      sunColor: { value: new THREE.Color() },
    };
    const mat = new THREE.ShaderMaterial({
      vertexShader: vert,
      fragmentShader: frag,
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
    this.sun.intensity = p.sunIntensity;
    this.hemi.color.set(p.hemiSky);
    this.hemi.groundColor.set(p.hemiGround);
    this.hemi.intensity = p.hemiIntensity;
    if (scene.fog) (scene.fog as THREE.Fog).color.set(p.fog);
    scene.background = new THREE.Color(p.horizon);
  }

  /** Keep sky centred on camera and the shadow frustum around the focus point. */
  update(camera: THREE.Camera, focus: THREE.Vector3) {
    this.mesh.position.copy(camera.position);
    this.sun.position.copy(focus).addScaledVector(this.sunDir, 150);
    this.sun.target.position.copy(focus);
  }
}
