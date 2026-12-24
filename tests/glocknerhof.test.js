// Hotel Glocknerhof (Berg im Drautal, Austria): the baked site loads with
// the mountains round the valley, the runway is clear and mown, and the
// pyramid tent and the safety net are solid.
import { describe, it, expect, beforeAll } from 'vitest';
import { setLocation, inField, clubToWorld, LOCATION } from '../src/sim/location.js';
import { snowLineFor, snowAtHeight } from '../src/world/snow.js';
import data from '../src/locations/glocknerhof.json';

let terrain;
let Obstacles;
beforeAll(async () => {
  setLocation('glocknerhof', data);
  terrain = await import('../src/sim/terrain.js');
  ({ Obstacles } = await import('../src/sim/obstacles.js'));
});

describe('Hotel Glocknerhof', () => {
  it('has a level field in a valley with real mountains round it', () => {
    expect(terrain.heightAt(0, 0)).toBeCloseTo(0, 3);
    expect(inField(0, 0)).toBe(true);
    // The terrain covers the mountains (14 km), not the usual 7 km.
    expect(terrain.TERRAIN_SIZE).toBeGreaterThan(13000);
    // The hotel sits on the hillside about 600 m north-west, ~60 m up...
    const hotel = terrain.heightAt(-560, -620);
    expect(hotel).toBeGreaterThan(30);
    expect(hotel).toBeLessThan(120);
    // ...and the peaks 4-6 km away stand well over 1000 m above the valley.
    let peak = 0;
    for (let x = -6000; x <= 6000; x += 250) {
      for (const z of [-5500, -4500, 4500, 5500]) peak = Math.max(peak, terrain.heightAt(x, z));
    }
    expect(peak).toBeGreaterThan(1000);
  });

  it('has a clear 200 m mown runway in front of the pilot', () => {
    const r = terrain.RUNWAY;
    expect(r.length).toBe(200);
    const ob = new Obstacles();
    for (let t = -0.49; t <= 0.49; t += 0.07) {
      const [x, z] = clubToWorld(r.x + t * r.length, r.z);
      expect(terrain.surfaceAt(x, z).name).toBe('mown runway');
      expect(Math.abs(terrain.heightAt(x, z))).toBeLessThan(0.05);
      // Nothing to hit across it, from the grass to 10 m up.
      for (let w = -0.5; w <= 0.5; w += 0.1) {
        const [px, pz] = clubToWorld(r.x + t * r.length, r.z + w * r.width);
        for (const y of [0.3, 2, 5, 10]) {
          expect(ob.near(px, pz, 1).filter((s) => Obstacles.test(s, px, y, pz))).toHaveLength(0);
        }
      }
    }
  });

  it('has the pyramid tent instead of a tree there, and the safety net, both solid', () => {
    const ob = new Obstacles();
    expect(ob.trees.length).toBeGreaterThan(1000);
    expect(ob.trees.filter((t) => Math.hypot(t.x + 4, t.z - 30) < 8)).toHaveLength(0);
    // Solid (a depth and a normal to push out along), not soft like foliage.
    const hit = (x, y, z, name) => ob.near(x, z, 1).filter((s) => s.name === name).map((s) => Obstacles.test(s, x, y, z)).find((h) => h);
    for (const y of [1, 3, 6]) expect(hit(-4 + 1, y, 30, 'the tent')?.depth).toBeGreaterThan(0);
    expect(hit(-4, 8, 30, 'the tent')).toBeUndefined(); // over the top
    // The net, 2.5 m west of the pilot, 2 m up.
    expect(hit(-2.49, 2, 0, 'the safety net')?.depth).toBeGreaterThan(0);
  });

  it('places all nine assembly tables and parasols behind the safety net', () => {
    const ob = new Obstacles();
    expect(ob.pits.stations).toHaveLength(9);
    const hit = (u, y, v, name) => {
      const [x, z] = clubToWorld(u, v);
      return ob.near(x, z, 1).some(s => s.name === name && Obstacles.test(s, x, y, z)?.depth > 0);
    };
    for (const { x, z } of ob.pits.stations) {
      expect(hit(x, .8, z, 'the pits table')).toBe(true);
      expect(hit(x, 1.5, z + .8, 'the parasol pole')).toBe(true);
      expect(hit(x + .6, 2.26, z + .8, 'the parasol')).toBe(true);
      expect(hit(x, 2.8, z + .8, 'the parasol')).toBe(false);
      expect(hit(x, .8, 2, 'the pits table')).toBe(false);
    }
    const { x, z } = ob.pits.shade;
    expect(hit(x + .5, 2.6, z, 'the shade')).toBe(true);
  });

  it('batches the cabin, marquee and assembly area into three finite meshes', async () => {
    const { fieldCabin, fieldMarquee, assemblyArea } = await import('../src/world/fieldPits.js');
    const { hut, tents, pits } = LOCATION.layout;
    const meshes = [fieldCabin(hut), fieldMarquee(tents[0]), assemblyArea(pits)];
    const { surface } = await import('../src/world/facades.js');
    const { position, bay, rise } = meshes[0].geometry.attributes;
    expect(bay.count).toBe(position.count);
    expect(rise.count).toBe(position.count);
    const layers = new Set(bay.array.filter((_, i) => i % 3 === 2));
    for (const kind of ['log', 'pane', 'shutter', 'tile']) expect(layers.has(surface[kind])).toBe(true);
    for (const m of meshes) {
      expect(m.isMesh).toBe(true);
      expect(m.children).toHaveLength(0);
      expect(Array.isArray(m.material)).toBe(false);
      for (const attr of Object.values(m.geometry.attributes)) expect(attr.array.every(Number.isFinite)).toBe(true);
    }
    expect(meshes.reduce((sum, m) => sum + m.geometry.attributes.position.count / 3, 0)).toBeLessThan(6000);
  });

  it('has a snow line through the year: the valley white in midwinter, the peaks into summer', () => {
    const table = LOCATION.layout.snowLine;
    const seasonal = { snow: 'seasonal' };
    const field = data.origin.height; // ~590 m
    const at = (day, h) => snowAtHeight(h, snowLineFor(table, seasonal, day));
    // January: the field and everything above under snow.
    expect(at(15, field)).toBe(1);
    // Christmas (wrapping the year end): already white.
    expect(at(358, field)).toBeGreaterThan(0.9);
    // April: the field green, the mountains white from ~1400 m.
    expect(at(105, field)).toBe(0);
    expect(at(105, 1800)).toBe(1);
    // August: none even on the tops; mid-June still on the peaks.
    expect(at(225, 2550)).toBe(0);
    expect(at(165, 2550)).toBe(1);
    // North faces hold it lower in the spring melt.
    expect(snowLineFor(table, seasonal, 120).aspect).toBeGreaterThan(300);
    // Snow off: none anywhere.
    expect(snowLineFor(table, { snow: 'off' }, 15).line).toBe(Infinity);
  });
});
