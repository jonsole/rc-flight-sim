// The shores of a real site's lakes and ponds (LOCATION.data.lakes: mapped
// outlines, each with its level). The survey's heights are metres apart, and
// the terrain grid's as much as 64 m, which leaves the water cut off in
// straight lines and steps. So here is one map of how far everywhere is from
// the water's edge, corners rounded and a little uneven as real banks are, and
// from it the bed and bank: the physics (terrain.js), the ground drawn there
// and how clear the water is over it (src/world/ponds.js) all use this.
import { LOCATION, inPolygon } from './location.js';

export const STEP = 4; // m between the map's points
export const REACH = 24; // m: as far from the shore as it goes, on land
export const BANK = 5; // m: how wide the bank is, before the ground as it was
export const DEEP = 1.95; // m: the bed, from FLAT m in
export const FLAT = 5.6;
const DIP = 0.06; // m under the water, right at its edge

const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** The water's depth `inside` m in from its edge: a gentle shelf, then down to the bed. (GLSL: DEPTH_GLSL.) */
export function pondDepth(inside) {
  return Math.min(DEEP, DIP + 0.16 * Math.max(0, inside) + 0.32 * Math.max(0, inside - 2));
}
export const DEPTH_GLSL = `
float pondDepth(float inside) { return min(${DEEP}, ${DIP} + 0.16 * max(0.0, inside) + 0.32 * max(0.0, inside - 2.0)); }`;

/** Smooth noise about 0, some ±1. */
const uneven = (x, z) => 0.55 * Math.sin(x * 0.31 + 1.7 * Math.sin(z * 0.17)) * Math.cos(z * 0.27 + 1.3 * Math.sin(x * 0.13)) + 0.45 * Math.sin(x * 0.11 - z * 0.14 + 2);

/** How far (x, z) is from a lake's mapped outline (m; negative inside it). */
export function outlineDistance(p, x, z) {
  let d = Infinity;
  for (let i = 0; i < p.length; i++) {
    const [ax, az] = p[i];
    const [bx, bz] = p[(i + 1) % p.length];
    const dx = bx - ax, dz = bz - az;
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    d = Math.min(d, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return inPolygon(p, x, z) ? -d : d;
}

/**
 * The map, one part for each lake: { level, x0, z0, w, h, d: Float32Array }.
 * `ground(x, z)`: the survey's height, which has the lakes' beds in it
 * already, so whatever stands above the water inside an outline is an island.
 */
export function mapPonds(lakes, ground) {
  return lakes.map(({ level, pts }) => {
    const p = [];
    for (let i = 0; i < pts.length; i += 2) p.push([pts[i], pts[i + 1]]);
    const [xs, zs] = [p.map((q) => q[0]), p.map((q) => q[1])];
    const [x0, z0] = [xs, zs].map((v) => Math.floor((Math.min(...v) - REACH) / STEP) * STEP);
    const [w, h] = [[xs, x0], [zs, z0]].map(([v, o]) => Math.ceil((Math.max(...v) + REACH - o) / STEP) + 1);
    const rough = new Float32Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const [x, z] = [x0 + i * STEP, z0 + j * STEP];
      let d = outlineDistance(p, x, z);
      // (The survey's beds go down 45 cm a metre from 15 cm at the edge.)
      // (They're down to the bottom from 4 m.)
      const up = d < 0 ? (ground(x, z) - level + 0.15) / 0.45 : -Infinity;
      if (up > -3) d = Math.max(d, Math.min(8, up));
      rough[j * w + i] = d;
    }
    // Corners rounded off, and the edge a little uneven.
    const d = new Float32Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      let sum = 0;
      for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
        const k = Math.min(h - 1, Math.max(0, j + b)) * w + Math.min(w - 1, Math.max(0, i + a));
        sum += rough[k] * (a ? 1 : 2) * (b ? 1 : 2);
      }
      d[j * w + i] = sum / 16;
    }
    // (Rounding shrinks a small pond: as deep into it as it was, then.)
    const [was, is] = [rough, d].map((m) => m.reduce((a, b) => Math.min(a, b)));
    const lost = was > -6 ? Math.max(0, is - was) : 0;
    for (let k = 0; k < d.length; k++) d[k] += 0.8 * uneven(x0 + (k % w) * STEP, z0 + Math.floor(k / w) * STEP) - Math.min(1.5, lost);
    return { level, x0, z0, w, h, d };
  });
}

/** The nearest lake's shore: { d (m, negative in the water), level }, or null further than REACH from any. */
export function pondAt(maps, x, z) {
  let best = null;
  for (const { level, x0, z0, w, h, d } of maps) {
    const u = (x - x0) / STEP;
    const v = (z - z0) / STEP;
    if (u < 0 || v < 0 || u >= w - 1 || v >= h - 1) continue;
    const i = Math.floor(u), j = Math.floor(v);
    const k = j * w + i;
    const a = d[k] + (d[k + 1] - d[k]) * (u - i);
    const b = d[k + w] + (d[k + w + 1] - d[k + w]) * (u - i);
    const at = a + (b - a) * (v - j);
    if (at < REACH && (!best || at < best.d)) best = { d: at, level };
  }
  return best;
}

/** The ground's height at a pondAt, where the terrain grid has it at `h`. */
export function withPond({ d, level }, h) {
  if (d <= 0) return level - pondDepth(-d);
  // (Never lower than the water, near it: the grid's cells can dip under it.)
  const dry = Math.max(h, level + 0.08 - Math.max(0, d - BANK) * 0.1);
  if (d >= BANK) return dry;
  const bank = level - DIP + 0.14 * ease(d / 2);
  return bank + (dry - bank) * ease(d / BANK);
}

export const lakes = LOCATION.data?.lakes ?? null;
