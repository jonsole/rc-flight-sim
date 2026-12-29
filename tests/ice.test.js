// Ice on the water in winter (src/sim/ice.js).
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Vector3 } from 'three';

const still = { at: (p, t, o) => o.set(0, 0, 0) };
async function site(id) {
  vi.resetModules();
  const loc = await import('../src/sim/location.js');
  if (id !== 'home') loc.setLocation(id, JSON.parse(readFileSync(`src/locations/${id}.json`)));
  const m = {};
  for (const f of ['ice', 'water', 'terrain', 'aircraft', 'obstacles', 'routes']) Object.assign(m, await import(`../src/sim/${f}.js`));
  m.getAircraft = (await import('../src/aircraft/index.js')).getAircraft;
  m.LOCATION = loc.LOCATION;
  m.shadowOn = (await import('../src/sim/water.js')).surfaceAt;
  return m;
}
/** Points round about (x, z): how many are ice, and how many open water. */
function count(m, x0, z0, r, step = 4) {
  const n = { ice: 0, open: 0 };
  for (let x = x0 - r; x <= x0 + r; x += step) for (let z = z0 - r; z <= z0 + r; z += step) {
    if (m.frozen(x, z) && m.iceAt(x, z).inside > 0) n.ice++;
    else if (m.waterAt(x, z)) n.open++;
  }
  return n;
}
let m;
afterEach(() => m?.setIce(0));

it('comes and goes with the winter, or as set', async () => {
  m = await site('home');
  const on = (day) => m.iceFor({ ice: 'seasonal' }, day);
  for (const day of [100, 172, 260, 330]) expect(on(day)).toBe(0);
  expect(on(30)).toBe(1);
  expect(on(365)).toBeGreaterThan(0.1);
  expect(on(365)).toBeLessThan(on(8));
  expect(on(68)).toBeGreaterThan(0.1);
  expect(on(68)).toBeLessThan(0.9);
  expect(Math.abs(on(365) - on(1))).toBeLessThan(0.1);
  expect(m.iceFor({ ice: 'off' }, 30)).toBe(0);
  expect(m.iceFor({ ice: 'deep' }, 172)).toBe(1);
});

describe.each(['home', 'waterbeach', 'impington', 'glocknerhof', 'bohinj'])('at %s', (id) => {
  it('partly freezes: from the banks, never right across, and open where float planes start', async () => {
    m = await site(id);
    const [x, z] = m.LOCATION.layout.water.start;
    expect(count(m, x, z, 160).ice).toBe(0);
    m.setIce(0.4);
    const some = count(m, x, z, 160);
    m.setIce(1);
    const most = count(m, x, z, 160);
    expect(some.ice).toBeGreaterThan(0);
    expect(most.ice).toBeGreaterThan(some.ice);
    expect(most.open).toBeGreaterThan(0.25 * most.ice);
    expect(m.waterAt(x, z)).not.toBeNull();
  });

  it('gives a float plane open water to take off from, or ice to run on to', async () => {
    m = await site(id);
    m.setIce(1);
    const obstacles = new m.Obstacles();
    const { def } = m.getAircraft('fms-super-cub-1300-floats');
    for (const dir of [0, 90, 200, 290]) {
      const base = m.waterBase(dir, 3, obstacles);
      const from = (dir * Math.PI) / 180;
      const ac = new m.Aircraft(def, { ground: m.physicsGround, obstacles, water: m.water, wind: { at: (p, t, o) => o.set(-Math.sin(from) * 3, 0, Math.cos(from) * 3) } });
      ac.assistMode = 'off';
      ac.resetOnGround(...base.start, base.heading);
      const y0 = ac.position.y;
      for (let t = 0; t < 5.5; t += 1 / 60) {
        const f = new Vector3(1, 0, 0).applyQuaternion(ac.orientation);
        const wing = new Vector3(0, 0, 1).applyQuaternion(ac.orientation);
        ac.controls.throttle = Math.min(1, t / 1.5);
        ac.controls.pitch = ac.airspeed < 5 ? 0.5 : Math.max(-0.5, Math.min(0.6, (8 - Math.asin(f.y) * 57.3) * 0.06));
        ac.controls.roll = Math.asin(wing.y) * 57.3 * 0.03;
        ac.update(1 / 60);
      }
      expect(ac.crashed, `wind from ${dir}`).toBe(false);
      expect(ac.position.y, `wind from ${dir}`).toBeGreaterThan(y0 + 1.5);
    }
  });
});

it('stays open where a river runs fast, and holds on where it is slow', async () => {
  m = await site('bohinj');
  m.setIce(1);
  let [slow, fast] = [[], []];
  for (const o of m.stations(6, () => true)) {
    if (o.x === undefined) continue;
    const at = m.iceAt(o.x, o.z);
    if (at && m.waterAt(o.x, o.z)) (o.v > 2 ? fast : slow).push(at.reach);
    expect(m.frozen(o.x, o.z) && at.inside > 3).toBe(false); // (never its middle)
  }
  const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  if (slow.length && fast.length) expect(mean(slow)).toBeGreaterThan(mean(fast));
});

