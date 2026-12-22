import { expect, it } from 'vitest';
import { Canopy, floorUniforms } from '../src/world/canopy.js';
import { canGrow, Woodland } from '../src/world/woodland.js';
import { QUALITY } from '../src/world/quality.js';
import { seasonFor } from '../src/world/seasons.js';
import { RUNWAY } from '../src/sim/terrain.js';
import { clubToWorld } from '../src/sim/location.js';

const oak = { x: 0, y: 0, z: 150, h: 14, crownW: 5 };
const pine = { ...oak, x: -16, conifer: true };

it('keeps soft shade fixed to the world as the camera changes cells', () => {
  const map = new Canopy();
  map.index([oak, pine], [{ x: 15, z: 150, w: 2 }]);
  map.draw(0, 152);
  expect(map.sample(-16, 150, 0)).toBeGreaterThan(0.9);
  expect(map.sample(-16, 150, 1)).toBe(0);
  expect(map.sample(15, 150, 1)).toBeGreaterThan(0.8);
  const edge = map.sample(4, 150, 1);
  expect(edge).toBeGreaterThan(0);
  expect(edge).toBeLessThan(map.sample(0, 150, 1));
  map.draw(8, 144);
  expect(map.sample(4, 150, 1)).toBe(edge);
  map.index([], []);
  map.draw(8, 144);
  expect(map.sample(4, 150, 1)).toBe(0);
});

it('excludes the runway, pits and track but allows hedge margins', () => {
  expect(canGrow(...clubToWorld(RUNWAY.x, RUNWAY.z))).toBe(false);
  expect(canGrow(...clubToWorld(-8, 12))).toBe(false);
  expect(canGrow(-150, 95)).toBe(false);
  expect(canGrow(0, 150)).toBe(true);
});

it('repeats plant positions after a flyby and clears them after an edit', () => {
  for (const quality of Object.values(QUALITY)) {
    const wood = new Woodland(quality);
    wood.index([oak], []);
    wood.update(oak);
    const positions = wood.meshes.map(m => m.instanceMatrix.array.slice(0, m.count * 16));
    expect(positions.every(a => a.length && a.every(Number.isFinite))).toBe(true);
    wood.update({ x: 90, z: 160 });
    expect(wood.meshes.every(m => m.count === 0)).toBe(true);
    wood.update(oak);
    wood.meshes.forEach((m, i) => expect(m.instanceMatrix.array.slice(0, m.count * 16)).toEqual(positions[i]));
    wood.index([], []);
    wood.update(oak);
    expect(wood.meshes.every(m => m.count === 0)).toBe(true);
  }
});

it('increases litter in autumn and leaves evergreen ground free of broad leaves', () => {
  const wood = new Woodland(QUALITY.medium);
  wood.index([pine], []);
  wood.update(pine);
  expect(wood.grass.count).toBeGreaterThan(0);
  expect(wood.leaves.count).toBe(0);
  wood.season(seasonFor(164));
  const summer = floorUniforms.litter.value;
  wood.season(seasonFor(310));
  expect(floorUniforms.litter.value).toBeGreaterThan(summer);
  wood.season(seasonFor(10));
  expect(floorUniforms.leafCover.value).toBe(0);
});
