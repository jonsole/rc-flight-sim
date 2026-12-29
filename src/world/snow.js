// Snow (Menu → Weather → Snow): snow lying on the ground and on roofs, and
// snow falling.
//
//   cover    0 none .. 1 a full white cover (patchy in between: grass and
//            the darker ground show through first)
//   falling  0 none .. 1 heavy snowfall (light snow ~0.35)
//
// Seasonal: snow is rare in lowland England. Some days from December to
// February (most likely in January and early February) have snow lying,
// and on some of those it is snowing.
//
// Lying snow is added to a material's colour (addSnowCover) on surfaces
// that face up: the ground, runway and pad, roofs, the tops of things.
// Falling snow: src/world/snowfall.js, and the air thickens with it
// (src/world/volfog.js: fog4.under.w).
//
// Mountain sites also have a snow line (layout.snowLine: snowLineFor): above
// it the snow lies whatever the day's weather, lower on slopes facing north
// (in shade) than on those facing south, most of all in the spring melt.

import { LAKE_GLSL } from '../sim/lake.js';
import { snowRelief } from './snowRelief.js';
import { ROOF_SNOW, ROOF_SNOW_GLSL } from './roofSnowShape.js';

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const fract = (x) => x - Math.floor(x);

/**
 * Snow for the settings, day of the year and time of day.
 * @returns {{ cover: number, falling: number }}
 */
export function snowFor(settings, day, hours) {
  switch (settings.snow) {
    case 'off': return { cover: 0, falling: 0 };
    case 'lying': return { cover: 1, falling: 0 };
    case 'dusting': return { cover: 0.45, falling: 0 };
    case 'light': return { cover: 0.6, falling: 0.35 };
    case 'heavy': return { cover: 1, falling: 1 };
    default: break;
  }
  // Seasonal: how wintry the day is (0 .. 1), peaking mid January to early
  // February (the day wraps at the year end).
  const d = day < 182 ? day + 365 : day;
  const winter = smooth(340, 380, d) * (1 - smooth(400, 430, d));
  if (winter <= 0) return { cover: 0, falling: 0 };
  // The day's own luck (other numbers than the mist's: src/world/mist.js).
  const r = (k) => fract(Math.sin(day * 91.3458 + k * 47.853) * 24634.6345);
  if (r(1) > 0.22 * winter) return { cover: 0, falling: 0 };
  // A snowy day: lying all day (thinning a little through a sunny
  // afternoon), snowing in spells.
  const cover = (0.4 + 0.6 * r(2)) * (1 - 0.25 * smooth(11, 15, hours) * r(3));
  let falling = 0;
  if (r(4) < 0.55) {
    // A spell of snow, a few hours long.
    const start = 4 + r(5) * 14;
    const len = 2 + r(6) * 6;
    falling = smooth(start - 0.5, start + 0.5, hours) * (1 - smooth(start + len - 0.5, start + len + 0.5, hours)) * (0.25 + 0.75 * r(7));
  }
  return { cover: Math.min(1, cover + 0.3 * falling), falling };
}

/**
 * The snow line on a day of the year, from a site's table of
 * [day, metres above sea level, aspect metres] (interpolated, wrapping at
 * the year end): snow lies above `line` on level ground; `aspect` m lower
 * on a slope facing north, as much higher facing south. None off the table
 * (no table, or Snow: Off).
 * @returns {{ line: number, aspect: number }}
 */
export function snowLineFor(table, settings, day) {
  if (!table?.length || settings.snow === 'off') return { line: Infinity, aspect: 0 };
  const t = [...table].sort((a, b) => a[0] - b[0]);
  // The entry before and after the day (wrapping round the year).
  let i = t.findIndex((e) => e[0] > day);
  const b = i < 0 ? t[0] : t[i];
  const a = i <= 0 ? t[t.length - 1] : t[i - 1];
  const span = (b[0] - a[0] + 365) % 365 || 365;
  const k = ((day - a[0] + 365) % 365) / span;
  return { line: a[1] + (b[1] - a[1]) * k, aspect: a[2] + (b[2] - a[2]) * k };
}

/** How much snow lies on level ground `h` m above sea level (0-1) for a snow line. */
export function snowAtHeight(h, { line }) {
  return line === Infinity ? 0 : smooth(line - SNOW_BAND, line + SNOW_BAND, h);
}
const SNOW_BAND = 60;

/** Shared by every material with snow cover. */
export const snowUniforms = {
  uRoofDepth: { value: 1 }, // how thick it gets on roofs (roofSnow.js)
  uSnow: { value: 0 }, // cover, 0-1
  // The snow line (m above the site's origin: the world's y) and how much
  // lower it is facing north; 1e5: none.
  uSnowLine: { value: 1e5 },
  uSnowAspect: { value: 0 },
};

