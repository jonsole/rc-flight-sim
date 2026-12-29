// Lake Bohinj's stony shallows: the pebbles on its shore and bed, and how the
// bed looks through moving water.
//
// Light bends where it goes into water, so the bed looks shallower than it is,
// and as the ripples tilt the surface this way and that the stones on it
// waver. The ripples also gather the sunlight into bright lines that wander
// over the bed. (Thanks to wobble-fx, github.com/dxu/wobble-fx, for the idea.)
import { SCAN } from './scans.js';

/**
 * shingle(p, dx, dy): the pebbles' colour (0.5 on average) at p (m), whose
 * change across a pixel is dx, dy. One small scan (scans.js) would show as rows of the
 * same stones from any way off. So it's laid in patches a metre or so across,
 * each shifted, turned and scaled its own way and run into the next, with
 * finer and sandier stretches and lighter and darker ones over them.
 * Needs gHash, gNoise and `scans`.
 */
export const SHINGLE_GLSL = /* glsl */ `
vec3 shinglePatch(vec2 p, vec2 dx, vec2 dy, float k) {
  float a = 6.2832 * gHash(vec2(k, 3.7));
  mat2 turn = mat2(cos(a), sin(a), -sin(a), cos(a)) / mix(1.3, 2.3, gHash(vec2(k, 9.1)));
  vec2 from = 7.0 * vec2(gHash(vec2(k, 5.3)), gHash(vec2(k, 8.9)));
  return textureGrad(scans, vec3(turn * p + from, ${SCAN.pebbles}.0), turn * dx, turn * dy).rgb;
}
vec3 shingle(vec2 p, vec2 dx, vec2 dy) {
  float k = 9.0 * (0.75 * gNoise(p / 5.3 + 2.0) + 0.25 * gNoise(p / 1.7 + 7.0));
  vec3 c = mix(shinglePatch(p, dx, dy, floor(k)), shinglePatch(p, dx, dy, floor(k) + 1.0), smoothstep(0.3, 0.7, fract(k)));
  float fine = smoothstep(0.4, 0.75, 0.6 * gNoise(p / 4.1 + 13.0) + 0.4 * gNoise(p / 11.0 + 5.0));
  c = mix(c, vec3(0.53, 0.5, 0.46) * (0.9 + 0.2 * gNoise(p / 0.09)), 0.65 * fine);
  return c * (0.78 + 0.3 * gNoise(p / 2.9 + 21.0) + 0.16 * gNoise(p / 14.0 + 33.0));
}`;

/**
 * seenThrough(at, off, px, light): what spot (world x, z) of the bed is seen
 * through the water at `at` (on the sheet drawn just under the surface), `off`
 * m from the shore (negative), px m to a pixel; and how bright the sun is
 * there (x).
 * @param {string} ripple  the water's own ripples (water.js rippleGlsl)
 */
export const bentGlsl = (ripple) => /* glsl */ `
float bedLight = 1.0;
uniform float uWaterTime;
uniform vec2 uWaterWind, uWaterDrift;
${ripple}
// Bright lines where the ripples focus the sun, a net of them that keeps
// changing: 0-1, mostly near 0. (The edges between wandering cells.)
float net(vec2 p, float t) {
  vec2 i = floor(p), f = p - i;
  float one = 9.0, two = 9.0;
  for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++) {
    vec2 c = vec2(float(a), float(b));
    float h = 6.2832 * rpHash(i + c), k = 6.2832 * rpHash(i + c + 31.7);
    vec2 to = c + 0.5 + 0.38 * vec2(sin(h + t), cos(k + 0.83 * t)) - f;
    float d = dot(to, to);
    if (d < one) { two = one; one = d; } else two = min(two, d);
  }
  return exp(-11.0 * (sqrt(two) - sqrt(one)));
}
float gathered(vec2 p, float t) {
  p += 0.13 * vec2(rpNoise(p / 0.5 + t * 0.31), rpNoise(p / 0.5 + 19.0 - t * 0.27));
  float wide = net(p / 0.42, 1.5 * t), fine = net(mat2(0.6, 0.8, -0.8, 0.6) * p / 0.27 + 5.0, 2.1 * t);
  return (0.7 * wide + 0.3 * fine) * (0.5 + 0.8 * rpNoise(p / 0.8 - 0.2 * t));
}
vec2 seenThrough(vec3 at, float off, float px, inout float light) {
  vec3 v = at - cameraPosition;
  float far = length(v);
  float near = (1.0 - smoothstep(40.0, 65.0, far)) * smoothstep(0.0, 0.5, -off);
  if (near <= 0.0 || cameraPosition.y < LAKE_LEVEL) return at.xz;
  v /= far;
  vec2 top = at.xz - v.xz / max(-v.y, 0.05) * (LAKE_LEVEL - at.y); // where it goes in
  float deep = clamp(LAKE_LEVEL - lakeCarve(top), 0.05, 2.5);
  // (Twice as steep as they are: they're gentle, and it hardly shows.)
  vec2 sl = 2.0 * ripple(top, px);
  vec3 down = refract(v, normalize(vec3(-sl.x, 1.0, -sl.y)), 0.75);
  vec2 bed = top + down.xz / max(-down.y, 0.3) * deep;
  float ruffled = 0.4 + 0.6 * smoothstep(0.0, 3.0, length(uWaterWind));
  float sharp = near * smoothstep(0.08, 0.3, deep) * exp(-0.35 * deep) * (1.0 - smoothstep(0.05, 0.22, px));
  if (sharp > 0.0) light = 1.0 + ruffled * sharp * (4.4 * gathered(bed, uWaterTime) - 0.55);
  return mix(at.xz, bed, near);
}`;
