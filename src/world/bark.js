import { SCAN, SCAN_GLSL, scanUniform } from './scans.js';

// Close trunks only. Use the world coordinates and noise supplied by
// addCloudShadows so the grain keeps its scale across different trees.
export function addBark(material) {
  const prev = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '|bark';
  material.onBeforeCompile = (shader, renderer) => {
    prev.call(material, shader, renderer);
    shader.uniforms.scans = scanUniform();
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aBark; varying float vBark;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBark = aBark;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vBark;\nvec3 barkTilt = vec3(0.0);\n${SCAN_GLSL}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        vec3 levelNormal = normal;
        #define SNOW_NORMAL levelNormal
        normal = normalize(normal - mat3(viewMatrix) * clamp(barkTilt, -0.8, 0.8));`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 p = vCloudWorld;
          float warp = cNoise(p.xz * 5.0 + p.y * vec2(1.7, -1.1));
          float detail = 1.0 - smoothstep(0.009, 0.045, length(fwidth(p)));
          vec3 k;
          if (vBark < 0.0) {
            float fine = cNoise(vec2(dot(p.xz, vec2(105.0, -73.0)) + 3.0 * warp, p.y * 17.0));
            // Silver birch has dark horizontal lenticels on pale bark.
            float scar = cNoise(vec2((p.x + p.z) * 9.0, p.y * 76.0 + warp * 2.0));
            k = vec3(mix(1.0, 1.04 + 0.13 * (fine - 0.5) - 0.78 * smoothstep(0.68, 0.86, scar), detail));
          } else {
            // A scan of real bark, laid on from the side and from the front,
            // each where the stem faces that way.
            vec3 facing = abs(inverseTransformDirection(normalize(vNormal), viewMatrix));
            float side = smoothstep(0.4, 0.6, facing.x / max(facing.x + facing.z, 1e-3));
            const float big = 1.0 / 1.1; // (m a picture)
            vec3 px = dFdx(p) * big, py = dFdy(p) * big;
            vec2 fromSide, fromFront;
            vec3 a = scanAt(p.zy * big + 0.37, ${SCAN.bark}.0, px.zy, py.zy, fromSide).rgb;
            vec3 b = scanAt(p.xy * big, ${SCAN.bark}.0, px.xy, py.xy, fromFront).rgb;
            k = mix(vec3(1.0), mix(b, a, side), 0.25 + 0.6 * vBark);
            barkTilt = vec3(fromFront.x * (1.0 - side), mix(fromFront.y, fromSide.y, side), fromSide.x * side) * 0.022 * vBark;
          }
          diffuseColor.rgb *= k * (0.84 + 0.32 * warp);
        }`);
  };
  return material;
}
