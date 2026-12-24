import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { prepareBuilding } from '../src/sim/buildings.js';
import { buildingsMesh } from '../src/world/buildings.js';
import { surface, weatherTile } from '../src/world/facades.js';

function buildings(id) {
  const url = new URL(`../src/locations/${id}.json`, import.meta.url);
  return JSON.parse(readFileSync(url, 'utf8')).buildings.map(prepareBuilding);
}

describe('real-site scenery', () => {
  it.each(['waterbeach', 'impington', 'glocknerhof'])('batches %s in one mesh with valid facade coordinates', id => {
    const mesh = buildingsMesh(buildings(id), id);
    expect(mesh.children).toHaveLength(0);
    expect(Array.isArray(mesh.material)).toBe(false);
    const { position, bay, color, normal, rise } = mesh.geometry.attributes;
    for (const a of [position, bay, color, normal, rise]) {
      expect(a.count).toBe(position.count);
      expect(a.array.every(Number.isFinite)).toBe(true);
    }
    const layers = new Set(Object.values(surface));
    expect(bay.array.every((n, i) => i % 3 !== 2 || (layers.has(n) && n === bay.getZ(Math.floor(i / 9) * 3)))).toBe(true);
  });

  it('anchors dampness to each foundation regardless of altitude', () => {
    const b = buildings('waterbeach')[0];
    const shifted = { ...b, y0: b.y0 + 350, ridge: b.ridge + 350, eave: b.eave + 350 };
    const heights = building => buildingsMesh([building], 'waterbeach').geometry.attributes.rise.array;
    expect(heights(b)).toEqual(heights(shifted));
    expect(Math.min(...heights(b))).toBe(0);
  });

  it('bakes stable, nonuniform weathering without glass in the weather layer', () => {
    const pixels = weatherTile();
    expect(pixels.length).toBe(128 * 128 * 4);
    expect(pixels).toEqual(weatherTile());
    for (let channel = 0; channel < 3; channel++) {
      const values = pixels.filter((_, i) => i % 4 === channel);
      expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(100);
    }
    expect(pixels.every((n, i) => i % 4 !== 3 || n === 255)).toBe(true);
  });

  it('matches the brick scale at the top of a two-bay gable wall', () => {
    const b = prepareBuilding({ pts: [[0, 0], [12, 0], [12, 7], [0, 7]], h: 9, eave: 6, kind: 'house' });
    // Include several finishes and find a brick gable, independent of bay ordering.
    const { bay } = buildingsMesh([b, b, b, b], 'waterbeach').geometry.attributes;
    const end = Array.from({ length: bay.count / 3 }, (_, i) => i * 3)
      .find(i => bay.getZ(i) === surface.brick);
    expect(end).toBeDefined();
    expect(bay.getZ(end)).toBe(surface.brick);
    expect(bay.getX(end + 1)).toBe(2);
    expect(bay.getX(end + 2)).toBe(1);
    expect(bay.getY(end + 2)).toBeCloseTo(-3 * 2 / 6.3);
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
