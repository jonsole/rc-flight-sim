import { beforeAll, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { setLocation } from '../src/sim/location.js';
import { bridge } from '../src/sim/dolomites.js';
import { buildEntry } from '../src/aircraft/defs.js';
import cub from '../src/aircraft/models/buschtrottel-shockcub.json';
import floats from '../src/aircraft/models/fms-super-cub-1300-floats.json';

let env, Aircraft, waterBase;
beforeAll(async () => {
  setLocation('dolomites');
  const { physicsGround: ground } = await import('../src/sim/terrain.js');
  const { Obstacles } = await import('../src/sim/obstacles.js');
  const wet = await import('../src/sim/water.js');
  waterBase = wet.waterBase;
  env = { ground, water: wet.water, obstacles: new Obstacles() };
  ({ Aircraft } = await import('../src/sim/aircraft.js'));
});

it('keeps the lake, forest and summits in the flight model', () => {
  expect(env.ground.heightAt(0, -274)).toBeLessThan(-10);
  expect(env.ground.heightAt(45, -2786)).toBeGreaterThan(700);
  expect(env.obstacles.trees.length).toBeGreaterThan(5000);
  const base = waterBase(0, 0, env.obstacles);
  const ac = new Aircraft(buildEntry(floats).def, env);
  ac.resetOnGround(...base.start, base.heading);
  ac.update(.5);
  expect(ac.slices.some(s => s.wet > 0)).toBe(true);
  expect(ac.crashed).toBe(false);
});

it('leaves the vault clear up to the curved underside and blocks the parapets', () => {
  const { obstacles } = env;
  const hit = (x, y, z = bridge.z) => obstacles.near(x, z, 1).some(s => obstacles.constructor.test(s, x, y, z));
  expect(hit(0, 14)).toBe(false);
  expect(hit(0, 15)).toBe(true);
  expect(hit(12, 10)).toBe(true);
  expect(hit(12, 4)).toBe(false);
  expect(hit(0, 17)).toBe(false);
  expect(hit(0, 17, bridge.z + 2.8)).toBe(true);
});

it.each([0, -32, 32, 16])('flies the ShockCub across the span at x=%i', (x) => {
  const ac = new Aircraft(buildEntry(cub).def, env);
  ac.resetInAir(new Vector3(x, 5, -122), Math.PI / 2, 12);
  ac.assistMode = 'off';
  ac.controls.throttle = .33;
  ac.update(2.5);
  if (x === 16) {
    expect(ac.crashReason).toContain('stone bridge');
  } else {
    expect(ac.crashed).toBe(false);
    expect(ac.position.z).toBeLessThan(bridge.z - bridge.halfWidth - 1);
  }
});
