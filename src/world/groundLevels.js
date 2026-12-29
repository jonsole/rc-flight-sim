// The ground, simpler the further off it is.
//
// It's drawn in tiles, small in the middle and larger further out. Each has
// several levels. The first is the grid itself (what the physics has). In the
// rest triangles are halved, and halved again, only where the ground would
// otherwise stray too far from the real one: small ones on ridges, large ones
// on plains. (Right triangles halved from the corner to the long side: W.
// Evans et al., "Right-Triangulated Irregular Networks", 2001.) All use the
// grid's own corners.
//
// Each level is only drawn where what it's out by is a fraction of a pixel.
// Two tiles side by side can be at different levels: a skirt hangs from every
// tile's edges, so nothing shows between them.
import { Box3, BufferAttribute, BufferGeometry, Group, Mesh, Sphere, Vector3 } from 'three';

export const LEVELS = [0, 0.15, 0.5, 1, 2, 4, 8, 16, 32]; // m each may stray at each halving (0: the grid)
const STRAY = 0.4; // pixels that may be
const SMALL = 1.6; // pixels: squares this small may be shaded wrong
const SHADE = 0.04; // ... larger ones by this much at most
const WORTH = 0.7; // a level with more than this share of the triangles of the last isn't kept: that one's drawn
const KEEP = 1.2; // a level is kept till this much nearer than it's picked at (or it could flicker)
const NEAR_WATER = 6; // m above or below a lake's surface
const SKIRT = 60; // m: how deep the skirts hang

/** Whether the ground at corner k is near a lake's level, or crosses it before the next corner. */
function atShore(height, n, k, level) {
  const up = height[k] - level;
  if (Math.abs(up) < NEAR_WATER) return true;
  for (let j = -n; j <= n; j += n) for (let i = -1; i <= 1; i++) {
    const h = height[k + j + i]; // (undefined past the grid's ends: no)
    if ((h - level) * up < 0) return true;
  }
  return false;
}

/** The corners of every triangle there can be on a square of 2^k = N, by size: a, b (the long side's ends), c; six numbers each. */
const corners = new Map();
function trianglesOf(N) {
  if (corners.has(N)) return corners.get(N);
  const count = N * N * 2 - 2;
  const out = new Uint16Array(count * 6);
  for (let i = 0; i < count; i++) {
    let id = i + 2;
    let ax = 0, ay = 0, bx = 0, by = 0, cx = 0, cy = 0;
    if (id & 1) bx = by = cx = N; else ax = ay = cy = N;
    while ((id >>= 1) > 1) {
      const mx = (ax + bx) >> 1, my = (ay + by) >> 1;
      if (id & 1) { bx = ax; by = ay; ax = cx; ay = cy; } else { ax = bx; ay = by; bx = cx; by = cy; }
      cx = mx; cy = my;
    }
    out.set([ax, ay, bx, by, cx, cy], i * 6);
  }
  corners.set(N, out);
  return out;
}

/**
 * The triangles of the tile from grid line x0 to x1 and z0 to z1 at each of
 * LEVELS: lists of corners of the grid (n each way, on `lines`). A level that
 * would save little is the same list as the one before.
 * `shades`: what's worked out at the corners and shows: { of: three numbers
 * each, where?: (x, z) => does it there }. `keep(ix, iz)`: corners every level has.
 */
