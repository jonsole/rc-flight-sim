import { Vector3 } from 'three';
import plane from '../src/aircraft/models/eflite-se5a-900.json';
import { beforeAll, expect, it } from 'vitest';
import { clubAngle, clubToWorld, worldToClub, listedLocations, setLocation, LOCATION } from '../src/sim/location.js';
import { snowLineFor, snowAtHeight } from '../src/world/snow.js';
import { reliefFromHeights } from '../src/world/snowRelief.js';
import data from '../src/locations/reiteralm.json';
import { buildEntry } from '../src/aircraft/defs.js';
import jet from '../src/aircraft/models/arrows-l39-50.json';

let terrain, obstacles, Aircraft, ski, pisteField;
beforeAll(async () => {
  setLocation('reiteralm', data);
  terrain = await import('../src/sim/terrain.js');
  ski = await import('../src/sim/ski.js');
  ({ pisteField } = await import('../src/world/pisteSnow.js'));
  const { Obstacles } = await import('../src/sim/obstacles.js');
  obstacles = new Obstacles();
  ({ Aircraft } = await import('../src/sim/aircraft.js'));
});

it('starts below the top of the Silver Jet, facing the Dachstein over the valley', () => {
  expect(listedLocations().some(l => l.id === data.id)).toBe(true);
  expect(terrain.heightAt(0, 0)).toBeCloseTo(0);
  const jet = obstacles.lifts.find((l) => l.name === 'Silver Jet');
  const top = jet.towers.at(-1);
  expect(Math.hypot(top.x, top.z)).toBeLessThan(110);
  expect(top.base).toBeGreaterThan(15);
  // The gondola stays to the left of the strip where you take off.
  for (const t of jet.towers.slice(-3)) {
    const [along, across] = worldToClub(t.x, t.z);
    if (along > -20 && along < 120) expect(across).toBeLessThan(-20);
  }
  // Downhill in front, the valley floor far below, the Dachstein beyond.
  const [x, z] = clubToWorld(150, 0);
  expect(terrain.heightAt(x, z)).toBeLessThan(-30);
  expect(jet.towers[0].base).toBeLessThan(-560);
  expect(terrain.heightAt(1000, -11400)).toBeGreaterThan(1200);
});

it('is white in the winter and green in the summer', () => {
  const cover = (day, snow = 'seasonal') => snowAtHeight(data.origin.height, snowLineFor(LOCATION.layout.snowLine, { snow }, day));
  for (const day of [345, 1, 30, 60, 85]) expect(cover(day)).toBe(1);
  for (const day of [140, 172, 220, 270, 290]) expect(cover(day)).toBe(0);
  expect(cover(20, 'off')).toBe(0);
  // Snow made on the pistes keeps them longer than the meadows round them.
  const line = snowLineFor(LOCATION.layout.snowLine, { snow: 'seasonal' }, 108);
  expect(snowAtHeight(data.origin.height + LOCATION.layout.snowMade, line)).toBeGreaterThan(snowAtHeight(data.origin.height, line));
  // The strip: groomed piste under snow, mown meadow without.
  terrain.setSnowCover(1);
  expect(terrain.bareSurfaceAt(0, 0)).toBe(terrain.SURFACES.piste);
  terrain.setSnowCover(0);
  expect(terrain.bareSurfaceAt(0, 0)).toBe(terrain.SURFACES.runway);
});

it('has one terrain for drawing and flying, finer near the field', () => {
  const n = terrain.TERRAIN_SEGMENTS;
  expect(terrain.gridCoordinate(n / 2)).toBe(0);
  expect(terrain.gridCoordinate(0)).toBe(-terrain.TERRAIN_SIZE / 2);
  expect(terrain.gridCoordinate(n)).toBe(terrain.TERRAIN_SIZE / 2);
  expect(terrain.gridCoordinate(n / 2 + 1)).toBe(8);
  for (const [i, j] of [[0, 0], [70, 200], [n / 2 - 90, n / 2 + 97], [n / 2 + 66, n / 2 - 3], [n - 1, 40]]) {
    expect(terrain.gridSurfaceAt(terrain.gridCoordinate(i) + 1e-4, terrain.gridCoordinate(j) + 1e-4)).toBeCloseTo(terrain.gridHeight(i, j), 1);
  }
});

