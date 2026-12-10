import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { installHeightFog, makeSky, makeLights } from './atmosphere';
import { buildAllTerrain } from './terrain';
import { makeWater } from './water';
import { buildForest } from './trees';
import { buildTown, buildPromenade } from './town';
import { buildTalBarahi, buildPeacePagoda } from './landmarks';
import { buildLife } from './life';
import { cameraAt, DURATION } from './cameraPath';
import { PAGODA, ISLAND } from './geo';

/**
 * Pokhara Lakeside flythrough.
 *   /lakeside/            live, looping
 *   /lakeside/?t=20       frozen at 20 s
 *   /lakeside/?record     fixed 1920×1080, driven frame by frame by scripts/record-lakeside.mjs
 */
const qs = new URLSearchParams(location.search);
const RECORD = qs.has('record');
const W = RECORD ? +(qs.get('w') ?? 1920) : innerWidth;
const H = RECORD ? +(qs.get('h') ?? 1080) : innerHeight;
const hud = document.getElementById('hud')!;
if (RECORD) document.body.classList.add('record');

declare global {
  interface Window {
    lake: { ready: boolean; status: string; frame: (t: number, q?: number) => string; render: (t: number) => void; info: () => unknown };
  }
}
window.lake = { ready: false, status: 'starting', frame: () => '', render: () => {}, info: () => ({}) };
const status = (s: string) => {
  window.lake.status = s;
  hud.textContent = s;
  console.log('[lakeside]', s);
};
const tick = () => new Promise((r) => setTimeout(r, 0));

installHeightFog();

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: RECORD });
renderer.setPixelRatio(RECORD ? 1 : Math.min(devicePixelRatio, 1.5));
renderer.setSize(W, H);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.62;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const HAZE = new THREE.Color('#9fb4c9');
scene.fog = new THREE.FogExp2(HAZE, 1.0);
scene.background = new THREE.Color('#87a6c8');
const camera = new THREE.PerspectiveCamera(46, W / H, 2, 140000);

const sky = makeSky();
scene.add(sky);
const lights = makeLights(scene);

// post: bloom on the sun glitter, ACES, then a gentle filmic grade
const rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
composer.setPixelRatio(renderer.getPixelRatio());
composer.setSize(W, H);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new OutputPass());
const grade = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, frame: { value: 0 }, aspect: { value: W / H } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float frame; uniform float aspect; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)) + frame*0.618) * 43758.5453); }
    void main(){
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      // gentle S-curve and a touch more saturation
      c = mix(c, c*c*(3.0-2.0*c), 0.18);
      float l = dot(c, vec3(0.2126,0.7152,0.0722));
      c = mix(vec3(l), c, 1.0);
      // vignette
      vec2 q = (vUv-0.5)*vec2(aspect,1.0);
      c *= 1.0 - 0.22*smoothstep(0.35, 1.05, length(q));
      // fine grain
      c += (h(vUv*1000.0)-0.5)*0.018;
      gl_FragColor = vec4(c, 1.0);
    }`,
});
composer.addPass(grade);

let water: ReturnType<typeof makeWater>;
let life: ReturnType<typeof buildLife>;
const stats: Record<string, number> = {};

async function build() {
  status('terrain…');
  await tick();
  const t0 = performance.now();
  const terr = buildAllTerrain();
  scene.add(terr.near, terr.mid, terr.hima);
  stats.terrainMs = Math.round(performance.now() - t0);
  status('water…');
  await tick();
  water = makeWater(W, H);
  scene.add(water);
  status('forests…');
  await tick();
  const forest = buildForest([
    { x: -150, z: 150, r: 1300 },
    { x: PAGODA.x, z: PAGODA.z, r: 1000 },
  ]);
  scene.add(forest.group);
  stats.trees = forest.count;
  status('town…');
  await tick();
  const town = buildTown({ x: 900, z: -600 }, 2900);
  scene.add(town.group, buildPromenade());
  stats.buildings = town.stats.buildings;
  stats.tanks = town.stats.tanks;
  status('landmarks…');
  await tick();
  scene.add(buildTalBarahi(), buildPeacePagoda());
  life = buildLife();
  scene.add(life.group);
  stats.buildMs = Math.round(performance.now() - t0);
  status('compiling shaders…');
  await tick();
  render(RECORD ? 0 : +(qs.get('t') ?? 0));
  window.lake.ready = true;
  status('ready');
}

const fwd = new THREE.Vector3();
function render(t: number) {
  const look = cameraAt(t, camera);
  // shadow box follows where the camera is looking on the ground
  camera.getWorldDirection(fwd);
  let dist = 700;
  if (fwd.y < -0.05) dist = Math.min(900, camera.position.y / -fwd.y);
  const focus = camera.position.clone().addScaledVector(fwd, dist * 0.75);
  focus.y = 0;
  lights.follow(focus);
  void look;
  life.update(t);
  ((water.material as THREE.ShaderMaterial).uniforms.time as { value: number }).value = t;
  const su = (sky.material as THREE.ShaderMaterial).uniforms;
  if (su.time) su.time.value = t;
  grade.uniforms.frame.value = Math.round(t * 30);
  composer.render();
}

window.lake.render = render;
(window as unknown as Record<string, unknown>).dbg = { scene, camera, renderer, composer, sky, get water() { return water; } };
window.lake.frame = (t: number, q = 0.93) => {
  render(t);
  return renderer.domElement.toDataURL('image/jpeg', q);
};
window.lake.info = () => {
  const gl = renderer.getContext();
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');
  return { ...stats, gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'n/a', tris: renderer.info.render.triangles, calls: renderer.info.render.calls, island: ISLAND, pagoda: PAGODA };
};

build().then(() => {
  if (RECORD) return;
  const frozen = qs.has('t');
  let t = +(qs.get('t') ?? 0);
  let last = performance.now();
  let fps = 0;
  const loop = () => {
    const now = performance.now();
    const dt = (now - last) / 1000;
    last = now;
    fps = fps * 0.9 + (1 / Math.max(dt, 1e-3)) * 0.1;
    if (!frozen) t = (t + dt) % DURATION;
    render(t);
    hud.textContent = `t ${t.toFixed(1)} s · ${fps.toFixed(0)} fps · ${renderer.info.render.triangles.toLocaleString()} tris · ${renderer.info.render.calls} calls`;
    requestAnimationFrame(loop);
  };
  loop();
});

addEventListener('resize', () => {
  if (RECORD) return;
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  grade.uniforms.aspect.value = innerWidth / innerHeight;
});
