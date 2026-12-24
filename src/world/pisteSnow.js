// The slopes' surface: the ground's fine shape from the laser scan in the
// light on it, groomed snow on the pistes, wind-worked snow off them, and
// dark woods across the valley showing through theirs.
//
// Grooming follows each run. A map of the slopes holds, for every point, how
// far across its run it is (from the middle, along the run's own bends), so
// the corduroy and the edges of the snow cat's passes run down the piste
// whichever way it goes.
import { CanvasTexture, DataTexture, DataUtils, HalfFloatType, NoColorSpace, RGFormat } from 'three';
import { LOCATION, clubToWorld } from '../sim/location.js';

const PASS = 5.2; // m: a snow cat's tiller
const REACH = 9; // m beyond a run's edge the map is filled in
const STEP = 2; // m a texel

/**
 * How far across its run (R) and inside its edge (G, m; negative outside)
 * each point is. Where runs meet, the one it's furthest inside.
 */
export function pisteField(pistes, half) {
  const n = Math.round((2 * half) / STEP);
  const across = new Float32Array(n * n);
  const inside = new Float32Array(n * n).fill(-REACH);
  for (const { path, first } of pistes) {
    // Nearest point of this run first, then against the other runs.
    const best = new Map();
    for (let i = 1; i < path.length; i++) {
      const [x0, z0, w0] = path[i - 1];
      const [x1, z1, w1] = path[i];
      const dx = x1 - x0;
      const dz = z1 - z0;
      const L2 = dx * dx + dz * dz;
      if (L2 < 1e-6) continue;
      const L = Math.sqrt(L2);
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
          best.set(k, [d, end ? side : Math.sign(side) * d, w0 + (w1 - w0) * t - d]);
        }
      }
    }
    for (const [k, [, u, m]] of best) {
      // (`first`: groomed after the others, so over them.)
      if (m <= inside[k] && !(first && m > 0)) continue;
      inside[k] = m;
      across[k] = u;
    }
  }
  return { n, across, inside };
}

