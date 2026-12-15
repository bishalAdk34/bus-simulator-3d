import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { FXAAPass } from 'three/examples/jsm/postprocessing/FXAAPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { SKY_FRAG, SKY_VERT, type Sky } from './sky';
import type { Quality } from '../game/config';

/**
 * The game's look: low-poly geometry, lit and shaded like a modern game.
 *
 *  1. Materials: every Lambert / Phong material is swapped for a physically based
 *     MeshStandardMaterial (roughness per surface: glossy bus paint, wet river, dull plaster).
 *     Their shader tweaks (wind, ground detail, haze) carry over. Scenery keeps creating
 *     simple materials; they are converted as new chunks and traffic appear.
 *  2. Light: an environment map rendered from the game's own sky (re-made when the sky
 *     changes) lights everything from every direction, so shade picks up blue skylight and
 *     surfaces get soft reflections. The old flat hemisphere fill is turned down.
 *  3. Post: ambient occlusion from the depth buffer at half resolution (contact shadow in
 *     corners, under eaves, under the bus), then filmic tone mapping and a light grade
 *     (contrast, warm highlights / cool shadows, vignette). No extra scene render: the AO
 *     reads the depth of the one main render.
 *
 * Cost per quality: low = materials + environment only (no post, the renderer's own MSAA);
 * medium = + AO (8 samples) and FXAA; high = + AO (12 samples) and SMAA.
 */
type Swappable = THREE.MeshLambertMaterial | THREE.MeshPhongMaterial;