export function tileLevels({ x0, x1, z0, z1 }, n, lines, height, shades = [], keep = null) {
  let N = 2;
  while (N < x1 - x0 || N < z1 - z0) N *= 2;
  // (Beyond the tile's own lines the square is folded flat onto its last.)
  const X = Array.from({ length: N + 1 }, (_, i) => Math.min(x1, x0 + i));
  const Z = Array.from({ length: N + 1 }, (_, i) => Math.min(z1, z0 + i));
  const W = N + 1;
  const wrong = new Float32Array(W * W); // how far out it is without this corner, or any of the finer ones round it
  const all = trianglesOf(N);
  const finest = N * N - 2; // (from here on their halves are half a square, which can't be halved)
  for (let i = all.length / 6 - 1; i >= 0; i--) {
    const k = i * 6;
    const ax = all[k], ay = all[k + 1], bx = all[k + 2], by = all[k + 3], cx = all[k + 4], cy = all[k + 5];
    const mx = (ax + bx) >> 1, my = (ay + by) >> 1;
    const pa = Z[ay] * n + X[ax], pb = Z[by] * n + X[bx], pc = Z[cy] * n + X[cx], pm = Z[my] * n + X[mx];
    let e = 0;
    if (pm !== pa && pm !== pb) {
      const xa = lines[X[ax]], za = lines[Z[ay]], xb = lines[X[bx]], zb = lines[Z[by]], xm = lines[X[mx]], zm = lines[Z[my]];
      const u = xb === xa ? 0 : (xm - xa) / (xb - xa);
      const v = zb === za ? 0 : (zm - za) / (zb - za);
      // The triangle's own surface there: weights of a, b and c.
      let wa, wb;
      if (xb === xa) { wa = 1 - v; wb = v; }
      else if (zb === za) { wa = 1 - u; wb = u; }
      else if (cx === bx) { wa = 1 - u; wb = v; }
      else { wa = 1 - v; wb = u; }
      const wc = 1 - wa - wb;
      e = Math.abs(height[pm] - wa * height[pa] - wb * height[pb] - wc * height[pc]);
      if (keep?.(X[mx], Z[my])) e = Infinity;
      for (const { of, where } of shades) {
        if (where && !where(xm, zm)) continue;
        let d = 0;
        for (let q = 0; q < 3; q++) d += (of[pm * 3 + q] - wa * of[pa * 3 + q] - wb * of[pb * 3 + q] - wc * of[pc * 3 + q]) ** 2;
        if (d > SHADE * SHADE) e = Math.max(e, (Math.hypot(xb - xa, zb - za) * STRAY) / SMALL);
      }
    }
    if (i >= finest) {
      // (It covers half of two grid squares: one along the grid's own
      // diagonal, one along the other, which bends the wrong way.)
      const other = (ax - cx) * (ay - cy) > 0;
      const vx = other ? ax : bx, vy = other ? ay : by;
      const q0 = X[Math.min(vx, cx)], q1 = X[Math.max(vx, cx)], r0 = Z[Math.min(vy, cy)] * n, r1 = Z[Math.max(vy, cy)] * n;
      if (q0 !== q1 && r0 !== r1) e = Math.max(e, Math.abs(height[r0 + q0] + height[r1 + q1] - height[r0 + q1] - height[r1 + q0]) / 2);
    }
    const m = my * W + mx;
    // (And what its halves are out by: at the middles of their long sides.)
    wrong[m] = Math.max(wrong[m], e);
    if (i < finest) wrong[m] = Math.max(wrong[m], wrong[((ay + cy) >> 1) * W + ((ax + cx) >> 1)], wrong[((by + cy) >> 1) * W + ((bx + cx) >> 1)]);
  }
  const grid = [];
  for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) {
    const a = z * n + x;
    grid.push(a, a + n, a + 1, a + n, a + n + 1, a + 1);
  }
  const [w, d] = [x1 - x0, z1 - z0];
  const folded = (ax, ay, bx, by, cx, cy) => (ax >= w && bx >= w && cx >= w) || (ay >= d && by >= d && cy >= d);
  const count = (ax, ay, bx, by, cx, cy, far) => {
    if (folded(ax, ay, bx, by, cx, cy)) return 0;
    const mx = (ax + bx) >> 1, my = (ay + by) >> 1;
    return Math.abs(ax - cx) + Math.abs(ay - cy) > 1 && wrong[my * W + mx] > far
      ? count(cx, cy, ax, ay, mx, my, far) + count(bx, by, cx, cy, mx, my, far) : 1;
  };
  let last = grid;
  return LEVELS.map((far) => {
    if (!far || (count(0, 0, N, N, N, 0, far) + count(N, N, 0, 0, 0, N, far)) * 3 > last.length * WORTH) return last;
    const out = [];
    const single = new Map(); // half a grid square, waiting for the other half
    const add = (ax, ay, bx, by, cx, cy) => {
      if (folded(ax, ay, bx, by, cx, cy)) return;
      const mx = (ax + bx) >> 1, my = (ay + by) >> 1;
      if (Math.abs(ax - cx) + Math.abs(ay - cy) > 1 && wrong[my * W + mx] > far) {
        add(cx, cy, ax, ay, mx, my);
        add(bx, by, cx, cy, mx, my);
        return;
      }
      const xa = X[ax], za = Z[ay], xb = X[bx], zb = Z[by], xc = X[cx], zc = Z[cy];
      const area = (xb - xa) * (zc - za) - (xc - xa) * (zb - za);
      if (!area) return;
      const a = za * n + xa, b = zb * n + xb, c = zc * n + xc;
      if (Math.abs(area) === 1 && xa !== xb && za !== zb) {
        // (Both halves of one grid square: cut along the grid's own diagonal.)
        const x = Math.min(xa, xb), z = Math.min(za, zb), corner = z * n + x;
        if (single.has(corner)) {
          single.delete(corner);
          out.push(corner, corner + n, corner + 1, corner + n, corner + n + 1, corner + 1);
        } else single.set(corner, area < 0 ? [a, b, c] : [a, c, b]);
        return;
      }
      if (area < 0) out.push(a, b, c); else out.push(a, c, b);
    };
    add(0, 0, N, N, N, 0);
    add(N, N, 0, 0, 0, N);
    for (const t of single.values()) out.push(...t);
    last = out;
    return out;
  });
}

