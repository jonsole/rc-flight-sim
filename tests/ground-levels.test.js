// The ground, simpler the further off it is (src/world/groundLevels.js).
import { describe, expect, it } from 'vitest';
import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import { LEVELS, groundTiles, pickLevel, tileEdges, tileLevels } from '../src/world/groundLevels.js';

// A grid like a real field's: 8 m squares in the middle, then 16, then 64.
const half = [0];
for (const [to, cell] of [[512, 8], [1024, 16], [4096, 64]]) while (half.at(-1) < to) half.push(half.at(-1) + cell);
const lines = [...half.slice(1).reverse().map((v) => -v), ...half];
const n = lines.length;
const rough = (x, z) => 90 * Math.sin(x / 910) * Math.cos(z / 770) + 9 * Math.sin(x / 183 + z / 160) + 0.6 * Math.sin(x / 23) * Math.sin(z / 19) + (Math.abs(x - 700) < 10 ? 40 : 0);
const heights = (f) => Float32Array.from({ length: n * n }, (_, i) => f(lines[i % n], lines[Math.floor(i / n)]));
const tiles = () => {
  const cuts = tileEdges(lines);
  const out = [];
  for (let j = 0; j + 1 < cuts.length; j++) for (let i = 0; i + 1 < cuts.length; i++) out.push({ x0: cuts[i], x1: cuts[i + 1], z0: cuts[j], z1: cuts[j + 1] });
  return out;
};
const xz = (k) => [k % n, Math.floor(k / n)];
const area = (a, b, c) => {
  const [[xa, za], [xb, zb], [xc, zc]] = [a, b, c].map(xz);
  return (lines[xb] - lines[xa]) * (lines[zc] - lines[za]) - (lines[xc] - lines[xa]) * (lines[zb] - lines[za]);
};

/** How far a list of triangles is from the heights at the grid's corners and the middles of its squares, at most. */
function out(list, h) {
  let worst = 0;
  for (let q = 0; q < list.length; q += 3) {
    const [a, b, c] = [list[q], list[q + 1], list[q + 2]];
    const p = [a, b, c].map(xz);
    const all = area(a, b, c);
    const [x0, x1] = [Math.min(...p.map((r) => r[0])), Math.max(...p.map((r) => r[0]))];
    const [z0, z1] = [Math.min(...p.map((r) => r[1])), Math.max(...p.map((r) => r[1]))];
    const P = p.map(([x, z]) => [lines[x], lines[z]]);
    const see = (x, z, y) => {
      const s = (i, j) => (P[j][0] - P[i][0]) * (z - P[i][1]) - (x - P[i][0]) * (P[j][1] - P[i][1]);
      const w = [s(1, 2) / all, s(2, 0) / all, s(0, 1) / all];
      if (Math.min(...w) < -1e-6) return;
      worst = Math.max(worst, Math.abs(y - w[0] * h[a] - w[1] * h[b] - w[2] * h[c]));
    };
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      see(lines[x], lines[z], h[z * n + x]);
      if (x < x1 && z < z1) see((lines[x] + lines[x + 1]) / 2, (lines[z] + lines[z + 1]) / 2, (h[z * n + x + 1] + h[(z + 1) * n + x]) / 2);
    }
  }
  return worst;
}

