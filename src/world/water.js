// The lake (src/sim/lake.js): its bed and banks as a fine mesh (the terrain
// grid leaves them out), and the water on top.
//
// The water: a flat sheet at the lake's level, cut to its outline (where
// the bank rises out of it, the bank hides the rest). Ripples (a few waves
// running with the wind, finer ones on top) tilt its surface; it reflects
// the sky (more of it looking across the water than straight down: Fresnel),
// glints where the sun's reflection falls, and underneath it's clear in the
// shallows (the bed shows), dark peaty green-brown where it's deep. Built on
// a Lambert material so it takes the scene's light, haze and mist.
import { hang, hangSkirts } from './skirts.js';
import { Box3, Sphere, BufferGeometry, PlaneGeometry, Mesh, MeshLambertMaterial, Color, Vector3, Vector2, Float32BufferAttribute } from 'three';
import { FLOAT_GLSL, rippleUniforms } from '../view/floatRipples.js';
import { bohinjReflection } from './lakeMirror.js';
import { bridge, halfSpan } from '../sim/dolomites.js';
import { LAKE, LAKE_GLSL, lakeExtent } from '../sim/lake.js';
import { SHORE_FROM, SHORE_WIDE, WATERLINE, shoreDistance, wellOut } from '../sim/bohinj.js';
import { bentGlsl } from './shallows.js';
import { withShore } from './shoreMap.js';
import { OUTLET } from '../sim/routes.js';
import { addTurfRelief } from './relief.js';
import { gridSurfaceAt, heightAt, TERRAIN_SIZE } from '../sim/terrain.js';
import { addGroundDetail, groundTint } from './ground.js';
import { addCloudShadows, WATER_SHADE_GLSL } from './clouds.js';
import { addSnowCover } from './snow.js';
import { LAYER } from './layers.js';

const BED_STEP = 1.25; // m between the bed mesh's points

/**
 * GLSL ripple(p, pf): the water's slope (dh/dx, dh/dz) at p. pf: how much
 * water one pixel covers (m): anything smaller than a few pixels is left
 * out (it would only alias into stripes).
 *
 * Two dozen waves running with the wind, within ~20° of it (each its own length,
 * angle and phase, at the speed real waves of that length run), each coming
 * and going in its own patches (groups of a few crests, not endless lines),
 * their crests gently bent; stronger in gusty patches carried slowly across
 * the lake with the water (3% of the wind speed) and weaker in the calm
 * stretches between, sheltered in the lee of the upwind bank; and noise at
 * three sizes over them all, so nothing repeats or lines up.
 */
