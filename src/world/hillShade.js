// Hills between a place and the sun. A map over the terrain of how high their
// shadow reaches there (m), worked out again when the sun moves: the ground,
// trees, buildings and snow below that height get no direct sun, so a wood
// on a shaded slope is as dark as the snow it stands in.
// (The scenery's shadow map, shadows.js, covers the trees and buildings near
// the field, not the mountains.)
import { DataTexture, DataUtils, HalfFloatType, LinearFilter, RGFormat, Vector2, Vector3 } from 'three';
import { TERRAIN_SIZE, gridSurfaceAt } from '../sim/terrain.js';

const N = 512;
const CLEAR = 80; // m: this far below the ground is as good as nowhere
const NEAR = 3000; // m across: a finer map round the field

const data = new Uint16Array(2 * N * N).fill(DataUtils.toHalfFloat(-1000));
const map = new DataTexture(data, N, N, RGFormat, HalfFloatType); // (all over, near the field)
map.minFilter = map.magFilter = LinearFilter;
map.needsUpdate = true;

export const hillUniforms = { hillMap: { value: map }, hillScale: { value: new Vector2(1 / TERRAIN_SIZE, 1 / NEAR) } };

/** (GLSL) hillSun(p), p in m: -1 or less in the hills' shadow .. 0 or more clear of it. */
export const HILL_GLSL = /* glsl */ `
uniform sampler2D hillMap;
uniform vec2 hillScale;
float hillSun(vec3 p) {
  float wide = (p.y - texture2D(hillMap, p.xz * hillScale.x + 0.5).r) / 8.0;
  vec2 at = p.xz * hillScale.y;
  float near = 1.0 - smoothstep(0.42, 0.49, max(abs(at.x), abs(at.y)));
  return near > 0.0 ? mix(wide, (p.y - texture2D(hillMap, at + 0.5).g) / 2.0, near) : wide;
}
`;

/**
 * How high the shadow of the hills reaches at each cell of an n x n map.
 * @param {ArrayLike<number>} h  ground heights
 * @param {number} cell     m between them
 * @param {{ x, y, z }} sun unit vector towards the sun
 * @param {(i, j) => number} from  the shadow coming in over the map's edge
 */
export function hillShadow(h, n, cell, sun, out = new Float32Array(n * n), from = () => -1e4) {
  const flat = Math.hypot(sun.x, sun.z);
  if (flat < 1e-4) return out.fill(-1e4); // (overhead)
  // Step by step from the side the sun's on: along whichever axis it is
  // nearer to, a cell at a time (and part of one across).
  const alongX = Math.abs(sun.x) >= Math.abs(sun.z);
  const [a, b] = alongX ? [sun.x, sun.z] : [sun.z, sun.x];
  const dir = Math.sign(a);
  const side = b / Math.abs(a);
  const drop = (cell * sun.y) / Math.abs(a);
  const at = (i, j) => (alongX ? j * n + i : i * n + j);
  for (let k = 0; k < n; k++) {
    const i = dir > 0 ? n - 1 - k : k;
    for (let j = 0; j < n; j++) {
      const f = j + side;
      if (k === 0 || f < 0 || f > n - 1) {
        out[at(i, j)] = alongX ? from(i, j) : from(j, i);
        continue;
      }
      const j0 = Math.min(n - 2, Math.floor(f));
      const p = at(i + dir, j0);
      const q = at(i + dir, j0 + 1);
      const u = f - j0;
      out[at(i, j)] = Math.max(out[p], h[p]) * (1 - u) + Math.max(out[q], h[q]) * u - drop;
    }
  }
  return out;
}

const sample = (size) => {
  const h = new Float32Array(N * N);
  const place = (i) => ((i + 0.5) / N - 0.5) * size;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) h[j * N + i] = gridSurfaceAt(place(i), place(j));
  return h;
};
let far = null;
let near = null;
const farShade = new Float32Array(N * N);
const nearShade = new Float32Array(N * N);
const last = new Vector3();

/** The sun (or moon) has moved: `towards` it. */
export function updateHillShade(towards) {
  if (last.dot(towards) > 0.99999) return; // (a quarter of a degree)
  last.copy(towards);
  far ??= sample(TERRAIN_SIZE);
  near ??= sample(NEAR);
  hillShadow(far, N, TERRAIN_SIZE / N, towards, farShade);
  const k = NEAR / TERRAIN_SIZE;
  const inFar = (i) => Math.round(((i + 0.5) / N - 0.5) * k * N + N / 2 - 0.5);
  hillShadow(near, N, NEAR / N, towards, nearShade, (i, j) => farShade[inFar(j) * N + inFar(i)]);
  for (let i = 0; i < N * N; i++) {
    data[2 * i] = DataUtils.toHalfFloat(Math.max(farShade[i], far[i] - CLEAR));
    data[2 * i + 1] = DataUtils.toHalfFloat(Math.max(nearShade[i], near[i] - CLEAR));
  }
  map.needsUpdate = true;
}

/** Can the sun (or moon) be seen from here, for hills? 0 behind them, 1 clear of them. */
export function clearOfHills(x, y, z) {
  if (!far) return 1;
  const close = Math.max(Math.abs(x), Math.abs(z)) < NEAR * 0.45;
  const size = close ? NEAR : TERRAIN_SIZE;
  const cell = (v) => Math.min(N - 1, Math.max(0, Math.floor((v / size + 0.5) * N)));
  const up = (y - (close ? nearShade : farShade)[cell(z) * N + cell(x)]) / (close ? 2 : 8);
  return Math.min(1, Math.max(0, up + 1));
}