describe('the ground\'s levels', () => {
  const h = heights(rough);
  const all = tiles().map((t) => ({ t, levels: tileLevels(t, n, lines, h) }));

  it('cover each tile once, with no holes, facing up', () => {
    for (const { t, levels } of all) {
      const whole = (lines[t.x1] - lines[t.x0]) * (lines[t.z1] - lines[t.z0]);
      for (const list of levels) {
        let [sum, down, open] = [0, 0, 0];
        const sides = new Map();
        for (let q = 0; q < list.length; q += 3) {
          const a = area(list[q], list[q + 1], list[q + 2]);
          if (!(a < 0)) down++; // (z is down the page: this way round is up)
          sum -= a / 2;
          for (let s = 0; s < 3; s++) {
            const [i, j] = [list[q + s], list[q + ((s + 1) % 3)]];
            sides.set(`${i},${j}`, (sides.get(`${i},${j}`) ?? 0) + 1);
          }
        }
        expect(sum).toBeCloseTo(whole, 0);
        // Every side has another triangle's against it, or is on the tile's edge.
        for (const [side, times] of sides) {
          if (times !== 1) open++;
          const [i, j] = side.split(',').map(Number);
          if (sides.has(`${j},${i}`)) continue;
          const [[xi, zi], [xj, zj]] = [xz(i), xz(j)];
          if (!((xi === xj && (xi === t.x0 || xi === t.x1)) || (zi === zj && (zi === t.z0 || zi === t.z1)))) open++;
        }
        expect([down, open]).toEqual([0, 0]);
      }
    }
  });

  it('stray no more than they say, near enough', () => {
    for (const { levels } of all) {
      expect(out(levels[0], h)).toBeLessThan(1e-3);
      for (let k = 1; k < LEVELS.length; k++) expect(out(levels[k], h) / LEVELS[k]).toBeLessThan(2.6);
    }
  });

  it('take far fewer triangles, and next to none where it\'s flat', () => {
    const count = (k) => all.reduce((s, { levels }) => s + levels[k].length / 3, 0);
    for (let k = 1; k < LEVELS.length; k++) expect(count(k)).toBeLessThanOrEqual(count(k - 1));
    expect(count(LEVELS.length - 1)).toBeLessThan(count(0) / 10);
    const flat = heights(() => 3);
    for (const t of tiles()) expect(tileLevels(t, n, lines, flat)[1].length / 3).toBeLessThanOrEqual(8);
  });

  it('keep the corners they\'re told to', () => {
    const beach = heights((x, z) => (x - 1500 - 200 * Math.sin(z / 200)) / 150);
    const [t] = tiles().filter((q) => lines[q.x0] === 1024 && lines[q.z0] === 0);
    const k = LEVELS.indexOf(4);
    const wide = out(tileLevels(t, n, lines, beach)[k], beach);
    const kept = tileLevels(t, n, lines, beach, [], (x, z) => Math.abs(beach[z * n + x]) < 5)[k];
    expect(out(kept, beach)).toBeLessThan(wide);
    const list = new Set(kept);
    let missing = 0;
    for (let z = t.z0; z <= t.z1; z++) for (let x = t.x0; x <= t.x1; x++) if (Math.abs(beach[z * n + x]) < 5 && !list.has(z * n + x)) missing++;
    expect(missing).toBe(0);
  });

  it('keep small triangles where the shading changes, though it\'s flat', () => {
    const flat = heights(() => 0);
    const of = new Float32Array(n * n * 3);
    for (let i = 0; i < n * n; i++) of[i * 3] = lines[i % n] > 100 && lines[i % n] < 130 ? 1 : 0;
    const [t] = tiles().filter((q) => lines[q.x0] === 0 && lines[q.z0] === 0);
    expect(tileLevels(t, n, lines, flat, [{ of }])[1].length).toBeGreaterThan(tileLevels(t, n, lines, flat)[1].length * 20);
    expect(tileLevels(t, n, lines, flat, [{ of, where: () => false }])[1].length).toBe(tileLevels(t, n, lines, flat)[1].length);
  });
});

