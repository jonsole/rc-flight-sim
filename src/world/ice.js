// The ice on the lakes, ponds and rivers (src/sim/ice.js says where), a sheet
// just over the water: snowy and white by the bank, then grey, then thin and
// dark towards its edge, which has cracked into floes with water between them.
// The mesh covers everywhere it could ever reach, and the shader cuts it to how
// far it has come, so nothing is made afresh as the winter goes on.
import { BufferGeometry, Float32BufferAttribute, Mesh, MeshLambertMaterial } from 'three';
import { LAKE } from '../sim/lake.js';
import { LOCATION } from '../sim/location.js';
import { iceAt } from '../sim/ice.js';
import { STEP } from '../sim/ponds.js';
import { RIVER, stations } from '../sim/routes.js';
import { addCloudShadows, WATER_SHADE_GLSL } from './clouds.js';
import { LAYER } from './layers.js';
import { SNOW_GLSL, SNOW_LIGHT, snowUniforms } from './snow.js';
import { waterUniforms } from './water.js';

export const iceUniforms = { uIce: { value: 0 } };

// What it's like at a spot (p, world xz, m), for anything that shows it: it
// and the tracks in its snow (snowTracks.js). `ice`: m from the bank, and how
// far out it comes at its most. Needs SNOW_GLSL, uIce, uSnow and uSnowLine.
export const ICE_GLSL = /* glsl */ `
// How far in from its edge (m).
float iceIn(vec2 ice) {
  return uIce * ice.y - ice.x - 3.0 * (1.0 - smoothstep(0.3, 2.5, ice.y)); // (none where it's kept open)
}
// (A river's narrow shelf is as thick by its bank.)
float iceWide(vec2 ice) { return min(1.0, ice.y / 13.0); }
// Thicker further in: black and clear, then grey, then white with the air in
// it and with old slush. (a: how thick, 0-1.)
vec4 iceColour(vec2 p, float in_, float wide) {
  float grey = snNoise(p / 6.3 + 5.0) * 0.6 + snNoise(p / 1.7 + 8.0) * 0.25 + snNoise(p / 0.45) * 0.15;
  float thick = smoothstep(0.0, 9.0 * wide, in_ + 5.0 * wide * (grey - 0.5));
  vec3 colour = mix(vec3(0.045, 0.085, 0.09), vec3(0.32, 0.4, 0.43), thick);
  return vec4(mix(colour, vec3(0.62, 0.68, 0.71), smoothstep(0.5, 0.75, grey) * thick * 0.8), thick);
}
// Snow on it: the wind scours it off in places, and the newest ice at the
// edge has had none yet. (Its pattern, how much lies there 0-1.)
vec2 iceSnowOn(vec3 p, float in_, float wide) {
  float here = max(uSnow, smoothstep(uSnowLine - 60.0, uSnowLine + 60.0, p.y));
  float n = snPatch(p.xz * 1.3 + 71.0);
  float t = snowThreshold(here * 0.62 * smoothstep(0.5, 8.0 * wide, in_));
  float soft = max(0.05, 1.5 * fwidth(n));
  return vec2(n, smoothstep(t - soft, t + soft, n));
}`;

export const RAISED = 0.02; // m over the water (which writes no depth: it can't flicker)
const NEAR = 260; // m from the middle of the field: finer to here

