import { describe, expect, it } from 'vitest';
import { offDecks } from '../src/world/roads.js';
import { hangSkirts } from '../src/world/skirts.js';

describe('skirts behind the joins in the ground', () => {
  // Two triangles making a 4 m square, rising 1 in 4 along x.
  const square = () => ({ pos: [0, 0, 0, 0, 0, 4, 4, 1, 0, 4, 1, 4], index: [0, 1, 2, 2, 1, 3] });

  it('hang from the mesh, right across it, along the line', () => {
    const { pos, index } = square();
    const made = hangSkirts(pos, index, (x, y, z) => pos.push(x, y, z), (x) => x, 1, (y) => [y, y - 2]);
    const at = made.map((k) => pos.slice(3 * k, 3 * k + 3));
    expect(at.every(([x]) => Math.abs(x - 1) < 1e-9)).toBe(true);
    expect(Math.min(...at.map((p) => p[2]))).toBe(0);
    expect(Math.max(...at.map((p) => p[2]))).toBe(4);
    expect(new Set(at.map((p) => p[1]))).toEqual(new Set([0.25, -1.75]));
    expect(index.length).toBe(6 + 2 * 12); // (a strip in each triangle, seen from both sides)
    expect(Math.max(...index)).toBe(pos.length / 3 - 1);
  });

  it('leave a mesh alone that the line misses', () => {
    const { pos, index } = square();
    expect(hangSkirts(pos, index, () => {}, (x) => x, 9, (y) => [y, y - 1])).toEqual([]);
    expect(index).toHaveLength(6);
  });
});

describe('a road over a bridge', () => {
  const area = (p) => Math.abs(p.reduce((s, [x, z], i) => { const [u, v] = p[(i + 1) % p.length]; return s + x * v - u * z; }, 0)) / 2;
  const deck = { a: [10, 0], b: [20, 0], w: 6 };

  it('stops at the deck and goes on after it', () => {
    const left = offDecks([[0, -2, 2, 0], [30, -2, 2, 30], [30, 2, -2, 30], [0, 2, -2, 0]], [deck]);
    expect(left.map(area).map((v) => +v.toFixed(3))).toEqual([41.2, 41.2]);
  });

  it('is left alone beside it', () => {
    const road = [[0, 8, 2, 0], [30, 8, 2, 30], [30, 12, -2, 30], [0, 12, -2, 0]];
    expect(offDecks(road, [deck])).toEqual([road]);
  });
});
