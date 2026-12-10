import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';

/**
 * Phewa Tal. Two versions:
 *  - mirror (medium / high): a Reflector renders the scene upside down into a texture
 *    each frame. The shader wobbles the lookup with a few sine ripples and blends in deep
 *    water colour by view angle (more mirror at grazing angles, like the photos).
 *  - flat (low / phones): no second render. Water colour fades from deep green-blue
 *    near the camera to the sky colour at the horizon, with moving ripple streaks.
 */
const mirrorShader = {
  name: 'PhewaMirror',
  uniforms: {
    color: { value: null as THREE.Color | null },
    tDiffuse: { value: null as THREE.Texture | null },
    textureMatrix: { value: null as THREE.Matrix4 | null },
    time: { value: 0 },
    deep: { value: new THREE.Color('#2b4a52') },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec3 vWorld;
    #include <common>
    #include <logdepthbuf_pars_vertex>
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      #include <logdepthbuf_vertex>
    }`,
  fragmentShader: /* glsl */ `
    uniform vec3 color;
    uniform vec3 deep;
    uniform sampler2D tDiffuse;
    uniform float time;
    varying vec4 vUv;
    varying vec3 vWorld;
    #include <logdepthbuf_pars_fragment>
    void main() {
      #include <logdepthbuf_fragment>
      vec2 w = vWorld.xz;
      float n = sin(w.x * 0.11 + time * 0.8) * 0.5
              + sin(w.y * 0.17 - time * 0.6 + w.x * 0.04) * 0.5
              + sin((w.x - w.y) * 0.43 + time * 1.9) * 0.22
              + sin((w.x * 0.7 + w.y) * 1.3 + time * 2.6) * 0.08;
      float dist = length(vWorld - cameraPosition);
      float amp = 0.0025 + 0.008 / (1.0 + dist * 0.01);
      vec4 uv = vUv;
      uv.x += n * amp * uv.w;
      uv.y += n * amp * 0.6 * uv.w;
      vec3 refl = texture2DProj(tDiffuse, uv).rgb;
      vec3 V = normalize(cameraPosition - vWorld);
      float fres = 0.55 + 0.45 * pow(1.0 - clamp(V.y, 0.0, 1.0), 3.0);
      vec3 col = mix(deep, refl * color, fres);
      col += vec3(0.02, 0.03, 0.035) * n; // faint ripple shading
      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

const flatShader = {
  uniforms: {
    time: { value: 0 },
    deep: { value: new THREE.Color('#2f5058') },
    sky: { value: new THREE.Color('#c9d8e2') },
  },
  vertexShader: /* glsl */ `
    varying vec3 vWorld;
    void main() {
      vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
      gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform vec3 deep; uniform vec3 sky; uniform float time;
    varying vec3 vWorld;
    void main() {
      vec3 V = normalize(cameraPosition - vWorld);
      float fres = pow(1.0 - clamp(V.y, 0.0, 1.0), 4.0);
      vec2 w = vWorld.xz;
      float n = sin(w.x * 0.11 + time * 0.8) * 0.5 + sin(w.y * 0.17 - time * 0.6 + w.x * 0.04) * 0.5;
      vec3 col = mix(deep, sky, 0.25 + 0.7 * fres) + vec3(0.03) * n;
      gl_FragColor = vec4(col, 1.0);
      #include <colorspace_fragment>
    }`,
};

export class Water {
  mesh: THREE.Mesh;
  private uniforms: Record<string, THREE.IUniform>;
  private reflector: Reflector | null = null;
  /** Small details nobody would notice upside down: skipped in the mirror pass. */
  hideInMirror: THREE.Object3D[] = [];

  constructor(mirror: boolean, sizePx: { w: number; h: number }, skyColor: THREE.ColorRepresentation) {
    // the Reflector takes its mirror plane from the OBJECT's +Z axis: rotate the mesh, not the geometry
    const geo = new THREE.PlaneGeometry(7000, 7000);
    if (mirror) {
      // 0.42× resolution is plenty under the ripples, and halves the cost of the second render
      const r = new Reflector(geo, {
        color: new THREE.Color('#b9c4c8'),
        textureWidth: Math.round(sizePx.w * 0.42),
        textureHeight: Math.round(sizePx.h * 0.42),
        clipBias: 0.003,
        shader: mirrorShader,
      });
      this.reflector = r;
      // objects flagged userData.noReflect are hidden while the mirror image is drawn
      const draw = r.onBeforeRender.bind(r);
      r.onBeforeRender = (...a: Parameters<THREE.Object3D['onBeforeRender']>) => {
        for (const o of this.hideInMirror) o.visible = false;
        draw(...a);
        for (const o of this.hideInMirror) o.visible = true;
      };
      this.mesh = r;
      this.uniforms = (r.material as THREE.ShaderMaterial).uniforms;
    } else {
      const mat = new THREE.ShaderMaterial({ ...flatShader, uniforms: THREE.UniformsUtils.clone(flatShader.uniforms) });
      (mat.uniforms.sky.value as THREE.Color).set(skyColor);
      this.mesh = new THREE.Mesh(geo, mat);
      this.uniforms = mat.uniforms;
    }
    this.mesh.rotation.x = -Math.PI / 2;
  }

  update(time: number) {
    this.uniforms.time.value = time;
  }

  resize(w: number, h: number) {
    this.reflector?.getRenderTarget().setSize(Math.round(w * 0.42), Math.round(h * 0.42));
  }

  dispose() {
    if (this.reflector) this.reflector.dispose();
    else {
      this.mesh.geometry.dispose();
      (this.mesh.material as THREE.Material).dispose();
    }
  }
}