describe('a plane on it', () => {
  /** A place well in on the ice, and the plane there, moving at `speed`. */
  async function slide(name, speed, set) {
    m = await site('waterbeach');
    m.setIce(1);
    set?.(m);
    let best = null;
    for (let x = -1100; x < -500; x += 6) for (let z = -700; z < -100; z += 6) {
      const e = m.iceAt(x, z)?.inside > 2 && m.heightAt(x, z) < m.iceAt(x, z).level - 0.2 ? m.onIce(x, z) : -1;
      if (!best || e > best.e) best = { e, x, z };
    }
    const ac = new m.Aircraft(m.getAircraft(name).def, { ground: m.physicsGround, water: m.water, wind: still });
    ac.assistMode = 'off';
    ac.resetOnGround(best.x, best.z, 0);
    ac.velocity.set(speed, 0, 0);
    return { ac, ...best };
  }
  const run = (ac, s) => { for (let t = 0; t < s; t += 1 / 60) ac.update(1 / 60); };

  it('is held up, dry, by ice level with the water', async () => {
    const { ac, x, z } = await slide('fms-super-cub-1300', 0);
    run(ac, 2);
    const { level } = m.iceAt(x, z);
    expect(m.waterAt(ac.position.x, ac.position.z)).toBeNull();
    expect(ac.onWater).toBeFalsy();
    expect(ac.crashed).toBe(false);
    expect(ac.position.y - level).toBeGreaterThan(0.03);
    expect(m.physicsGround.baseHeightAt(x, z)).toBeCloseTo(level + 0.02, 2);
    expect(m.physicsGround.surfaceAt(x, z)).toBe(m.SURFACES.ice);
    expect(m.shadowOn(m.ground, x, z)).toBeCloseTo(level + 0.02, 2); // (a shadow falls on it)
    expect(m.waterAt(x, z)).toBeNull();
  });

  it.each(['fms-super-cub-1300', 'fms-super-cub-1300-floats'])('leaves its tracks in the snow on the ice: %s', async (name) => {
    const { ac, x, z } = await slide(name, 4, (k) => k.setSnowCover(1));
    const { SnowTracks } = await import('../src/world/snowTracks.js');
    const t = new SnowTracks();
    const snow = { cover: 1, falling: 0 };
    for (let i = 0; i < 150; i++) {
      ac.update(1 / 60);
      t.update(ac, 1 / 60, snow);
    }
    expect(ac.position.x - x).toBeGreaterThan(1.5);
    // On the sheet, not the bed of the lake under it.
    const { level } = m.iceAt(x, z);
    expect(m.ground.heightAt(x, z)).toBeLessThan(level - 0.2);
    const { position, normal, aIce } = t.mesh.geometry.attributes;
    let marked = 0;
    for (const tile of t.tiles.values()) for (let v = tile.layer * 49; v < (tile.layer + 1) * 49; v++) {
      const [px, pz] = [position.getX(v), position.getZ(v)];
      const at = m.iceAt(px, pz);
      expect(aIce.getX(v)).toBeCloseTo(at.inside, 3);
      if (at.inside < 1) continue;
      expect(position.getY(v)).toBeCloseTo(level + 0.026, 3);
      expect(normal.getY(v)).toBe(1);
      marked++;
    }
    expect(marked).toBeGreaterThan(40);
    let deep = 0;
    for (let d = 0.3; d < 1.4; d += 0.05) for (let w = -0.5; w <= 0.5; w += 0.0125) deep = Math.max(deep, t.at(x + d, z + w).deep);
    expect(deep).toBeGreaterThan(0.3);
    // They go when it thaws.
    m.setIce(0);
    t.update(null, 1 / 60, snow);
    expect(t.used).toBe(0);
  });

  it('slides a long way on its floats, further than over grass, and less far with snow on it', async () => {
    const gone = async (set) => { const { ac, x } = await slide('fms-super-cub-1300-floats', 3, set); run(ac, 1.2); return ac.position.x - x; };
    const bare = await gone();
    const snowy = await gone((k) => k.setSnowCover(1));
    expect(bare).toBeGreaterThan(2);
    expect(snowy).toBeLessThan(bare + 0.01);
  });

  it('thins to nothing at its edge: no step from the ice to the water', async () => {
    const { x, z } = await slide('fms-super-cub-1300', 0);
    let last = null;
    for (let i = 0; i < 3000 && !m.waterAt(x + i * 0.05, z); i++) {
      const h = m.physicsGround.baseHeightAt(x + i * 0.05, z);
      if (last !== null) expect(Math.abs(h - last)).toBeLessThan(0.12);
      last = h;
    }
  });
});

it('draws a sheet over all of it, facing up, only where there is water', async () => {
  for (const [id, some] of [['waterbeach', true], ['glocknerhof', true], ['bohinj', true], ['reiteralm', false]]) {
    m = await site(id);
    const { makeIce } = await import('../src/world/ice.js');
    const mesh = makeIce();
    expect(!!mesh, id).toBe(some);
    if (!mesh) continue;
    const p = mesh.geometry.attributes.position;
    const ix = mesh.geometry.index.array;
    expect(ix.length / 3).toBeLessThan(80000);
    for (let i = 0; i < ix.length; i += 3 * 97) {
      const [a, b, c] = [0, 1, 2].map((k) => new Vector3().fromBufferAttribute(p, ix[i + k]));
      expect(b.sub(a).cross(c.sub(a)).y).toBeGreaterThanOrEqual(-1e-6);
    }
  }
}, 30000);