function rippleGlsl() {
  let seed = 7;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const waves = [];
  const N = 24;
  for (let i = 0; i < N; i++) {
    // Lengths spread (log) from 3 m down to 12 cm, unevenly.
    const len = 3 * Math.pow(0.12 / 3, Math.min(1, (i + rnd() * 1.6) / N));
    // With the wind: wind ripples run within ~20° of it (a bell round
    // it, ~17° typical, none past ~35°). (Waves across it looked wrong.)
    const spread = (rnd() + rnd() + rnd() - 1.5) * 0.4;
    const k = (2 * Math.PI) / len;
    // Speed: gravity waves, with surface tension for the shortest, at
    // 40% (the eye follows groups of ripples, which run at about half the
    // crests' speed; at the full speed it all looked to race).
    const speed = 0.4 * Math.sqrt(9.81 / k + 7.3e-5 * k);
    // Slope a little steeper for the shorter ones.
    // (x0.7: twice as many as there were.)
    const amp = 0.7 * Math.pow(len / 1.5, -0.15) * (0.5 + rnd());
    waves.push({ len, spread, speed, amp, phase: rnd() * 6.2832, env: i % 4 });
  }
  const f = (v) => v.toFixed(4);
  const lines = waves.map((w) => `WAVE(${f(Math.cos(w.spread))}, ${f(Math.sin(w.spread))}, ${f(w.len)}, ${f(w.speed)}, ${f(w.amp)}, ${f(w.phase)}, env.${'xyzw'[w.env]})`);
  return /* glsl */ `
  float rpHash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float rpNoise(vec2 p) {
    vec2 i = floor(p), f = p - i;
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(rpHash(i), rpHash(i + vec2(1.0, 0.0)), u.x), mix(rpHash(i + vec2(0.0, 1.0)), rpHash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  vec2 ripple(vec2 p, float pf) {
    float w = length(uWaterWind);
    vec2 d = w > 0.05 ? uWaterWind / w : vec2(1.0, 0.0);
    vec2 s = vec2(-d.y, d.x);
    float t = uWaterTime;
    // The surface water drifts downwind (uWaterDrift: ~3% of the wind's
    // speed, the usual figure for wind drift, added up as it goes): the
    // rough patches and calm stretches, and the noise below, go with it.
    vec2 drift = uWaterDrift;
    // From the lake's middle: the waves' phases hardly move as the wind
    // slowly turns (from the world's middle, 150 m off, a hair's turn would
    // shift them by whole wavelengths).
    vec2 pl = p - LAKE_CENTRE;
    vec2 gp = (pl - drift) / 28.0;
    float gust = 0.65 * rpNoise(gp) + 0.35 * rpNoise(gp * 2.3 + 4.1);
    float rough = 0.35 + 1.2 * smoothstep(0.3, 0.75, gust);
    // In the lee of the upwind bank: calmer.
    float lee = mix(0.3, 1.0, smoothstep(1.05, 0.85, lakeQ(p - d * 18.0)));
    // Each wave's slope (a breath of wind still ruffles it a little; twelve
    // of them at random phases add up to ~3.5 times one).
    float a = (0.002 + 0.018 * min(w / 6.0, 1.0)) * rough * lee;
    vec2 g = vec2(0.0);
    // Where each wave is (its group of crests) and isn't: four patchworks of
    // different sizes, drifting with the water, a quarter of the waves each.
    vec2 ep = pl - drift;
    vec4 env = vec4(rpNoise(ep / 2.3 + 1.7), rpNoise(ep / 3.7 + 5.3), rpNoise(ep / 6.1 + 9.1), rpNoise(ep / 9.7 + 13.7));
    env = 0.1 + 1.8 * smoothstep(0.2, 0.8, env);
    // Crests bent a little (not ruler-straight).
    vec2 pw = pl + (vec2(rpNoise(ep / 2.9 + 3.1), rpNoise(ep / 2.9 + 8.4)) - 0.5) * 0.9;
    #define WAVE(c, sn, len, spd, amp, ph0, e) { vec2 dir = d * (c) + s * (sn); float kk = 6.2832 / (len); float ph = kk * (dot(dir, pw) - (spd) * t) + (ph0); g += dir * cos(ph) * a * (amp) * (e) * (1.0 - smoothstep(0.08 * (len), 0.3 * (len), pf)); }
    ${lines.join('\n    ')}
    // Noise over it all (three sizes, carried with the water): no repeats.
    {
      vec2 q = (pl - drift) / 0.55;
      float e = 0.15;
      vec2 n1 = vec2(rpNoise(q + vec2(e, 0.0)) - rpNoise(q - vec2(e, 0.0)), rpNoise(q + vec2(0.0, e)) - rpNoise(q - vec2(0.0, e))) / (2.0 * e * 0.55);
      vec2 q2 = (pl - drift + 17.0) / 1.9;
      vec2 n2 = vec2(rpNoise(q2 + vec2(e, 0.0)) - rpNoise(q2 - vec2(e, 0.0)), rpNoise(q2 + vec2(0.0, e)) - rpNoise(q2 - vec2(0.0, e))) / (2.0 * e * 1.9);
      vec2 q3 = (pl - drift + 41.0) / 0.95;
      vec2 n3 = vec2(rpNoise(q3 + vec2(e, 0.0)) - rpNoise(q3 - vec2(e, 0.0)), rpNoise(q3 + vec2(0.0, e)) - rpNoise(q3 - vec2(0.0, e))) / (2.0 * e * 0.95);
      g += n1 * a * 0.6 * (1.0 - smoothstep(0.05, 0.25, pf)) + n3 * a * 0.9 * (1.0 - smoothstep(0.1, 0.4, pf)) + n2 * a * 1.3 * (1.0 - smoothstep(0.2, 0.8, pf));
    }
    return g;
  }`;
}

