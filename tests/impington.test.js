// Impington Village College: the baked site loads, you stand by the big tree
// in the middle of its (L-shaped) playing field, and take off from the grass.
import { describe, it, expect, beforeAll } from 'vitest';
import { setLocation, inField, pilotSpot, clubToWorld, LOCATION } from '../src/sim/location.js';
import data from '../src/locations/impington.json';

let terrain;
let Obstacles;
beforeAll(async () => {
  setLocation('impington', data);
  terrain = await import('../src/sim/terrain.js');
  ({ Obstacles } = await import('../src/sim/obstacles.js'));
});

describe('Impington Village College', () => {
  it('starts you on the playing field, on grass, at ground level', () => {
    expect(inField(0, 0)).toBe(true);
    expect(inField(0, -22)).toBe(true); // where take-offs start
    expect(terrain.surfaceAt(0, -22).name).toBe('field grass');
    expect(Math.abs(terrain.heightAt(0, 0))).toBeLessThan(0.3);
    // The college buildings to the north-west are off the field.
    expect(inField(-60, -200)).toBe(false);
    expect(terrain.surfaceAt(330, 250).name).toBe('rough grass');
    // A road is a road.
    const road = data.roads.find((r) => r.kind === 'asphalt');
    expect(terrain.surfaceAt(road.pts[4], road.pts[5]).name).toBe('road');
  });

  it('stands you 5 m south of the big tree, the plane and the strip to the south-east', () => {
    const [x, z] = pilotSpot();
    expect(inField(x, z)).toBe(true);
    const ob = new Obstacles();
    // Leaves (or a trunk) at any height up to 12 m, north of you: how far?
    const inTree = (d) => [1, 3, 5, 7, 9, 11].some((h) => ob.near(x, z - d, 2)
      .some((s) => Obstacles.test(s, x, terrain.heightAt(x, z - d) + h, z - d)));
    let d = 0;
    while (d < 30 && !inTree(d)) d += 0.25;
    expect(d).toBeGreaterThan(4);
    expect(d).toBeLessThan(6.5);
    // South-east: as far south as east, near enough.
    const se = ([a, b]) => Math.atan2(b - z, a - x) * 180 / Math.PI;
    const { takeoff, runway } = LOCATION.layout;
    expect(Math.abs(se([takeoff.x, takeoff.z]) - 45)).toBeLessThan(5);
    expect(Math.abs(se(clubToWorld(runway.x, runway.z)) - 45)).toBeLessThan(5);
    expect(takeoff.heading).toBe(135);
    // A clear run away from you.
    for (let r = 0; r < 80; r += 2) {
      const [a, b] = [takeoff.x + r * Math.SQRT1_2, takeoff.z + r * Math.SQRT1_2];
      expect(inField(a, b)).toBe(true);
      expect(ob.near(a, b, 4).filter((s) => Obstacles.test(s, a, terrain.heightAt(a, b) + 1.5, b))).toHaveLength(0);
    }
  });

  it('has no trees or buildings in the middle of the field', () => {
    const ob = new Obstacles();
    expect(ob.trees.length).toBeGreaterThan(1000);
    expect(ob.near(0, -22, 30)).toHaveLength(0);
    expect(ob.trees.filter((t) => t.conifer)).toHaveLength(0);
  });
});
