import { describe, expect, it, vi } from 'vitest';
import { besideBuildings, insideFootprint, nearestWall, prepareBuilding } from '../src/sim/buildings.js';

describe('trees and buildings', () => {
  const house = { pts: [[0, 0], [10, 0], [10, 10], [0, 10]], h: 6 };
  const tree = (x, z, h = 12, crownW = 4) => ({ x, z, h, crownW });

  it('a tree by a wall stands clear of it, one on the roof goes', () => {
    const [out, near, roof, bump, far] = [tree(0.5, 5), tree(-0.4, 5), tree(5, 5), tree(1, 5, 6.5), tree(-20, 5)];
    expect(besideBuildings([out, near, roof, bump, far], [house])).toEqual([out, near, far]);
    expect(out.x).toBeCloseTo(-1.2);
    expect(near.x).toBeCloseTo(-1.2);
    expect(near.crownW).toBeLessThan(2.1); // (not through the wall)
    expect(far).toEqual(tree(-20, 5));
    const bushes = [{ x: 5, z: 5, h: 1, w: 1 }, { x: -1, z: 5, h: 1, w: 1 }];
    expect(besideBuildings(bushes, [house])).toEqual([bushes[1]]);
  });

  for (const site of ['impington', 'waterbeach', 'reiteralm', 'glocknerhof']) {
    it(`none grow out of a building at ${site}`, async () => {
      // (The modules read the field as they load.)
      vi.resetModules();
      const { LOCATION, setLocation } = await import('../src/sim/location.js');
      setLocation(site, (await import(`../src/locations/${site}.json`)).default);
      const { Obstacles } = await import('../src/sim/obstacles.js');
      const ob = new Obstacles();
      const cell = (v) => Math.floor(v / 40);
      const grid = new Map();
      for (const b of LOCATION.data.buildings.map(prepareBuilding)) {
        for (let i = cell(b.x0 - 1); i <= cell(b.x1 + 1); i++) for (let j = cell(b.z0 - 1); j <= cell(b.z1 + 1); j++) (grid.get(`${i},${j}`) ?? grid.set(`${i},${j}`, []).get(`${i},${j}`)).push(b);
      }
      const bad = [];
      let trees = 0;
      for (const t of [...ob.trees, ...ob.bushes]) {
        const isTree = t.w == null;
        if (isTree) trees++;
        for (const b of grid.get(`${cell(t.x)},${cell(t.z)}`) ?? []) {
          if (insideFootprint(b, t.x, t.z) || (isTree && nearestWall(b, t.x, t.z).d < 0.5)) bad.push([t.x, t.z, t.h, b.kind]);
        }
      }
      expect(bad).toEqual([]);
      expect(trees).toBeGreaterThan(4000);
    });
  }
});
