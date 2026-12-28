// Lake Bohinj at Ribčev Laz: the shape of the lake, the old bridge (Janezov
// most) and the church by it. Metres east and south from the middle of the
// bridge, which runs along z (the site's survey, src/locations/bohinj.json,
// is turned to match: tools/bake_bohinj.py).
import { LOCATION } from './location.js';
import { BANK, OUTLET, channel, riverAt } from './routes.js';

// How far each point is from the mapped shoreline (m; negative in the lake),
// on a STEP m grid: exact within REACH of it, just REACH beyond.
export const STEP = 4;
export const REACH = 48;
export const shoreMap = LOCATION.data?.shore ? makeShoreMap(LOCATION.data.shore) : null;

function makeShoreMap(pts) {
  const p = [];
  for (let i = 0; i < pts.length; i += 2) p.push([pts[i], pts[i + 1]]);
  const [xs, zs] = [p.map((q) => q[0]), p.map((q) => q[1])];
  const x0 = Math.floor(Math.min(...xs) / STEP) * STEP - REACH;
  const z0 = Math.floor(Math.min(...zs) / STEP) * STEP - REACH;
  const w = Math.ceil((Math.max(...xs) + REACH - x0) / STEP) + 1;
  const h = Math.ceil((Math.max(...zs) + REACH - z0) / STEP) + 1;
  const d = new Float32Array(w * h).fill(REACH);
  const inside = new Uint8Array(w * h);
  p.forEach(([ax, az], k) => {
    const [bx, bz] = p[(k + 1) % p.length];
    const [dx, dz] = [bx - ax, bz - az];
    const l2 = dx * dx + dz * dz;
    if (!l2) return;
    const span = (a, b, o, n) => [Math.max(0, Math.ceil((Math.min(a, b) - REACH - o) / STEP)), Math.min(n - 1, Math.floor((Math.max(a, b) + REACH - o) / STEP))];
    const [i0, i1] = span(ax, bx, x0, w);
    const [j0, j1] = span(az, bz, z0, h);
    for (let j = j0; j <= j1; j++) {
      const z = z0 + j * STEP - az;
      for (let i = i0; i <= i1; i++) {
        const x = x0 + i * STEP - ax;
        const t = Math.min(1, Math.max(0, (x * dx + z * dz) / l2));
        const off = Math.hypot(x - t * dx, z - t * dz);
        if (off < d[j * w + i]) d[j * w + i] = off;
      }
    }
    // Every row this edge crosses: all to the right of it change sides.
    for (let j = 0; j < h; j++) {
      const z = z0 + j * STEP;
      if ((az > z) === (bz > z)) continue;
      const x = ax + (dx * (z - az)) / dz;
      for (let i = Math.max(0, Math.ceil((x - x0) / STEP)); i < w; i++) inside[j * w + i] ^= 1;
    }
  });
  for (let k = 0; k < d.length; k++) if (inside[k]) d[k] = -d[k];
  return { d, w, h, x0, z0 };
}

/** How far (x, z) is from the lake's shore (m; negative in the water; at most REACH). */
export function shoreDistance(x, z) {
  if (!shoreMap) return REACH;
  const { d, w, h, x0, z0 } = shoreMap;
  const u = (x - x0) / STEP;
  const v = (z - z0) / STEP;
  if (u < 0 || v < 0 || u >= w - 1 || v >= h - 1) return REACH;
  const i = Math.floor(u);
  const j = Math.floor(v);
  const k = j * w + i;
  const a = d[k] + (d[k + 1] - d[k]) * (u - i);
  const b = d[k + w] + (d[k + w + 1] - d[k + w]) * (u - i);
  return a + (b - a) * (v - j);
}

/** As lake.js's lakeQ: 1 at the water's edge, less in the lake (the mapped outline runs on into the river: not that). */
export function shoreQ(x, z) {
  const o = OUTLET;
  if (o && (x - o.x) * o.dx + (z - o.z) * o.dz >= 0 && Math.hypot(x - o.x, z - o.z) < o.reach) return 2;
  return Math.max(0, 1 + shoreDistance(x, z) / REACH);
}

const DEEP = 15; // m from the shore: from here on the water hides its bed (src/world/water.js)
/** Is all of this rectangle well out in the lake, where its bed can't be seen? */
export function wellOut(x0, z0, x1, z1) {
  const [n, m] = [x1 - x0, z1 - z0].map((l) => Math.max(1, Math.ceil(l / 8)));
  for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
    if (shoreDistance(x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * j) / m) > -DEEP - 6) return false;
  }
  return true;
}