/** Shared by the water's shader: set every frame (World.updateWater). */
export const waterUniforms = {
  ...rippleUniforms,
  uWaterTime: { value: 0 },
  uWaterWind: { value: new Vector2(1, 0) }, // the wind over the water (m/s, world x, z), smoothed: World.updateWater
  uWaterDrift: { value: new Vector2() }, // how far the surface has drifted with the wind (m)
  uSkyHorizon: { value: new Color(0.7, 0.78, 0.88) }, // (linear)
  uSkyZenith: { value: new Color(0.25, 0.4, 0.7) },
  uSunDir: { value: new Vector3(0, 1, 0) },
  uSunGlint: { value: new Color(1, 1, 1) }, // the sun's colour and strength in the glint
  uTreeLine: { value: new Color(0.03, 0.05, 0.02) }, // the far banks' trees, as lit now (reflected low down)
};

/**
 * The lake's meshes ({ bed, water }), or null without a lake.
 * @param {object} groundTexture  the terrain's grass texture (repeat set)
 * @param {{ bent?: boolean }} [opts]  the shallows' bed seen bent by the ripples (Lake Bohinj's)
 */
export const WATER_CELL = 48; // m

/** Lake Bohinj's own colour (and so the river's that runs out of it: river.js). */
export const BOHINJ_WATER = [0.008, 0.118, 0.105];

