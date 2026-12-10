import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';

/** Direction toward the sun: late morning, from the south-east (behind a camera looking at the peaks). */
export const SUN = new THREE.Vector3(0.52, 0.6, 0.6).normalize();

/**
 * Height fog with aerial perspective, patched into every built-in material.
 * Haze is densest over the valley floor and thins with altitude, so the
 * city melts into the distance while the snow peaks stay crisp.
 */
export function installHeightFog() {
  const C = THREE.ShaderChunk as unknown as Record<string, string>;
  const v = (n: number) => n.toExponential(6);
  const defs = `
    #define HF_A ${v(1 / 20000)}
    #define HF_B ${v(1 / 420)}
    #define HF_C ${v(1 / 380000)}
    #define HF_SUN vec3(${v(SUN.x)}, ${v(SUN.y)}, ${v(SUN.z)})
  `;
  C.fog_pars_vertex = `#ifdef USE_FOG
    varying vec3 vFogWorld;
  #endif`;
  C.fog_vertex = `#ifdef USE_FOG
    vec4 fogWp = vec4( transformed, 1.0 );
    #ifdef USE_BATCHING
      fogWp = batchingMatrix * fogWp;
    #endif
    #ifdef USE_INSTANCING
      fogWp = instanceMatrix * fogWp;
    #endif
    vFogWorld = ( modelMatrix * fogWp ).xyz;
  #endif`;
  C.fog_pars_fragment = `#ifdef USE_FOG
    ${defs}
    uniform vec3 fogColor;
    uniform float fogDensity;
    varying vec3 vFogWorld;
    vec4 hazeOf( vec3 wp ) {
      vec3 fv = wp - cameraPosition;
      float fd = length( fv );
      float bvy = HF_B * fv.y;
      float k = abs( bvy ) > 1e-4 ? ( 1.0 - exp( -bvy ) ) / bvy : 1.0;
      float integ = ( HF_A * exp( -HF_B * max( cameraPosition.y, -30.0 ) ) * k + HF_C ) * fd * fogDensity;
      float f = 1.0 - exp( -integ );
      vec3 dir = fv / max( fd, 1e-3 );
      float s = max( dot( dir, HF_SUN ), 0.0 );
      vec3 col = fogColor * ( 1.0 + 0.55 * pow( s, 6.0 ) ) + vec3( 0.06, 0.045, 0.02 ) * pow( s, 24.0 );
      // slightly bluer looking up, warmer and greyer low down
      col *= mix( vec3( 1.03, 1.0, 0.95 ), vec3( 0.93, 0.98, 1.07 ), clamp( dir.y * 4.0 + 0.3, 0.0, 1.0 ) );
      return vec4( col, f );
    }
  #endif`;
  C.fog_fragment = `#ifdef USE_FOG
    vec4 hz = hazeOf( vFogWorld );
    gl_FragColor.rgb = mix( gl_FragColor.rgb, hz.rgb, hz.a );
  #endif`;
}

export function makeSky() {
  const sky = new Sky();
  sky.scale.setScalar(150000);
  const u = sky.material.uniforms;
  u.turbidity.value = 1.8;
  u.rayleigh.value = 2.1;
  u.mieCoefficient.value = 0.0025;
  u.mieDirectionalG.value = 0.8;
  u.sunPosition.value.copy(SUN).multiplyScalar(1000);
  if (u.cloudCoverage) {
    u.cloudCoverage.value = 0.0;
    u.cloudDensity.value = 0.45;
    u.cloudScale.value = 0.00022;
    u.cloudElevation.value = 0.55;
    u.cloudSpeed.value = 0.00004;
  }
  if (u.showSunDisc) u.showSunDisc.value = 1;
  const m = sky.material as THREE.ShaderMaterial;
  m.depthWrite = false;
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  return sky;
}

export function makeLights(scene: THREE.Scene) {
  const sun = new THREE.DirectionalLight(new THREE.Color('#fff1dc'), 3.3);
  sun.position.copy(SUN).multiplyScalar(4000);
  sun.castShadow = true;
  sun.shadow.mapSize.set(4096, 4096);
  const c = sun.shadow.camera;
  c.left = -1100; c.right = 1100; c.top = 1100; c.bottom = -1100;
  c.near = 100; c.far = 9000;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 1.2;
  sun.shadow.intensity = 0.72; // sky light fills shadows: never pitch black
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(new THREE.Color('#bcd4f2'), new THREE.Color('#4a5a32'), 1.35);
  scene.add(hemi);
  return {
    sun,
    /** keep the shadow map centred on what the camera looks at */
    follow(focus: THREE.Vector3) {
      const snap = 2200 / 4096;
      const f = focus.clone();
      f.x = Math.round(f.x / snap) * snap;
      f.z = Math.round(f.z / snap) * snap;
      sun.target.position.copy(f);
      sun.position.copy(f).addScaledVector(SUN, 4000);
      sun.target.updateMatrixWorld();
    },
  };
}
