// How fast the rivers run, and the waves they stand up in.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

async function river(id) {
  const { setLocation } = await import('../src/sim/location.js');
  setLocation(id, JSON.parse(readFileSync(`src/locations/${id}.json`)));
  return { ...(await import('../src/sim/routes.js')), ...(await import('../src/sim/water.js')) };
}

it('runs fast where Lake Bohinj\'s river falls steeply, and slowly out of the lake', async () => {
  const { RIVER, waterAt, standingWave } = await river('bohinj');
  const main = RIVER.slice(0, RIVER.findIndex((q, i) => i && q.start));
  expect(main[0].v).toBeLessThan(1);
  const speeds = main.map((q) => q.v).sort((a, b) => a - b);
  expect(speeds[speeds.length >> 1]).toBeGreaterThan(1.5);
  expect(speeds[speeds.length >> 1]).toBeLessThan(3);
  const fastest = main.reduce((a, b) => (b.v > a.v ? b : a));
  expect(fastest.v).toBeGreaterThan(3);
  // It speeds up and slows down over a length, not all at once.
  for (let i = 1; i < main.length; i++) expect(Math.abs(main[i].v - main[i - 1].v)).toBeLessThan(0.8);
  // Its surface stands in waves there, and lies flat in the slack water.
  const heights = (q) => Array.from({ length: 40 }, (_, k) => standingWave(q.s, 0, Math.min(q.left, q.right), q.v, k * 0.2));
  const range = (h) => Math.max(...h) - Math.min(...h);
  expect(range(heights(fastest))).toBeGreaterThan(0.08);
  expect(range(heights(fastest))).toBeLessThan(0.9);
  expect(range(heights(main[2]))).toBeLessThan(0.005);
  // And a float feels the same current and height.
  const at = waterAt(fastest.x, fastest.z);
  expect(Math.hypot(at.flowX, at.flowZ)).toBeGreaterThan(2);
  expect(Math.abs(at.level - fastest.level)).toBeLessThan(0.5);
});