/** How far you can see (m) in falling snow of this amount (0-1), or Infinity. */
export function snowVisibility(falling) {
  if (falling <= 0) return Infinity;
  // Light snow ~2 km, heavy ~300 m.
  return 300 / Math.pow(falling, 1.6);
}

/**
 * The lying snow's pattern (GLSL), shared by everything with snow cover and
 * the tracks in it (src/world/snowTracks.js), so they agree where it lies:
 * snPatch(xz) is 0-1; snow lies where it's above snowThreshold(amount).
 */
export const SNOW_GLSL = /* glsl */ `
float snHash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float snNoise(vec2 p) {
  vec2 i = floor(p), f = p - i;
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = snHash(i), b = snHash(i + vec2(1.0, 0.0)), c = snHash(i + vec2(0.0, 1.0)), d = snHash(i + vec2(1.0, 1.0));
  return a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y;
}
// Drifts and bare patches (metres to tens of metres), and the grass poking
// through close up. Each octave turned and the whole gently warped, so no
// square grid shows in the edges.
float snPatch(vec2 sp) {
  vec2 w = sp + 6.0 * vec2(snNoise(sp / 17.0 + 11.0), snNoise(sp / 17.0 + 29.0));
  return 0.5 * snNoise(mat2(0.8, -0.6, 0.6, 0.8) * w / 23.0)
       + 0.27 * snNoise(mat2(0.28, -0.96, 0.96, 0.28) * w / 7.3 + 7.3)
       + 0.15 * snNoise(mat2(-0.5, -0.87, 0.87, -0.5) * w / 2.3 + 3.1)
       + 0.08 * snNoise(mat2(0.97, 0.26, -0.26, 0.97) * w / 0.7 + 5.7);
}
float snowThreshold(float cover) { return 1.0 - cover * 1.2; }
// The snow's colour: blue-white (brighter than a plain colour can be: snow
// reflects nearly all the light), a faint grain, shaded hollows.
vec3 snowColour(vec2 sp, float n) {
  return vec3(1.15, 1.18, 1.24) * (0.93 + 0.07 * snNoise(sp / 1.7)) * (0.96 + 0.04 * n);
}
`;

// One crystal per patch, fixed in world space. A narrow range of reflected
// directions catches the sun. Filter the spot in screen pixels and retire
// the layer before its individual patches become too small to resolve.
const GLINT_GLSL = /* glsl */ `
float snGlint(vec2 p, vec2 dx, vec2 dy, vec3 halfDir) {
  float footprint = max(length(dx), length(dy));
  if (footprint >= 0.25) return 0.0;
  vec2 cell = floor(p);
  vec2 centre = 0.25 + 0.5 * vec2(snHash(cell), snHash(cell + 37.1));
  vec2 d = fract(p) - centre;
  float det = dx.x * dy.y - dx.y * dy.x;
  vec2 pixel = vec2(d.x * dy.y - d.y * dy.x, d.y * dx.x - d.x * dx.y) / max(abs(det), 1e-10);
  float r2 = dot(pixel, pixel);
  if (r2 > 4.0) return 0.0;
  float phase = snHash(cell + 13.7) + dot(halfDir, vec3(centre - 0.5, 0.16)) * 18.0;
  float flash = 1.0 - smoothstep(0.01, 0.085, abs(fract(phase) - 0.5));
  return flash * exp(-1.7 * r2) * (1.0 - smoothstep(0.09, 0.25, footprint));
}
`;

