import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { LAYER } from '../src/world/layers.js';

describe('drawing order of see-through things', () => {
  it('those on the ground come after the night sky, and before the clouds and smoke', () => {
    const { nightSky, stars, ...ground } = LAYER;
    expect(nightSky).toBeLessThan(stars);
    expect(stars).toBeLessThan(Math.min(...Object.values(ground)));
    // (The cirrus, drawn first of the rest.)
    const cirrus = Number(readFileSync('src/world/clouds.js', 'utf8').match(/cirrus\.renderOrder = (-?[\d.]+)/)[1]);
    expect(Math.max(...Object.values(ground))).toBeLessThan(cirrus);
    expect(LAYER.road).toBeLessThan(LAYER.water);
    expect(LAYER.water).toBeLessThan(LAYER.shadow);
    expect(LAYER.paint).toBeLessThan(LAYER.shadow);
  });

  it('roads, water, snow marks and shadows all use them', () => {
    for (const f of ['world/roads.js', 'world/river.js', 'world/water.js', 'world/snowTracks.js', 'view/planeShadow.js', 'game/shadow.js', 'game/courses.js']) {
      const orders = [...readFileSync(`src/${f}`, 'utf8').matchAll(/renderOrder = ([^;]+);/g)].map((m) => m[1]);
      expect(orders.length, f).toBeGreaterThan(0);
      for (const o of orders) expect(o, f).toMatch(/^LAYER\./);
    }
  });
});
