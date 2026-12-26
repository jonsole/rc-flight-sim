// What stands between a tree and the sun (GLSL): the scenery's shadow map
// (shadows.js) looked up beside the crown, on its sunny side, at a few
// heights. The leaf cards and the distant trees' pictures face the camera,
// so shadows can't be taken where they're drawn: the tree's own would cut
// across them. This leaves its own out, and shades it as its neighbours,
// the buildings and the ground it stands on are.
// (With the sun's direction, cloudSunDir: clouds.js.)
export const TREE_SUN_VERTEX = /* glsl */ `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
  #define TREE_SUN
  #include <packing>
  uniform sampler2D directionalShadowMap[NUM_DIR_LIGHT_SHADOWS];
  float treeSunTap(vec3 p) {
    vec4 c = directionalShadowMatrix[0] * vec4(p, 1.0);
    c.xyz /= c.w;
    if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z > 1.0) return 1.0;
    return step(c.z - 0.0002, unpackRGBAToDepth(textureLod(directionalShadowMap[0], c.xy, 0.0)));
  }
  // At p on the axis of a crown of radius r (m): 0 shaded .. 1 in the sun.
  float treeSunAt(vec3 p, float r) {
    vec2 h = normalize(cloudSunDir.xz + vec2(1e-4, 0.0));
    vec3 out1 = p + vec3(h.x, 0.0, h.y) * (1.25 * r + 0.3);
    vec3 side = vec3(-h.y, 0.0, h.x) * 0.55 * r;
    return (treeSunTap(out1 - side) + treeSunTap(out1) + treeSunTap(out1 + side)) / 3.0;
  }
#endif
`;

/** (Fragment shader) How much of the sun gets to a tree that gets `at` (0-1) of it: some comes through the leaves. */
export const treeSunLight = (at) => `sunShade *= mix(0.16, 1.0, ${at});`;