/** The sheet, or null where there's no water. */
export function makeIce() {
  const pos = [];
  const ice = [];
  const index = [];
  const at = {};
  const known = new Map();
  /** The point at (x, z), or null where there's no water near. */
  const point = (x, z) => {
    const key = `${Math.round(x * 20)},${Math.round(z * 20)}`;
    let p = known.get(key);
    if (p === undefined) known.set(key, p = iceAt(x, z, at) ? { x, y: at.level + RAISED, z, inside: at.inside, reach: at.reach, k: -1 } : null);
    return p;
  };
  const used = (p) => {
    if (p.k < 0) {
      p.k = pos.length / 3;
      pos.push(p.x, p.y, p.z);
      ice.push(p.inside, p.reach);
    }
    return p.k;
  };
  const quad = (a, b, c, d) => {
    const q = [a, b, c, d];
    if (q.includes(null)) return;
    // (Any water in it that could freeze?)
    // (Well up the bank, whose ground hides it: some shelve very gently.)
    if (q.every((p) => p.inside < -6) || q.every((p) => p.inside > p.reach + 3)) return;
    const [i, j, k, l] = q.map(used);
    index.push(i, j, k, k, j, l);
  };
  const cells = (x0, z0, x1, z1, size) => {
    for (let x = x0; x < x1 - 1e-6; x += size) for (let z = z0; z < z1 - 1e-6; z += size) {
      quad(point(x, z), point(x, z + size), point(x + size, z), point(x + size, z + size));
    }
  };
  /** Over a lake's extent: in blocks, finer near the field (or `size` m squares all over). */
  const cover = (x0, z0, x1, z1, size) => {
    const B = 32;
    for (let x = Math.floor(x0 / B) * B; x < x1; x += B) for (let z = Math.floor(z0 / B) * B; z < z1; z += B) {
      const near = Math.max(Math.abs(x + B / 2), Math.abs(z + B / 2)) < NEAR;
      cells(x, z, x + B, z + B, size ?? (near ? 4 : 10 + 2 / 3));
    }
  };
  if (LAKE?.bohinj) cover(LAKE.x - LAKE.rx, LAKE.z - LAKE.rz, 0, LAKE.z + LAKE.rz);
  else if (LAKE) {
    const half = 1.3 * Math.max(LAKE.rx, LAKE.rz);
    cover(LAKE.x - half, LAKE.z - half, LAKE.x + half, LAKE.z + half);
  }
  for (const { pts } of LOCATION.data?.lakes ?? []) {
    const [xs, zs] = [pts.filter((_, i) => i % 2 === 0), pts.filter((_, i) => i % 2)];
    cover(Math.min(...xs) - 4, Math.min(...zs) - 4, Math.max(...xs) + 4, Math.max(...zs) + 4, STEP); // (as their shores are mapped)
  }
  // Down both banks of the river.
  if (RIVER) {
    const OUT = [-1.2, 0.3, 1.2, 2.2, 3.4, 5, 7, 9.5, 12.5, 16];
    for (const side of [1, -1]) {
      let last = null;
      for (const o of stations(2, () => true)) {
        if (o.x === undefined) { last = null; continue; }
        const w = side > 0 ? o.left : o.right;
        const row = OUT.map((d) => {
          const u = side * (w - Math.min(d, w));
          return point(o.x + o.dz * u, o.z - o.dx * u);
        });
        if (last) for (let i = 1; i < row.length; i++) {
          if (side > 0) quad(last[i - 1], last[i], row[i - 1], row[i]);
          else quad(last[i], last[i - 1], row[i], row[i - 1]);
        }
        last = row;
      }
    }
  }
  if (!index.length) return null;
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('ice', new Float32BufferAttribute(ice, 2));
  g.setIndex(index);
  const mesh = new Mesh(g, material());
  mesh.renderOrder = LAYER.ice;
  mesh.receiveShadow = true;
  mesh.userData.kind = 'water';
  return mesh;
}

