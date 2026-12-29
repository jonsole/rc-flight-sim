// The slopes' surface: the ground's fine shape from the laser scan in the
// light on it, groomed snow on the pistes, wind-worked snow off them, and
// dark woods across the valley showing through theirs.
//
// Grooming follows each run. A map of the slopes holds, for every point, how
// far across its run it is (from the middle, along the run's own bends), so
// the corduroy and the edges of the snow cat's passes run down the piste
// whichever way it goes.
import { CanvasTexture, DataTexture, DataUtils, HalfFloatType, NoColorSpace, RGBAFormat } from 'three';
import { LOCATION, clubToWorld } from '../sim/location.js';
import { snowRelief } from './snowRelief.js';
import { FIELD_SNOW } from './snow.js';

const PASS = 5.2; // m: a snow cat's tiller
const REACH = 9; // m beyond a run's edge the map is filled in
const STEP = 2; // m a texel
const ALONG = 64; // m: how far along a run the map counts before starting again

/**
 * How far across its run (R), inside its edge (G, m; negative outside) and
 * along the run (B, m) each point is, and if it's fresh from the groomer (A). Where runs meet, the one it's furthest inside.
 */
export function pisteField(pistes, half) {
  const n = Math.round((2 * half) / STEP);
  const across = new Float32Array(n * n);
  const inside = new Float32Array(n * n).fill(-REACH);
  const along = new Float32Array(n * n);
  const fresh = new Uint8Array(n * n);
  for (const { path, first } of pistes) {
    // Nearest point of this run first, then against the other runs.
    const best = new Map();
    let gone = 0; // m along the run to this piece
    for (let i = 1; i < path.length; i++) {
      const [x0, z0, w0] = path[i - 1];
      const [x1, z1, w1] = path[i];
      const dx = x1 - x0;
      const dz = z1 - z0;
      const L2 = dx * dx + dz * dz;
      if (L2 < 1e-6) continue;
      const L = Math.sqrt(L2);
      const from = gone;
      gone += L;
      const r = Math.max(w0, w1) + REACH;
      const c0 = Math.max(0, Math.floor((Math.min(x0, x1) - r + half) / STEP));
      const c1 = Math.min(n - 1, Math.ceil((Math.max(x0, x1) + r + half) / STEP));
      const r0 = Math.max(0, Math.floor((Math.min(z0, z1) - r + half) / STEP));
      const r1 = Math.min(n - 1, Math.ceil((Math.max(z0, z1) + r + half) / STEP));
      for (let iz = r0; iz <= r1; iz++) {
        const pz = (iz + 0.5) * STEP - half - z0;
        for (let ix = c0; ix <= c1; ix++) {
          const px = (ix + 0.5) * STEP - half - x0;
          const t = Math.min(1, Math.max(0, (px * dx + pz * dz) / L2));
          const d = Math.hypot(px - t * dx, pz - t * dz);
          if (d > r) continue;
          const k = iz * n + ix;
          const old = best.get(k);
          if (old && old[0] <= d) continue;
          const side = (px * dz - pz * dx) / L; // across, signed
          // (Off the end of a run it goes straight on, not round in rings.)
          const end = (i === 1 && t === 0) || (i === path.length - 1 && t === 1);
          best.set(k, [d, end ? side : Math.sign(side) * d, w0 + (w1 - w0) * t - d,
            from + (end ? (px * dx + pz * dz) / L : t * L)]);
        }
      }
    }
    for (const [k, [, u, m, v]] of best) {
      // (`first`: groomed after the others, so over them.)
      if (m <= inside[k] && !(first && m > 0)) continue;
      inside[k] = m;
      across[k] = u;
      fresh[k] = first ? 1 : 0;
      along[k] = ((v % ALONG) + ALONG) % ALONG;
    }
  }
  return { n, across, inside, along, fresh };
}