/** The level (of LEVELS) to draw at `far` m, having drawn level `now`, where something 1 m across 1 m off would be `wide` pixels. */
export function pickLevel(far, wide, now = 0) {
  const may = (STRAY * far) / wide;
  let k = 0;
  while (k + 1 < LEVELS.length && LEVELS[k + 1] <= may) k++;
  return now > k && LEVELS[now] <= may * KEEP ? now : k;
}

/** Where tiles begin and end: the grid lines nearest 512 m, 1 km, 2, 4... from the middle. */
export function tileEdges(lines) {
  const last = lines.length - 1;
  const out = new Set([0, last]);
  const nearest = (x) => lines.reduce((b, v, i) => (Math.abs(v - x) < Math.abs(lines[b] - x) ? i : b), 0);
  for (let m = 512; m < lines[last] * 0.75; m *= 2) for (const s of [-1, 1]) out.add(nearest(s * m));
  out.add(nearest(0));
  return [...out].sort((a, b) => a - b);
}

/**
 * The ground as a group of tiles.
 * @param {BufferGeometry} geo  the whole grid (n x n corners, row by row, where `lines` cross)
 * @param {{ shades?: object[], shore?: number, keep?: (ix: number, iz: number) => boolean, hidden?: (ix: number, iz: number) => boolean }} [opts]
 *   `shades`: see tileLevels. `shore`: a lake's level (m), near which the
 *   ground is kept as it is: a little up or down moves the water's edge far.
 *   `keep`: more corners every level has (tileLevels). `hidden`: grid squares to leave out
 * The group's userData.near(eye, wide) sets each tile's level.
 */
