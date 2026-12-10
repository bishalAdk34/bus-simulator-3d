import type * as THREE from 'three';

/**
 * Breaks up flat vertex-coloured ground with procedural detail computed in the
 * fragment shader from world position: large patches of lusher / drier grass,
 * soil showing through, and fine grass streaks near the camera (faded with
 * distance so they don't shimmer). No textures, so it costs no memory.
 */
const NOISE = /* glsl */ `
varying vec3 vGWorld;
float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1.0, 0.0)), u.x), mix(gHash(i + vec2(0.0, 1.0)), gHash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float gFbm(vec2 p) { return gNoise(p) * 0.55 + gNoise(p * 2.07 + 13.1) * 0.3 + gNoise(p * 4.3 + 7.7) * 0.15; }
`;

export function addGroundDetail(mat: THREE.Material, strength = 1, far = false) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + NOISE).replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      {
        vec2 w = vGWorld.xz;
        float dist = length(vGWorld - cameraPosition);
        float macro = gFbm(w * ${far ? '0.006' : '0.012'});
        float mid = gFbm(w * ${far ? '0.04' : '0.11'});
        // lush vs dry patches, and darker hollows
        vec3 c = diffuseColor.rgb;
        float lum = dot(c, vec3(0.3, 0.59, 0.11));
        float greenish = clamp((c.g - max(c.r, c.b)) * 6.0, 0.0, 1.0);
        c = mix(c, c * vec3(1.12, 1.04, 0.78), smoothstep(0.45, 0.8, macro) * 0.55 * greenish);
        c = mix(c, c * vec3(0.78, 0.9, 0.82), smoothstep(0.55, 0.2, macro) * 0.45 * greenish);
        c *= mix(0.8, 1.16, mid) * ${strength.toFixed(2)} + (1.0 - ${strength.toFixed(2)});
        // soil and stones peeking through
        float soil = smoothstep(0.66, 0.8, gNoise(w * 0.35 + 3.0)) * greenish;
        c = mix(c, vec3(lum * 0.95, lum * 0.8, lum * 0.6), soil * 0.45);
        // real hillsides are olive, not lawn green: pull saturation down a touch
        c = mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, 1.0 - 0.24 * greenish) * (1.0 - 0.08 * greenish);
        ${
          far
            ? `// distant forest: clumpy dark crowns with lit tops, broken by clearings
        float cover = smoothstep(0.38, 0.62, gFbm(w * 0.0045 + 21.0)) * greenish;
        float crowns = gNoise(w * 0.11) * 0.6 + gNoise(w * 0.27 + 4.0) * 0.4;
        vec3 forest = c * vec3(0.5, 0.68, 0.46) * (0.55 + 0.75 * smoothstep(0.3, 0.8, crowns));
        c = mix(c, forest, cover * 0.85);`
            : `// fine blades / gravel grain close up
        float fade = 1.0 - smoothstep(25.0, 110.0, dist);
        float fine = gNoise(w * vec2(5.5, 1.6)) * 0.6 + gNoise(w * 13.0) * 0.4;
        c *= 1.0 + (fine - 0.5) * 0.32 * fade;`
        }
        diffuseColor.rgb = c;
      }`,
    );
  };
  // both variants share the same onBeforeCompile source: give each its own program
  mat.customProgramCacheKey = () => `ground-${far ? 'far' : 'near'}-${strength}`;
  mat.needsUpdate = true;
}
