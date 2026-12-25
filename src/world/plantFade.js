// Fade the width of each plant around its centreline. The distance is to
// the patch origin, matching CPU culling. Stagger the transition by plant
// and world position, never by draw slot (slots change on every turn).
// Blend in a single double-sided pass. Keep depth writes for the dense
// foreground so distant tufts cannot paint over the near ones.
export function plantFade(shader, radius) {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>
      attribute vec4 plantSpine;
      varying float vPlantCoverage;`)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      {
        vec3 origin = instanceMatrix[3].xyz;
        float phase = fract(plantSpine.w + dot(origin.xz, vec2(0.75488, 0.56984)));
        float end = ${radius} * (0.88 + 0.12 * phase);
        float visibility = 1.0 - smoothstep(end - 0.48 * ${radius}, end, distance(cameraPosition, origin));
        // Keep the blades wide enough to avoid subpixel shimmer until
        // almost transparent. At zero coverage every triangle collapses,
        // so invisible plants leave no depth behind.
        vPlantCoverage = visibility;
        transformed = mix(plantSpine.xyz, position, smoothstep(0.0, 0.22, visibility));
      }`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying float vPlantCoverage;')
    .replace('#include <opaque_fragment>', 'diffuseColor.a *= vPlantCoverage;\n#include <opaque_fragment>');
}
