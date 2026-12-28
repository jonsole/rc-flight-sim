import { expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { launches, fieldStart, selectedLaunch } from '../src/sim/launch.js';
import { buildEntry } from '../src/aircraft/defs.js';
import cub from '../src/aircraft/models/buschtrottel-shockcub.json';
import biplane from '../src/aircraft/models/eflite-se5a-900.json';

it('keeps launch choices local to a field, including previous ski preferences', () => {
  const settings = { skiLaunch: 'forest', fieldLaunches: { home: 'woodland', waterbeach: 'avenue' } };
  expect(selectedLaunch('reiteralm', settings)).toBe('forest');
  expect(selectedLaunch('home', settings, 'lakeside')).toBe('lakeside');
  expect(selectedLaunch('home', settings, 'forest')).toBe('woodland');
  expect(selectedLaunch('waterbeach', settings)).toBe('avenue');
  expect(selectedLaunch('impington', settings, 'constructor')).toBe('centre');
});

for (const field of ['home', 'waterbeach', 'impington', 'glocknerhof', 'dolomites', 'bohinj']) {
  it(`gives ${field} two clear ground starts and a safe initial climb`, async () => {
    // Every field loads its own terrain grid at module initialisation.
    vi.resetModules();
    const { setLocation } = await import('../src/sim/location.js');
    setLocation(field, ['home', 'dolomites'].includes(field) ? null : JSON.parse(readFileSync(`src/locations/${field}.json`, 'utf8')));
    const { physicsGround: ground, SURFACES } = await import('../src/sim/terrain.js');
    const { Obstacles } = await import('../src/sim/obstacles.js');
    const { Aircraft } = await import('../src/sim/aircraft.js');
    const obstacles = new Obstacles();
    const alternatives = Object.values(launches[field]).filter(s => s.bearing != null);
    expect(alternatives).toHaveLength(2);
    for (const site of alternatives) {
      for (const lane of [-1.5, -.5, 0, .5, 1.5]) {
        for (const d of [4, 8, 20, 35, 48]) {
          const { x, z } = fieldStart(site, lane, d);
          expect(ground.surfaceAt(x, z), site.name).toBe(SURFACES.runway);
        }
      }
      for (const model of [cub, biplane]) {
        const ac = new Aircraft(buildEntry(model).def, { ground, obstacles });
        const { x, z, h } = fieldStart(site);
        ac.resetOnGround(x, z, h);
        ac.assistMode = 'off';
        ac.update(1);
        expect(Math.hypot(ac.position.x - x, ac.position.z - z), site.name).toBeLessThan(.1);
        ac.controls.throttle = 1;
        ac.update(1.4);
        ac.controls.pitch = .2;
        ac.update(2.2);
        expect(ac.crashed, site.name).toBe(false);
        const p = ac.position;
        expect(p.y - ground.heightAt(p.x, p.z), site.name).toBeGreaterThan(1);
      }
    }
  }, 30000);
}
