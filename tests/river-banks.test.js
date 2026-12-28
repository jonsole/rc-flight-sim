import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Texture } from 'three';
import { setLocation } from '../src/sim/location.js';

// The terrain leaves out everything within 8.7 m of the water (river.js
// riverGround): the bank's own mesh has to cover all of it, or you see
// through the ground.
it('covers the banks with no gaps, where rivers bend, widen and meet', async () => {
  setLocation('bohinj', JSON.parse(readFileSync('src/locations/bohinj.json', 'utf8')));
  const { makeRiver } = await import('../src/world/river.js');
  const { riverAt, inLake } = await import('../src/sim/routes.js');
  const { bed } = makeRiver(new Texture());
  const p = bed.geometry.attributes.position;
  const index = bed.geometry.index.array;
  const STEP = 0.5, HALF = 700, n = (2 * HALF) / STEP;
  const covered = new Uint8Array(n * n);
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => [p.getX(index[t + k]), p.getZ(index[t + k])]);
    const [x0, x1] = [Math.min(a[0], b[0], c[0]), Math.max(a[0], b[0], c[0])];
    const [z0, z1] = [Math.min(a[1], b[1], c[1]), Math.max(a[1], b[1], c[1])];
    if (x1 < -HALF || x0 > HALF || z1 < -HALF || z0 > HALF) continue;
    const side = (u, v, x, z) => (v[0] - u[0]) * (z - u[1]) - (v[1] - u[1]) * (x - u[0]);
    for (let j = Math.max(0, Math.ceil((z0 + HALF) / STEP)); j <= Math.min(n - 1, (z1 + HALF) / STEP); j++) {
      for (let i = Math.max(0, Math.ceil((x0 + HALF) / STEP)); i <= Math.min(n - 1, (x1 + HALF) / STEP); i++) {
        const [x, z] = [i * STEP - HALF, j * STEP - HALF];
        const s = [side(a, b, x, z), side(b, c, x, z), side(c, a, x, z)];
        if (Math.min(...s) >= -1e-6 || Math.max(...s) <= 1e-6) covered[j * n + i] = 1;
      }
    }
  }
  const gaps = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    if (covered[j * n + i]) continue;
    const [x, z] = [i * STEP - HALF, j * STEP - HALF];
    const d = riverAt(x, z)?.d ?? 99;
    if (d < 8.8 && !inLake(x, z)) gaps.push([x, z, +d.toFixed(1)]);
  }
  expect(gaps.slice(0, 20), `${gaps.length} gaps`).toEqual([]);
}, 60000);
