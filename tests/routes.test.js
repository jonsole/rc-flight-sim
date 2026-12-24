// Hotel Glocknerhof's roads, railway and river (tools/bake_routes.py,
// src/sim/routes.js): the drawing lies on the ground the physics uses.
import { describe, it, expect, beforeAll } from 'vitest';
import { setLocation } from '../src/sim/location.js';
import data from '../src/locations/glocknerhof.json';

let terrain;
let routes;
let onTerrain;
let Obstacles;
beforeAll(async () => {
  setLocation('glocknerhof', data);
  terrain = await import('../src/sim/terrain.js');
  routes = await import('../src/sim/routes.js');
  ({ onTerrain } = await import('../src/world/roads.js'));
  ({ Obstacles } = await import('../src/sim/obstacles.js'));
});

/** Points on the river's middle near the field, with the way across it. */
const middle = () => routes.RIVER.filter((q) => Math.max(Math.abs(q.x), Math.abs(q.z)) < 900).map((q, i, all) => {
  const b = all[Math.min(all.length - 1, i + 1)];
  const a = all[Math.max(0, i - 1)];
  const l = Math.hypot(b.x - a.x, b.z - a.z);
  return { ...q, nx: (b.z - a.z) / l, nz: -(b.x - a.x) / l };
});

describe('the river', () => {
  it('runs downhill all the way, down the valley to the east', () => {
    const r = routes.RIVER;
    expect(r.at(-1).x).toBeGreaterThan(r[0].x + 8000);
    for (let i = 1; i < r.length; i++) expect(r[i].level).toBeLessThanOrEqual(r[i - 1].level);
    expect(r[0].level - r.at(-1).level).toBeGreaterThan(10);
  });

  it('has its bed under the water and dry banks above it', () => {
    const list = middle();
    expect(list.length).toBeGreaterThan(150);
    for (const q of list) {
      expect(q.level - terrain.heightAt(q.x, q.z)).toBeGreaterThan(1.2);
      for (const [side, w] of [[1, q.left], [-1, q.right]]) {
        const at = (off) => terrain.heightAt(q.x + q.nx * side * (w + off), q.z + q.nz * side * (w + off));
        expect(at(-3)).toBeLessThan(q.level - 0.3);
        // (The wire of the edge itself moves a little where it bends.)
        expect(at(4)).toBeGreaterThan(q.level);
      }
    }
  });

  it('meets the ground round it without a step', () => {
    for (const q of middle().filter((_, i) => i % 5 === 0)) {
      let last = null;
      for (let u = -45; u <= 45; u += 0.25) {
        const h = terrain.heightAt(q.x + q.nx * u, q.z + q.nz * u);
        if (last !== null) expect(Math.abs(h - last)).toBeLessThan(0.45);
        last = h;
      }
    }
    // Nor where its carving ends.
    const end = routes.RIVER.find((q) => q.x > routes.RIVER_REACH - 90);
    for (let x = end.x; x < routes.RIVER_REACH + 20; x += 0.5) {
      expect(Math.abs(terrain.heightAt(x + 0.5, end.z) - terrain.heightAt(x, end.z))).toBeLessThan(0.45);
    }
    // The field is far from it, and as it was.
    expect(terrain.heightAt(0, 0)).toBe(terrain.gridSurfaceAt(0, 0));
  });

  it('has no trees standing in it', () => {
    for (const t of new Obstacles().trees) expect(routes.inRiver(t.x, t.z)).toBe(false);
  });
});

describe('the roads', () => {
  it('are hard under the wheels: asphalt past the pits, gravel by the river', () => {
    expect(terrain.bareSurfaceAt(-18.3, 3.2)).toBe(terrain.SURFACES.road);
    const gravel = data.roads.find((r) => r.kind === 'gravel' && Math.abs(r.pts[0]) < 900 && Math.abs(r.pts[1]) < 900);
    expect([terrain.SURFACES.track, terrain.SURFACES.road]).toContain(terrain.bareSurfaceAt(gravel.pts[4], gravel.pts[5]));
    // The runway is still grass.
    expect(terrain.bareSurfaceAt(40, 40)).not.toBe(terrain.SURFACES.road);
  });

  it('are cut to lie exactly on the terrain, with nothing lost', () => {
    const area = (p) => Math.abs(p.reduce((sum, [x, z], i) => sum + x * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * z, 0)) / 2;
    for (const quad of [
      [[-31, 3, 1, 0], [-27, 1, -1, 0], [-20, 22, -1, 22], [-24, 24, 1, 22]],
      [[500, -400, 1, 0], [507, -402, -1, 0], [530, -380, -1, 30], [523, -377, 1, 30]],
      [[1500, 700, 1, 0], [1507, 698, -1, 0], [1530, 720, -1, 30], [1523, 723, 1, 30]],
    ]) {
      let sum = 0;
      onTerrain(quad, (poly) => {
        sum += area(poly);
        // Flat on one triangle: its middle is where its corners put it.
        const n = poly.length;
        const [x, z] = [0, 1].map((k) => poly.reduce((a, p) => a + p[k], 0) / n);
        const y = poly.reduce((a, p) => a + terrain.gridSurfaceAt(p[0], p[1]), 0) / n;
        expect(y).toBeCloseTo(terrain.gridSurfaceAt(x, z), 3);
      });
      expect(sum).toBeCloseTo(area(quad), 3);
    }
  });
});