it('keeps the ropes and carriers clear of the ground, and the towers solid', () => {
  const wire = obstacles.shapes.find(s => s.type === 'cable');
  const mid = wire.a.clone().lerp(wire.b, .5);
  expect(obstacles.near(mid.x, mid.z, 1, [])).toContain(wire);
  expect(obstacles.constructor.test(wire, mid.x, mid.y, mid.z)).toBeTruthy();
  expect(obstacles.constructor.test(wire, mid.x, mid.y - 1, mid.z)).toBeNull();
  expect(obstacles.lifts.length).toBeGreaterThan(8);
  const p = new Vector3();
  for (const line of obstacles.lifts) {
    let min = Infinity;
    for (let s = 0; s <= line.length; s += 4) {
      for (const side of [-1, 1]) {
        ski.cablePoint(p, line, s, side);
        if (Math.min(s, line.length - s) > 30) min = Math.min(min, p.y - terrain.heightAt(p.x, p.z));
      }
    }
    // (A cabin's floor hangs 4.5 m below the rope, a chair's footrest 3.8.)
    expect(min, line.name).toBeGreaterThan(line.drag ? 2.9 : line.kind === 'gondola' ? 5 : 4.2);
    const t = line.towers[1];
    expect(obstacles.near(t.x, t.z, 1, []).some(s => s.name === 'a lift tower')).toBe(true);
  }
});

it('runs the carriers round and round, slowly through the stations', () => {
  const line = obstacles.lifts.find((l) => l.name === 'Silver Jet');
  const a = new Vector3();
  const b = new Vector3();
  let slowest = Infinity;
  let fastest = 0;
  for (let t = 0; t < line.timing.period; t += 1) {
    const h = ski.loopPoint(a, line, ski.carrierAt(line, t, 0));
    ski.loopPoint(b, line, ski.carrierAt(line, t + 0.25, 0));
    const v = a.distanceTo(b) / 0.25;
    slowest = Math.min(slowest, v);
    fastest = Math.max(fastest, v);
    // Never a jump, and always facing the way it goes.
    expect(v).toBeLessThan(8);
    expect((b.x - a.x) * Math.sin(h) + (b.z - a.z) * Math.cos(h)).toBeGreaterThan(0);
  }
  expect(slowest).toBeLessThan(1.3);
  expect(fastest).toBeGreaterThan(5);
});

