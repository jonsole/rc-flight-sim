import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';

let rocks, Obstacles, obstacles, water, terrain;
beforeAll(async () => {
  const loc = await import('../src/sim/location.js');
  loc.setLocation('bohinj', JSON.parse(readFileSync('src/locations/bohinj.json', 'utf8')));
  rocks = await import('../src/sim/rocks.js');
  ({ Obstacles } = await import('../src/sim/obstacles.js'));
  terrain = await import('../src/sim/terrain.js');
  water = await import('../src/sim/water.js');
  obstacles = new Obstacles();
}, 60000);

describe("the river's rocks", () => {
  it('are solid, from the middle to the drawn surface', () => {
    const list = rocks.riverRocks().rocks;
    expect(list.length).toBeGreaterThan(300);
    const near = [];
    for (let i = 0; i < list.length; i += 37) {
      const k = list[i];
      obstacles.near(k.x, k.z, 0.1, near);
      const s = near.find((n) => n.type === 'rock' && n.x === k.x && n.z === k.z);
      expect(s).toBeTruthy();
      expect(Obstacles.test(s, k.x, k.y, k.z).depth).toBeGreaterThan(0.05);
      expect(Obstacles.test(s, k.x, k.y + 2 * s.r, k.z)).toBeNull();
      // Down onto it: pushed back up, and out of it by about that much.
      let y = k.y + s.r;
      while (!Obstacles.test(s, k.x, y, k.z)) y -= 0.002;
      const hit = Obstacles.test(s, k.x, y - 0.03, k.z);
      expect(hit.soft).toBeUndefined();
      expect(hit.ny).toBeGreaterThan(0.2);
      expect(Math.hypot(hit.nx, hit.ny, hit.nz)).toBeCloseTo(1, 5);
      expect(hit.depth).toBeGreaterThan(0.004);
      expect(hit.depth).toBeLessThan(0.06);
    }
  });

  it('stay low, by the water', () => {
    for (const k of rocks.riverRocks().rocks) {
      expect(k.y - terrain.heightAt(k.x, k.z)).toBeLessThan(3);
      expect(Math.max(...k.size)).toBeLessThan(2);
    }
  });
});