export function makeLake(groundTexture, { bent = false } = {}) {
  if (!LAKE) return null;
  const half = lakeExtent();
  const bed = LAKE.bohinj ? makeShallows(groundTexture, bent) : makeBed(half, groundTexture);
  // The water.
  // (In squares: over one triangle kilometres long, graphics cards work out
  // the depth too roughly, and the bed a hand below comes up through it.)
  const [wide, deep] = LAKE.bohinj ? [LAKE.rx * 2, LAKE.rz * 2] : [half * 2, half * 2];
  const waterGeo = new PlaneGeometry(wide, deep, Math.ceil(wide / WATER_CELL), Math.ceil(deep / WATER_CELL));
  waterGeo.rotateX(-Math.PI / 2);
  // Lake Bohinj's middle, where nothing shows through: solid, so it isn't
  // blended, and hides what's behind (its depth set back a little, for what
  // lies on it).
  const surface = (solid) => {
    const mat = new MeshLambertMaterial({ color: LAKE.bohinj ? new Color(...BOHINJ_WATER) : LAKE.alpine ? new Color(.012, .178, .19) : new Color(0.035, 0.06, 0.05), transparent: !solid, depthWrite: solid, polygonOffset: solid, polygonOffsetFactor: 1, polygonOffsetUnits: 80 });
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, waterUniforms);
      if (LAKE.bohinj) {
        withShore(shader);
        shader.uniforms.lakeView = { value: water.userData.reflection };
        shader.vertexShader = 'varying vec4 mirrorClip;\n' + shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nmirrorClip=gl_Position;');
        shader.fragmentShader = 'varying vec4 mirrorClip; uniform sampler2D lakeView;\n' + shader.fragmentShader;
      }
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWaterWorld;')
        .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
          vWaterWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vWaterWorld;
          uniform float uWaterTime;
          uniform vec2 uWaterWind;
          uniform vec2 uWaterDrift;
          uniform vec3 uSkyHorizon;
          uniform vec3 uSkyZenith;
          uniform vec3 uSunDir;
          ${FLOAT_GLSL}
          uniform vec3 uSunGlint;
          uniform vec3 uTreeLine;
          ${LAKE_GLSL}
          // Ripple slope at p (dh/dx, dh/dz): see rippleGlsl.
          ${rippleGlsl()}`)
        .replace('#include <opaque_fragment>', /* glsl */ `
          {
            vec2 xz = vWaterWorld.xz;
            // Cut to the lake (the banks hide the water past the edge).
            if (lakeQ(xz) > 1.12${LAKE.bohinj ? ` || dot(xz - vec2(${OUTLET.x.toFixed(3)}, ${OUTLET.z.toFixed(3)}), vec2(${OUTLET.dx.toFixed(5)}, ${OUTLET.dz.toFixed(5)})) > 0.1` : ''}) discard; // (Bohinj: the river takes over at the bridge, overlapping a little: no hairline between)
            float depth = max(0.0, LAKE_LEVEL - lakeCarve(xz)); // to the bed (m)
            ${LAKE.bohinj ? `// Towards the bridge it deepens from the bank as the river does, and
            // hides its bed as well as that: there's no line where they meet.
            float outlet = smoothstep(-30.0, -3.0, xz.x) * step(abs(xz.y), 40.0);
            #ifdef SHORE_MAP
            float off = -shoreDistance(xz);
            if (off > 0.0) depth = mix(depth, 0.05 + 1.9 * (1.0 - exp(-off / 4.5)), outlet);
            #endif` : 'const float outlet = 0.0;'}
            vec3 toEye = cameraPosition - vWaterWorld;
            float dist = length(toEye);
            vec3 v = toEye / dist;
            // Ripples, each fading out where it's too small to see (far off,
            // a smooth sheet).
            vec2 fw = fwidth(xz);
            vec2 wake = floatSlope(xz, max(fw.x, fw.y));
            vec2 sl = ripple(xz, max(fw.x, fw.y)) + wake;
            vec3 n = normalize(vec3(-sl.x, 1.0, -sl.y));
            vec3 p = vWaterWorld;
            vec2 slope = sl;
            ${WATER_SHADE_GLSL}
            float cosv = max(dot(n, v), 0.02);
            // Fresnel (water, Schlick): ~2% looking straight down, all of it
            // at a grazing angle.
            float fres = 0.02 + 0.98 * pow(1.0 - cosv, 5.0);
            vec3 r = reflect(-v, n);
            vec3 sky = mix(uSkyHorizon, uSkyZenith, smoothstep(0.0, 0.6, r.y));
            // Low down it reflects the trees round the far banks, not sky
            // (their tops ~0.1 above the horizon from across the lake), raggedly.
            float az = atan(r.z, r.x);
            float tops = 0.07 + 0.025 * sin(az * 9.0 + 1.0) + 0.015 * sin(az * 23.0 + 2.0) + 0.008 * sin(az * 57.0);
            sky = mix(uTreeLine, sky, smoothstep(tops - 0.03, tops + 0.03, r.y));
            // The water itself: the bed through the shallows, peaty and dark
            // where deep (the lit colour of the material, as the scene lights it).
            vec3 body = outgoingLight * waveLight(wake, v);
            ${LAKE.bohinj ? bohinjReflection : LAKE.alpine ? `
            // Intersect the reflected ray with the viaduct elevation.
            float spanZ = ${bridge.z.toFixed(1)} - xz.y;
            float travel = spanZ / (abs(r.z) > .001 ? r.z : .001);
            vec2 hit = vWaterWorld.xy + travel * r.xy;
            float pier = mod(hit.x + ${bridge.pitch / 2}.0, ${bridge.pitch}.0) - ${bridge.pitch / 2}.0;
            if (travel > 0. && abs(hit.x) < ${halfSpan}.0 && hit.y < ${bridge.deck + 1}
              && length(vec2(pier, max(0., hit.y - ${bridge.spring}.0))) >= ${bridge.radius}) {
              sky = mix(uTreeLine, uSkyHorizon, .23) * vec3(1.15,.94,.75);
            }
            body *= .65 + .35 * smoothstep(2., 7., abs(spanZ));` : ''}

            float murk = 1.0 - exp(-depth * mix(2.2, 2.6, outlet));
            // The sun's glint.
            float glint = pow(max(dot(r, uSunDir), 0.0), 600.0) * 60.0 + pow(max(dot(r, uSunDir), 0.0), 60.0) * 0.6;
            // Blended over the bed already drawn: what's reflected, plus what
            // comes up through the water (its own colour where it's deep, the
            // bed's where it's shallow: that part is the bed showing through).
            murk *= mix(0.95, 1.0, outlet);
            ${LAKE.bohinj ? `#ifdef SHORE_MAP
            murk = mix(murk, 1.0, smoothstep(8.0, 14.0, off)); // (its bed isn't drawn further out)
            #endif` : ''}
            float a = 1.0 - (1.0 - fres) * (1.0 - murk);
            // (A soft edge where it meets the bank.)
            a *= smoothstep(0.0, 0.04, depth);
            vec3 col = (sky * fres + body * (1.0 - fres) * murk) * surfaceShade + uSunGlint * glint * sunGlint;
            outgoingLight = col / max(a, 0.001);
            diffuseColor.a = a;
          }
          #include <opaque_fragment>`);
    };
    mat.customProgramCacheKey = () => 'lakeWater';
    return addCloudShadows(mat);
  };
  waterGeo.translate(LAKE.x, LAKE.level, LAKE.z);
  const middle = LAKE.bohinj ? splitWater(waterGeo) : null;
  const sheet = (geometry, solid) => {
    const m = new Mesh(geometry, surface(solid));
    m.renderOrder = LAYER.water;
    m.receiveShadow = !!LAKE.bohinj; // (as the river it runs into does)
    m.userData.kind = 'water';
    return m;
  };
  const water = sheet(waterGeo, false);
  // (`middle` is drawn among the solid things: world.js puts it in order.)
  return { bed, water, ...(middle && { middle: sheet(middle, true) }) };
}