export class Look {
  private toStd = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  private sweepT = 0;
  // environment from the sky
  private pmrem: THREE.PMREMGenerator;
  private envScene = new THREE.Scene();
  private envUniforms: Record<string, THREE.IUniform>;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private envKey = '';
  private envT = 99;
  // post
  private composer: EffectComposer | null = null;
  private finish: FinishPass | null = null;
  private quality: Quality = 'medium';
  /** debug / tuning: ambient occlusion on / off */
  ao = true;
  /** lighting balance of the realistic look: environment (sky) light, flat hemisphere fill, sun */
  tune = { env: 0.85, hemi: 0.3, sun: 1.22, ao: 0.9, skyTint: 0.55 };
  /**
   * 0..1 how overcast the daytime sky is (rain / fog, not night). Under cloud the sun
   * fades but the whole sky glows, so shade gets more skylight, and the eye opens up
   * a little: the scene goes soft and grey, not dark.
   */
  private overcast = 0;
  private baseExposure = 1.3;

  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
    private camera: THREE.PerspectiveCamera,
    private sky: Sky,
  ) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
    // a copy of the sky dome for the environment capture: the same colours, a darker
    // ground below the horizon, and a dimmer sun (the directional light already is the sun)
    this.envUniforms = {
      top: { value: new THREE.Color() },
      horizon: sky.uniforms.horizon,
      bottom: { value: new THREE.Color() },
      sunDir: sky.uniforms.sunDir,
      sunColor: { value: new THREE.Color() },
    };
    const m = new THREE.ShaderMaterial({ vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, uniforms: this.envUniforms, side: THREE.BackSide, depthWrite: false, fog: false });
    this.envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), m));
    this.retune();
  }

  setQuality(q: Quality) {
    this.quality = q;
    this.buildPost();
  }

  /** Set by the weather (see `overcast`); call before the sky preset is applied. */
  setOvercast(o: number) {
    o = Math.round(THREE.MathUtils.clamp(o, 0, 1) * 20) / 20;
    if (o === this.overcast) return;
    this.overcast = o;
    this.sky.hemiScale = this.tune.hemi * (1 + 1.5 * o);
    this.renderer.toneMappingExposure = this.baseExposure * (1 + 0.22 * o);
    this.envKey = '';
  }

  /** Apply `tune` (lighting balance) now: call after changing it. */
  retune() {
    this.baseExposure = this.renderer.toneMappingExposure / (1 + 0.22 * this.overcast);
    this.sky.hemiScale = this.tune.hemi * (1 + 1.5 * this.overcast);
    this.sky.sunScale = this.tune.sun;
    this.envKey = ''; // re-capture the environment
    this.sweep();
    this.buildPost();
  }

  // ---------------------------------------------------------------- materials
  /** Swap materials on everything in the scene (new road chunks and traffic appear all the time). */
  sweep() {
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.material) return;
      if (Array.isArray(mesh.material)) {
        let changed = false;
        const out = mesh.material.map((mt) => {
          const n = this.swap(mt);
          if (n !== mt) changed = true;
          return n;
        });
        if (changed) mesh.material = out;
      } else {
        const n = this.swap(mesh.material);
        if (n !== mesh.material) mesh.material = n;
      }
    });
  }

  private swap(m: THREE.Material): THREE.Material {
    if (!(m as THREE.MeshLambertMaterial).isMeshLambertMaterial && !(m as THREE.MeshPhongMaterial).isMeshPhongMaterial) return m;
    let s = this.toStd.get(m);
    if (!s) {
      s = toStandard(m as Swappable);
      this.toStd.set(m, s);
    }
    return s;
  }

  // ---------------------------------------------------------------- per frame
  update(dt: number) {
    this.sweepT += dt;
    if (this.sweepT > 0.25) {
      this.sweepT = 0;
      this.sweep();
    }
    this.envT += dt;
    if (this.envT > 1.5) this.captureEnv();
  }

  /** Re-render the environment map when the sky has changed (time of day, rain). */
  private captureEnv() {
    const p = this.sky.preset;
    const key = `${p.top}${p.horizon}${p.hemiGround}${p.sun}${p.sunIntensity.toFixed(2)}${p.sunElev.toFixed(1)}${p.sunAzim.toFixed(1)}`;
    if (key === this.envKey && this.scene.environment) return;
    this.envT = 0;
    this.envKey = key;
    (this.envUniforms.bottom.value as THREE.Color).set(p.hemiGround).multiplyScalar(0.9);
    // skylight in the shade: the zenith blue, softened toward the horizon so shade isn't too blue
    (this.envUniforms.top.value as THREE.Color).set(p.top).lerp(new THREE.Color(p.horizon), this.tune.skyTint);
    (this.envUniforms.sunColor.value as THREE.Color).set(p.sun).multiplyScalar(0.18);
    const rt = this.pmrem.fromScene(this.envScene, 0, 0.1, 200, { size: 128 });
    this.envRT?.dispose();
    this.envRT = rt;
    this.scene.environment = rt.texture;
    this.scene.environmentIntensity = this.tune.env * (0.6 + 0.4 * Math.min(1, p.sunIntensity / 2.3)) * (1 + 1.3 * this.overcast);
  }

  // ---------------------------------------------------------------- post
  private buildPost() {
    this.composer?.dispose();
    this.composer = null;
    this.finish?.dispose();
    this.finish = null;
    this.renderer.info.autoReset = true;
    if (this.quality === 'low') return;
    const r = this.renderer;
    const size = r.getDrawingBufferSize(new THREE.Vector2());
    // HDR colour + depth from the one main render; no multisampling (it cost ~40% fps on an
    // integrated GPU): edges are smoothed by FXAA / SMAA at the end instead
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, {
      type: THREE.HalfFloatType,
      depthTexture: new THREE.DepthTexture(size.x, size.y, THREE.UnsignedIntType),
    });
    const c = new EffectComposer(r, rt);
    c.addPass(new RenderPass(this.scene, this.camera));
    this.finish = new FinishPass(this.camera, this.ao ? (this.quality === 'high' ? 12 : 8) : 0, r, this.tune);
    c.addPass(this.finish);
    c.addPass(this.quality === 'high' ? new SMAAPass() : new FXAAPass());
    this.composer = c;
    // several passes per frame: count the whole frame in the fps meter's draw-call figure
    r.info.autoReset = false;
  }

  setSize(w: number, h: number) {
    if (!this.composer) return;
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
  }

  render() {
    if (this.composer) {
      this.renderer.info.reset();
      this.composer.render();
    } else this.renderer.render(this.scene, this.camera);
  }
}

/** Lambert / Phong → Standard, keeping colour, maps, flags and shader tweaks. */
function toStandard(m: Swappable): THREE.MeshStandardMaterial {
  const phong = (m as THREE.MeshPhongMaterial).isMeshPhongMaterial ? (m as THREE.MeshPhongMaterial) : null;
  // Blinn-Phong shininess → GGX roughness (bus paint ~0.22, glass ~0.13)
  const rough = (m.userData.rough as number | undefined) ?? (phong ? THREE.MathUtils.clamp(Math.sqrt(2 / (phong.shininess + 2)) + 0.06, 0.1, 0.9) : m.map && !m.vertexColors ? 0.82 : 0.9);
  const s = new THREE.MeshStandardMaterial({
    name: m.name,
    color: m.color,
    map: m.map,
    vertexColors: m.vertexColors,
    flatShading: m.flatShading,
    transparent: m.transparent,
    opacity: m.opacity,
    alphaTest: m.alphaTest,
    alphaToCoverage: m.alphaToCoverage,
    side: m.side,
    fog: m.fog,
    emissive: m.emissive,
    emissiveIntensity: m.emissiveIntensity,
    emissiveMap: m.emissiveMap,
    depthWrite: m.depthWrite,
    depthTest: m.depthTest,
    polygonOffset: m.polygonOffset,
    polygonOffsetFactor: m.polygonOffsetFactor,
    polygonOffsetUnits: m.polygonOffsetUnits,
    toneMapped: m.toneMapped,
    visible: m.visible,
    wireframe: m.wireframe,
    roughness: rough,
    metalness: (m.userData.metal as number | undefined) ?? 0,
    envMapIntensity: (m.userData.env as number | undefined) ?? 1,
  });
  s.userData = { ...m.userData };
  // wind, ground detail and haze tweaks patch chunks the standard shader has too
  if (m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) s.onBeforeCompile = m.onBeforeCompile;
  if (m.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey) {
    const k = m.customProgramCacheKey.bind(m);
    s.customProgramCacheKey = () => 'std-' + k();
  }
  return s;
}