function material() {
  const mat = new MeshLambertMaterial({ transparent: true, depthWrite: false });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, waterUniforms, iceUniforms, { uSnow: snowUniforms.uSnow, uSnowLine: snowUniforms.uSnowLine });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 ice;\nvarying vec2 vIce;\nvarying vec3 vIceWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvIce = ice; vIceWorld = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying vec2 vIce; // (m from the bank; how far out the ice comes at its most)
        varying vec3 vIceWorld;
        uniform float uIce, uSnow, uSnowLine;
        uniform vec3 uSkyHorizon, uSkyZenith, uSunDir, uSunGlint, uTreeLine;
        ${SNOW_GLSL}
        ${ICE_GLSL}
        // Broken plates about 1 across: (how far p is from the crack round
        // its own, that one's number 0-1).
        vec2 icePlates(vec2 p) {
          vec2 i = floor(p), f = p - i;
          vec2 mine = vec2(0.0), at = vec2(0.0);
          float best = 9.0;
          for (int a = -1; a <= 1; a++) for (int b = -1; b <= 1; b++) {
            vec2 c = vec2(float(a), float(b));
            vec2 to = c + 0.15 + 0.7 * vec2(snHash(i + c), snHash(i + c + 41.7)) - f;
            float d = dot(to, to);
            if (d < best) { best = d; mine = c; at = to; }
          }
          float edge = 9.0;
          for (int a = -2; a <= 2; a++) for (int b = -2; b <= 2; b++) {
            vec2 c = mine + vec2(float(a), float(b));
            vec2 to = c + 0.15 + 0.7 * vec2(snHash(i + c), snHash(i + c + 41.7)) - f;
            vec2 apart = to - at;
            if (dot(apart, apart) > 1e-4) edge = min(edge, dot(0.5 * (at + to), normalize(apart)));
          }
          return vec2(edge, snHash(i + mine + 17.3));
        }
        float iceSnow, iceClear;`)
      .replace('#include <color_fragment>', /* glsl */ `#include <color_fragment>
        float snowMask = 0.0;
        {
          vec2 xz = vIceWorld.xz;
          vec2 fw = fwidth(xz);
          float pf = max(fw.x, fw.y); // m to a pixel
          float in_ = iceIn(vIce); // m in from the edge
          if (in_ < -2.5) discard;
          // The edge: floes about two metres across, each there or not, and
          // water between them that closes up further in.
          float a = smoothstep(-0.9, 0.9, in_ + 1.6 * (snNoise(xz / 1.9 + 3.0) - 0.5));
          float detail = 1.0 - smoothstep(0.15, 0.7, pf);
          if (detail > 0.0 && in_ < 5.0) {
            vec2 floe = icePlates((xz + 0.5 * vec2(snNoise(xz / 0.9), snNoise(xz / 0.9 + 9.0))) / 2.1);
            float there = smoothstep(-0.12, 0.12, in_ + 3.0 * (floe.y - 0.5));
            float gap = 0.075 * (1.0 - smoothstep(0.0, 4.5, in_));
            float px = pf / 2.1;
            there *= smoothstep(gap - px, gap + px + 0.004, floe.x);
            a = mix(a, there, detail);
          }
          if (a < 0.01) discard;
          float wide = iceWide(vIce);
          vec4 bareIce = iceColour(xz, in_, wide);
          vec3 colour = bareIce.rgb;
          float thick = bareIce.a;
          // White cracks running through it, long and fine.
          if (pf < 0.35) {
            vec2 bent = xz + 1.4 * vec2(snNoise(xz / 3.7 + 21.0), snNoise(xz / 3.7 + 33.0));
            float w = 0.02 + 0.6 * pf;
            float crack = 1.0 - smoothstep(0.0, w, 7.5 * icePlates(bent / 7.5).x);
            colour = mix(colour, vec3(0.78, 0.84, 0.87), crack * 0.6 * min(1.0, 0.025 / w * 2.0) * smoothstep(0.5, 3.0, in_));
          }
          vec2 lies = iceSnowOn(vIceWorld, in_, wide);
          iceSnow = lies.y;
          snowMask = iceSnow;
          diffuseColor.rgb = mix(colour, snowColour(xz, lies.x), iceSnow);
          iceClear = (1.0 - iceSnow) * (1.0 - 0.6 * thick);
          diffuseColor.a = a * mix(mix(0.72, 0.97, thick), 1.0, iceSnow);
        }`)
      .replace('#include <opaque_fragment>', /* glsl */ `
        ${SNOW_LIGHT}
        {
          // Where it's bare it shines: the sky, the trees round the banks and
          // the sun, blurred by its unevenness.
          vec3 p = vIceWorld;
          vec3 v = normalize(cameraPosition - p);
          vec2 slope = 0.05 * (vec2(snNoise(p.xz / 1.1), snNoise(p.xz / 1.1 + 19.0)) - 0.5);
          vec3 nIce = normalize(vec3(-slope.x, 1.0, -slope.y));
          ${WATER_SHADE_GLSL}
          float fres = 0.03 + 0.97 * pow(1.0 - max(dot(nIce, v), 0.02), 5.0);
          vec3 r = reflect(-v, nIce);
          vec3 sky = mix(uSkyHorizon, uSkyZenith, smoothstep(0.0, 0.6, r.y));
          sky = mix(uTreeLine, sky, smoothstep(0.02, 0.16, r.y));
          float spec = max(dot(r, uSunDir), 0.0);
          float shine = 0.85 * iceClear;
          outgoingLight = mix(outgoingLight, sky * surfaceShade, fres * shine)
            + uSunGlint * sunGlint * (pow(spec, 300.0) * 9.0 + pow(spec, 40.0) * 0.35) * shine;
          diffuseColor.a = mix(diffuseColor.a, 1.0, fres * shine * step(0.01, diffuseColor.a) * smoothstep(0.3, 0.7, diffuseColor.a));
        }
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => 'ice';
  return addCloudShadows(mat);
}