export function groundTiles(geo, material, lines, { shades = [], shore = null, keep: asked = null, hidden = null } = {}) {
  const n = lines.length;
  const p = geo.attributes.position;
  const height = new Float32Array(n * n);
  for (let i = 0; i < height.length; i++) height[i] = p.getY(i);
  const cuts = tileEdges(lines);
  // (Where squares are left out, up to just there: no more, no less.)
  const seam = (x, z) => {
    let out = 0;
    for (const [i, j] of [[x - 1, z - 1], [x, z - 1], [x - 1, z], [x, z]]) if (i >= 0 && j >= 0 && i < n - 1 && j < n - 1 && hidden(i, j)) out++;
    return out > 0 && out < 4;
  };
  const keep = shore === null && !hidden && !asked ? null
    : (x, z) => !!asked?.(x, z) || (shore !== null && atShore(height, n, z * n + x, shore)) || (!!hidden && seam(x, z));
  const covered = hidden && ((a, b, c) => {
    const [xs, zs] = [[a % n, b % n, c % n], [a, b, c].map((k) => Math.floor(k / n))];
    for (let z = Math.min(...zs); z < Math.max(...zs); z++) for (let x = Math.min(...xs); x < Math.max(...xs); x++) if (!hidden(x, z)) return false;
    return true;
  });
  // The skirts' lower corners: one under each of the grid's on a tile's edge.
  const under = new Map();
  const below = (k) => {
    if (!under.has(k)) under.set(k, n * n + under.size);
    return under.get(k);
  };
  let index = new Uint32Array(1 << 20); // (all in one list, each tile's levels one after another)
  let used = 0;
  const put = (a, b, c) => {
    if (used + 3 > index.length) {
      const longer = new Uint32Array(index.length * 2);
      longer.set(index);
      index = longer;
    }
    index[used++] = a;
    index[used++] = b;
    index[used++] = c;
  };
  const group = new Group();
  const v = new Vector3();
  for (let j = 0; j + 1 < cuts.length; j++) for (let i = 0; i + 1 < cuts.length; i++) {
    const tile = { x0: cuts[i], x1: cuts[i + 1], z0: cuts[j], z1: cuts[j + 1] };
    const box = new Box3();
    const levels = [];
    const lists = tileLevels(tile, n, lines, height, shades, keep);
    for (const [level, list] of lists.entries()) {
      if (level && list === lists[level - 1]) {
        levels.push(levels[level - 1]);
        continue;
      }
      const start = used;
      for (let q = 0; q < list.length; q += 3) {
        if (covered?.(list[q], list[q + 1], list[q + 2])) continue;
        put(list[q], list[q + 1], list[q + 2]);
        for (let s = 0; s < 3; s++) {
          const a = list[q + s], b = list[q + ((s + 1) % 3)];
          if (!level) box.expandByPoint(v.fromBufferAttribute(p, a));
          const xa = a % n, xb = b % n, za = (a - xa) / n, zb = (b - xb) / n;
          if (!((xa === xb && (xa === tile.x0 || xa === tile.x1)) || (za === zb && (za === tile.z0 || za === tile.z1)))) continue;
          // (None by a lake: tiles meet exactly there, and they'd show in the shallows.)
          if (shore !== null) {
            const [ha, hb] = [height[a] - shore, height[b] - shore];
            if (ha * hb <= 0 || Math.max(Math.abs(ha), Math.abs(hb)) < NEAR_WATER) continue;
          }
          put(a, below(a), b); // (facing out)
          put(b, below(a), below(b));
        }
      }
      levels.push({ start, count: used - start });
    }
    if (!levels[0].count) continue;
    const mesh = new Mesh(new BufferGeometry(), material);
    mesh.geometry.boundingBox = box;
    mesh.geometry.boundingSphere = box.getBoundingSphere(new Sphere());
    mesh.geometry.setDrawRange(levels[0].start, levels[0].count);
    mesh.receiveShadow = true;
    mesh.userData = { kind: 'terrain', levels, level: 0 };
    group.add(mesh);
  }
  const attributes = Object.entries(geo.attributes).map(([name, { array, itemSize }]) => {
    const longer = new Float32Array((n * n + under.size) * itemSize);
    longer.set(array);
    for (const [from, to] of under) {
      for (let q = 0; q < itemSize; q++) longer[to * itemSize + q] = array[from * itemSize + q];
      if (name === 'position') {
        // (No deeper than a lake, or they'd show through its shallows.)
        const y = longer[to * 3 + 1];
        longer[to * 3 + 1] = shore !== null && y > shore ? Math.max(y - SKIRT, shore) : y - SKIRT;
      }
    }
    return [name, new BufferAttribute(longer, itemSize)];
  });
  const shared = new BufferAttribute(index.slice(0, used), 1);
  for (const { geometry } of group.children) {
    geometry.setIndex(shared);
    for (const [name, a] of attributes) geometry.setAttribute(name, a);
  }
  group.userData.near = (eye, wide) => {
    for (const { geometry, userData } of group.children) {
      const k = pickLevel(geometry.boundingBox.distanceToPoint(eye), wide, userData.level);
      if (k === userData.level) continue;
      userData.level = k;
      geometry.setDrawRange(userData.levels[k].start, userData.levels[k].count);
    }
  };
  return group;
}