it('grooms along each run: the lines across it follow its bends', () => {
  const half = data.size / 2;
  const { n, across, inside, along: metres } = pisteField(data.ski.pistes, half);
  const at = (f, x, z) => f[Math.floor((z + half) / 2) * n + Math.floor((x + half) / 2)];
  let along = 0;
  let measured = 0;
  let count = 0;
  for (const { path } of data.ski.pistes) {
    for (let i = 2; i < path.length - 2; i++) {
      const [x, z, w] = path[i];
      if (w < 9 || Math.max(Math.abs(x), Math.abs(z)) > half - 40 || at(inside, x, z) < w - 2.5) continue;
      const [x0, z0] = path[i - 1];
      const [x1, z1] = path[i + 1];
      const l = Math.hypot(x1 - x0, z1 - z0);
      // How the lines' distance changes down the run (0: they run with it) and across it (1).
      const dx = ((x1 - x0) / l) * 4;
      const dz = ((z1 - z0) / l) * 4;
      const down = Math.abs(at(across, x + dx, z + dz) - at(across, x - dx, z - dz)) / 8;
      const over = Math.abs(at(across, x + dz, z - dx) - at(across, x - dz, z + dx)) / 8;
      count++;
      if (down < 0.35 && over > 0.6) along++;
      // And the way along it counts on, a metre a metre (round again at 64),
      // for the streaks down it.
      const went = (at(metres, x + dx, z + dz) - at(metres, x - dx, z - dz) + 128) % 64;
      if (Math.abs(went - 8) < 3) measured++;
    }
  }
  expect(count).toBeGreaterThan(300);
  expect(along / count).toBeGreaterThan(0.9);
  expect(measured / count).toBeGreaterThan(0.85);
  // Every run is mapped from its top to its bottom.
  for (const { path, name } of data.ski.pistes) {
    if (path.every(([x, z]) => Math.max(Math.abs(x), Math.abs(z)) < half)) expect(terrain.heightAt(...path[0]), name).toBeGreaterThan(terrain.heightAt(...path.at(-1)) - 4);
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
  it.each(['gondola', 'forest', 'meadow'])(`%s takes off from rest on packed snow with ${file.split('/').pop()}`, (launch) => {
    terrain.setSnowCover(1);
    const ac = new Aircraft(def, { ground: terrain.physicsGround, obstacles });
    const { x, z, h } = ski.skiStart(0, false, launch);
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
  terrain.setSnowCover(1);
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

it('has the strip and the climb-out clear of trees, with woods to the right', () => {
  let right = 0;
  for (const t of obstacles.trees) {
    const [along, across] = worldToClub(t.x, t.z);
    if (along > -10 && along < 60) expect(Math.abs(across) - crownRadius(t)).toBeGreaterThan(7);
    if (along > -20 && along < 120 && across > 15 && across < 90) right++;
  }
  expect(right).toBeGreaterThan(40);
  expect(obstacles.trees.length).toBeGreaterThan(12000);
});

const crownRadius = (t) => t.h * 0.2;

it("turns the snow scan's heights into slopes that tile", () => {
  const n = 8;
  const h = new Uint8Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) h[y * n + x] = 100 + (x === 0 ? 10 : 0);
  const t = reliefFromHeights(h, n);
  const slope = (x, y) => t[(y * n + x) * 4] - 128;
  expect(slope(n - 1, 3)).toBeGreaterThan(0); // up to the ridge at the far edge's other side...
  expect(slope(1, 3)).toBe(-slope(n - 1, 3)); // ...and down from it
  expect(slope(4, 3)).toBe(0);
  expect(t[(3 * n + 4) * 4 + 1]).toBe(128); // level the other way
  expect(t[2]).toBe(110);
});

it.each(['forest', 'meadow'])('keeps the %s multiplayer lanes on short grass or packed snow', (launch) => {
  for (const lane of [-1.5, -.5, 0, .5, 1.5]) {
    const { x, y, z } = ski.skiStart(lane, false, launch);
    for (const d of [0, 10, 20]) {
      expect(terrain.heightAt(x, z - d)).toBe(y);
      terrain.setSnowCover(0);
      expect(terrain.bareSurfaceAt(x, z - d)).toBe(terrain.SURFACES.runway);
      terrain.setSnowCover(1);
      expect(terrain.bareSurfaceAt(x, z - d)).toBe(terrain.SURFACES.piste);
    }
    const air = ski.skiStart(lane, true, launch);
    expect(air.y - terrain.heightAt(air.x, air.z)).toBeCloseTo(30);
  }
  const { x, z } = ski.skiStart(0, false, launch);
  for (const t of obstacles.shapes) {
    if (t.type === 'cone' && t.z <= z + 6 && t.z > z - 76) expect(Math.abs(t.x - x) - t.r).toBeGreaterThan(7);
  }
});

it('keeps trees close to both sides of the clearing with offset exits for circuits', () => {
  const { x, z } = ski.skiStart(0, false, 'forest');
  for (const side of [-1, 1]) {
    const trees = obstacles.trees.filter(t => (t.x - x) * side > 0 && (t.x - x) * side < 32 && Math.abs(t.z - z + 15) < 30);
    expect(trees.length).toBeGreaterThan(0);
    const islandZ = z - (side < 0 ? 30 : 44);
    const distance = t => Math.hypot(t.x - x - side * 24, t.z - islandZ);
    expect(obstacles.trees.some(t => distance(t) <= 7)).toBe(true);
    for (const t of obstacles.trees) {
      if (distance(t) > 7) expect(distance(t)).toBeGreaterThanOrEqual(33);
    }
  }
});
