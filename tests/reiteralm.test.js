import { Vector3 } from 'three';
import plane from '../src/aircraft/models/eflite-se5a-900.json';
import { beforeAll, expect, it } from 'vitest';
import { clubAngle, listedLocations, setLocation, LOCATION } from '../src/sim/location.js';
import { snowLineFor, snowAtHeight } from '../src/world/snow.js';
import data from '../src/locations/reiteralm.json';
import { buildEntry } from '../src/aircraft/defs.js';
import jet from '../src/aircraft/models/arrows-l39-50.json';

let terrain, obstacles, Aircraft, ski;
beforeAll(async () => {
  setLocation('reiteralm', data);
  terrain = await import('../src/sim/terrain.js');
  ski = await import('../src/sim/ski.js');
  const { Obstacles } = await import('../src/sim/obstacles.js');
  obstacles = new Obstacles();
  ({ Aircraft } = await import('../src/sim/aircraft.js'));
});

it('has a snowy launch above the valley facing the Dachstein', () => {
  expect(listedLocations().some(l => l.id === data.id)).toBe(true);
  expect(terrain.heightAt(0, 0)).toBeCloseTo(0);
  expect(terrain.heightAt(0, -200)).toBeLessThan(-70);
  expect(terrain.heightAt(1000, -12700)).toBeGreaterThan(900);
  const cover = snow => snowAtHeight(data.origin.height, snowLineFor(LOCATION.layout.snowLine, { snow }, 172));
  expect(cover('seasonal')).toBe(1);
  expect(cover('off')).toBe(0);
});

it('keeps the hanging carriers clear and the lift supports solid', () => {
  const wire = obstacles.shapes.find(s => s.type === 'cable');
  const mid = wire.a.clone().lerp(wire.b, .5);
  expect(obstacles.near(mid.x, mid.z, 1, [])).toContain(wire);
  expect(obstacles.constructor.test(wire, mid.x, mid.y, mid.z)).toBeTruthy();
  expect(obstacles.constructor.test(wire, mid.x, mid.y - 1, mid.z)).toBeNull();
  expect(obstacles.lifts.length).toBe(5);
  for (const line of obstacles.lifts) {
    const drag = line.kind === 't-bar';
    let min = Infinity;
    for (let i = 1; i < line.towers.length; i++) {
      const a = line.towers[i-1];
      expect(obstacles.near(a.x, a.z, 1, []).some(s => s.name === 'a lift tower')).toBe(true);
      for (let j = 0; j <= 40; j++) for (const side of [-1, 1]) {
        const f = (i - 1 + j / 40) / (line.towers.length - 1);
        const p = ski.cablePoint(new Vector3(), line, f, side);
        min = Math.min(min, p.y - terrain.heightAt(p.x, p.z));
      }
    }
    expect(min).toBeGreaterThan(drag ? 1 : 4);
  }
});

it('clears the ski slope on an unassisted L-39 launch', () => {
  const ac = new Aircraft(buildEntry(jet).def, { ground: terrain.physicsGround, obstacles });
  ac.resetHandLaunch(0, 0, -clubAngle());
  ac.assistMode = 'off';
  ac.controls.throttle = 1;
  ac.update(3);
  expect(ac.crashed).toBe(false);
  expect(ac.position.z).toBeLessThan(-20);
  expect(ac.position.y - terrain.heightAt(ac.position.x, ac.position.z)).toBeGreaterThan(5);
});

const models = import.meta.glob('../src/aircraft/models/*.json', { eager: true, import: 'default' });
for (const [file, model] of Object.entries(models)) {
  const { def } = buildEntry(model);
  if (def.handLaunch) continue;
  it(`takes off from rest on packed snow with ${file.split('/').pop()}`, () => {
    terrain.setSnowCover(1);
    const ac = new Aircraft(def, { ground: terrain.physicsGround, obstacles });
    const { x, z, h } = ski.skiStart(0, false);
    ac.resetOnGround(x, z, h);
    ac.assistMode = 'off';
    ac.update(1);
    const p = ac.position;
    expect(Math.hypot(p.x - x, p.z - z)).toBeLessThan(.05);
    expect(p.y - terrain.heightAt(x, z)).toBeLessThan(.5);
    ac.controls.throttle = 1;
    ac.update(1.4);
    ac.controls.pitch = .2;
    ac.update(2.2);
    expect(ac.crashed).toBe(false);
    expect(p.z).toBeLessThan(z);
    expect(p.y - terrain.heightAt(p.x, p.z)).toBeGreaterThan(2);
  });
}

it('keeps all lanes level at rest and offers a separate 30 m air start', () => {
  for (const lane of [-1.5, -.5, 0, .5, 1.5]) {
    const start = ski.skiStart(lane, false);
    expect(terrain.bareSurfaceAt(start.x, start.z)).toBe(terrain.SURFACES.piste);
    expect(start.y).toBe(0);
    const ac = new Aircraft(buildEntry(plane).def, { ground: terrain.physicsGround, obstacles });
    ac.resetOnGround(start.x, start.z, start.h);
    ac.update(1);
    expect(ac.crashed).toBe(false);
    expect(ac.position.z).toBeCloseTo(start.z, 1);
    const { x, y, z, h } = ski.skiStart(lane, true);
    expect(y - terrain.heightAt(x, z)).toBeCloseTo(30);
    ac.resetInAir(new Vector3(x, y, z), h, 14);
    ac.controls.throttle = .5;
    ac.update(3);
    expect(ac.crashed).toBe(false);
    expect(ac.position.z).toBeLessThan(z);
  }
});

it('places conifers on both sides with room for the outer lanes', () => {
  const { h } = ski.skiStart(0, false);
  const sides = new Set();
  for (const t of obstacles.shapes) {
    if (t.type !== 'cone') continue;
    const along = t.x * Math.cos(h) - t.z * Math.sin(h);
    const across = t.x * Math.sin(h) + t.z * Math.cos(h);
    if (along < 0 || along > 45) continue;
    expect(Math.abs(across) - t.r).toBeGreaterThan(8);
    if (Math.abs(across) < 18) sides.add(Math.sign(across));
  }
  expect(sides.size).toBe(2);
});