/** Depth of the lake `inside` m in from its edge: a pale shelf, then a steep drop. */
export function shelf(inside) {
  const t = Math.min(1, Math.max(0, (inside - 9) / 38));
  return 0.05 + 0.11 * Math.max(0, inside) + 8 * t * t * (3 - 2 * t);
}

/** The ground's height at (x, z), where the survey has it at `h`: the lake's bed, and a bank by it. */
export function withLake(x, z, h, level) {
  const d = shoreDistance(x, z);
  if (d >= REACH) return h;
  const lake = d <= 0 ? level - shelf(-d) : Math.max(h, level + 0.04 + 0.09 * Math.min(d, 9));
  // Towards the bridge its bed and banks become the river's, to meet them.
  const o = OUTLET;
  const near = o ? Math.hypot(x - o.x, z - o.z) : Infinity;
  if (near > 60) return lake;
  const down = (x - o.x) * o.dx + (z - o.z) * o.dz;
  const w = Math.min(1, Math.max(0, (down + 26) / 18));
  return lake + (channel(h, d, level) - lake) * w * w * (3 - 2 * w);
}

// The lake's bank, finer than the terrain grid (whose cells, 4 m by the
// bridge and 30 m down the lake, meet the water in steps): from a hand under
// the water at the mapped shoreline up to the ground that was there, SHORE_WIDE
// m in. Not right by the bridge, where the river's banks begin.
export const SHORE_WIDE = 10;
export const SHORE_FROM = -15; // x: west of this
export const WATERLINE = 0.1; // m under the water at the shoreline
const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** The ground at (x, z), where the terrain grid has it at `h`. */
export function withShore(x, z, h, level) {
  if (x > SHORE_FROM) return h;
  const d = shoreDistance(x, z);
  if (d >= 40) return h;
  const k = ease((SHORE_FROM - x) / 12);
  if (d <= 0) return h + (Math.min(h, level - Math.max(WATERLINE, shelf(-d))) - h) * k;
  const bank = level - WATERLINE + 0.14 * ease(d) + 0.09 * Math.min(d, SHORE_WIDE);
  return h + (bank + (Math.max(h, bank) - bank) * ease(d / SHORE_WIDE) - h) * k;
}

export const span = { centres: [-9,9], radius: 10, spring: -11, halfWidth: 4, halfLength: 24 };

/**
 * The ground at (x, z), where it was `h`: the road comes up to the bridge at
 * its own height on a bank of earth, spilling round the ends of the walls.
 */
export function withApproach(x, z, h) {
  const out = Math.abs(z);
  if (out > 44 || out < 14 || Math.abs(x) > 14) return h;
  // (Level with the road over it, then down with the ground beyond.)
  const top = -0.06 - 0.09 * Math.max(0, out - 31);
  const side = Math.max(0, Math.abs(x + 0.4) - 5.2);
  const end = Math.max(0, 23.4 - out);
  // Round-shouldered, then as steep as earth lies.
  const off = Math.hypot(0.65 * side, end);
  return Math.max(h, top - 0.95 * (Math.sqrt(off * off + 0.6) - 0.775));
}

/** How much of that bank stands at (x, z), 0-1: the river's own bank isn't cut into it. */
export function onApproach(x, z) {
  const out = Math.abs(z);
  if (out > 44 || out < 14 || Math.abs(x) > 14) return 0;
  const t = Math.min(1, Math.hypot(Math.max(0, Math.abs(x + 0.4) - 5.2), Math.max(0, 23.4 - out)) / 6);
  return (1 - t * t * (3 - 2 * t)) * Math.min(1, (44 - out) / 10);
}

/** Low walls carrying the parapets on, turning away from the road at each corner: [x, z] of both ends. */
export const wings = [-1, 1].flatMap((s) => [-1, 1].map((t) => [[s * 3.75, t * 23.9], [s * 5.3, t * 27.6]]));

