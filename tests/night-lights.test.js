import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataUtils } from 'three';

const site = (id) => JSON.parse(readFileSync(new URL(`../src/locations/${id}.json`, import.meta.url)));

async function field(id) {
  const { setLocation } = await import('../src/sim/location.js');
  setLocation(id, id === 'home' ? null : site(id));
  const { Obstacles } = await import('../src/sim/obstacles.js');
  return new Obstacles();
}

beforeEach(() => vi.resetModules());
afterEach(async () => {
  const { setLocation } = await import('../src/sim/location.js');
  setLocation('home', null);
});

describe('lamps', () => {
  for (const [id, street, floods] of [['bohinj', 150, 0], ['reiteralm', 80, 50], ['glocknerhof', 30, 0], ['impington', 250, 0], ['waterbeach', 150, 0]]) {
    it(`stand through ${id}'s villages, clear of roads, houses and flying`, async () => {
      const ob = await field(id);
      const { roadAt } = await import('../src/sim/routes.js');
      const { keepClear } = await import('../src/sim/lamps.js');
      const { insideFootprint } = await import('../src/sim/buildings.js');
      expect(ob.lamps.street.length).toBeGreaterThan(street);
      expect(ob.lamps.floods.length).toBeGreaterThanOrEqual(floods);
      for (const l of [...ob.lamps.street, ...ob.lamps.floods]) {
        expect(roadAt(l.x, l.z)).toBeNull();
        expect(keepClear(l.x, l.z)).toBe(false);
        expect(ob.buildings.some((b) => insideFootprint(b, l.x, l.z))).toBe(false);
      }
      // Solid.
      const posts = ob.shapes.filter((s) => /street lamp|floodlight/.test(s.name));
      expect(posts.length).toBe(ob.lamps.street.length + ob.lamps.floods.length);
    }, 40000);
  }

  it('has none at the made-up field but the clubhouse\'s own', async () => {
    const ob = await field('home');
    const { hutLamp } = await import('../src/sim/lamps.js');
    expect(ob.lamps).toEqual({ street: [], floods: [] });
    expect(hutLamp()).toHaveLength(2);
  });
});

describe('the light they give', () => {
  it('is brightest underneath, gone past its reach, and reaches up from the ground there', async () => {
    await field('home');
    const { bakeLamps } = await import('../src/world/nightLights.js');
    const { heightAt } = await import('../src/sim/terrain.js');
    const n = 128;
    const map = bakeLamps([{ x: 40, z: -60, r: 25, up: 5, rgb: [2, 1, 0.5] }], 200, n).image.data;
    const at = (x, z) => {
      const o = 4 * (Math.floor(((z + 200) / 400) * n) * n + Math.floor(((x + 200) / 400) * n));
      return [0, 1, 2, 3].map((c) => DataUtils.fromHalfFloat(map[o + c]));
    };
    expect(at(40, -60)[0]).toBeGreaterThan(1.5);
    expect(at(40, -60)[3]).toBeCloseTo(heightAt(40, -60) + 5, 0);
    expect(at(52, -60)[0]).toBeLessThan(at(40, -60)[0] / 2);
    expect(at(52, -60)[0]).toBeGreaterThan(0);
    expect(at(80, -60).slice(0, 3)).toEqual([0, 0, 0]);
  });

  it('comes on at dusk, with most windows lit in the evening and few in the small hours', async () => {
    const { lampsOn, windowsLit, occupied } = await import('../src/world/nightLights.js');
    expect(lampsOn(10)).toBe(0);
    expect(lampsOn(-6)).toBe(1);
    expect(windowsLit(20)).toBeGreaterThan(0.5);
    expect(windowsLit(3)).toBeLessThan(0.1);
    for (let h = 0; h < 24; h += 0.25) expect(Math.abs(windowsLit(h + 0.25) - windowsLit(h))).toBeLessThan(0.12);
    expect(occupied({ kind: 'shed', x0: 1, z0: 2 })).toBe(0);
    expect(occupied({ kind: 'hotel', x0: 1, z0: 2 })).toBeGreaterThan(0.5);
  });

  it('shows the towns beyond the detailed map, inside their outlines', async () => {
    await field('home');
    const { townPoints } = await import('../src/world/nightLights.js');
    const list = townPoints([[-500, -500, 500, -500, 500, 500, -500, 500]], 300, 500);
    expect(list.length).toBeGreaterThan(200);
    expect(list.length).toBeLessThan(620);
    for (const { x, z } of list) {
      expect(Math.max(Math.abs(x), Math.abs(z))).toBeLessThanOrEqual(500);
      expect(Math.max(Math.abs(x), Math.abs(z))).toBeGreaterThanOrEqual(300);
    }
  });
});

it('draws the night sky before the water, which mightn\'t have a bed behind it', async () => {
  const { LAYER } = await import('../src/world/layers.js');
  expect(LAYER.nightSky).toBeLessThan(LAYER.stars);
  expect(LAYER.stars).toBeLessThan(Math.min(LAYER.road, LAYER.water, LAYER.ice));
});
