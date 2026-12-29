// The lakes and ponds of the English fields: their beds and banks as drawn are
// the ground the physics has, and leave no gap.
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('../src/world/ground.js', async () => {
  const { Color } = await import('three');
  return { addGroundDetail: (m) => m, groundTint: (x, z, h, out) => (out ?? new Color()).set(1, 1, 1) };
});

describe.each(['waterbeach', 'impington'])('%s: its ponds', (id) => {
  let beds, terrain, maps, ponds;
  beforeAll(async () => {
    vi.resetModules();
    const { setLocation } = await import('../src/sim/location.js');
    setLocation(id, JSON.parse(readFileSync(`src/locations/${id}.json`)));
    terrain = await import('../src/sim/terrain.js');
    ponds = await import('../src/sim/ponds.js');
    maps = terrain.pondMaps();
    beds = (await import('../src/world/ponds.js')).makePondBeds(null);
  });

  it('have a bed and banks over all the terrain leaves out, at the height the wheels touch', () => {
    expect(beds.children).toHaveLength(maps.length);
    beds.children.forEach(({ geometry: { attributes: { position: p }, index } }, n) => {
      const { level, x0, z0, w, h, d } = maps[n];
      const covered = new Set();
      for (let q = 0; q < index.count; q += 6) {
        const [a, c] = [index.getX(q), index.getX(q + 5)];
        for (let x = p.getX(a); x < p.getX(c); x += 2) for (let z = p.getZ(a); z < p.getZ(c); z += 2) covered.add(`${x},${z}`);
      }
      let missing = 0;
      for (let k = 0; k < d.length; k++) {
        const [i, j] = [k % w, Math.floor(k / w)];
        if (i < w - 1 && j < h - 1 && d[k] < ponds.BANK - 0.4 && !covered.has(`${x0 + i * 4},${z0 + j * 4}`)) missing++;
      }
      expect(missing).toBe(0);
      for (let k = 0; k < p.count; k++) {
        const y = terrain.heightAt(p.getX(k), p.getZ(k));
        expect(Math.abs(p.getY(k) - y)).toBeLessThan(0.031);
        if (terrain.nearestLake(p.getX(k), p.getZ(k))?.d < 8) expect(y).toBeGreaterThan(level - 2.2);
      }
    });
  });

  it('are deep in the middle, shallow at the edge, and dry on the bank', () => {
    for (const { level, d, x0, z0, w } of maps) for (let k = 0; k < d.length; k++) {
      const at = [x0 + (k % w) * 4, z0 + Math.floor(k / w) * 4];
      if (terrain.nearestLake(...at)?.level !== level) continue; // (two side by side)
      const over = terrain.heightAt(...at) - level;
      if (d[k] < -6) expect(over).toBeCloseTo(-ponds.DEEP, 1);
      if (d[k] > 1.6 && d[k] < 10) expect(over).toBeGreaterThan(-0.45);
      if (d[k] <= 0) expect(over).toBeLessThan(-0.05);
    }
  });
});