// The shape of snow lying on a field: low drifts blown into ridges down the
// wind, worked out from noise rather than a picture, so nothing repeats
// however far you see; and close up real snow's lumps (snowRelief.js), two
// turned copies wandering into each other so theirs doesn't show either.
const DRIFT_GLSL = /* glsl */ `
uniform sampler2D snowRelief;
vec2 snSlope(vec2 q) {
  float a = snNoise(q);
  return vec2(snNoise(q + vec2(0.35, 0.0)) - a, snNoise(q + vec2(0.0, 0.35)) - a) / 0.35;
}
// How it leans at sp (m), for a patch of ground px m across on the screen.
vec2 snDrifts(vec2 sp, float px) {
  const mat2 D1 = mat2(0.88, 0.47, -0.47, 0.88), D2 = mat2(0.62, 0.78, -0.78, 0.62);
  const vec2 S1 = vec2(9.7, 3.4), S2 = vec2(2.9, 1.5);
  vec2 w = sp + 5.5 * vec2(snNoise(sp / 13.0 + 5.0), snNoise(sp / 13.0 + 23.0));
  // (Ridged here, blown smooth there: even ridges all over would be lines.)
  float blown = 0.25 + 0.75 * smoothstep(0.35, 0.75, snNoise(D2 * sp / 31.0 + 61.0));
  vec2 lean = (snSlope(D1 * w / S1) / S1) * D1 * (0.38 * blown * (1.0 - smoothstep(0.6, 2.4, px)));
  float near = 1.0 - smoothstep(0.25, 1.0, px);
  if (near > 0.0) lean += (snSlope(D2 * w / S2) / S2) * D2 * (0.10 * near);
  return lean;
}
`;
/** (Exported for the ski slopes, which have a surface of their own: pisteSnow.js.) */
export const FIELD_SNOW = /* glsl */ `// Snow fills the turf's hollows: its lumps are buried.
          normal = normalize(mix(normal, nonPerturbedNormal, 0.96 * s));
          vec2 dsx = dFdx(sp), dsy = dFdy(sp);
          float px = max(length(dsx), length(dsy));
          vec2 lean = snDrifts(sp, px);
          float close = 1.0 - smoothstep(0.03, 0.16, px);
          if (close > 0.0) {
            const mat2 R1 = mat2(0.92, 0.39, -0.39, 0.92), R2 = mat2(0.55, -0.835, 0.835, 0.55);
            vec2 l1 = (textureGrad(snowRelief, R1 * sp / 2.3, R1 * dsx / 2.3, R1 * dsy / 2.3).rg - 0.502) * R1;
            vec2 l2 = (textureGrad(snowRelief, R2 * sp / 3.1, R2 * dsx / 3.1, R2 * dsy / 3.1).rg - 0.502) * R2;
            lean += close * 0.45 * mix(l1, l2, smoothstep(0.35, 0.65, snNoise(sp / 1.9 + 41.0)));
          }
          vec3 leanV = mat3(viewMatrix) * vec3(-lean.x, 0.0, -lean.y) * s;
          normal = normalize(normal + leanV - normal * dot(leanV, normal));`;

// Light on snow. In sunshine the sun's warm light bounces about in the top of
// it and comes back brighter than off anything else, and the shade is lit by
// the blue sky alone. (Under cloud the light is even and grey, as it was.)
export const SNOW_LIGHT = /* glsl */ `
#if NUM_DIR_LIGHTS > 0
  if (snowMask > 0.0) {
    float clearSun = smoothstep(0.5, 2.4, directionalLights[0].color.r);
    // (The sky is brightest round the sun: lumps show in the shade too.)
    vec3 skySide = directionalLights[0].direction;
    float lean = dot(normal, skySide) - dot(normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), skySide);
    lean = clamp(lean, -0.4, 0.5);
    outgoingLight += snowMask * clearSun * (reflectedLight.directDiffuse * vec3(0.85, 0.87, 0.95)
                                          + reflectedLight.indirectDiffuse * (vec3(-0.13, -0.05, 0.03) + 0.7 * lean));
  }
#endif
`;

const GLINT_LIGHT = /* glsl */ `
#if NUM_DIR_LIGHTS > 0
  // The direct contribution already includes tree, aeroplane and cloud
  // shadows. Exclude moonlight and heavily diffused sunlight as well.
  float sunlit = smoothstep(1.3, 2.4, directionalLights[0].color.r)
               * smoothstep(0.06, 0.28, reflectedLight.directDiffuse.r);
  #ifdef SUN_SHADE
    sunlit *= smoothstep(0.5, 0.95, sunShade);
  #endif
  vec2 snDx = dFdx(vSnowWorld.xz), snDy = dFdy(vSnowWorld.xz);
  if (snowMask * sunlit > 0.001) {
    vec3 sunRay = inverseTransformDirection(directionalLights[0].direction, viewMatrix);
    vec3 halfDir = normalize(normalize(cameraPosition - vSnowWorld) + sunRay);
    float glint = snGlint(vSnowWorld.xz * 32.0, snDx * 32.0, snDy * 32.0, halfDir)
                + snGlint(vSnowWorld.xz * 6.0, snDx * 6.0, snDy * 6.0, halfDir);
    outgoingLight += vec3(5.0, 5.6, 6.0) * glint * sunlit * snowMask;
  }
#endif
`;

