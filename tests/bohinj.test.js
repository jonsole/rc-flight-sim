import { beforeAll, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { LOCATION, setLocation } from '../src/sim/location.js';
import { buildEntry } from '../src/aircraft/defs.js';
import cub from '../src/aircraft/models/buschtrottel-shockcub.json';
import floats from '../src/aircraft/models/fms-super-cub-1300-floats.json';

let env, Aircraft, waterBase, riverAt, shoreDistance;
beforeAll(async () => {
  setLocation('bohinj', JSON.parse(readFileSync('src/locations/bohinj.json', 'utf8')));
  const { physicsGround: ground } = await import('../src/sim/terrain.js');
  const { Obstacles } = await import('../src/sim/obstacles.js');
  const wet = await import('../src/sim/water.js');
  waterBase = wet.waterBase;
  env = { ground, water: wet.water, obstacles: new Obstacles() };
  ({ Aircraft } = await import('../src/sim/aircraft.js'));
  ({ riverAt } = await import('../src/sim/routes.js'));
  ({ shoreDistance } = await import('../src/sim/bohinj.js'));
});

it('keeps the meadow strips level and dry and the Super Cub afloat', () => {
  for (const { x0, x1, z0, z1, y } of LOCATION.layout.levels) {
    // (The taxiing room round the edge follows the 8 m terrain grid.)
    for (const x of [x0 + 4, (x0 + x1) / 2, x1 - 4]) for (const z of [z0 + 4, (z0 + z1) / 2, z1 - 4]) {
      expect(Math.abs(env.ground.baseHeightAt(x, z) - y), `${x},${z}`).toBeLessThan(.2);
      expect(env.water.at(x, z)).toBeNull();
    }
  }
  expect(env.water.at(-3000,-620).level).toBe(-5);
  expect(env.ground.heightAt(-1300,-2400)).toBeGreaterThan(400);
  const base = waterBase(0,0,env.obstacles);
  const ac = new Aircraft(buildEntry(floats).def,env);
  ac.resetOnGround(...base.start,base.heading);
  ac.update(.5);
  expect(ac.slices.some(s => s.wet > 0)).toBe(true);
  expect(ac.crashed).toBe(false);
});

it.each([-9,9,0])('approaches Janezov most from the lake at z=%i', z => {
  const ac = new Aircraft(buildEntry(cub).def,env);
  ac.resetInAir(new Vector3(-12,-3,z),0,12);
  ac.assistMode = 'off';
  ac.controls.throttle = .33;
  ac.update(2.3);
  if (z === 0) expect(ac.crashReason).toContain('Janezov most');
  else {
    expect(ac.crashed).toBe(false);
    expect(ac.position.x).toBeGreaterThan(4);
  }
});

it('runs the lake into the river with no step, in the water or its level', async () => {
  const { OUTLET: o } = await import('../src/sim/routes.js');
  for (let across = -14; across <= 14; across += 2) {
    const at = (down) => [o.x + o.dx * down - o.dz * across, o.z + o.dz * down + o.dx * across];
    const [lake, river] = [at(-.4), at(.4)];
    expect(Math.abs(env.ground.heightAt(...lake) - env.ground.heightAt(...river)), `bed at ${across}`).toBeLessThan(.6);
    const [w0, w1] = [env.water.at(...lake), env.water.at(...river)];
    if (Math.abs(across) < 11) {
      expect(w0).not.toBeNull();
      expect(w1).not.toBeNull();
    }
    if (w0 && w1) expect(Math.abs(w0.level - w1.level)).toBeLessThan(.05);
    if (Math.abs(across) < 8) expect(Math.hypot(w1.flowX, w1.flowZ)).toBeGreaterThan(.4); // (the current starts there)
  }
});

it('keeps trees and bushes out of the church', async () => {
  const { churchShapes } = await import('../src/sim/bohinj.js');
  const { insideFootprint } = await import('../src/sim/buildings.js');
  const { Obstacles } = await import('../src/sim/obstacles.js');
  const obstacles = new Obstacles();
  for (const b of churchShapes()) {
    for (const t of [...obstacles.trees, ...obstacles.bushes]) {
      expect(insideFootprint(b, t.x, t.z)).toBe(false);
      if (t.w == null && t.h > 12) expect(Math.hypot(t.x - b.pts[0][0], t.z - b.pts[0][1])).toBeGreaterThan(8);
    }
  }
});

it('stands the church on its hill by the road, its porch and gate open', async () => {
  const { church, churchAt } = await import('../src/sim/bohinj.js');
  const { roadAt } = await import('../src/sim/routes.js');
  const { obstacles } = env;
  const hits = (name, x, y, z) => obstacles.near(x, z, 2).filter(s => s.name === name && obstacles.constructor.test(s, x, y, z));
  for (const { x, z, base, eave } of Object.values(church)) {
    const [u, v] = churchAt(x, z);
    const g = env.ground.heightAt(u, v);
    expect(g).toBeGreaterThan(base - 1);
    expect(g).toBeLessThan(base + 2.6);
    expect(hits('St John the Baptist', u, eave - .5, v).length).toBeGreaterThan(0);
  }
  // The wall stands clear of the road, all along it.
  for (const s of obstacles.shapes) if (s.name === 'the churchyard wall') expect(roadAt(s.x, s.z)).not.toBe('asphalt');
  expect(hits('the churchyard wall', 1.5, 2, -57)).toHaveLength(0);
});

it('keeps bushes, leaves and all, clear of the river and the lake', () => {
  const wet = env.obstacles.bushes.filter((b) => {
    const river = riverAt(b.x, b.z);
    return (river ? river.d : 99) < b.w || shoreDistance(b.x, b.z) < b.w;
  });
  expect(wet.map((b) => [b.x, b.z])).toEqual([]);
});

it('carries the road on to the bridge at its own height, both ends', () => {
  for (const z of [-34, -30, -26, -24.2, 24.2, 26, 30, 34]) {
    for (const x of [-3, 0, 2.5]) expect(Math.abs(env.ground.heightAt(x, z)), `${x},${z}`).toBeLessThan(0.45);
  }
});

it('stands the wheels on the bank as it is drawn, by the bridge', async () => {
  // (Drawn from the terrain grid, but for the river's own bank within 9 m of its water.)
  const { gridSurfaceAt } = await import('../src/sim/terrain.js');
  for (const s of [-1, 1]) for (let z = 24; z <= 46; z += 1) for (let x = -12; x <= 6; x += 1) {
    const d = riverAt(x, s * z, true)?.d ?? 99;
    if (d >= 9) expect(Math.abs(env.ground.baseHeightAt(x, s * z) - gridSurfaceAt(x, s * z)), `${x},${s * z}`).toBeLessThan(0.02);
  }
});

it('keeps trees and bushes off the launch strips, the bridge and the water', () => {
  const plants = [...env.obstacles.bushes, ...env.obstacles.trees];
  for (const { x0, x1, z0, z1 } of LOCATION.layout.levels) {
    expect(plants.filter(p => p.x > x0 - 2 && p.x < x1 + 2 && p.z > z0 - 2 && p.z < z1 + 2)).toEqual([]);
  }
  expect(plants.filter(p => Math.abs(p.x) < 5 && Math.abs(p.z) < 24)).toEqual([]);
  // (Some lean over the edge: none stand in the lake or the rivers.)
  const deep = p => { const w = env.water.at(p.x, p.z); return w && w.level - env.ground.heightAt(p.x, p.z) > .5; };
  expect(plants.filter(deep).length).toBeLessThan(5);
});

it('keeps buildings off the launch strips and gives the AI flyers the mown runway', async () => {
  const { chooseStrip } = await import('../src/ml/fieldStrip.js');
  const { pilotSpot } = await import('../src/sim/location.js');
  for (const { x0, x1, z0, z1 } of LOCATION.layout.levels) {
    expect(env.obstacles.buildings.filter(b => b.x1 > x0 && b.x0 < x1 && b.z1 > z0 && b.z0 < z1)).toEqual([]);
  }
  const [x, z] = pilotSpot();
  const strip = chooseStrip({ windFromDeg: 270, windSpeed: 3, ground: env.ground, obstacles: env.obstacles, pilot: { x, z } });
  expect(strip.kind).toBe('runway');
});

it('has level ground under the whole mown strip, as it is drawn (a flat sheet)', () => {
  const { x, z, length, width } = LOCATION.layout.runway;
  const y = env.ground.baseHeightAt(x, z);
  for (let a = -length / 2; a <= length / 2; a += 5) for (let b = -width / 2; b <= width / 2; b += 4) {
    expect(Math.abs(env.ground.baseHeightAt(x + a, z + b) - y)).toBeLessThan(0.002);
  }
});

it('joins its smaller bridges to the road at both ends', async () => {
  const { heightAt } = await import('../src/sim/terrain.js');
  const { decks } = await import('../src/sim/bohinj.js');
  const bridges = decks(heightAt).filter((d) => d.rail);
  expect(bridges).toHaveLength(10);
  for (const { a, b, y, y1 } of bridges) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    // No step on to it, nor steep, and the ground doesn't come up through it.
    for (const [p, h, s] of [[a, y, -1], [b, y1, 1]]) {
      const on = [p[0] + (s * (b[0] - a[0])) / l, p[1] + (s * (b[1] - a[1])) / l];
      expect(Math.abs(heightAt(...on) - h)).toBeLessThan(0.3);
    }
    expect(Math.abs(y1 - y) / l).toBeLessThan(0.15); // (a footpath on a hillside is the steepest)
    for (let t = 0; t <= 1; t += 0.05) expect(heightAt(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t)).toBeLessThan(y + (y1 - y) * t + 0.05);
  }
});