export function slopeSurface(mat, ski, half) {
  // (The strip is groomed too, straight along it, out over its lip.)
  const strip = [-22, 20, 62, 92].map((s) => [...clubToWorld(s, 1), 15]);
  const { n, across, inside } = pisteField([...ski.pistes, { path: strip, first: true }], half);
  const data = new Uint16Array(n * n * 2);
  for (let i = 0; i < n * n; i++) {
    data[i * 2] = DataUtils.toHalfFloat(across[i]);
    data[i * 2 + 1] = DataUtils.toHalfFloat(inside[i]);
  }
  const field = new DataTexture(data, n, n, RGFormat, HalfFloatType);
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
    if (relief) shader.uniforms.slopeRelief = { value: relief };
    const swap = (from, to) => {
      if (!shader.fragmentShader.includes(from)) throw new Error(`slopeSurface: no "${from}" in the ground's shader`);
      shader.fragmentShader = shader.fragmentShader.replace(from, to);
    };
    // (Blended here, not by the sampler: that rounds the place to 1/256 of a
    // texel, 8 mm, which would make the ridges ragged.)
    const read = /* glsl */ `uniform highp sampler2D pisteField;
      vec2 pisteAt(vec2 p) {
        vec2 q = (p + ${num(half)}) / ${num(STEP)} - 0.5;
        ivec2 i = ivec2(floor(q));
        vec2 f = q - floor(q);
        #define PISTE(a, b) texelFetch(pisteField, clamp(i + ivec2(a, b), ivec2(0), ivec2(${n - 1})), 0).rg
        return mix(mix(PISTE(0, 0), PISTE(1, 0), f.x), mix(PISTE(0, 1), PISTE(1, 1), f.x), f.y);
      }
`;
    shader.fragmentShader = `${read}${relief ? 'uniform sampler2D slopeRelief;\n' : ''}` + shader.fragmentShader;
    // Which way the ground faces, metre by metre (the grid's triangles only
    // give its broad shape), except on the strip, levelled since.
    swap('#include <normal_fragment_begin>', /* glsl */ `#include <normal_fragment_begin>
      float slopeWoods = 0.0;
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
    // Made and pushed-about snow: the pistes stay white below the natural line.
    swap('vec2 sp = vSnowWorld.xz;', /* glsl */ `vec2 sp = vSnowWorld.xz;
          vec2 fuv = sp / ${num(2 * half)} + 0.5;
          vec2 run2 = pisteAt(sp);
          float onMap = step(abs(fuv.x - 0.5), 0.499) * step(abs(fuv.y - 0.5), 0.499);
          float edge = run2.y + 1.6 * (snNoise(sp / 5.0) - 0.5) + 0.7 * (snNoise(sp / 1.3 + 5.0) - 0.5);
          float run = smoothstep(-0.35, 0.35, edge) * onMap;`);
    swap('float eff = vSnowWorld.y + uSnowAspect * north + rag;', `float eff = vSnowWorld.y + uSnowAspect * north + rag;
            eff = mix(eff, vSnowWorld.y + ${made} + 0.25 * rag, run);`);
    swap('vec3 snowCol = snowColour(sp, n);', /* glsl */ `
          float dist = distance(cameraPosition, vSnowWorld);
          // Off piste: wind-packed, rippled and drifted, bluer in the hollows,
          // cut up by skis near the runs; trodden and littered under trees.
          vec2 wind2 = mat2(0.92, 0.39, -0.39, 0.92) * sp;
          float drift = snNoise(wind2 / vec2(9.0, 3.6)) * 0.6 + snNoise(wind2 / vec2(2.6, 0.9) + 7.0) * 0.4;
          vec3 wild = vec3(1.0, 1.035, 1.10) * (0.92 + 0.09 * drift) * (0.95 + 0.05 * snNoise(sp / 0.35));
          wild *= mix(vec3(1.0), vec3(0.62, 0.68, 0.76), slopeWoods * 0.8);
          float cut = smoothstep(-9.0, -1.0, run2.y) * onMap;
          vec2 bump = vec2(0.0);
          float closeUp = 1.0 - smoothstep(35.0, 150.0, dist);
          if (closeUp > 0.0) {
            const float e2 = 0.22;
            vec2 q = wind2 / vec2(1.9, 0.75);
            float b0 = snNoise(q) + 0.5 * cut * snNoise(sp / 0.8);
            bump = vec2(snNoise(q + vec2(e2, 0.0)) + 0.5 * cut * snNoise((sp + vec2(e2, 0.0)) / 0.8) - b0,
                        snNoise(q + vec2(0.0, e2)) + 0.5 * cut * snNoise((sp + vec2(0.0, e2)) / 0.8) - b0) * (0.4 + 0.3 * cut) * closeUp;
          }
          // On piste: across the run, u metres from its middle.
          float u = run2.x;
          vec2 tx = vec2(${num(STEP)}, 0.0);
          vec2 over = vec2(pisteAt(sp + tx).r - pisteAt(sp - tx).r,
                           pisteAt(sp + tx.yx).r - pisteAt(sp - tx.yx).r) / ${num(2 * STEP)};
          // (Where two runs' passes meet it isn't a distance: no ridges there.)
          float steady = 1.0 - smoothstep(0.12, 0.45, abs(length(over) - 1.0));
          float wu = fwidth(u);
          float lane = u / ${num(PASS)} + 0.5 + 0.02 * snNoise(sp / 11.0);
          float ridge = sin(u * 74.0) * (1.0 - smoothstep(0.012, 0.045, wu)) * steady;
          // Each pass a shade lighter or darker (combed up the hill or down
          // it), with a low bank of snow left along its edge.
          float way = (mod(floor(lane), 2.0) - 0.5) * (1.0 - smoothstep(0.8, 3.5, wu)) * steady;
          float seam = (1.0 - smoothstep(0.02, 0.05 + wu / ${num(PASS)}, min(fract(lane), 1.0 - fract(lane)))) * (1.0 - smoothstep(0.25, 1.8, wu)) * steady;
          // Skied: smoother and scraped down the middle of the run, with loose
          // snow pushed out to the sides.
          float worn = smoothstep(0.52, 0.86, snNoise(vec2(u / 5.0, dot(sp, vec2(-over.y, over.x)) / 26.0))) * smoothstep(0.0, 7.0, run2.y);
          ridge *= 1.0 - 0.75 * worn;
          vec3 packed = vec3(1.09, 1.11, 1.15) * (1.0 + 0.07 * way - 0.17 * seam - 0.05 * worn + 0.09 * ridge) * (0.97 + 0.03 * n);
          vec2 comb = over * (cos(u * 74.0) * 0.36 * (1.0 - smoothstep(0.012, 0.045, wu)) * steady * (1.0 - 0.75 * worn));
          // Bare rock where it's too steep to hold any.
          vec3 snowCol = mix(wild, packed, run);
          vec2 lean = mix(bump, comb, run) * s;
          vec3 leanV = mat3(viewMatrix) * vec3(-lean.x, 0.0, -lean.y);
          normal = normalize(normal + leanV - normal * dot(leanV, normal));
          // Across the valley the woods stand dark over the snow (the photo
          // shows where): white fields and clearings, dark forest.
          vec2 rim2 = min(fuv, 1.0 - fuv) * ${num(2 * half)};
          float away = 1.0 - smoothstep(0.0, 200.0, min(rim2.x, rim2.y));
          float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
          float forest = (1.0 - smoothstep(0.035, 0.085, lum)) * away * (1.0 - smoothstep(620.0, 760.0, vSnowWorld.y));
          // Ground too steep to hold snow: dead grass and earth, not summer's green.
          diffuseColor.rgb = mix(diffuseColor.rgb, lum * vec3(0.98, 0.88, 0.74), away * smoothstep(-60.0, 60.0, vSnowWorld.y - uSnowLine) * step(uSnowLine, 9e4));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.045, 0.062, 0.058) + 0.35 * lum, forest * smoothstep(0.0, 0.3, snowHere));
          s *= 1.0 - 0.80 * forest;`);
  };
  return mat;
}
