import { beforeAll, expect, it } from 'vitest';
import { inField, setLocation } from '../src/sim/location.js';
import { QUALITY } from '../src/world/quality.js';
import { seasonFor } from '../src/world/seasons.js';
import data from '../src/locations/waterbeach.json';

let Meadow, terrain;
beforeAll(async () => {
  setLocation('waterbeach', data);
  terrain = await import('../src/sim/terrain.js');
  ({ Meadow } = await import('../src/world/meadow.js'));
});

const edge = { x: 24, z: -36 };
function roots(mesh) {
  const a = mesh.instanceMatrix.array;
  return Array.from({ length: mesh.count }, (_, i) => [a[16 * i + 12], a[16 * i + 14]]);
}

it('keeps short grass on turf and flowers and long grass in the rough', () => {
  const meadow = new Meadow(QUALITY.medium);
  for (const view of [edge, { x: 20, z: -6 }]) {
    meadow.update(view);
    for (const m of meadow.meshes) {
      if (view === edge) expect(m.count).toBeGreaterThan(0);
      const surface = m === meadow.cut ? terrain.SURFACES.grass : terrain.SURFACES.rough;
      expect(roots(m).every(([x, z]) => inField(x, z) && terrain.bareSurfaceAt(x, z) === surface)).toBe(true);
    }
  }
});

it('keeps the same patches after a flyby at every graphics setting', () => {
  for (const q of Object.values(QUALITY)) {
    const meadow = new Meadow(q);
    meadow.update(edge);
    const first = meadow.meshes.map(roots);
    meadow.update({ x: 240, z: -150 });
    expect(meadow.meshes.every(m => !m.count)).toBe(true);
    meadow.update(edge);
    meadow.meshes.forEach((m, i) => {
      expect(m.count).toBeLessThanOrEqual(m.instanceMatrix.count);
      expect(roots(m)).toEqual(first[i]);
    });
  }
});

it('keeps summer flowers out of winter scenes', () => {
  const meadow = new Meadow(QUALITY.low);
  meadow.season(172, seasonFor(172));
  expect(meadow.flowers.material.visible).toBe(true);
  meadow.season(10, seasonFor(10));
  expect(meadow.flowers.material.visible).toBe(false);
});

it('restores patches after a vertical descent into the same grid cell', () => {
  const meadow = new Meadow(QUALITY.medium);
  meadow.update({ ...edge, y: 100 });
  expect(meadow.meshes.every(m => !m.count)).toBe(true);
  meadow.update({ ...edge, y: 30 });
  expect(meadow.cut.count).toBe(0);
  expect(meadow.rough.count).toBeGreaterThan(0);
  meadow.update({ ...edge, y: 1 });
  expect(meadow.cut.count).toBeGreaterThan(0);
});
