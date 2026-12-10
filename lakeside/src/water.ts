import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { SUN } from './atmosphere';

/**
 * Phewa Tal: a real planar mirror (the scene drawn upside down every frame),
 * broken up by procedural ripples, blended by Fresnel with the lake's own
 * teal-green colour, plus the sun's glitter.
 */
const WaterShader = {
  name: 'PhewaWater',
  uniforms: THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    {
      color: { value: null },
      tDiffuse: { value: null },
      textureMatrix: { value: null },
      time: { value: 0 },
      sunDir: { value: SUN.clone() },
      sunColor: { value: new THREE.Color('#fff0d8') },
      deep: { value: new THREE.Color('#174a50') },
      shallow: { value: new THREE.Color('#2f7470') },
    },
  ]),
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec3 vWp;
    #include <common>
    #include <fog_pars_vertex>
    #include <logdepthbuf_pars_vertex>
    void main() {
      vec3 transformed = position;
      vUv = textureMatrix * vec4( position, 1.0 );
      vWp = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
      vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 );
      gl_Position = projectionMatrix * mvPosition;
      #include <logdepthbuf_vertex>
      #include <fog_vertex>
    }`,
  fragmentShader: /* glsl */ `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    uniform float time;
    uniform vec3 sunDir;
    uniform vec3 sunColor;
    uniform vec3 deep;
    uniform vec3 shallow;
    varying vec4 vUv;
    varying vec3 vWp;
    #include <common>
    #include <fog_pars_fragment>
    #include <logdepthbuf_pars_fragment>

    vec2 hash2( vec2 p ) {
      p = vec2( dot( p, vec2( 127.1, 311.7 ) ), dot( p, vec2( 269.5, 183.3 ) ) );
      return -1.0 + 2.0 * fract( sin( p ) * 43758.5453123 );
    }
    // gradient noise with analytic derivatives (returns value, d/dx, d/dy)
    vec3 noised( vec2 p ) {
      vec2 i = floor( p ), f = fract( p );
      vec2 u = f * f * f * ( f * ( f * 6.0 - 15.0 ) + 10.0 );
      vec2 du = 30.0 * f * f * ( f * ( f - 2.0 ) + 1.0 );
      vec2 ga = hash2( i ), gb = hash2( i + vec2( 1, 0 ) ), gc = hash2( i + vec2( 0, 1 ) ), gd = hash2( i + vec2( 1, 1 ) );
      float va = dot( ga, f ), vb = dot( gb, f - vec2( 1, 0 ) ), vc = dot( gc, f - vec2( 0, 1 ) ), vd = dot( gd, f - vec2( 1, 1 ) );
      return vec3( va + u.x * ( vb - va ) + u.y * ( vc - va ) + u.x * u.y * ( va - vb - vc + vd ),
        ga + u.x * ( gb - ga ) + u.y * ( gc - ga ) + u.x * u.y * ( ga - gb - gc + gd ) +
        du * ( u.yx * ( va - vb - vc + vd ) + vec2( vb, vc ) - va ) );
    }
    vec2 ripple( vec2 p, float dist ) {
      vec2 g = vec2( 0.0 );
      float amp = 1.0, fr = 0.055;
      // fewer, softer octaves far away (avoids shimmer)
      float oct = mix( 4.0, 2.0, clamp( dist / 2500.0, 0.0, 1.0 ) );
      for ( int k = 0; k < 6; k++ ) {
        if ( float( k ) >= oct ) break;
        vec2 dir = vec2( cos( float( k ) * 1.7 ), sin( float( k ) * 1.7 ) );
        vec3 n = noised( p * fr + dir * time * ( 0.25 + 0.12 * float( k ) ) );
        g += n.yz * amp * fr;
        amp *= 0.5; fr *= 2.07;
      }
      return g;
    }

    void main() {
      #include <logdepthbuf_fragment>
      vec3 toCam = cameraPosition - vWp;
      float dist = length( toCam );
      vec3 V = toCam / dist;
      // slow broad swell + fine ripples; calmer in sheltered bands
      float calm = 0.55 + 0.45 * smoothstep( -0.3, 0.5, noised( vWp.xz * 0.0016 + time * 0.01 ).x );
      vec2 g = ripple( vWp.xz, dist ) * calm;
      float ns = 1.2 / ( 1.0 + dist / 450.0 );
      vec3 N = normalize( vec3( -g.x * ns, 1.0, -g.y * ns ) );

      float distortion = 0.022 * calm / ( 1.0 + dist * 0.0012 );
      vec4 uv = vUv;
      uv.xy += N.xz * distortion * uv.w;
      vec3 refl = texture2DProj( tDiffuse, uv ).rgb;

      float cosT = max( dot( N, V ), 0.0 );
      float F = 0.02 + 0.98 * pow( 1.0 - cosT, 5.0 );
      F = clamp( F * 0.85, 0.0, 1.0 );
      refl *= vec3( 0.86, 0.95, 0.96 );

      // body colour: teal-green, lighter where we look steeply into it
      float steep = smoothstep( 0.2, 0.95, V.y );
      vec3 body = mix( deep, shallow, steep * 0.6 + 0.15 * noised( vWp.xz * 0.004 ).x );
      // light scattered up out of the water
      body *= 0.55 + 0.45 * max( dot( vec3( 0, 1, 0 ), sunDir ), 0.0 );

      vec3 col = mix( body, refl, F );

      // sun glitter
      vec3 H = normalize( sunDir + V );
      float spec = pow( max( dot( N, H ), 0.0 ), 1400.0 ) * 14.0 + pow( max( dot( N, H ), 0.0 ), 160.0 ) * 0.12;
      col += sunColor * spec * F * 3.0;

      gl_FragColor = vec4( col, 1.0 );
      #include <fog_fragment>
    }`,
};

export function makeWater(width: number, height: number) {
  const geo = new THREE.PlaneGeometry(5600, 3000, 1, 1);
  const w = new Reflector(geo, {
    shader: WaterShader,
    textureWidth: Math.round(width * 0.6),
    textureHeight: Math.round(height * 0.6),
    clipBias: 0.002,
    multisample: 4,
  });
  w.rotation.x = -Math.PI / 2;
  w.position.set(-1350, 0, -380);
  (w.material as THREE.ShaderMaterial).fog = true;
  w.name = 'phewa';
  return w;
}
