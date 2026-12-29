// Ground detail, drawn per pixel from the world position so it stays crisp
// at any distance from the coarse terrain grid:
//  - the grass texture sampled twice at different scales and angles, so its
//    repeat doesn't show;
//  - mown, striped grass around the runway and pits; field grass; longer,
//    darker rough beyond the flying field (the same boundary the physics
//    uses for its surfaces);
//  - a patchwork of farm fields with hedgerows on the hills;
//  - a dirt track and a gravel car park by the club hut.
// At a real site the baked colour map (roads, paths, water, gardens, fields
// from OpenStreetMap, or an orthophoto) replaces the made-up zones, with the
// grass texture's detail on top; the made-up farmland only carries on beyond
// it, unless the site has a coarser map of the country round about too
// (`farGround`: mountains).
import { riverGround } from './river.js';
import { CanvasTexture, Color, SRGBColorSpace, Vector2, Vector3, RepeatWrapping, NoColorSpace } from 'three';
import { contactUniforms, CONTACT_GLSL } from './contacts.js';
import { farSlopes } from './farSlopes.js';
import { withShore } from './shoreMap.js';
import { PONDS_GLSL, withPonds } from './ponds.js';
import { BANK as POND_BANK, lakes } from '../sim/ponds.js';
import { floorUniforms, METRES } from './canopy.js';
import { WASH_GLSL, washUniforms } from './grassWash.js';
import { RUNWAY } from '../sim/terrain.js';
import { LOCATION, clubAngle } from '../sim/location.js';
import { SHINGLE_GLSL } from './shallows.js';
import { LAKE, LAKE_GLSL } from '../sim/lake.js';
import { OUTLET } from '../sim/routes.js';
import { SHORE_FROM, SHORE_WIDE, WATERLINE } from '../sim/bohinj.js';
import { ALPINE_GLSL, alpineGround } from './alpine.js';
import { SCAN, SCAN_GLSL, scanUniform } from './scans.js';

const FIELD = { x: 0, z: -40, r: 260 };

/** Grass colour for the season (src/world/seasons.js), shared by the ground's shader. */
export const groundUniforms = {
  uGrassTint: { value: new Vector3(1, 1, 1) },
  uGrassDry: { value: 0 }, // late summer: long grass yellows more than mown
  uGrassLen: { value: 0 }, // how long the grass is grown (0-1): coarser blades
};