// St John the Baptist, from the laser scan: laid out along its own axis, `z`
// from the porch by the road to the tower at the far end and `x` across it
// (north is +), heights above the road at the bridge.
const AXIS = { x: 1.8, z: -53.2, ux: 0.917, uz: -0.398 };
export const churchTurn = Math.atan2(AXIS.ux, AXIS.uz);
export const churchAt = (x, z) => [AXIS.x + AXIS.ux * z + AXIS.uz * x, AXIS.z + AXIS.uz * z - AXIS.ux * x];
export const church = {
  porch: { x: 4, z: 4.4, w: 8, d: 8.4, base: 0, eave: 5.9, ridge: 10.4 },
  nave: { x: 4, z: 16, w: 8, d: 15, base: 1.2, eave: 9.7, ridge: 14.3 },
  choir: { x: 3.7, z: 24.6, w: 5, d: 2.6, base: 2.6, eave: 9.2, ridge: 11.2 },
  sacristy: { x: -1.7, z: 20.9, w: 3.4, d: 4.8, base: 1.6, eave: 5.2, ridge: 7.6 },
  tower: { x: -1.65, z: 26.3, w: 5.9, d: 5.9, base: 1.8, eave: 24.9, ridge: 24.9, spire: 35.5 },
};

// The churchyard wall as mapped, with its gate by the porch.
export const yard = [
  [[4.6, -51.6], [11.8, -46.9], [16, -48.5], [36.4, -55.3], [34.3, -64], [27.4, -81.3], [-.5, -66.9], [-1.1, -62.6]],
];

/** The church's parts, as buildings for the collisions: { pts, y0, eave, ridge }. */
export const churchShapes = () => Object.values(church).map(({ x, z, w, d, base, eave, ridge }) => {
  const pts = [[-1, -1], [-1, 1], [1, 1], [1, -1]].map(([a, b]) => churchAt(x + (a * w) / 2, z + (b * d) / 2));
  const [cx, cz] = churchAt(x, z);
  const out = { pts, y0: base - 1, eave, ridge, kind: 'church' };
  for (const [k, i] of [['x', 0], ['z', 1]]) {
    out[k + '0'] = Math.min(...pts.map((p) => p[i]));
    out[k + '1'] = Math.max(...pts.map((p) => p[i]));
  }
  if (ridge > eave) out.gable = { cx, cz, ax: AXIS.ux, az: AXIS.uz, halfW: w / 2, halfL: d / 2 };
  return out;
});

/** Solid shapes for the collisions (src/sim/obstacles.js); `ground(x, z)` the terrain's height. */
export function villageShapes(ground) {
  const box = (name,x,z,w,d,top,base=-12) => ({ name, type:'box', min:[x,base,z-d], max:[x+w,top,z+d] });
  const b = span;
  // (The wall in short lengths, following the ground.)
  const wall = yard.flatMap((line) => line.slice(1).flatMap(([bx, bz], i) => {
    const [ax, az] = line[i];
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / 1.2);
    return Array.from({ length: n + 1 }, (_, k) => {
      const [x, z] = [ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n];
      const y = ground(x, z);
      return { name: 'the churchyard wall', type: 'cylinder', x, z, r: .62, y0: y - .5, y1: y + 1.3 };
    });
  }));
  return [
    ...b.centres.map(z => ({ ...box('Janezov most',-4,z,8,9,0), bohinjArch:z })),
    ...[-1,1].flatMap(s => [box('the parapet',s*3.75-.25,0,.5,b.halfLength,1,0),
      box('the abutment',-4,s*21,8,3,0)]),
    ...wings.flatMap(([a, c]) => [0.15, 0.5, 0.85].map((t) => ({ name: 'the parapet', type: 'cylinder', x: a[0] + (c[0] - a[0]) * t, z: a[1] + (c[1] - a[1]) * t, r: 0.6, y0: -1.5, y1: 0.95 }))),
    ...churchShapes().map((b) => ({ type: 'building', name: 'St John the Baptist', b })),
    { type: 'cone', name: 'St John the Baptist', x: churchAt(church.tower.x, church.tower.z)[0], z: churchAt(church.tower.x, church.tower.z)[1], r: 2.6, y0: church.tower.eave, h: church.tower.spire - church.tower.eave },
    ...wall,
    ...deckShapes(ground),
  ];
}

/**
 * The lake's piers and the smaller bridges, as decks: { a, b (ends, [x, z]),
 * w, y (top), y1 (at b, if it slopes), posts, rail, name }. `height(x, z)` is
 * the ground's.
 */
