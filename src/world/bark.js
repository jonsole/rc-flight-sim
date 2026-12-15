// Close trunks only. Use the world coordinates and noise supplied by
// addCloudShadows so the grain keeps its scale across different trees.
export function addBark(material) {
  const prev = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '|bark';
  material.onBeforeCompile = (shader, renderer) => {
    prev.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aBark; varying float vBark;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBark = aBark;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vBark;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 p = vCloudWorld;
          // Break up vertical fissures at different heights. A second
          // projection keeps the grain visible around the entire stem.
          float warp = cNoise(p.xz * 5.0 + p.y * vec2(1.7, -1.1));
          float fissure = cNoise(vec2(p.x * 24.0 + warp, p.y * 2.4));
          float split = cNoise(vec2(p.z * 32.0 - warp, p.y * 3.2));
          float detail = 1.0 - smoothstep(0.009, 0.045, length(fwidth(p)));
          float fine = cNoise(vec2(dot(p.xz, vec2(105.0, -73.0)) + 3.0 * warp, p.y * 17.0));
          float k;
          if (vBark < 0.0) {
            // Silver birch has dark horizontal lenticels on pale bark.
            float scar = cNoise(vec2((p.x + p.z) * 9.0, p.y * 76.0 + warp * 2.0));
            k = 1.04 + 0.13 * (fine - 0.5) - 0.78 * smoothstep(0.68, 0.86, scar);
          } else {
            float grain = 0.5 * (fissure + split);
            float groove = 1.0 - smoothstep(0.23, 0.46, grain);
            k = 1.0 + vBark * (0.18 + 0.9 * (grain - 0.5) - 0.58 * groove + 0.54 * (fine - 0.5));
          }
          diffuseColor.rgb *= mix(1.0, k, detail) * (0.84 + 0.32 * warp);
        }`);
  };
  return material;
}