/**
 * Leave the lake's sheet only the squares along its shores; the ones well out
 * go in a sheet of their own (returned), and those all on land in neither.
 */
function splitWater(geo) {
  const p = geo.attributes.position;
  const all = geo.index.array;
  const [edge, out] = [[], []];
  for (let k = 0; k < all.length; k += 6) {
    const six = [...all.subarray(k, k + 6)];
    const [xs, zs] = [six.map((i) => p.getX(i)), six.map((i) => p.getZ(i))];
    const [x0, z0, x1, z1] = [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
    if (wellOut(x0, z0, x1, z1)) out.push(...six);
    else if (shoreDistance((x0 + x1) / 2, (z0 + z1) / 2) < 40) edge.push(...six);
  }
  const middle = new BufferGeometry();
  for (const [name, a] of Object.entries(geo.attributes)) middle.setAttribute(name, a);
  geo.setIndex(edge);
  middle.setIndex(out);
  for (const g of [geo, middle]) {
    g.boundingBox = new Box3();
    for (const i of g.index.array) g.boundingBox.expandByPoint(new Vector3().fromBufferAttribute(p, i));
    g.boundingSphere = g.boundingBox.getBoundingSphere(new Sphere());
  }
  return middle;
}

/**
 * Lake Bohinj's bed is the terrain grid's, whose cells meet the water in a
 * zigzag of steps. So the ground's shader leaves the edge out (ground.js),
 * and this draws it: the bank as it really lies (src/sim/bohinj.js
 * withShore), and just under the water a floor a hand deep. (Further in the
 * water's too murky to see how deep it is.)
 */
function makeShallows(groundTexture, bent) {
  const pos = [];
  const uv = [];
  const col = [];
  const index = [];
  const bank = []; // (its triangles)
  const skirts = [];
  const tint = new Color();
  const add = (x, y, z) => {
    pos.push(x, y, z);
    uv.push(0.5 + x / TERRAIN_SIZE, 0.5 - z / TERRAIN_SIZE);
    groundTint(x, z, y, tint).toArray(col, col.length);
    return pos.length / 3 - 1;
  };
  const C = 32;
  for (let x = LAKE.x - LAKE.rx - C; x < SHORE_FROM; x += C) for (let z = LAKE.z - LAKE.rz - C; z < LAKE.z + LAKE.rz + C; z += C) {
    const x1 = Math.min(x + C, SHORE_FROM);
    let near = Infinity;
    let far = -Infinity;
    for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) {
      const d = shoreDistance(x + ((x1 - x) * i) / 4, z + (C * j) / 4);
      near = Math.min(near, d);
      far = Math.max(far, d);
    }
    if (near < 8 && far > -22) {
      const [a, b, c, d] = [add(x, LAKE.level - WATERLINE, z), add(x, LAKE.level - WATERLINE, z + C), add(x1, LAKE.level - WATERLINE, z), add(x1, LAKE.level - WATERLINE, z + C)];
      index.push(a, b, c, c, b, d);
    }
    if (near > 44 || far < -8) continue;
    // The bank: 2 m squares, coarser down the lake.
    const n = x > -700 ? 16 : x > -1500 ? 8 : 4;
    const at = new Map();
    const corner = (i, j) => {
      const k = i * 64 + j;
      if (!at.has(k)) {
        const [px, pz] = [x + ((x1 - x) * i) / n, z + (C * j) / n];
        // (Lying just over the ground where it runs out.)
        // Never below the floor: a square reaching from the deep to dry land
        // would dip under it past the water's edge, where the floor stops,
        // leaving a slit with the sky showing through.
        const y = heightAt(px, pz) + 0.03 * Math.min(1, Math.max(0, shoreDistance(px, pz) - SHORE_WIDE + 2));
        at.set(k, add(px, Math.max(y, LAKE.level - WATERLINE + 0.004), pz));
      }
      return at.get(k);
    };
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const ds = [[i, j], [i + 1, j], [i, j + 1], [i + 1, j + 1]].map(([a, b]) => [x + ((x1 - x) * a) / n, z + (C * b) / n]);
      const off = ds.map(([a, b]) => shoreDistance(a, b));
      // (And one along its end by the bridge, on the ground's side of it.)
      if (i === n - 1 && x1 === SHORE_FROM) for (let k = 0; k < 4; k++) {
        const up = (f) => { const v = ds[1][1] + (ds[3][1] - ds[1][1]) * f; const y = gridSurfaceAt(x1, v); return [x1 + 0.03, y, y - 2, v]; };
        hang(pos, index, add, [up(k / 4), up((k + 1) / 4)], skirts);
      }
      if (Math.max(...off) < 0) continue;
      // (Past the bank, only where the ground there is still too low.)
      if (Math.min(...off) > SHORE_WIDE && ds.every(([a, b]) => heightAt(a, b) - gridSurfaceAt(a, b) < 0.01)) continue;
      const [a, b, c, d] = [corner(i, j), corner(i, j + 1), corner(i + 1, j), corner(i + 1, j + 1)];
      bank.push(a, b, c, c, b, d);
    }
  }
  // Along the water, where the bank is trimmed to the shoreline a step above
  // the lake's floor, and where the hillside takes over.
  // (Twice: down the lake the squares are big enough for the first to stray
  // over the line, and be trimmed off.)
  const [shore, inland] = [0.25, 1.4].map((at) => hangSkirts(pos, bank, add, shoreDistance, at, (y) => [y, Math.min(y, LAKE.level - WATERLINE) - 0.02]));
  const hillside = hangSkirts(pos, bank, add, shoreDistance, SHORE_WIDE, (y, x, z) => [Math.max(y, gridSurfaceAt(x, z)), Math.min(y, gridSurfaceAt(x, z)) - 1], (x) => (x > -300 ? 4 : 1));
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setIndex(index.concat(bank));
  g.computeVertexNormals();
  for (const list of [skirts, shore, inland, hillside]) for (const k of list) g.attributes.normal.setXYZ(k, 0, 1, 0); // (lit as the ground is)
  const mat = addTurfRelief(addGroundDetail(new MeshLambertMaterial({ map: groundTexture, vertexColors: true }), { alpine: true, shore: true, bent: bent ? { uniforms: waterUniforms, glsl: bentGlsl(rippleGlsl()) } : null }));
  const bed = new Mesh(g, addSnowCover(addCloudShadows(mat), { sparkle: true }));
  bed.receiveShadow = true;
  bed.userData.kind = 'terrain';
  bed.add(underlay());
  return bed;
}