// ------------------------------------------------------------------- finish pass
const QUAD_VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/**
 * Everything after the scene render in one full-screen pass (plus a half-res AO pass):
 *  - ambient occlusion from depth only (normals rebuilt from depth) at half resolution,
 *    blurred depth-aware here and multiplied into the linear HDR colour, fading with distance;
 *  - ACES filmic tone mapping (same curve and exposure as the classic look) and sRGB;
 *  - a light grade: soft S-curve, warm highlights / cool shadows, a touch of colour, vignette.
 */
class FinishPass extends Pass {
  private aoRT: THREE.WebGLRenderTarget;
  private aoQuad: FullScreenQuad;
  private quad: FullScreenQuad;
  private aoMat: THREE.ShaderMaterial;
  private mat: THREE.ShaderMaterial;

  constructor(
    private camera: THREE.PerspectiveCamera,
    private samples: number,
    private renderer: THREE.WebGLRenderer,
    private tune: { ao: number },
  ) {
    super();
    this.aoRT = new THREE.WebGLRenderTarget(1, 1, { type: THREE.UnsignedByteType, depthBuffer: false });
    this.aoMat = new THREE.ShaderMaterial({
      defines: { SAMPLES: Math.max(1, samples) },
      uniforms: {
        tDepth: { value: null },
        proj: { value: new THREE.Matrix4() },
        projInv: { value: new THREE.Matrix4() },
        radius: { value: 1.6 },
        res: { value: new THREE.Vector2() },
      },
      vertexShader: QUAD_VERT,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDepth; uniform mat4 proj; uniform mat4 projInv; uniform float radius; uniform vec2 res;
        varying vec2 vUv;
        vec3 viewPos(vec2 uv) {
          float d = texture2D(tDepth, uv).x;
          vec4 v = projInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
          return v.xyz / v.w;
        }
        float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
        void main() {
          float d = texture2D(tDepth, vUv).x;
          if (d >= 0.9999) { gl_FragColor = vec4(1.0); return; }
          vec3 P = viewPos(vUv);
          if (-P.z > 160.0) { gl_FragColor = vec4(1.0); return; }
          // normal from neighbouring depths (the smaller step, so edges don't smear)
          vec2 px = 1.0 / res;
          vec3 pr = viewPos(vUv + vec2(px.x, 0.0)), pl = viewPos(vUv - vec2(px.x, 0.0));
          vec3 pu = viewPos(vUv + vec2(0.0, px.y)), pd = viewPos(vUv - vec2(0.0, px.y));
          vec3 dx = abs(pr.z - P.z) < abs(P.z - pl.z) ? pr - P : P - pl;
          vec3 dy = abs(pu.z - P.z) < abs(P.z - pd.z) ? pu - P : P - pd;
          vec3 N = normalize(cross(dx, dy));
          if (dot(N, P) > 0.0) N = -N;
          float a = ign(gl_FragCoord.xy) * 6.2831853;
          vec3 up = abs(N.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
          vec3 T = normalize(cross(up, N));
          vec3 B = cross(N, T);
          vec3 Tr = T * cos(a) + B * sin(a);
          vec3 Br = cross(N, Tr);
          float r = radius * clamp(-P.z / 12.0, 0.6, 2.5);
          float occ = 0.0;
          for (int i = 0; i < SAMPLES; i++) {
            float fi = float(i) + 0.5;
            float t = fi / float(SAMPLES);
            float ang = fi * 2.3999632; // golden-angle spiral over the hemisphere
            float cz = 0.15 + 0.85 * fract(fi * 0.618034);
            float sz = sqrt(1.0 - cz * cz);
            vec3 dir = Tr * (cos(ang) * sz) + Br * (sin(ang) * sz) + N * cz;
            vec3 S = P + dir * r * mix(0.15, 1.0, t * t);
            vec4 c = proj * vec4(S, 1.0);
            vec2 suv = c.xy / c.w * 0.5 + 0.5;
            if (suv.x < 0.0 || suv.x > 1.0 || suv.y < 0.0 || suv.y > 1.0) continue;
            float sz2 = viewPos(suv).z;
            float range = smoothstep(0.0, 1.0, r / abs(P.z - sz2));
            occ += step(S.z + 0.04 * r, sz2) * range;
          }
          float ao = 1.0 - occ / float(SAMPLES);
          ao = mix(1.0, ao, 1.0 - smoothstep(70.0, 160.0, -P.z));
          gl_FragColor = vec4(vec3(ao), 1.0);
        }`,
    });
    this.aoQuad = new FullScreenQuad(this.aoMat);
    this.mat = new THREE.ShaderMaterial({
      defines: { USE_AO: samples > 0 ? 1 : 0 },
      uniforms: {
        tColor: { value: null },
        tAO: { value: null },
        tDepth: { value: null },
        aoRes: { value: new THREE.Vector2(1, 1) },
        near: { value: 0.1 },
        far: { value: 10000 },
        exposure: { value: 1 },
        aspect: { value: 1 },
        aoK: { value: 1 },
      },
      vertexShader: QUAD_VERT,
      fragmentShader: /* glsl */ `
        uniform sampler2D tColor; uniform sampler2D tAO; uniform sampler2D tDepth;
        uniform vec2 aoRes; uniform float near; uniform float far; uniform float exposure; uniform float aspect; uniform float aoK;
        varying vec2 vUv;
        float lin(float d) { float z = d * 2.0 - 1.0; return 2.0 * near * far / (far + near - z * (far - near)); }
        // ACES fitted (the same curve three.js uses for ACESFilmicToneMapping)
        vec3 rrt(vec3 v) { vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
        vec3 aces(vec3 c) {
          const mat3 inM = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
          const mat3 outM = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
          c *= exposure / 0.6;
          return clamp(outM * rrt(inM * c), 0.0, 1.0);
        }
        vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
        void main() {
          vec3 c = texture2D(tColor, vUv).rgb;
          #if USE_AO
          {
            float z0 = lin(texture2D(tDepth, vUv).x);
            float sum = 0.0, wsum = 0.0;
            for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
              vec2 uv = vUv + vec2(float(x), float(y)) / aoRes;
              float z = lin(texture2D(tDepth, uv).x);
              float w = 1.0 / (0.02 + abs(z - z0) / max(z0, 0.1) * 40.0);
              sum += texture2D(tAO, uv).r * w;
              wsum += w;
            }
            c *= mix(1.0, sum / wsum, aoK);
          }
          #endif
          c = srgb(aces(c));
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c = mix(c, c * c * (3.0 - 2.0 * c), 0.12); // a hint of S-curve (more crushes the shade)
          c += vec3(0.022, 0.008, -0.018) * smoothstep(0.45, 1.0, l) + vec3(-0.01, 0.0, 0.018) * (1.0 - smoothstep(0.0, 0.4, l));
          float l2 = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c = mix(vec3(l2), c, 1.08);
          vec2 q = (vUv - 0.5) * vec2(aspect, 1.0);
          c *= 1.0 - 0.08 * smoothstep(0.45, 1.05, length(q));
          gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
        }`,
    });
    this.quad = new FullScreenQuad(this.mat);
  }

  setSize(w: number, h: number) {
    const hw = Math.max(1, Math.floor(w / 2));
    const hh = Math.max(1, Math.floor(h / 2));
    this.aoRT.setSize(hw, hh);
    (this.aoMat.uniforms.res.value as THREE.Vector2).set(hw, hh);
    (this.mat.uniforms.aoRes.value as THREE.Vector2).set(hw, hh);
    this.mat.uniforms.aspect.value = w / Math.max(1, h);
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    const cam = this.camera;
    if (this.samples > 0) {
      const u = this.aoMat.uniforms;
      u.tDepth.value = readBuffer.depthTexture;
      (u.proj.value as THREE.Matrix4).copy(cam.projectionMatrix);
      (u.projInv.value as THREE.Matrix4).copy(cam.projectionMatrixInverse);
      renderer.setRenderTarget(this.aoRT);
      this.aoQuad.render(renderer);
    }
    const m = this.mat.uniforms;
    m.tColor.value = readBuffer.texture;
    m.tAO.value = this.aoRT.texture;
    m.tDepth.value = readBuffer.depthTexture;
    m.near.value = cam.near;
    m.far.value = cam.far;
    m.exposure.value = this.renderer.toneMappingExposure;
    m.aoK.value = this.tune.ao;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  dispose() {
    this.aoRT.dispose();
    this.aoMat.dispose();
    this.mat.dispose();
    this.aoQuad.dispose();
    this.quad.dispose();
  }
}
