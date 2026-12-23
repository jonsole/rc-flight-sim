import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { prepareBuilding } from '../src/sim/buildings.js';
import { buildingsMesh } from '../src/world/buildings.js';
import { surface } from '../src/world/facades.js';

function buildings(id) {
  const url = new URL(`../src/locations/${id}.json`, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8')).buildings.map(prepareBuilding);
}

describe('real-site scenery', () => {
  it.each(['waterbeach', 'impington', 'glocknerhof'])('batches %s in one mesh with valid facade coordinates', id => {
    const mesh = buildingsMesh(buildings(id), id);
    expect(mesh.children).toHaveLength(0);
    expect(Array.isArray(mesh.material)).toBe(false);
    const { position, bay, color, normal } = mesh.geometry.attributes;
    for (const a of [position, bay, color, normal]) {
      expect(a.count).toBe(position.count);
      expect(a.array.every(Number.isFinite)).toBe(true);
    }
    const layers = new Set(Object.values(surface));
    expect(bay.array.every((n, i) => i % 3 !== 2 || (layers.has(n) && n === bay.getZ(Math.floor(i / 9) * 3)))).toBe(true);
  });

  it('limits the landmark to the two Glocknerhof hotel footprints', () => {
    const hotels = buildings('glocknerhof').filter(b => b.kind === 'hotel');
    expect(hotels).toHaveLength(2);
    for (const b of hotels) {
      const hasRails = id => buildingsMesh([b], id).geometry.attributes.bay.array
        .some((v, i) => i % 3 === 2 && v === surface.rail);
      expect(hasRails('glocknerhof')).toBe(true);
      expect(hasRails('waterbeach')).toBe(false);
    }
  });
});