/**
 * A sheet of earth just under the bank, all round. Seen nearly edge-on from
 * kilometres off, the meshes that meet at the water leave gaps narrower than a
 * pixel, which sparkle with the sky behind: this is what's behind them instead.
 */
function underlay() {
  const pos = [];
  const index = [];
  const C = 64;
  const y = LAKE.level - WATERLINE - 0.1;
  for (let x = LAKE.x - LAKE.rx - 2 * C; x < SHORE_FROM - C; x += C) for (let z = LAKE.z - LAKE.rz - 2 * C; z < LAKE.z + LAKE.rz + 2 * C; z += C) {
    let near = Infinity;
    let far = -Infinity;
    for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) {
      const d = shoreDistance(x + (C * i) / 4, z + (C * j) / 4);
      near = Math.min(near, d);
      far = Math.max(far, d);
    }
    if (near > 40 || far < -2) continue;
    const k = pos.length / 3;
    pos.push(x, y, z, x, y, z + C, x + C, y, z, x + C, y, z + C);
    index.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const mat = new MeshLambertMaterial({ color: new Color(0.3, 0.28, 0.2) });
  mat.onBeforeCompile = (shader) => {
    withShore(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vUnderlay;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vUnderlay = position.xz;
        gl_Position.z += min(2e-5 * gl_Position.w, 0.7 * max(0.0, gl_Position.w - gl_Position.z)); // (behind all the ground: ground.js SINK)`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vUnderlay;\n${LAKE_GLSL}`)
      .replace('#include <map_fragment>', 'if (shoreDistance(vUnderlay) < -1.0) discard; // (not under the lake: it would hide the deep)');
  };
  mat.customProgramCacheKey = () => 'lakeUnderlay';
  const sheet = new Mesh(g, addSnowCover(mat));
  sheet.raycast = () => {};
  return sheet;
}

function makeBed(half, groundTexture) {
  const seg = Math.ceil((half * 2) / (LAKE.alpine ? 3 : BED_STEP));

  // The bed and banks: the same ground material as the terrain (grass,
  // snow, cloud shadows), drawing only where the lake carves the ground.
  const bedGeo = new PlaneGeometry(half * 2, half * 2, seg, seg);
  bedGeo.rotateX(-Math.PI / 2);
  bedGeo.translate(LAKE.x, 0, LAKE.z);
  const p = bedGeo.attributes.position;
  const colors = new Float32Array(p.count * 3);
  const tint = new Color();
  for (let i = 0; i < p.count; i++) {
    p.setY(i, heightAt(p.getX(i), p.getZ(i)));
    groundTint(p.getX(i), p.getZ(i), p.getY(i), tint).toArray(colors, i * 3);
    if (LAKE.alpine) bedGeo.attributes.uv.setXY(i, .5 + p.getX(i) / TERRAIN_SIZE, .5 - p.getZ(i) / TERRAIN_SIZE);
  }
  bedGeo.setAttribute('color', new Float32BufferAttribute(colors, 3));
  bedGeo.computeVertexNormals();
  const bedDetail = addGroundDetail(new MeshLambertMaterial({ map: groundTexture, vertexColors: true }), { lakeBed: true, alpine: LAKE.alpine });
  const bedMat = addSnowCover(addCloudShadows(LAKE.alpine ? addTurfRelief(bedDetail) : bedDetail));
  const bed = new Mesh(bedGeo, bedMat);
  bed.receiveShadow = true;
  bed.userData.kind = 'terrain';

  return bed;
}