export function decks(height) {
  const d = LOCATION.data;
  const out = [];
  const level = LOCATION.layout.lake.level;
  for (const { w, closed, pts } of d?.piers ?? []) {
    if (Math.hypot(pts[0] + 71.7, pts[1] - 55.9) < 2) continue; // (jetty.js's)
    const n = pts.length / 2 - 1;
    // (A closed one is mapped round its edge: its middle line, as a box.)
    if (closed) {
      const p = Array.from({ length: n }, (_, i) => [pts[2 * i], pts[2 * i + 1]]);
      const [cx, cz] = [0, 1].map((k) => p.reduce((s, q) => s + q[k], 0) / n);
      let [long, at] = [0, 0];
      p.forEach(([x, z], i) => {
        const [bx, bz] = p[(i + 1) % n];
        const l = Math.hypot(bx - x, bz - z);
        if (l > long) [long, at] = [l, Math.atan2(bz - z, bx - x)];
      });
      const [ux, uz] = [Math.cos(at), Math.sin(at)];
      const along = p.map(([x, z]) => (x - cx) * ux + (z - cz) * uz);
      const across = p.map(([x, z]) => (z - cz) * ux - (x - cx) * uz);
      const [a0, a1, c0, c1] = [Math.min(...along), Math.max(...along), Math.min(...across), Math.max(...across)];
      if ((a1 - a0) * (c1 - c0) > 260 || n > 8) continue; // (a frame of walkways: drawn from its own lines)
      const m = (c0 + c1) / 2;
      const at2 = (s) => [cx + ux * s - uz * m, cz + uz * s + ux * m];
      out.push({ a: at2(a0), b: at2(a1), w: c1 - c0, y: level + 0.55, posts: true, name: 'a pier' });
    } else {
      for (let i = 0; i < n; i++) out.push({ a: [pts[2 * i], pts[2 * i + 1]], b: [pts[2 * i + 2], pts[2 * i + 3]], w, y: level + 0.55, posts: true, name: 'a pier' });
    }
  }
  for (const { w, pts } of d?.bridges ?? []) {
    // From the road's height on one side to its height on the other, each end
    // reaching out over the bank to where the ground levels off.
    const l = Math.hypot(pts[2] - pts[0], pts[3] - pts[1]);
    const [ux, uz] = [(pts[2] - pts[0]) / l, (pts[3] - pts[1]) / l];
    const [a, b] = [[pts[0], pts[1], -1], [pts[2], pts[3], 1]].map(([x, z, s]) => {
      const at = (out) => [x + ux * s * out, z + uz * s * out];
      let far = 0;
      while (far < 14 && ((riverAt(...at(far))?.d ?? 99) < BANK || height(...at(far + 2)) - height(...at(far)) > 0.16)) far += 0.5;
      return at(far);
    });
    out.push({ a, b, w, y: height(...a) + 0.07, y1: height(...b) + 0.07, rail: true, name: 'a bridge' });
  }
  return out.filter(({ a, b }) => Math.hypot(b[0] - a[0], b[1] - a[1]) > 1);
}

/** The decks as solid shapes: slabs, and a bridge's railings. */
const deckShapes = (height) => decks(height).flatMap(({ a, b, w, y, y1 = y, rail, name }) => {
  // (One that slopes, in level pieces.)
  const n = Math.max(1, Math.ceil(Math.abs(y1 - y) / 0.06));
  if (n > 1) return Array.from({ length: n }, (_, k) => {
    const [p, q] = [k / n, (k + 1) / n].map((t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    return deckShape({ a: p, b: q, w, y: y + ((y1 - y) * (k + 0.5)) / n, rail, name });
  }).flat();
  return deckShape({ a, b, w, y, rail, name });
});
const deckShape = ({ a, b, w, y, rail, name }) => {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [ux, uz] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  const slab = (c, half, y0, y1) => {
    const pts = [[a, -1], [b, -1], [b, 1], [a, 1]].map(([p, s]) => [p[0] - uz * (c + s * half), p[1] + ux * (c + s * half)]);
    return { type: 'building', name, b: {
      pts, y0, eave: y1, ridge: y1, kind: 'deck',
      x0: Math.min(...pts.map((p) => p[0])), x1: Math.max(...pts.map((p) => p[0])),
      z0: Math.min(...pts.map((p) => p[1])), z1: Math.max(...pts.map((p) => p[1])),
    } };
  };
  return [slab(0, w / 2, y - (rail ? 0.6 : 0.2), y), ...(rail ? [slab(w / 2 - 0.08, 0.08, y, y + 1.05), slab(0.08 - w / 2, 0.08, y, y + 1.05)] : [])];
};