/**
 * Snow lying on a Lambert/Standard material: on surfaces facing up, by
 * how much snow there is (snowUniforms.uSnow), patchy where it's thin.
 * Trees and bushes too: the tops of branches and twigs, and snow caught
 * on the upper sides of the leafy and needle crowns.
 * @param {object} material
 * @param {{ sparkle?: boolean, flatness?: number, amount?: number, strength?: number, foliage?: boolean }} [opts]
 *   sparkle   sun glints on open snow-covered ground
 *   flatness  how flat a surface has to be (the cosine of its slope where
 *             snow starts to stay; default ~55°)
 *   amount    how much of the lying snow it holds (default 1; foliage less)
 *   strength  how white it can go (default 1; less for things drawn as a
 *             mass of fine twigs, where the dark wood shows between)
 *   roofs     buildings: thick, lumpy snow on their roofs (roofSnow.js)
 *   foliage   leaves and needles: their normals say little (they lean
 *             only a little up or down, and a conifer's all lean the same:
 *             src/world/fluffy.js), so snow is dappled through the crown
 *             in clumps, more of it the more a card faces up
 */
export function addSnowCover(material, opts = {}) {
  const flat = (opts.flatness ?? 0.55).toFixed(3);
  const amount = (opts.amount ?? 1).toFixed(3);
  const strength = (opts.strength ?? 1).toFixed(3);
  const foliage = !!opts.foliage;
  const sparkle = !!opts.sparkle;
  const roofs = !!opts.roofs;
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    prev?.(shader, renderer);
    Object.assign(shader.uniforms, snowUniforms);
    if (sparkle || roofs) shader.uniforms.snowRelief = { value: snowRelief() };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSnowWorld;')
      .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vSnowWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
        #ifdef USE_INSTANCING
          vSnowWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uSnow;
        uniform float uSnowLine;
        uniform float uSnowAspect;
        varying vec3 vSnowWorld;
        ${SNOW_GLSL}
        ${sparkle ? GLINT_GLSL + DRIFT_GLSL : ''}
        ${roofs ? `uniform sampler2D snowRelief;\nvarying vec4 vRoofAt;\n${ROOF_SNOW_GLSL}` : ''}
        ${LAKE_GLSL}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float snowMask = 0.0;
        vec3 bareColour = diffuseColor.rgb; // (light glows through leaves, not snow: trees.js)
        // (After every change to the normal: the distant trees' pictures
        // set theirs in normal_fragment_maps.)
        if (uSnow > 0.0 || uSnowLine < 9e4) {
          vec3 upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
          vec2 sp = vSnowWorld.xz;
          // Above the snow line it lies whatever the weather: lower facing
          // north, higher facing south (level ground has no aspect), with a
          // ragged edge (gullies hold it, ridges lose it).
          float snowHere = uSnow;
          if (uSnowLine < 9e4) {
            vec3 wn = normalize((vec4(normal, 0.0) * viewMatrix).xyz);
            float across = length(wn.xz);
            float north = ${foliage ? '0.0' : '-wn.z / max(across, 1e-3) * smoothstep(0.03, 0.2, across)'};
            float rag = 160.0 * (snNoise(sp / 230.0 + 3.7) - 0.5) + 60.0 * (snNoise(sp / 41.0 + 9.1) - 0.5);
            float eff = vSnowWorld.y + uSnowAspect * north + rag;
            snowHere = max(snowHere, smoothstep(uSnowLine - ${SNOW_BAND.toFixed(1)}, uSnowLine + ${SNOW_BAND.toFixed(1)}, eff));
          }
          #if ${foliage ? 1 : 0}
          // Clumps of snow through the crown (by height too, so the sides
          // aren't streaked), mostly on the upper side.
          vec2 fp = sp + vec2(1.7, -1.3) * vSnowWorld.y;
          float clump = 0.6 * snNoise(fp / 0.45) + 0.4 * snNoise(fp / 1.3 + 4.1);
          // (Either face: cards turned to the camera often show their back,
          // whose normal is flipped.)
          float up = abs(dot(normal, upV));
          // (Only a little by the normal: a tall narrow crown's normals,
          // stretched with it, point almost sideways, and they hold clumps
          // too.)
          float v = clump + 0.4 * up;
          float s = smoothstep(-0.05, 0.05, v - (1.0 - 0.55 * snowHere * ${amount})) * ${strength};
          vec3 snowCol = vec3(1.1, 1.13, 1.19) * (0.9 + 0.1 * clump);
          #ifdef FLUFFY
          // Whole boughs (a spruce's): it lies along the top of each, deep in
          // the middle, and weighs on every one much the same.
          if (boughSnow >= 0.0) {
            // (Far off the pictures have averaged it: less sharp, a grey-green mix.)
            #ifdef IMPOSTOR
              float need = mix(1.2, 0.61, smoothstep(0.0, 0.8, snowHere));
              s = smoothstep(need - 0.3, need + 0.3, boughSnow + 0.2 * (clump - 0.5)) * 0.9;
            #else
              float need = mix(1.05, 0.54, smoothstep(0.0, 0.8, snowHere));
              // (On the shoots, not in the dark between them.)
              s = smoothstep(need - 0.13, need + 0.13, boughSnow + 0.5 * (clump - 0.5) + 0.9 * (boughLit - 0.42)) * 0.95;
            #endif
            normal = normalize(mix(normal, upV, 0.35 * s));
            // Shaded among the boughs as the needles are.
            snowCol *= mix(0.42, 1.0, smoothstep(0.1, 0.75, boughLit));
          }
          #endif
          #ifdef IMPOSTOR
          // (A bare tree's, evenly along its branches: impostor.js.)
          if (woodSnow < 1.0) s = 0.75 * woodSnow * smoothstep(0.0, 0.8, snowHere);
          #endif
          #else
          // (Either face of a double-sided surface.)
          // (SNOW_NORMAL: the surface's own slope, without its tiles' edges
          // or its bark's ridges: facades.js, bark.js.)
          #ifndef SNOW_NORMAL
          #define SNOW_NORMAL normal
          #endif
          float facing = dot(SNOW_NORMAL, upV);
          #ifndef SNOW_ABOVE // (solid things define it: none under an arch)
          facing = abs(facing);
          #endif
          float onTop = smoothstep(${flat}, ${flat} + 0.25, facing);
          // (Not by the ground's colour: its texture's pixels showed.)
          float n = snPatch(sp);
          float t = snowThreshold(snowHere * ${amount});
          // The edge soft by how much the pattern changes across a pixel
          // (no stair-steps far off), a little soft close up.
          float e = max(0.05, 1.5 * fwidth(n));
          float s = smoothstep(t - e, t + e, n) * onTop * ${strength};
          #ifdef HAS_LAKE
          // None on the lake's bed under its water.
          #ifdef SHORE_MAP
          // (Lapped away along the very edge.)
          // (By the bridge, where the outline runs on into the river, by height.)
          if (sp.x < 6.0) s *= mix(smoothstep(0.25, 0.75, shoreDistance(sp) + 0.5 * (snNoise(sp / 1.9 + 3.0) - 0.5) + 0.2 * (snNoise(sp / 0.4) - 0.5)),
            smoothstep(-0.01, 0.03, vSnowWorld.y - LAKE_LEVEL), smoothstep(-20.0, -15.0, sp.x));
          #else
          if (lakeQ(sp) < 1.15) s *= smoothstep(-0.01, 0.03, vSnowWorld.y - LAKE_LEVEL);
          #endif
          #endif
          #ifdef POND_MESH
          s *= smoothstep(-0.12, 0.12, offPond + 0.15 * (snNoise(sp / 0.4) - 0.5));
          #endif
          vec3 snowCol = snowColour(sp, n);
          normal = normalize(mix(normal, SNOW_NORMAL, 0.6 * s * smoothstep(0.0, 0.08, snowHere)));
          ${roofs ? ROOF_SNOW : ''}
          #endif
          // A mountain snow line can be active while the valley is dry.
          // The upward-facing bonus alone must never whiten a summer tree.
          s *= smoothstep(0.0, 0.08, snowHere);
          #ifdef FAR_GROUND
          // Mountains: woods show dark through it (their trees aren't drawn
          // so far off), bare in winter or evergreen, and where it's too
          // steep for snow it's rock, not grass.
          {
            float wintry = smoothstep(0.2, 0.8, snowHere);
            float bareL = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
            vec3 rock = vec3(1.08, 1.0, 0.92) * clamp(1.5 * bareL, 0.07, 0.24);
            vec3 trees = vec3(0.98, 1.0, 0.92) * clamp(1.1 * bareL, 0.018, 0.05);
            diffuseColor.rgb = mix(diffuseColor.rgb, mix(rock, trees, smoothstep(0.0, 0.5, farWood)), 0.85 * farLook * wintry);
            s *= 1.0 - 0.92 * farWood;
          }
          #endif
          snowMask = s;
          ${sparkle ? FIELD_SNOW : ''}
          diffuseColor.rgb = mix(diffuseColor.rgb, snowCol, s);
        }`);
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>', `${SNOW_LIGHT}\n${sparkle ? GLINT_LIGHT : ''}\n#include <opaque_fragment>`);
  };
  const prevKey = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}|snow${flat}|${amount}|${strength}|${foliage}|${sparkle}|${roofs}`;
  material.needsUpdate = true;
  return material;
}