/** GLSL polyFieldDist(p): distance outside a polygon field (0 inside). */
function polyGlsl() {
  const poly = LOCATION.layout.field.poly;
  if (!poly) return '';
  const v = (q) => `vec2(${q[0].toFixed(1)}, ${q[1].toFixed(1)})`;
  const edges = poly.map((q, i) => [q, poly[(i + 1) % poly.length]]);
  return `float polyFieldDist(vec2 p) {
  float d = 1e9;
  bool inside = false;
  vec2 a, b;
  ${edges.map(([a, b]) => `a = ${v(a)}; b = ${v(b)};
  d = min(d, segDist(p, a, b));
  if ((a.y > p.y) != (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside;`).join('\n  ')}
  return inside ? 0.0 : d;
}`;
}

/** GLSL: distance outside the club's field (0 on it). */
function fieldDist() {
  const f = LOCATION.layout.field;
  if (f.poly) return 'polyFieldDist(p)';
  if (f.r !== undefined) return `max(0.0, length(p - vec2(${f.x.toFixed(1)}, ${f.z.toFixed(1)})) - ${f.r.toFixed(1)})`;
  return `rectDist(p, vec2(${((f.x0 + f.x1) / 2).toFixed(1)}, ${((f.z0 + f.z1) / 2).toFixed(1)}), vec2(${((f.x1 - f.x0) / 2).toFixed(1)}, ${((f.z1 - f.z0) / 2).toFixed(1)}))`;
}

/**
 * GLSL for a site's mown areas (layout.mown): sets `mown` (0..1) and
 * darkens the long grass around them; ovals are cut in rings, rectangles
 * in stripes. Nothing without a list (the runway-and-pits zone stays).
 */
function mownGlsl() {
  const list = LOCATION.layout.mown;
  if (!list) return '';
  const f = (v) => v.toFixed(2);
  const parts = list.map((a, i) => {
    if (a.oval) {
      const r = Math.min(a.rx, a.rz);
      return `{
          vec2 q = abs(${a.club ? 'pc' : 'p'} - vec2(${f(a.oval[0])}, ${f(a.oval[1])})) / vec2(${f(a.rx)}, ${f(a.rz)});
          float d = pow(pow(q.x, ${f(a.p)}) + pow(q.y, ${f(a.p)}), ${f(1 / a.p)});
          float m${i} = 1.0 - smoothstep(1.0 - 0.6 / ${f(r)}, 1.0 + 0.6 / ${f(r)}, d);
          float phase = d * ${f(r)} / 2.2;
          float ring = 0.5 + 0.5 * smoothstep(0.0, 2.0, phase)
            * (1.0 - smoothstep(0.18, 0.5, fwidth(phase))) * sin(phase * 6.283185);
          cut = max(cut, m${i});
          pattern = mix(pattern, ring, m${i});
        }`;
    }
    return `{
          float m${i} = 1.0 - smoothstep(0.0, 0.6, rectDist(p, vec2(${f((a.x0 + a.x1) / 2)}, ${f((a.z0 + a.z1) / 2)}), vec2(${f((a.x1 - a.x0) / 2)}, ${f((a.z1 - a.z0) / 2)})));
          float stripe = step(0.5, fract((p.x - ${f(a.x0)}) / 5.0));
          cut = max(cut, m${i});
          pattern = mix(pattern, stripe, m${i});
        }`;
  });
  return `        float cut = 0.0;
        float pattern = 0.0;
        ${parts.join('\n        ')}
        // Long grass: darker, browner, tufty. Cut grass: paler, in its pattern.
        vec3 longGrass = g * vec3(0.86, 0.84, 0.66) * (0.85 + 0.3 * gNoise(p / 2.5));
        vec3 shortGrass = g * vec3(1.04, 1.06, 0.94) * (0.90 + 0.20 * pattern);
        g = mix(longGrass, shortGrass, cut);
        mown = max(cut, 1.0 - smoothstep(0.0, 1.5, dRunway));`;
}

/**
 * Close-up grass: a metre of blades, drawn as brightness and tint (not
 * colour: 0.5 is no change), dark gaps between them, lighter tips. Laid
 * over the ground near the camera (addGroundDetail) at two scales, so close
 * up you see blades, not a smooth green.
 */
let fineTex = null;
const fineMean = { x: 0.5 };
function grassFineTexture() {
  if (fineTex) return fineTex;
  const N = 512;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // The shade at the base of the sward.
  g.fillStyle = 'rgb(92, 96, 88)';
  g.fillRect(0, 0, N, N);
  g.lineCap = 'round';
  // Blades, shortest and darkest first, longer, lighter ones on top; drawn
  // wrapping round the edges so the tile repeats seamlessly.
  for (let i = 0; i < 14000; i++) {
    const k = i / 14000;
    const x = rnd() * N;
    const y = rnd() * N;
    const len = 6 + rnd() * 14 + k * 8;
    const a = rnd() * Math.PI * 2; // seen from above: every way
    const v = 104 + k * 50 + rnd() * 30;
    const yel = rnd() * 14; // some yellower, some bluer
    g.strokeStyle = `rgb(${Math.round(v + yel)}, ${Math.round(v + 4)}, ${Math.round(v - 10 - yel)})`;
    g.lineWidth = 1.6 + rnd() * 1.8;
    for (const ox of [-N, 0, N]) {
      for (const oy of [-N, 0, N]) {
        const x0 = x + ox;
        const y0 = y + oy;
        if (x0 < -40 || x0 > N + 40 || y0 < -40 || y0 > N + 40) continue;
        g.beginPath();
        g.moveTo(x0, y0);
        g.quadraticCurveTo(x0 + Math.cos(a) * len * 0.6 + 2, y0 + Math.sin(a) * len * 0.6, x0 + Math.cos(a) * len, y0 + Math.sin(a) * len);
        g.stroke();
      }
    }
  }
  // Its average brightness, to scale it to no change on average.
  const px = g.getImageData(0, 0, N, N).data;
  let sum = 0;
  for (let i = 0; i < px.length; i += 4) sum += px[i] + px[i + 1] + px[i + 2];
  fineMean.x = sum / (px.length / 4) / 3 / 255;
  fineTex = new CanvasTexture(c);
  fineTex.wrapS = fineTex.wrapT = RepeatWrapping;
  fineTex.colorSpace = NoColorSpace;
  fineTex.anisotropy = 8;
  return fineTex;
}

let slopes = null;
function realGround() {
  const d = LOCATION.data;
  if (!d?.groundImage) return null;
  const tex = new CanvasTexture(d.groundImage);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  let far = null;
  if (d.farGroundImage) {
    slopes ??= farSlopes();
    const t = new CanvasTexture(d.farGroundImage);
    t.colorSpace = SRGBColorSpace;
    t.anisotropy = 8;
    far = { tex: t, origin: new Vector2(d.farGround.x0, d.farGround.z0), size: d.farGround.size };
  }
  return { tex, origin: new Vector2(d.ground.x0, d.ground.z0), size: d.ground.size, far };
}

// Track: from the car park by the hut, out through the field gate and away.
const TRACK = [[-36, 32], [-70, 60], [-150, 95], [-260, 120], [-420, 210], [-700, 260]];
const CAR_PARK = { x0: -46, x1: -31, z0: 22, z1: 40 };

const GLSL = /* glsl */ `
varying vec3 vGroundWorld;
float gHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(gHash(i), gHash(i + vec2(1, 0)), u.x), mix(gHash(i + vec2(0, 1)), gHash(i + vec2(1, 1)), u.x), u.y);
}
float gFbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * gNoise(p); p = p * 2.07 + vec2(5.3, 1.7); a *= 0.5; }
  return s;
}
float segDist(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}
// Distance outside an axis-aligned rectangle (0 inside).
float rectDist(vec2 p, vec2 c, vec2 half_) {
  vec2 d = abs(p - c) - half_;
  return length(max(d, 0.0));
}
`;

function vec2s(pts) {
  return pts.map(([x, z]) => `vec2(${x.toFixed(1)}, ${z.toFixed(1)})`);
}

const TINTS = ['#f2ffd8', '#c4d79c', '#e8e2c0'].map((c) => new Color(c));
/**
 * The ground's vertex colour at (x, z), `h` m high (they multiply the grass
 * texture, so they're light): the same on every mesh that is part of it.
 */
export function groundTint(x, z, h, out) {
  const n = Math.sin(x * 0.011) * Math.cos(z * 0.013) * 0.5 + 0.5;
  out.copy(TINTS[0]).lerp(TINTS[1], n * 0.8);
  // (Hills paler, except where a site's map has the real colours.)
  if (h > 40 && !LOCATION.data?.farGround) out.lerp(TINTS[2], Math.min(1, (h - 40) / 120));
  return out;
}

// Just under Lake Bohinj the ground is drawn as if further off (the picture's
// the same: only what hides what). Its floor by the shore is a hand below the
// surface, less than graphics cards can tell apart from a few hundred metres
// off, most of all through the cockpit camera, which sees from 2 cm out: the
// floor came up through the water in stripes and blocks. SINK is some 80 of a
// 24-bit depth buffer's steps. (Not the deep: that's clear of it already, and
// its depth is drawn beforehand, world.js hillDepth.)
const SINK = 1e-5;

// A pond's bank: the picture's dark water edge covered with rough grass, bare
// trodden earth and mud along the water, wet at the edge, and silt under it.
const POND_BANK_GLSL = /* glsl */ `
        {
          float nA = gNoise(p / 0.9), nB = gNoise(p / 3.4 + 8.0), nC = gNoise(p / 0.32 + 2.0), nD = gNoise(p / 0.11);
          vec3 rough = g * 0.45 + vec3(0.1, 0.13, 0.04) * (0.6 + 0.8 * nB);
          g = mix(g, rough * (0.75 + 0.45 * nA), 1.0 - smoothstep(2.2, ${(POND_BANK - 0.5).toFixed(1)}, offPond + 1.6 * (nB - 0.5)));
          vec3 mud = mix(vec3(0.2, 0.16, 0.105), vec3(0.34, 0.29, 0.2), 0.45 * nC + 0.3 * nD + 0.25 * nB) * (0.75 + 0.4 * nA);
          mud *= mix(0.55, 1.0, smoothstep(0.0, 0.7, offPond + 0.3 * nA));
          g = mix(g, mud, 1.0 - smoothstep(0.7, 1.5, offPond + 1.5 * (nB - 0.5) + 0.7 * (nA - 0.5)));
          vec3 silt = vec3(0.25, 0.225, 0.15) * (0.7 + 0.35 * nA + 0.2 * nC);
          g = mix(silt, g, smoothstep(-1.4, -0.2, offPond));
        }`;
const underWater = () => (!LOCATION.layout.bohinj ? '' : /* glsl */ `
#ifdef SHORE_MAP
  if (vGroundWorld.x < ${SHORE_FROM.toFixed(1)}) {
    float under = ${LAKE.level.toFixed(3)} - vGroundWorld.y;
    // (Kilometres off, never past the far end of the view: half way there at most.)
    float sink = min(${SINK.toFixed(7)} * gl_Position.w, 0.5 * max(0.0, gl_Position.w - gl_Position.z));
    gl_Position.z += sink * smoothstep(0.02, 0.09, under) * (1.0 - smoothstep(4.0, 7.0, under));
  }
#endif`);

/**
 * Add the ground detail to the terrain's MeshStandardMaterial.
 * @param {{ lakeBed?: boolean, riverBed?: boolean }} [opts]  the lake's or the
 *   river's (src/world/river.js) bed and banks (a fine
 *   mesh: src/world/water.js) rather than the terrain grid, which leaves
 *   them out (src/sim/lake.js). `alpine`: mountain meadow where the site
 *   has it (alpine.js; with addTurfRelief, whose texture it reads). `pond`: a lake's
 *   or pond's bed and banks (ponds.js)
 */
export function addGroundDetail(material, opts = {}) {
  const tinted = !opts.lakeBed && !opts.riverBed && !opts.shore && !opts.pond && LOCATION.data?.farGround && !LOCATION.data.trueColour;
  const lakeBed = !!opts.lakeBed;
  const river = riverGround(!!opts.riverBed);
  // (The ski slopes' own maps leave no room for one more texture: there the
  // blades come from the scan of short turf, which is what grows there.)
  const alpine = opts.alpine ? alpineGround() : null;
  const scanned = alpine && LOCATION.data?.ski;
  const prev = material.onBeforeCompile;
  const real = realGround();
  const track = vec2s(TRACK);
  const trackDist = track.slice(1).map((b, i) => `segDist(p, ${track[i]}, ${b})`).reduce((a, b) => `min(${a}, ${b})`);
  material.onBeforeCompile = (shader, renderer) => {
    prev?.(shader, renderer);
    Object.assign(shader.uniforms, groundUniforms, washUniforms, floorUniforms);
    Object.assign(shader.uniforms, contactUniforms);
    if (alpine) shader.uniforms.scans = scanUniform();
    if (!scanned) shader.uniforms.grassFine = { value: grassFineTexture() };
    shader.uniforms.grassFineMean = { value: scanned ? 0.5 : fineMean.x };
    if (real) {
      shader.uniforms.groundMap = { value: real.tex };
      shader.uniforms.groundOrigin = { value: real.origin };
      shader.uniforms.groundSize = { value: real.size };
      shader.defines = { ...shader.defines, REAL_GROUND: '' };
      if (LOCATION.data.trueColour) shader.defines.TRUE_COLOUR = '';
      if (real.far) {
        shader.uniforms.farMap = { value: real.far.tex };
        shader.uniforms.farOrigin = { value: real.far.origin };
        shader.uniforms.farSize = { value: real.far.size };
        shader.uniforms.farSlopes = { value: slopes.tex };
        shader.uniforms.slopesAt = { value: new Vector3(slopes.origin.x, slopes.origin.y, slopes.size) };
        shader.defines.FAR_GROUND = '';
      }
    }
    if (lakeBed) shader.defines = { ...shader.defines, LAKE_BED: '' };
    if (LOCATION.layout.bohinj && !opts.riverBed) withShore(shader);
    if (opts.shore) shader.defines.SHORE_MESH = '';
    if (opts.bent) Object.assign(shader.uniforms, opts.bent.uniforms);
    if (lakes) withPonds(shader);
    if (opts.pond) shader.defines.POND_MESH = '';
    // (groundTint worked out here: distant ground hasn't the corners for it.)
    if (tinted) {
      const [a, b] = TINTS.map((c) => `vec3(${c.toArray().map((v) => v.toFixed(4))})`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
        diffuseColor.rgb *= mix(${a}, ${b}, 0.8 * (sin(vGroundWorld.x * 0.011) * cos(vGroundWorld.z * 0.013) * 0.5 + 0.5));`);
    }
    Object.assign(shader.uniforms, river?.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vGroundWorld;${opts.pond ? '\nattribute float wet;' : ''}`)
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvGroundWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\n' + underWater()
        // (As there: under the water, as if further off.)
        + (opts.pond ? `gl_Position.z += min(${SINK.toFixed(7)} * gl_Position.w, 0.5 * max(0.0, gl_Position.w - gl_Position.z)) * smoothstep(0.02, 0.09, wet);\n` : ''));
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${GLSL}\n${alpine ? ALPINE_GLSL : ''}\n${WASH_GLSL}\n${polyGlsl()}\nuniform sampler2D contactMap; uniform sampler2D canopyMap; uniform vec2 canopyOrigin; uniform float leafCover; uniform float litter;\n#ifdef FAR_GROUND\nuniform sampler2D farSlopes; uniform vec3 slopesAt;\n#endif\nvec3 farN = vec3(0.0, 1.0, 0.0); float farK = 0.0, farWood = 0.0, farLook = 0.0; // the far country: its slope, how far it is that, its woods, and seen from afar\nfloat floorShade = 0.0; // skylight kept off by the crowns above\nuniform vec3 uGrassTint;\nuniform float uGrassDry;\nuniform float uGrassLen;\n${alpine ? SCAN_GLSL : ''}\n${scanned ? `#define BLADES(uv) texture(scans, vec3((uv) * 0.6, ${SCAN.sward}.0))` : 'uniform sampler2D grassFine;\n#define BLADES(uv) texture2D(grassFine, uv)'}\nuniform float grassFineMean;\n${LAKE_GLSL}${LOCATION.layout.bohinj && alpine ? SHINGLE_GLSL : ''}${opts.bent?.glsl ?? ''}${river?.glsl ?? ''}${lakes ? PONDS_GLSL : ''}\n#ifdef REAL_GROUND\nuniform sampler2D groundMap; uniform vec2 groundOrigin; uniform float groundSize;\n#endif\n#ifdef FAR_GROUND\nuniform sampler2D farMap; uniform vec2 farOrigin; uniform float farSize;\n#endif`)
      .replace('#include <map_fragment>', /* glsl */ `
        vec2 p = vGroundWorld.xz;
#ifdef FAR_GROUND
        // The mountains' own slope, finer than they're drawn (farSlopes.js).
        {
          vec2 inside = min(p - groundOrigin, groundOrigin + groundSize - p);
          farK = 1.0 - smoothstep(30.0, 260.0, min(inside.x, inside.y));
          vec2 lean = texture2D(farSlopes, (p - slopesAt.xy) / slopesAt.z).rg * 2.0 - 1.0;
          farN = normalize(vec3(lean.x, sqrt(max(0.02, 1.0 - dot(lean, lean))), lean.y));
        }
#endif
#if defined(HAS_LAKE) && !defined(GRID_LAKE)
        // The lake's bed and banks are their own fine mesh: the grid leaves
        // them out, and that mesh draws only them (meeting where the bank
        // has come up to the field).
        float lakeK = lakeCarve(p);
  #ifdef LAKE_BED
        if (lakeK > -0.0003) discard; // (overlapping a little, or pinholes show)
  #else
        if (lakeK <= -0.002) discard;
  #endif
#endif
        ${river?.cutOut ?? ''}
        ${lakes ? `// The ponds' beds and banks are their own fine mesh (ponds.js).
        float offPond = pondShore(p);
        ${opts.pond ? '' : `if (offPond < ${(POND_BANK - 0.4).toFixed(1)}) discard;`}` : ''}
#ifdef SHORE_MAP
        float offShore = shoreDistance(p);
        // (Out where the water's solid: its depth is set back a little, so what's
        // just under it would win. water.js.)
        if (offShore < -16.0 && vGroundWorld.y < LAKE_LEVEL) discard;
  #ifdef SHORE_MESH
        // The bank, and just under the water (water.js).
        if (offShore < 0.0 && p.x < ${SHORE_FROM.toFixed(1)} && vGroundWorld.y > LAKE_LEVEL - ${(WATERLINE - 0.002).toFixed(3)}) discard;
        if (offShore > 0.0 && vGroundWorld.y < LAKE_LEVEL - ${(WATERLINE - 0.002).toFixed(3)} && offShore > 2.0) discard;
  #else
        // The grid leaves it out: its triangles meet the water in steps.
        if (p.x < ${SHORE_FROM.toFixed(1)} && offShore < ${(SHORE_WIDE - 0.5).toFixed(1)} && (offShore > 0.0 || vGroundWorld.y > LAKE_LEVEL - ${(WATERLINE + 0.01).toFixed(3)})) discard;
  #endif
#endif
        // Grass texture at two scales and angles, blended by a slow noise,
        // so no repeat pattern shows.
        vec2 uvA = vMapUv;
        vec2 q = p / 6.0;
        vec2 uvB = vec2(q.x * 0.81 - q.y * 0.59, q.x * 0.59 + q.y * 0.81) * 0.43 + 0.37;
        float mixAB = smoothstep(0.3, 0.7, gNoise(p / 37.0));
        vec4 grass = mix(texture2D(map, uvA), texture2D(map, uvB), mixAB);
        vec3 g = grass.rgb;
        // Large, soft patches of slightly lighter and darker grass.
        float patches = gFbm(p / 31.0);
        g *= 0.94 + 0.12 * patches;

        // Zones: mown around the runway and pits, field grass, then rough.
        float rField = length(p - vec2(${FIELD.x.toFixed(1)}, ${FIELD.z.toFixed(1)}));
        // The runway and pits are laid out in the club frame.
        vec2 pc = vec2(p.x * ${Math.cos(clubAngle()).toFixed(6)} + p.y * ${Math.sin(clubAngle()).toFixed(6)}, -p.x * ${Math.sin(clubAngle()).toFixed(6)} + p.y * ${Math.cos(clubAngle()).toFixed(6)});
        float dRunway = rectDist(pc, vec2(${RUNWAY.x.toFixed(1)}, ${RUNWAY.z.toFixed(1)}), vec2(${(RUNWAY.length / 2).toFixed(2)}, ${(RUNWAY.width / 2).toFixed(2)}));
        float dPits = rectDist(pc, vec2(-8.0, 12.0), vec2(40.0, 16.0));
        float mown = ${LOCATION.layout.mown ? '0.0' : '1.0 - smoothstep(18.0, 26.0, min(dRunway, dPits))'};
        // Mowing stripes along the runway, 3.5 m wide.
        float stripe = smoothstep(-0.3, 0.3, sin(pc.y * 0.898));
        g *= mix(1.0, 0.925 + 0.15 * stripe, mown);
        g = mix(g, g * vec3(1.01, 0.98, 1.08), mown); // short grass is a fresher green
#ifdef REAL_GROUND
        // The site's own colour map, with the grass texture's detail and
        // the soft patches on top (by brightness, so roads stay grey).
        vec2 guv = (p - groundOrigin) / groundSize;
        vec2 gEdge = min(guv, 1.0 - guv) * groundSize;
        float inMap = smoothstep(0.0, 60.0, min(gEdge.x, gEdge.y));
        vec3 site = texture2D(groundMap, vec2(guv.x, 1.0 - guv.y)).rgb;
        float detail = dot(grass.rgb, vec3(0.2126, 0.7152, 0.0722)) / 0.2;
#ifdef TRUE_COLOUR
        // (The ground's own light green tint, below, taken back out.)
        vec3 untint = vec3(dot(vColor.rgb, vec3(0.2126, 0.7152, 0.0722))) / vColor.rgb;
        site *= untint;
#endif
        site *= mix(1.0, detail, 0.75) * (0.94 + 0.12 * patches);
        // The club's field is grass; short-cut areas are fresher, with their
        // mowing pattern, and the rest of the field is longer and browner.
        float onField = 1.0 - smoothstep(0.0, 8.0, ${fieldDist()});
${mownGlsl()}
        ${scanned ? '' : 'site = mix(site, g, max(mown, onField * 0.9));'}
#ifdef FAR_GROUND
        // Beyond it, the coarser map of the country round about.
        vec2 fuv = (p - farOrigin) / farSize;
        vec3 farCol = texture2D(farMap, vec2(fuv.x, 1.0 - fuv.y)).rgb * mix(1.0, detail, 0.5) * (0.94 + 0.12 * patches);
#ifdef TRUE_COLOUR
        farCol *= untint;
#endif
        g = mix(farCol, site, inMap);
        float farm = 0.0;
#else
        g = mix(g, site, inMap);
        float farm = 1.0 - inMap;
#endif
#else
        // Rough: longer, darker, browner grass with seed heads.
        float rough = smoothstep(${(FIELD.r - 15).toFixed(1)}, ${(FIELD.r + 25).toFixed(1)}, rField);
        vec3 roughCol = g * vec3(0.9, 0.86, 0.68) * (0.85 + 0.3 * gNoise(p / 3.0));
        g = mix(g, roughCol, rough);

        // Farmland beyond: fields on a jittered grid, each its own crop,
        // with dark hedgerows along the boundaries.
        float farm = ${LOCATION.layout.dolomites || LOCATION.layout.bohinj ? '0.0' : 'smoothstep(380.0, 470.0, rField)'};
#endif
        if (farm > 0.0) {
          vec2 fp = vec2(p.x * 0.96 + p.y * 0.28, -p.x * 0.28 + p.y * 0.96); // fields don't line up with the runway
          vec2 cellSize = vec2(190.0, 140.0);
          vec2 cell = floor(fp / cellSize);
          vec2 f = fract(fp / cellSize);
          // Wobbly boundaries.
          vec2 wob = vec2(gNoise(fp / 60.0 + 3.0), gNoise(fp / 60.0 + 9.0)) - 0.5;
          f += wob * 0.08;
          float h = gHash(cell);
          vec3 field;
          if (h < 0.42) field = g * vec3(1.05, 1.08, 0.95);                      // pasture
          else if (h < 0.58) field = vec3(0.62, 0.55, 0.32) * (0.9 + 0.2 * gNoise(fp / 4.0)); // stubble
          else if (h < 0.7) field = vec3(0.36, 0.27, 0.19) * (0.8 + 0.35 * step(0.5, fract(fp.x / 1.6))); // ploughed, furrows
          else if (h < 0.86) field = vec3(0.42, 0.58, 0.22) * (0.85 + 0.3 * step(0.5, fract(fp.y / 2.2))); // crop rows
          else field = vec3(0.55, 0.62, 0.3) * (0.9 + 0.2 * gNoise(fp / 8.0));   // hay meadow
          // Hedgerows: 3 m wide, dark and lumpy.
          vec2 edge = min(f, 1.0 - f) * cellSize;
          float hedge = 1.0 - smoothstep(1.2, 3.2, min(edge.x, edge.y));
          vec3 hedgeCol = vec3(0.12, 0.2, 0.08) * (0.7 + 0.6 * gNoise(fp / 2.0));
          field = mix(field, hedgeCol, hedge);
          g = mix(g, field, farm);
        }

#if !defined(REAL_GROUND) && ${LOCATION.layout.dolomites || LOCATION.layout.bohinj ? 0 : 1}
        // Dirt track and gravel car park by the club hut.
        float dTrack = ${trackDist};
        float trackMix = 1.0 - smoothstep(1.4, 2.4, dTrack);
        float ruts = 0.85 + 0.25 * smoothstep(0.2, 0.8, abs(dTrack - 0.9));
        vec3 dirt = vec3(0.45, 0.38, 0.28) * ruts * (0.85 + 0.3 * gNoise(p * 1.7));
        // Grass growing down the middle of the track.
        dirt = mix(dirt, g, (1.0 - smoothstep(0.25, 0.5, dTrack)) * 0.8);
        g = mix(g, dirt, trackMix);
        float dPark = rectDist(p, vec2(${((CAR_PARK.x0 + CAR_PARK.x1) / 2).toFixed(1)}, ${((CAR_PARK.z0 + CAR_PARK.z1) / 2).toFixed(1)}), vec2(${((CAR_PARK.x1 - CAR_PARK.x0) / 2).toFixed(1)}, ${((CAR_PARK.z1 - CAR_PARK.z0) / 2).toFixed(1)}));
        vec3 gravel = vec3(0.42, 0.39, 0.33) * (0.75 + 0.35 * gHash(floor(p * 9.0))) * (0.9 + 0.2 * gNoise(p / 3.0));
        g = mix(g, gravel, 1.0 - smoothstep(0.0, 0.8, dPark));
#endif

        float alpK = 0.0, alpMeadow = 0.0; // how alpine, and mountain meadow
        ${alpine ?? ''}
        // The season: on green (grassy) ground only, not roads and paths.
        float grassy = max(smoothstep(0.0, 0.06, g.g - max(g.r, g.b)), alpMeadow);
        // Soil moisture varies in broad swathes with smaller worn patches.
        // Anchor these to the field so they stay put as the camera moves.
        if (grassy > 0.0) {
          // Stretch the shorter patches along the field and bend their edges
          // with the broad moisture pattern. Reuse the grass grain for breakup.
          vec2 drift = pc + vec2(6.0, -9.0) * (patches - 0.5);
          float grain = gNoise(drift * vec2(0.41, 0.92));
          float swath = gNoise(drift * vec2(0.09, 0.24) + grain * 0.24);
          float moisture = 0.47 * patches + 0.35 * swath + 0.18 * grain;
          float damp = smoothstep(0.28, 0.68, moisture);
          vec3 meadow = mix(vec3(1.22, 0.83, 1.22), vec3(0.52, 0.63, 1.25), damp);
          vec3 lawn = mix(vec3(1.03, 0.92, 1.54), vec3(0.51, 0.68, 1.67), damp);
          // Dry straw on exposed ground, richer hollows. The cut strip
          // keeps more even colour so its mowing pattern stays legible.
          float thatch = 1.0 - smoothstep(0.25, 0.44, moisture + 0.18 * (grass.g - 0.2));
          vec3 turf = mix(meadow, lawn, mown);
          turf *= 1.14 - 0.29 * damp;
          turf = mix(turf, vec3(2.25, 1.25, 1.45), thatch * (0.88 - 0.48 * mown));
          g *= mix(vec3(1.0), turf, grassy * (1.0 - alpK) * (1.0 - smoothstep(220.0, 480.0, rField)));
        }
        // Close up: blades (grassFineTexture) at two scales and angles, and
        // tufts, fading out with distance (where they'd only shimmer). Longer
        // grass coarser and more uneven than the mown.
        {
          float camD = length(vGroundWorld - cameraPosition);
          // How long it is here: rough grass long, mown short (longer in
          // autumn, and the mown grass a little too).
          float len = clamp((1.0 - mown) * (0.75 + 0.25 * uGrassLen) + mown * 0.35 * uGrassLen, 0.0, 1.0);
          float near = 1.0 - smoothstep(10.0, 70.0 + 50.0 * len, camD);
          if (near > 0.0 && grassy > 0.0) {
            vec3 wake = grassWash(vGroundWorld);
            vec2 bladeP = p - wake.xy * (0.018 + 0.055 * len);
            vec2 r1 = vec2(bladeP.x * 0.94 - bladeP.y * 0.34, bladeP.x * 0.34 + bladeP.y * 0.94);
            vec3 b1 = BLADES(r1 / 0.9).rgb;
            vec3 b2 = BLADES(vec2(bladeP.y, -bladeP.x) / 0.37 + 0.31).rgb;
            vec3 blades = mix(b1, b2, 0.4) / grassFineMean; // (1 on average)
            // Long grass: big coarse blades and deep tufts with shadowed
            // hollows between them.
            vec3 b3 = BLADES(vec2(bladeP.x * 0.6 + bladeP.y * 0.8, -bladeP.x * 0.8 + bladeP.y * 0.6) / 2.6 + 0.17).rgb / grassFineMean;
            blades = mix(blades, mix(blades, b3, 0.6), len);
            vec3 contrast = mix(vec3(0.85), vec3(1.25), len);
            blades = 1.0 + (blades - 1.0) * contrast;
            float tuft = mix(0.92 + 0.16 * gNoise(p / 0.45), 0.72 + 0.56 * gNoise(p / 0.8) * gNoise(p / 2.3 + 5.0) * 1.6, len);
            float k = near * grassy;
            g *= mix(vec3(1.0), blades * tuft * (1.0 + 0.16 * wake.z), k);
          }
        }
        g *= mix(vec3(1.0), uGrassTint, grassy);
        // Long grass (off the mown areas) dries out more: straw yellow.
        {
          // Dried out: towards straw beige (as bright as the grass, a little
          // brighter), the long grass most, patchily.
          float lumG = dot(g, vec3(0.3, 0.59, 0.11));
          // (A drought summer: parched pale straw, only shady and damp
          // patches holding a little green.)
          vec3 straw = vec3(1.55, 1.3, 0.72) * lumG * 1.45;
          float patchy = 0.85 + 0.3 * gNoise(p / 9.0);
          g = mix(g, straw, clamp(uGrassDry * (1.15 - mown * 0.2) * (1.0 - 0.7 * alpK) * patchy, 0.0, 1.0) * grassy);
        }
#ifdef HAS_LAKE
        {
          // By the lake: damp, lusher grass down the banks, wet mud at the
          // water's edge, brown silt under the water.
          float q = lakeQ(p);
          float wy = vGroundWorld.y - LAKE_LEVEL; // above the water (m)
  #ifdef SHORE_MAP
          // (As the bank really lies: src/sim/bohinj.js withLake.)
          if (p.x < -15.0) wy = offShore < 0.0 ? -0.05 + 0.11 * offShore : max(wy, 0.04 + 0.09 * min(offShore, 9.0));
  #endif
          vec3 mud = vec3(0.3, 0.25, 0.17) * (0.8 + 0.4 * gNoise(p * 1.3));
          vec3 silt = vec3(0.32, 0.29, 0.2) * (0.85 + 0.3 * gNoise(p / 2.0));
          g = mix(g, g * vec3(0.82, 0.95, 0.75), 1.0 - smoothstep(1.05, 1.3, q));
          // (Down a river out of it the ground is lower than the lake: not there.)
          float byLake = ${OUTLET ? '1.0 - smoothstep(12.0, 60.0, p.x)' : '1.0'};
          g = mix(g, mud, byLake * (1.0 - smoothstep(0.03, 0.18 + 0.1 * gNoise(p / 3.0), wy)));
          g = mix(g, silt, byLake * (1.0 - smoothstep(-0.25, -0.02, wy)));
        }
#endif
        ${river?.bankColour ?? ''}
        ${opts.pond ? POND_BANK_GLSL : ''}
        // Traffic around the strip scuffs the turf. Break the edges up
        // at blade scale nearby and soften them before they can shimmer.
        if (mown > 0.0 && grassy > 0.0 && dRunway < 12.0) {
          float grit = gNoise(p * 7.5);
          float scuff = gFbm(p * vec2(0.74, 1.27)) + 0.15 * (grit - 0.5);
          float traffic = 1.0 - smoothstep(0.0, 10.0, max(dRunway, 0.0));
          float wear = smoothstep(0.62, 0.85, scuff + 0.08 * traffic) * traffic * 0.74;
          vec3 soil = vec3(0.205, 0.125, 0.061) * (0.65 + grit * 0.7);
          wear *= 1.0 - 0.75 * alpK;
          g = mix(g, soil, wear * mown * grassy);
        }
        // Diffuse skylight under tree crowns, independent of sun angle.
        // Fade before the edge of the camera-local coverage texture.
        float nearWood = 1.0 - smoothstep(35.0, 55.0, length(p - cameraPosition.xz));
        if (nearWood > 0.0 && grassy > 0.0) {
          vec2 cover = texture2D(canopyMap, (p - canopyOrigin) / ${METRES.toFixed(1)}).rg;
          floorShade = max(cover.r, cover.g * mix(0.12, 1.0, leafCover)) * nearWood * grassy;
          float mulch = cover.g * litter * (1.0 - mown) * (0.3 + 0.7 * gNoise(p * 2.8));
          g = mix(g, vec3(0.18, 0.091, 0.032), nearWood * grassy * mulch);
        }
        ${LOCATION.layout.dolomites ? `
        // Pale limestone bedding, with darker vertical fissures and scree.
        float elevation = vGroundWorld.y;
        float exposed = smoothstep(220., 435., elevation + 80. * gNoise(p / 130.));
        float stratum = gNoise(vec2(elevation * .17 + 2.5 * gNoise(p / 56.), p.x * .02));
        float cleft = gNoise(p * .088 + vec2(elevation * .012));
        vec3 limestone = mix(vec3(.28,.26,.25), vec3(.54,.49,.45), stratum);
        limestone *= .55 + .72 * cleft;
        g = mix(g, limestone, exposed);
        ` : ''}
        ${LOCATION.layout.bohinj && alpine ? `
        // (Round the lake only: down the river the ground itself is lower than that.)
  #ifdef SHORE_MAP
        float beachY = offShore < 0.0 ? LAKE_LEVEL : max(vGroundWorld.y, LAKE_LEVEL + 0.04 + 0.09 * min(offShore, 9.0));
  #else
        float beachY = vGroundWorld.y;
  #endif
        float beach = (1.-smoothstep(-4.7,-1.35,beachY + gNoise(p)*.55)) * (1.-smoothstep(12.,60.,p.x));
        if (beach > 0.0) {
          vec2 lie = p + vec2(.53,.71)*vGroundWorld.y;
          vec2 lieX = dFdx(lie), lieY = dFdy(lie);
          ${opts.bent ? `if (offShore < 0.0) {
            vec2 seen = seenThrough(vGroundWorld, offShore, max(length(lieX), length(lieY)), bedLight);
            lie += seen - p;
          }` : ''}
          g = mix(g, vec3(.66,.64,.54)*shingle(lie, lieX, lieY), beach);
        }
        ` : ''}
        diffuseColor.rgb *= g;
      `).replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        #ifdef FAR_GROUND
          normal = nonPerturbedNormal = normalize(mix(normal, (viewMatrix * vec4(farN, 0.0)).xyz, farK));
        #endif`).replace('#include <opaque_fragment>', `${CONTACT_GLSL}
        #include <opaque_fragment>`);
    if (opts.bent) shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse *= bedLight;');
  };
  const prevKey = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}${opts.bent ? '|bent' : ''}|groundDetail${alpine ? '|alpine' : ''}${real ? '|real' : ''}${real?.far ? '|far' : ''}${LOCATION.data?.trueColour ? '|true' : ''}${lakeBed ? '|lakeBed' : ''}${opts.shore ? '|shore' : ''}${opts.pond ? '|pond' : ''}${tinted ? '|tinted' : ''}${river ? (opts.riverBed ? '|riverBed' : '|river') : ''}`;
  material.needsUpdate = true;
  return material;
}

export { TRACK, CAR_PARK };

// Keep the painted strip's wear and markings, with the same blade scale
// as the adjacent field. Apply before snow so blades never show through it.
export function addStripGrass(material) {
  const prev = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '|stripGrass';
  material.onBeforeCompile = (shader, renderer) => {
    prev.call(material, shader, renderer);
    Object.assign(shader.uniforms, washUniforms);
    shader.uniforms.stripGrass = { value: grassFineTexture() };
    shader.uniforms.stripMean = { value: fineMean.x };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        ${WASH_GLSL}
        uniform sampler2D stripGrass;
        uniform float stripMean;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        vec3 wake = grassWash(vCloudWorld);
        vec2 stripP = vCloudWorld.xz - 0.018 * wake.xy;
        vec3 cutBlades = texture2D(stripGrass, stripP / 0.9).rgb;
        vec3 clippings = texture2D(stripGrass, vec2(stripP.y, -stripP.x) / 0.37 + 0.31).rgb;
        float closeUp = 1.0 - smoothstep(6.0, 35.0, distance(cameraPosition, vCloudWorld));
        float turf = 1.0 - smoothstep(0.45, 0.75, diffuseColor.b);
        diffuseColor.rgb *= mix(vec3(1.0), mix(cutBlades, clippings, 0.4) / stripMean * (1.0 + 0.16 * wake.z), 0.65 * turf * closeUp);`);
  };
  return material;
}
