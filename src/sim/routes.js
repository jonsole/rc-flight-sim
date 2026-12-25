// A real site's river and roads (LOCATION.data.river, .roads, .rail: baked by
// tools/bake_routes.py), as shapes the physics and the drawing share.
//
// The river: a line of stations down its middle, each with the distance to
// its banks and the water's height. Near the field (within the site's fine
// map) its channel is carved into the terrain: banks down from the ground
// BANK m either side, and a bed under the water. Beyond, only its water is
// drawn, on the ground as it is.
import { LOCATION } from './location.js';

export const BANK = 9; // m from the water's edge to where the ground is as it was
const EDGE = 0.05; // m: the bed at the water's edge, below the water
const CELL = 64;

const data = LOCATION.data;
export const RIVER = data?.river ? withDistance(data.river.path) : null;
export const RIVER_REACH = data?.river ? data.size / 2 - 10 : 0; // m: carved within this of the middle
const FADE = 60; // m over which the carving ends

/** Stations [x, z, left, right, level] with the distance along added. */
function withDistance(path) {
  let s = 0;
  return path.map(([x, z, left, right, level], i) => {
    if (i) s += Math.hypot(x - path[i - 1][0], z - path[i - 1][1]);
    return { x, z, left, right, level, s };
  });
}

/** Line pieces found by where they are: `add(ax, az, bx, bz, reach, item)`, `at(x, z)`. */
class Near {
  constructor() {
    this.cells = new Map();
  }

  add(ax, az, bx, bz, reach, item) {
    for (let i = Math.floor((Math.min(ax, bx) - reach) / CELL); i <= Math.floor((Math.max(ax, bx) + reach) / CELL); i++) {
      for (let j = Math.floor((Math.min(az, bz) - reach) / CELL); j <= Math.floor((Math.max(az, bz) + reach) / CELL); j++) {
        const k = i * 4096 + j;
        const list = this.cells.get(k);
        if (list) list.push(item);
        else this.cells.set(k, [item]);
      }
    }
  }

  at(x, z) {
    return this.cells.get(Math.floor(x / CELL) * 4096 + Math.floor(z / CELL));
  }
}

const reaches = RIVER ? new Near() : null;
for (let i = 1; i < (RIVER?.length ?? 0); i++) {
  const a = RIVER[i - 1];
  const b = RIVER[i];
  if (Math.max(Math.abs(a.x), Math.abs(a.z)) > RIVER_REACH + 40) continue;
  reaches.add(a.x, a.z, b.x, b.z, Math.max(a.left, a.right, b.left, b.right) + 16, i);
}

/**
 * The river at (x, z), or null if it's not close: { d: m from the water's
 * edge (negative: in the water), level: its height, s: m downstream }.
 * (The same object each time.)
 */
const found = { d: 0, level: 0, s: 0 };
export function riverAt(x, z) {
  const list = reaches?.at(x, z);
  if (!list) return null;
  let best = Infinity;
  for (const i of list) {
    const a = RIVER[i - 1];
    const b = RIVER[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz)));
    const px = x - a.x - t * dx;
    const pz = z - a.z - t * dz;
    const off = Math.hypot(px, pz);
    if (off >= best) continue;
    best = off;
    const onLeft = px * dz - pz * dx > 0;
    const w = onLeft ? a.left + (b.left - a.left) * t : a.right + (b.right - a.right) * t;
    found.d = off - w;
    found.level = a.level + (b.level - a.level) * t;
    found.s = a.s + (b.s - a.s) * t;
  }
  return found;
}

const smooth = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** How much of the channel is carved here (1 near the field, 0 where it ends). */
export const carved = (x, z) => smooth((RIVER_REACH - Math.max(Math.abs(x), Math.abs(z))) / FADE);

/** Depth of the water `inside` m in from its edge. */
export const riverDepth = (inside) => EDGE + 1.9 * (1 - Math.exp(-Math.max(0, inside) / 4.5));

/** The ground's height at (x, z), where it was `h` before the river. */
export function withRiver(x, z, h) {
  const r = riverAt(x, z);
  if (!r || r.d >= BANK) return h;
  const c = carved(x, z);
  if (c <= 0) return h;
  const y = r.d > 0
    ? r.level - EDGE + (Math.max(h, r.level + 0.3) - r.level + EDGE) * smooth(r.d / BANK) ** 0.75
    : r.level - riverDepth(-r.d);
  // (Low ground by it: up to meet the bank's top, not a wall.)
  const top = r.d > BANK - 3 ? (r.d - BANK + 3) / 3 : 0;
  const mixed = h < r.level + 0.3 ? y + (h - y) * smooth(top) : y;
  return h + (mixed - h) * c;
}

/** Is (x, z) in the river, or within `margin` m of its water? */
export function inRiver(x, z, margin = 0) {
  const r = riverAt(x, z);
  return !!r && r.d < margin && carved(x, z) > 0;
}

// (Drains and painted lines aren't roads.)
const RANK = { asphalt: 5, worn: 4, paving: 3.5, guideway: 3.2, gravel: 3, ruts: 2, path: 1 };
const roads = data?.roads ? new Near() : null;
for (const r of data?.roads ?? []) {
  if (!RANK[r.kind]) continue;
  for (let i = 2; i < r.pts.length; i += 2) {
    const piece = { ax: r.pts[i - 2], az: r.pts[i - 1], bx: r.pts[i], bz: r.pts[i + 1], half: r.w / 2, kind: r.kind };
    roads.add(piece.ax, piece.az, piece.bx, piece.bz, piece.half, piece);
  }
}

/** The kind of road at (x, z) ('asphalt', 'worn', 'paving', 'guideway', 'gravel', 'ruts', 'path'), or null: the best surfaced one there. */
export function roadAt(x, z) {
  const list = roads?.at(x, z);
  if (!list) return null;
  let kind = null;
  for (const p of list) {
    if (kind && RANK[p.kind] <= RANK[kind]) continue;
    const dx = p.bx - p.ax;
    const dz = p.bz - p.az;
    const t = Math.min(1, Math.max(0, ((x - p.ax) * dx + (z - p.az) * dz) / (dx * dx + dz * dz || 1)));
    if ((x - p.ax - t * dx) ** 2 + (z - p.az - t * dz) ** 2 < p.half * p.half) kind = p.kind;
  }
  return kind;
}