describe('the ground\'s tiles', () => {
  const geo = new BufferGeometry();
  const h = heights(rough);
  geo.setAttribute('position', new BufferAttribute(Float32Array.from({ length: n * n * 3 }, (_, i) => [lines[(i / 3 | 0) % n], h[i / 3 | 0], lines[Math.floor((i / 3 | 0) / n)]][i % 3]), 3));
  const ground = groundTiles(geo, null, lines);
  const near = (x, z, wide = 500) => {
    ground.userData.near(new Vector3(x, 100, z), wide);
    return ground.children.map((m) => m.userData.level);
  };
  const drawn = () => ground.children.reduce((s, m) => s + m.geometry.drawRange.count / 3, 0);

  it('are the grid itself underneath you, and simpler further off', () => {
    const levels = near(10, 10);
    for (const [i, m] of ground.children.entries()) {
      const d = m.geometry.boundingBox.distanceToPoint(new Vector3(10, 100, 10));
      if (d < 50) expect(levels[i]).toBe(0);
      if (d > 2000) expect(levels[i]).toBeGreaterThan(2);
    }
    const whole = ground.children.reduce((s, m) => s + m.userData.levels[0].count / 3, 0);
    expect(drawn()).toBeLessThan(whole * 0.75);
    // Zoomed in, they're finer again.
    const wide = drawn();
    near(10, 10, 5000);
    expect(drawn()).toBeGreaterThan(wide);
  });

  it('leave out just the squares they\'re told to, at every level', () => {
    const hidden = (x, z) => Math.hypot(lines[x] - 1500, lines[z] - 900) < 500;
    const { children } = groundTiles(geo, null, lines, { hidden });
    const [index, p] = [children[0].geometry.index, children[0].geometry.attributes.position];
    let gone = 0;
    for (let z = 0; z < n - 1; z++) for (let x = 0; x < n - 1; x++) if (hidden(x, z)) gone += (lines[x + 1] - lines[x]) * (lines[z + 1] - lines[z]);
    for (const k of LEVELS.keys()) {
      let sum = 0;
      for (const m of children) {
        const { start, count } = m.userData.levels[k];
        for (let q = start; q < start + count; q += 3) {
          const [a, b, c] = [0, 1, 2].map((s) => index.getX(q + s));
          sum -= ((p.getX(b) - p.getX(a)) * (p.getZ(c) - p.getZ(a)) - (p.getX(c) - p.getX(a)) * (p.getZ(b) - p.getZ(a))) / 2;
        }
      }
      expect(sum / ((2 * lines.at(-1)) ** 2 - gone)).toBeCloseTo(1, 5);
    }
  });

  it('don\'t flicker between two levels', () => {
    for (let k = 1; k < LEVELS.length; k++) {
      const at = (LEVELS[k] * 500) / 0.4;
      expect(pickLevel(at * 1.001, 500, k - 1)).toBe(k);
      expect(pickLevel(at * 0.95, 500, k)).toBe(k);
      expect(pickLevel(at * 0.95, 500, k - 1)).toBe(k - 1);
      expect(pickLevel(at * 0.8, 500, k)).toBe(k - 1);
    }
  });

  it('have a skirt under every edge, hanging straight down from it', () => {
    const [{ geometry }] = ground.children;
    const p = geometry.attributes.position;
    const { index } = geometry;
    for (const m of ground.children) for (const { start, count } of m.userData.levels) {
      let hung = 0;
      for (let q = start; q < start + count; q += 3) {
        const t = [0, 1, 2].map((k) => index.getX(q + k));
        if (t.every((k) => k < n * n)) continue;
        const low = t.filter((k) => k >= n * n);
        expect(low.length === 1 || low.length === 2).toBe(true);
        for (const k of low) expect(t.concat(index.getX(q - 1), index.getX(q - 3), index.getX(q + 3)).some((j) => j < n * n && p.getX(j) === p.getX(k) && p.getZ(j) === p.getZ(k) && p.getY(k) < p.getY(j) - 40)).toBe(true);
        hung++;
      }
      expect(hung).toBeGreaterThanOrEqual(8);
    }
  });

  it('have none in or under a lake', () => {
    const { children } = groundTiles(geo, null, lines, { shore: 0 });
    const { index, attributes: { position: p } } = children[0].geometry;
    for (const m of children) for (const { start, count } of m.userData.levels) for (let q = start; q < start + count; q += 3) {
      const t = [0, 1, 2].map((k) => index.getX(q + k));
      if (t.every((k) => k < n * n)) continue;
      // (Either a hillside above the water, down to it at most, or a valley lower than it.)
      const ys = t.map((k) => p.getY(k));
      expect(Math.min(...ys) >= 0 || Math.max(...ys) <= 0).toBe(true);
    }
  });

  it('are the grid itself close to, every triangle of it once', () => {
    const { children } = groundTiles(geo, null, lines);
    const { index } = children[0].geometry;
    const list = (g, start, count) => Array.from({ length: count / 3 }, (_, i) => [0, 1, 2].map((k) => g.getX(start + i * 3 + k))).filter((t) => t.every((k) => k < n * n)).map((t) => t.sort((a, b) => a - b).join());
    const tris = children.flatMap((m) => list(index, m.userData.levels[0].start, m.userData.levels[0].count));
    const whole = [];
    for (let z = 0; z < n - 1; z++) for (let x = 0; x < n - 1; x++) {
      const [a, b, c, d] = [z * n + x, (z + 1) * n + x, z * n + x + 1, (z + 1) * n + x + 1];
      whole.push([a, b, c].sort((p, q) => p - q).join(), [b, c, d].sort((p, q) => p - q).join());
    }
    expect(tris.sort()).toEqual(whole.sort());
  });
});
