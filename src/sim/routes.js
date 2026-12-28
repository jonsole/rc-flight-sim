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
const TAU = 2 * Math.PI;

const data = LOCATION.data;
export const RIVER = data?.river ? [...withDistance(data.river.path), ...(data.river.side ? withDistance(data.river.side, data.river.path.length * 20) : [])] : null;
export const RIVER_REACH = data?.river ? data.size / 2 - 10 : 0; // m: carved within this of the middle
const FADE = 60; // m over which the carving ends

/**
 * Stations [x, z, left, right, level, rapid (0-1, if baked)] with the distance along added. The
 * first is marked `start`: a river that joins another (`river.side`) follows
 * on in the same list, its distances after all of the first one's.
 */
function withDistance(path, s = 0) {
  return path.map(([x, z, left, right, level, rapid = 0], i) => {
    if (i) s += Math.hypot(x - path[i - 1][0], z - path[i - 1][1]);
    return { x, z, left, right, level, rapid, s, start: i === 0 };
  });
}

const step = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

// How fast it runs at each station (`v`, m/s, on top in the middle): Manning's
// formula for a wide stony channel, from how much water comes down it, how
// wide it is there and how steeply it falls. And the standing waves it throws
// up where it's fast: they hold still against the current, so their length is
// the one a wave going that fast has; `phase` counts them along (radians).
if (RIVER) {
  const flows = LOCATION.layout.discharge ?? [80];
  for (let from = 0, k = 0; from < RIVER.length; k++) {
    let to = from + 1;
    while (to < RIVER.length && !RIVER[to].start) to++;
    const reach = RIVER.slice(from, to);
    let [a, b] = [0, 0];
    const raw = reach.map((q) => {
      while (reach[a].s < q.s - 25) a++;
      while (b < reach.length - 1 && reach[b].s < q.s + 25) b++;
      const fall = Math.max(4e-4, (reach[a].level - reach[b].level) / Math.max(1, reach[b].s - reach[a].s));
      return 1.35 * (Math.sqrt(fall) / 0.035) ** 0.6 * ((flows[k] ?? flows[0]) / (q.left + q.right)) ** 0.4;
    });
    let phase = 0;
    reach.forEach((q, i) => {
      // (It doesn't change speed all at once; and it starts slowly out of a lake.)
      let [sum, n] = [0, 0];
      for (let j = i; j >= 0 && reach[j].s > q.s - 15; j--) { sum += raw[j]; n++; }
      for (let j = i + 1; j < reach.length && reach[j].s < q.s + 10; j++) { sum += raw[j]; n++; }
      q.v = Math.min(4.3, sum / n);
      if (k === 0 && LOCATION.layout.lake) q.v *= 0.55 + 0.45 * step((q.s - reach[0].s) / 90);
      if (i) phase += (q.s - reach[i - 1].s) * (TAU / waveLength((q.v + reach[i - 1].v) / 2));
      q.phase = phase;
    });
    from = to;
  }
}

/** A standing wave's length (m) in water running at `v` m/s. */
export function waveLength(v) {
  return Math.min(9, Math.max(2.4, (TAU * v * v) / 9.81));
}

/**
 * How high the river's surface stands above its level (m), `u` m left of its
 * middle and `inside` m in from the bank, where it has come `s` m: the
 * standing waves, in trains, bowed upstream in the middle. (standing() in
 * src/world/river.js draws the same.)
 */
export function standingWave(s, u, inside, v, phase) {
  const size = 0.03 * waveLength(v) * step((v - 1.9) / 1.7) * (0.6 + 0.4 * Math.sin(s * 0.071 + 1.3 * Math.sin(s * 0.023))) * step((inside - 0.4) / 3.6);
  const p = phase + 0.035 * u * u + 0.8 * Math.sin(u * 0.8 + s * 0.13);
  return size * (Math.sin(p) + 0.22 * Math.sin(2 * p + 1.57));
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
  if (b.start) continue;
  if (Math.max(Math.abs(a.x), Math.abs(a.z)) > RIVER_REACH + 40) continue;
  reaches.add(a.x, a.z, b.x, b.z, Math.max(a.left, a.right, b.left, b.right) + 16, i);
}

/**
 * Where the river runs out of the site's lake (layout.lake), if it does: the
 * lake is one side of a line across it, { x, z, dx, dz: the way it flows }.
 */
export const OUTLET = RIVER && LOCATION.layout.lake ? (() => {
  const [a, b] = RIVER;
  const l = Math.hypot(b.x - a.x, b.z - a.z);
  return { x: a.x, z: a.z, dx: (b.x - a.x) / l, dz: (b.z - a.z) / l, reach: 60 };
})() : null;

/** Is (x, z) the lake's side of its outlet (and close to it)? */
export const inLake = (x, z) => !!OUTLET && (x - OUTLET.x) * OUTLET.dx + (z - OUTLET.z) * OUTLET.dz < 0 && Math.hypot(x - OUTLET.x, z - OUTLET.z) < OUTLET.reach;