it('runs its banks on unbroken past the old bridge, from the lake to the river', async () => {
  const { heightAt } = await import('../src/sim/terrain.js');
  const { OUTLET } = await import('../src/sim/routes.js');
  const { span } = await import('../src/sim/bohinj.js');
  // They change over under the bridge, where it can't be seen.
  expect(Math.abs(OUTLET.x)).toBeLessThan(span.halfWidth - 1);
  for (const side of [-1, 1]) for (let x = span.halfWidth; x < 16; x += 0.1) for (let z = 12; z < 40; z += 0.5) {
    expect(Math.abs(heightAt(x + 0.1, side * z) - heightAt(x, side * z))).toBeLessThan(0.15);
    expect(Math.abs(heightAt(-x - 0.1, side * z) - heightAt(-x, side * z))).toBeLessThan(0.15);
  }
});

it('leaves out the bed of the lake only where the water is solid over it', async () => {
  const { shoreDistance, wellOut } = await import('../src/sim/bohinj.js');
  let out = 0;
  for (let x = -4200; x < -20; x += 48) for (let z = -1100; z < 400; z += 48) {
    if (!wellOut(x, z, x + 48, z + 48)) continue;
    out++;
    for (let i = 0; i <= 16; i++) for (let j = 0; j <= 16; j++) expect(shoreDistance(x + i * 3, z + j * 3)).toBeLessThan(-14);
  }
  expect(out).toBeGreaterThan(700);
});
