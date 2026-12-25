import { readFileSync } from 'node:fs';
import { Matrix4, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { prepareBuilding, roofAt } from '../src/sim/buildings.js';
import { BuildingDetails } from '../src/world/buildingDetails.js';
import { buildingsMesh } from '../src/world/buildings.js';
import { QUALITY } from '../src/world/quality.js';

const street = new Vector3(139, 5, 218);
function site(id, quality = QUALITY.medium) {
  const file = new URL(`../src/locations/${id}.json`, import.meta.url);
  const list = JSON.parse(readFileSync(file, 'utf8')).buildings.map(prepareBuilding);
  const details = new BuildingDetails(quality);
  const base = buildingsMesh(list, id, details);
  return { list, details, base };
}

it('extends the roof planes without changing the collision footprint or ridge', () => {
  const b = prepareBuilding({ pts: [[0,0],[12,0],[12,8],[0,8]], h: 7, eave: 4, kind: 'house' });
  const original = structuredClone(b);
  const { position } = buildingsMesh([b], 'waterbeach').geometry.attributes;
  expect(position.count).toBe(14 * 3);
  expect(Math.min(...position.array.filter((_,i) => i % 3 === 2))).toBeCloseTo(-.32);
  expect(Math.max(...position.array.filter((_,i) => i % 3 === 1))).toBeCloseTo(b.ridge);
  expect(b).toEqual(original);
  expect(roofAt(b, 6, 4)).toBe(b.ridge);
});

it.each(['low','medium','high'])('bounds %s trim, reuses it while stationary and releases distant caches', quality => {
  const { details } = site('waterbeach', QUALITY[quality]);
  const mesh = details.mesh;
  details.update(street);
  expect(mesh.count).toBeGreaterThan(0);
  expect(mesh.count).toBeLessThanOrEqual({ low: 900, medium: 1500, high: 3000 }[quality]);
  expect(mesh.castShadow).toBe(false);
  expect(mesh.receiveShadow).toBe(true);
  const version = mesh.instanceMatrix.version;
  details.update(street.clone().addScalar(1));
  expect(mesh.instanceMatrix.version).toBe(version);
  details.update(new Vector3(0, 2000, 0));
  expect(mesh.count).toBe(0);
  expect(details.sites.every(s => !s.parts)).toBe(true);
});

it('keeps fittings finite and correctly oriented on both wings of the hotel', () => {
  const { details, list } = site('glocknerhof');
  const transform = new Matrix4();
  for (const hotel of list.filter(b => b.kind === 'hotel')) {
    details.update(new Vector3(hotel.x0, hotel.ridge, hotel.z0));
    expect(details.mesh.count).toBeGreaterThan(100);
    for (let i = 0; i < details.mesh.count; i++) {
      details.mesh.getMatrixAt(i, transform);
      expect(transform.determinant()).toBeGreaterThan(0);
    }
  }
  details.update(new Vector3(0, 1.7, 0));
  expect(details.mesh.count).toBe(0);
});

it('changes the detail range on zoom even with a fixed viewpoint', () => {
  const details = new BuildingDetails(QUALITY.medium);
  details.add({ x0: 117, x1: 123, y0: 0, ridge: 6, z0: -3, z1: 3 }, put => {
    put(120, 3, 0, 1, 0, 1, 1, 1, 0xffffff);
  });
  const p = new Vector3(0, 0, 0);
  details.update(p, 1);
  expect(details.mesh.count).toBe(0);
  details.update(p, 2);
  expect(details.mesh.count).toBe(1);
});
