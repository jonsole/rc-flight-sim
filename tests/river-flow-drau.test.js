import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('the Drau runs at about two metres a second, evenly', async () => {
  const { setLocation } = await import('../src/sim/location.js');
  setLocation('glocknerhof', JSON.parse(readFileSync('src/locations/glocknerhof.json')));
  const { RIVER } = await import('../src/sim/routes.js');
  const near = RIVER.filter((q) => Math.hypot(q.x, q.z) < 1000).map((q) => q.v);
  const mean = near.reduce((a, b) => a + b) / near.length;
  expect(mean).toBeGreaterThan(1.5);
  expect(mean).toBeLessThan(2.6);
  expect(Math.max(...near)).toBeLessThan(3.2);
});