/**
 * The river at (x, z), or null if it's not close: { d: m from the water's
 * edge (negative: in the water), level: its height, s: m downstream, dx, dz:
 * the way it flows, v: how fast (m/s, in the middle), u: m left of the middle,
 * phase: of its standing waves }.
 * (The same object each time. `upstream`: as if it began before its outlet;
 * `before`: only stations up to there in the list.)
 */
const found = { d: 0, level: 0, s: 0, dx: 1, dz: 0, v: 0, u: 0, phase: 0 };
export function riverAt(x, z, upstream = false, before = Infinity) {
  if (!upstream && inLake(x, z)) return null;
  const list = reaches?.at(x, z);
  if (!list) return null;
  let best = Infinity;
  for (const i of list) {
    if (i >= before) continue;
    const a = RIVER[i - 1];
    const b = RIVER[i];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const along = ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz);
    const t = Math.min(1, Math.max(0, along));
    const px = x - a.x - t * dx;
    const pz = z - a.z - t * dz;
    const off = Math.hypot(px, pz);
    const onLeft = px * dz - pz * dx > 0;
    const w = onLeft ? a.left + (b.left - a.left) * t : a.right + (b.right - a.right) * t;
    if (off - w >= best) continue;
    best = off - w;
    found.d = off - w;
    found.level = a.level + (b.level - a.level) * t;
    found.s = a.s + (b.s - a.s) * t;
    found.dx = dx / (b.s - a.s);
    found.dz = dz / (b.s - a.s);
    found.v = a.v + (b.v - a.v) * t;
    found.u = onLeft ? off : -off;
    found.phase = a.phase + (b.phase - a.phase) * t;
  }
  return best < Infinity ? found : null;
}

/** Where a second river joins the first: { x, z, from: its first station in the list }, or null. */
export const JOIN = (() => {
  const from = RIVER?.findIndex((q, i) => i && q.start) ?? -1;
  return from > 0 ? { x: RIVER.at(-1).x, z: RIVER.at(-1).z, from } : null;
})();

/** How much of the channel is carved here (1 near the field, 0 where it ends). */
export const carved = (x, z) => step((RIVER_REACH - Math.max(Math.abs(x), Math.abs(z))) / FADE);

/** Depth of the water `inside` m in from its edge. */
export const riverDepth = (inside) => EDGE + 1.9 * (1 - Math.exp(-Math.max(0, inside) / 4.5));

/** The height of a bank or bed where the ground was `h`: `d` m out from the water's edge (negative: in it). */
export function channel(h, d, level) {
  if (d <= 0) return level - riverDepth(-d);
  if (d >= BANK) return h;
  const y = level - EDGE + (Math.max(h, level + 0.3) - level + EDGE) * step(d / BANK) ** 0.75;
  // (Low ground by it: up to meet the bank's top, not a wall.)
  return h < level + 0.3 ? y + (h - y) * step(d > BANK - 3 ? (d - BANK + 3) / 3 : 0) : y;
}

/** The ground's height at (x, z), where it was `h` before the river. */
export function withRiver(x, z, h) {
  const r = riverAt(x, z);
  if (!r || r.d >= BANK) return h;
  const c = carved(x, z);
  if (c <= 0) return h;
  return h + (channel(h, r.d, r.level) - h) * c;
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

/** The river's stations every `step` m (smoothly between the baked ones), with the way it flows. */
export function stations(step, keep) {
  const out = [];
  const n = Math.floor(RIVER.at(-1).s / step);
  let i = 1;
  const lerp = (a, b, t) => a + (b - a) * t;
  for (let k = 0; k <= n; k++) {
    const s = k * step;
    while (i < RIVER.length - 1 && RIVER[i].s < s) i++;
    const a = RIVER[i - 1];
    const b = RIVER[i];
    const t = Math.min(1, Math.max(0, (s - a.s) / (b.s - a.s)));
    if (b.start) { out.push({ s, keep: false }); continue; } // (between one river and the next)
    const p = a.start ? a : RIVER[Math.max(0, i - 2)];
    const q = RIVER[i + 1]?.start === false ? RIVER[i + 1] : b;
    // The heading changes evenly from piece to piece.
    const dx = lerp(b.x - p.x, q.x - a.x, t);
    const dz = lerp(b.z - p.z, q.z - a.z, t);
    const l = Math.hypot(dx, dz);
    const o = { s, x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), left: lerp(a.left, b.left, t), right: lerp(a.right, b.right, t), level: lerp(a.level, b.level, t), rapid: lerp(a.rapid, b.rapid, t), v: lerp(a.v, b.v, t), phase: lerp(a.phase, b.phase, t), dx: dx / l, dz: dz / l };
    o.keep = keep(o);
    out.push(o);
  }
  return out;
}
