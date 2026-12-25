// The club lake's jetty and reeds (src/sim/jetty.js, src/world/reeds.js).
import { describe, it, expect } from 'vitest';
import { LAKE, lakeQ } from '../src/sim/lake.js';
import { heightAt } from '../src/sim/terrain.js';
import { JETTY, jettyAt } from '../src/sim/jetty.js';
import { Obstacles } from '../src/sim/obstacles.js';
import { reedSpots } from '../src/world/reeds.js';

describe('the club lake', () => {
  it('has a jetty from the bank out over deep water, solid', () => {
    const [x0, z0] = jettyAt(0, 0);
    const [x1, z1] = jettyAt(JETTY.length, 0);
    expect(Math.abs(heightAt(x0, z0) - JETTY.y)).toBeLessThan(0.5);
    expect(LAKE.level - heightAt(x1, z1)).toBeGreaterThan(0.6);
    expect(new Obstacles().shapes.some((s) => s.name === 'the jetty')).toBe(true);
  });

  it('has reeds along its edge, clear of the jetty', () => {
    const spots = reedSpots().flat();
    expect(spots.length).toBeGreaterThan(100);
    for (const { x, z } of spots) {
      expect(lakeQ(x, z)).toBeGreaterThan(0.8);
      expect(lakeQ(x, z)).toBeLessThan(1.2);
      expect(Math.hypot(x - JETTY.x, z - JETTY.z)).toBeGreaterThan(2.5);
    }
  });
});
