import { beforeAll, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { setLocation } from '../src/sim/location.js';
import data from '../src/locations/reiteralm.json';

let area, groomers, ob, sim, lights;
const eye = new Vector3(0, 40, 0);

beforeAll(async () => {
  setLocation('reiteralm', data);
  const { Obstacles } = await import('../src/sim/obstacles.js');
  ob = new Obstacles();
  sim = { ...(await import('../src/sim/terrain.js')), ...(await import('../src/sim/lamps.js')) };
  lights = await import('../src/world/nightLights.js');
  const { groomersOn, loopAt } = await import('../src/world/groomers.js');
  sim.loopAt = loopAt;
  // As skiArea has them (which needs a page to paint its sign on).
  const src = (await import('node:fs')).readFileSync('src/world/ski.js', 'utf8');
  expect(src).toMatch(/groomersOn\(ski\.pistes/);
  const open = data.ski.pistes.filter((p) => sim.EVENING_RUNS.includes(p.ref));
  area = open;
  groomers = groomersOn(data.ski.pistes, (x, z) => !sim.keepClear(x, z) && Math.max(Math.abs(x), Math.abs(z)) < 1540
    && !open.some(({ path }) => path.some(([a, b, w]) => Math.hypot(a - x, b - z) < w + 22))
    && !ob.lifts.some((l) => l.towers.some((t) => Math.hypot(t.x - x, t.z - z) < 15)));
});

it('three machines go round closed runs, clear of trees, towers, lamps and the runs still open', () => {
  expect(groomers.machines).toHaveLength(3);
  for (const loop of new Set(groomers.machines.map((m) => m.loop))) {
    expect(loop.length).toBeGreaterThan(250);
    let last = null;
    for (let d = 0; d <= loop.length; d += 2) {
      const [x, z] = sim.loopAt(loop, d);
      expect(data.ski.pistes.some((p) => p.path.some(([a, b, w]) => Math.hypot(a - x, b - z) < w + 8))).toBe(true);
      expect(area.some(({ path }) => path.some(([a, b, w]) => Math.hypot(a - x, b - z) < w))).toBe(false);
      const near = (list, r) => list.some((o) => Math.hypot(o.x - x, o.z - z) < r);
      expect(near(ob.trees, 2.6)).toBe(false);
      expect(near(ob.lamps.floods, 3)).toBe(false);
      for (const l of ob.lifts) expect(near(l.towers, 3.4)).toBe(false);
      // Steers gently, and closes.
      const [x1, z1] = sim.loopAt(loop, d + 3);
      const way = Math.atan2(x1 - x, z1 - z);
      if (last != null) expect(Math.abs(Math.atan2(Math.sin(way - last), Math.cos(way - last)))).toBeLessThan(0.75);
      last = way;
    }
  }
});

it('come out after dark, on the snow, with their headlights shining ahead', () => {
  const u = lights.lampUniforms;
  groomers.move(50, eye);
  expect(groomers.visible).toBe(false); // by day
  expect(u.beamAt.value.every((b) => b.w === 0)).toBe(true);
  const { uOn } = groomers.children[0].material.uniforms;
  uOn.value.x = 1;
  groomers.move(50, eye);
  expect(groomers.visible).toBe(true);
  const before = u.beamAt.value.map((b) => b.clone());
  groomers.move(52, eye);
  before.forEach((a, i) => {
    const b = u.beamAt.value[i];
    expect(a.w).toBe(1);
    const up = b.y - sim.heightAt(b.x, b.z);
    expect(up).toBeGreaterThan(1.8);
    expect(up).toBeLessThan(4.5);
    // It goes the way its lights shine.
    const to = u.beamTo.value[i];
    const went = new Vector3(b.x - a.x, b.y - a.y, b.z - a.z);
    expect(went.length()).toBeGreaterThan(5);
    expect(went.normalize().dot(to)).toBeGreaterThan(0.9);
  });
  // Put away with the snow, their lights too.
  groomers.move(53, null);
  expect(groomers.visible).toBe(false);
  expect(u.beamAt.value.every((b) => b.w === 0)).toBe(true);
  uOn.value.x = 0;
});