/** @param {number} [sharp] how sharply the snow's relief is drawn at a glancing angle (texture anisotropy: it costs) */
export function slopeSurface(mat, ski, half, sharp = 4) {
  // (The strip is groomed too, straight along it, out over its lip, and not skied.)
  const strip = [-22, 20, 62, 92].map((s) => [...clubToWorld(s, 1), 15]);
  const { n, across, inside, along, fresh } = pisteField([...ski.pistes, { path: strip, first: true }], half);
  const data = new Uint16Array(n * n * 4);
  for (let i = 0; i < n * n; i++) {
    data[i * 4] = DataUtils.toHalfFloat(across[i]);
    data[i * 4 + 1] = DataUtils.toHalfFloat(inside[i]);
    data[i * 4 + 2] = DataUtils.toHalfFloat(along[i]);
    data[i * 4 + 3] = DataUtils.toHalfFloat(fresh[i]);
  }
  const field = new DataTexture(data, n, n, RGBAFormat, HalfFloatType);
  field.needsUpdate = true;
  const relief = LOCATION.data.reliefImage ? new CanvasTexture(LOCATION.data.reliefImage) : null;
  if (relief) {
    relief.colorSpace = NoColorSpace;
    relief.flipY = false;
    relief.anisotropy = 8;
  }
  const f = LOCATION.layout.flat;
  const num = (v) => v.toFixed(3);
  const made = num(LOCATION.layout.snowMade ?? 0);
  const prev = mat.onBeforeCompile;
  const key = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () => `${key ? key() : ''}|slopes`;
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    shader.uniforms.pisteField = { value: field };
    shader.uniforms.snowRelief = { value: snowRelief(sharp) };
    if (relief) shader.uniforms.slopeRelief = { value: relief };
    const swap = (from, to) => {
      if (!shader.fragmentShader.includes(from)) throw new Error(`slopeSurface: no "${from}" in the ground's shader`);
      shader.fragmentShader = shader.fragmentShader.replace(from, to);
    };
    // (Blended here, not by the sampler: that rounds the place to 1/256 of a
    // texel, 8 mm, which would make the ridges ragged.)
    const read = /* glsl */ `uniform highp sampler2D pisteField;
      // (The way along starts again now and then: b's as near a's as it goes.)
      vec4 pisteMix(vec4 a, vec4 b, float t) {
        b.z -= ${num(ALONG)} * floor((b.z - a.z) / ${num(ALONG)} + 0.5);
        return mix(a, b, t);
      }
      // The map at p, and which way (and how fast) \`across\` grows there.
      vec4 pisteAt(vec2 p, out vec2 over) {
        vec2 q = (p + ${num(half)}) / ${num(STEP)} - 0.5;
        ivec2 i = ivec2(floor(q));
        vec2 f = q - floor(q);
        #define PISTE(a, b) texelFetch(pisteField, clamp(i + ivec2(a, b), ivec2(0), ivec2(${n - 1})), 0)
        vec4 a = PISTE(0, 0), b = PISTE(1, 0), c = PISTE(0, 1), d = PISTE(1, 1);
        over = vec2(mix(b.x - a.x, d.x - c.x, f.y), mix(c.x - a.x, d.x - b.x, f.x)) / ${num(STEP)};
        return pisteMix(pisteMix(a, b, f.x), pisteMix(c, d, f.x), f.y);
      }
`;
    shader.fragmentShader = `${read}${relief ? 'uniform sampler2D slopeRelief;\n' : ''}` + shader.fragmentShader;
    // Which way the ground faces, metre by metre (the grid's triangles only
    // give its broad shape), except on the strip, levelled since.
    swap('#include <normal_fragment_begin>', /* glsl */ `#include <normal_fragment_begin>
      float slopeWoods = 0.0;
      float snowIce = 0.0;
      ${relief ? /* glsl */ `{
        vec2 at = vGroundWorld.xz;
        vec2 uv = at / ${num(2 * half)} + 0.5;
        vec2 rim = min(uv, 1.0 - uv) * ${num(2 * half)};
        float known = smoothstep(0.0, 120.0, min(rim.x, rim.y));
        vec3 r = texture2D(slopeRelief, uv).rgb;
        slopeWoods = r.b * known;
        ${f ? `vec2 out_ = max(max(vec2(${num(f.x0)}, ${num(f.z0)}) - at, at - vec2(${num(f.x1)}, ${num(f.z1)})), 0.0);
        known *= smoothstep(0.0, ${num(f.fade)}, length(out_));` : ''}
        vec2 lie = r.rg * 2.0 - 1.0;
        vec3 fine = normalize(vec3(lie.x, sqrt(max(0.02, 1.0 - dot(lie, lie))), lie.y));
        normal = normalize(mix(normal, mat3(viewMatrix) * fine, known));
      }` : ''}`);
    // The high faces are bare grey limestone; the photo, taken in summer
    // haze, has them green.
    swap('#include <normal_fragment_maps>', /* glsl */ `{
        vec3 upV0 = mat3(viewMatrix) * vec3(0.0, 1.0, 0.0);
        float level = dot(normal, upV0);
        float up1 = vGroundWorld.y;
        float bare = max(smoothstep(480.0, 760.0, up1), (1.0 - smoothstep(0.66, 0.86, level)) * smoothstep(120.0, 420.0, up1));
        float lum0 = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        float strata = gNoise(vec2(up1 / 17.0, (vGroundWorld.x + vGroundWorld.z) / 260.0)) * 0.5 + gNoise(vGroundWorld.xz / 41.0) * 0.5;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.355, 0.35) * (0.45 + 0.75 * strata) * (0.55 + 2.2 * lum0), bare * 0.9);
      }
      #include <normal_fragment_maps>`);
    // (Blades and clods don't show through deep snow.)
    swap('vec3 tilt = mat3(viewMatrix)', 'slope *= 0.1 + 0.9 * exposed; vec3 tilt = mat3(viewMatrix)');
    // (Here the snow has lumps of its own, below.)
    swap(FIELD_SNOW, '');
    // Made and pushed-about snow: the pistes stay white below the natural line.
    swap('vec2 sp = vSnowWorld.xz;', /* glsl */ `vec2 sp = vSnowWorld.xz;
          vec2 fuv = sp / ${num(2 * half)} + 0.5;
          vec2 over;
          vec4 run2 = pisteAt(sp, over);
          float onMap = step(abs(fuv.x - 0.5), 0.499) * step(abs(fuv.y - 0.5), 0.499);
          float edge = run2.y + 1.6 * (snNoise(sp / 5.0) - 0.5) + 0.7 * (snNoise(sp / 1.3 + 5.0) - 0.5);
          float run = smoothstep(-0.35, 0.35, edge) * onMap;`);
    swap('float eff = vSnowWorld.y + uSnowAspect * north + rag;', `float eff = vSnowWorld.y + uSnowAspect * north + rag;
            eff = mix(eff, vSnowWorld.y + ${made} + 0.25 * rag, run);`);
    swap('vec3 snowCol = snowColour(sp, n);', /* glsl */ `
          vec2 dsx = dFdx(sp), dsy = dFdy(sp);
          #define RELIEF(uv, dx, dy) textureGrad(snowRelief, uv, dx, dy)
          // (Each size of lump turned its own way, so the patch's repeats
          // don't line up: g * R turns a slope back.)
          const mat2 R1 = mat2(0.92, 0.39, -0.39, 0.92), R2 = mat2(0.55, -0.835, 0.835, 0.55);
          vec4 lumps = RELIEF(R1 * sp / 2.3, R1 * dsx / 2.3, R1 * dsy / 2.3);
          vec2 lumpLean = (lumps.rg - 0.502) * R1;
          // Off piste: blown into long low ridges down the wind, with
          // smooth drifts between crusted, lumpy ground; blue in the
          // hollows, cut up by skis near the runs; trodden under trees.
          const vec2 RIDGE = vec2(15.0, 4.2);
          vec4 swell = RELIEF(R1 * sp.yx / 71.0, R1 * dsx.yx / 71.0, R1 * dsy.yx / 71.0);
          float cut = smoothstep(-10.0, -1.0, run2.y) * onMap;
          vec3 wild = vec3(0.0);
          vec2 bump = vec2(0.0);
          if (run < 1.0) {
          vec4 ridges = RELIEF(R2 * sp / RIDGE, R2 * dsx / RIDGE, R2 * dsy / RIDGE);
          float crust = max(0.8 * cut, smoothstep(0.36, 0.60, swell.b));
          float low = 0.5 * lumps.b * crust + 0.35 * ridges.b + 0.3 * swell.b;
          wild = mix(vec3(0.80, 0.87, 0.97), vec3(1.06, 1.06, 1.07), smoothstep(0.18, 0.46, low));
          wild *= mix(vec3(1.0), vec3(0.74, 0.79, 0.86), slopeWoods * 0.8);
          bump = lumpLean * (0.25 + 0.75 * crust) + ((ridges.rg - 0.502) * vec2(0.28, 1.0)) * R2 * 0.8
                    + (((swell.rg - 0.502) * R1).yx) * 0.35;
          }
          // On piste: across the run, u metres from its middle, and v
          // metres along it (round again every ${ALONG} m).
          vec3 packed = vec3(0.0);
          vec2 comb = vec2(0.0), pushed = vec2(0.0);
          float wu = fwidth(run2.x);
          float lane = run2.x / ${num(PASS)} + 0.5 + 0.02 * snNoise(sp / 11.0);
          if (run > 0.0) {
          float u = run2.x;
          float v = run2.z;
          // (Where two runs' passes meet it isn't a distance: no ridges there.)
          float steady = 1.0 - smoothstep(0.12, 0.45, abs(length(over) - 1.0));
          vec2 down = vec2(-over.y, over.x);
          vec2 dux = vec2(dot(dsx, over), dot(dsx, down)), duy = vec2(dot(dsy, over), dot(dsy, down));
          float ridge = sin(u * 74.0) * (1.0 - smoothstep(0.012, 0.045, wu)) * steady;
          // Each pass a shade lighter or darker (combed up the hill or down
          // it), with a low bank of snow left along its edge.
          float way = (mod(floor(lane), 2.0) - 0.5) * (1.0 - smoothstep(0.8, 3.5, wu)) * steady;
          float seam = (1.0 - smoothstep(0.02, 0.05 + wu / ${num(PASS)}, min(fract(lane), 1.0 - fract(lane)))) * (1.0 - smoothstep(0.25, 1.8, wu)) * steady;
          // Skied: long streaks down the run, scraped hard and shiny, with
          // the loose snow lying in rough tongues between them. Most down
          // the middle; the grooming still shows at the sides.
          vec2 L0 = vec2(23.0, 64.0), L1 = vec2(4.3, 32.0), L2 = vec2(1.15, 16.0);
          vec2 uv = vec2(u, v);
          vec4 broad = RELIEF(uv / L0, dux / L0, duy / L0);
          vec4 long1 = RELIEF(uv / L1 + 0.31, dux / L1, duy / L1);
          vec4 long2 = RELIEF(uv / L2 + 0.67, dux / L2, duy / L2);
          float worn = smoothstep(0.30, 0.50, broad.b + 0.03 * min(run2.y, 5.0) - 0.05) * smoothstep(0.3, 4.0, run2.y) * steady * (1.0 - 0.85 * run2.w);
          float tongues = 0.55 * long1.b + 0.45 * long2.b + 0.25 * (lumps.b - 0.43);
          float loose = smoothstep(0.30, 0.56, tongues);
          float ice = worn * (1.0 - loose) * smoothstep(0.55, 0.40, broad.b + 0.4 * (long1.b - 0.43));
          ridge *= 1.0 - 0.92 * worn;
          vec3 combed = vec3(1.02, 1.03, 1.05) * (1.0 + 0.07 * way - 0.15 * seam + 0.09 * ridge);
          vec3 skied = mix(vec3(0.85, 0.91, 0.99), vec3(1.07, 1.07, 1.08), loose);
          packed = mix(combed, skied, worn);
          comb = over * (cos(u * 74.0) * 0.36 * (1.0 - smoothstep(0.012, 0.045, wu)) * steady * (1.0 - 0.92 * worn));
          comb += worn * (lumpLean * 0.55 * loose + over * ((long1.r - 0.502) * 0.35 + (long2.r - 0.502) * 0.45));
          comb += lumpLean * 0.12;
          // The edge: snow pushed off the run lies in a rough bank along it.
          float x = (edge + 0.5) / 1.2;
          float bank = exp(-x * x) * onMap * (0.35 + 0.9 * swell.b) * steady;
          pushed = -sign(u) * over * (-0.6 * x) * bank + lumpLean * 1.5 * bank;
          packed = mix(packed, vec3(1.04), 0.4 * bank);
          snowIce = ice * run * s;
          }
          // Bare rock where it's too steep to hold any.
          vec3 snowCol = mix(wild, packed, run);
          vec2 lean = (mix(bump, comb, run) + pushed) * s;
          vec3 leanV = mat3(viewMatrix) * vec3(-lean.x, 0.0, -lean.y);
          normal = normalize(normal + leanV - normal * dot(leanV, normal));
          // Across the valley the woods stand dark over the snow (the photo
          // shows where): white fields and clearings, dark forest.
          vec2 rim2 = min(fuv, 1.0 - fuv) * ${num(2 * half)};
          float away = 1.0 - smoothstep(0.0, 200.0, min(rim2.x, rim2.y));
          float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
          // (Near by, not up to the map's edge, where the trees themselves are
          // drawn, nor above the tree line, about 1750 m: what's dark in the
          // photo there is brown heath, as round the top stations.)
          float beyond = 1.0 - smoothstep(-60.0, 0.0, min(rim2.x, rim2.y));
          float treeless = max(1.0 - beyond, smoothstep(330.0, 460.0, vSnowWorld.y))
                         * (1.0 - smoothstep(500.0, 1500.0, length(vSnowWorld - cameraPosition)));
          float forest = (1.0 - smoothstep(0.035, 0.085, lum)) * beyond * (1.0 - treeless) * (1.0 - smoothstep(620.0, 760.0, vSnowWorld.y));
          #ifdef FAR_GROUND
          farWood *= (1.0 - run) * (1.0 - treeless); // (nor is a piste ever woods)
          #endif
          // Ground too steep to hold snow: dead grass and earth, not summer's green.
          diffuseColor.rgb = mix(diffuseColor.rgb, lum * vec3(0.98, 0.88, 0.74), away * smoothstep(-60.0, 60.0, vSnowWorld.y - uSnowLine) * step(uSnowLine, 9e4));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045, 0.062, 0.058) + 0.35 * lum, forest * smoothstep(0.0, 0.3, snowHere));
          s *= 1.0 - 0.80 * forest;`);
    // Hard scraped snow shines: the sun's glare off it, looking towards the
    // sun, and the sky at a glancing angle. Soft snow only a broad gleam.
    swap('#include <opaque_fragment>', /* glsl */ `#if NUM_DIR_LIGHTS > 0
        if (snowMask > 0.01) {
          vec3 eyeRay = normalize(vViewPosition);
          vec3 sunRay2 = directionalLights[0].direction;
          vec3 sunCol = directionalLights[0].color;
          // (How much of the sun's light gets here: the shadows on it.)
          float full = RECIPROCAL_PI * diffuseColor.g * sunCol.g * max(dot(normal, sunRay2), 0.03);
          float open = clamp(reflectedLight.directDiffuse.g / max(full, 1e-4), 0.0, 1.0) * smoothstep(0.0, 0.05, dot(normal, sunRay2));
          float nh = max(dot(normal, normalize(eyeRay + sunRay2)), 0.0);
          float graze = pow(1.0 - clamp(dot(normal, eyeRay), 0.0, 1.0), 5.0);
          outgoingLight += snowMask * open * sunCol * (0.035 * pow(nh, 9.0) + snowIce * (0.05 + 0.5 * graze) * 2.2 * pow(nh, 70.0));
          #if NUM_HEMI_LIGHTS > 0
            outgoingLight += snowIce * (0.02 + 0.35 * graze) * hemisphereLights[0].skyColor * 0.5;
          #endif
        }
      #endif
      #include <opaque_fragment>`);
  };
  return mat;
}
