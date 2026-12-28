// The Super Cub on floats, and planes in the water (src/sim/hydro.js, water.js).
import { describe, it, expect } from 'vitest';
import { Euler, Vector3, Box3 } from 'three';
import { Aircraft } from '../src/sim/aircraft.js';
import { getAircraft, AIRCRAFT } from '../src/aircraft/index.js';
import { createFileModel } from '../src/aircraft/fileModel.js';
import { waterAt, waterBase, water } from '../src/sim/water.js';
import { windWaves } from '../src/sim/hydro.js';
import { ground, heightAt } from '../src/sim/terrain.js';
import { Obstacles } from '../src/sim/obstacles.js';
import { LAKE } from '../src/sim/lake.js';
import { Wake } from '../src/view/wake.js';

const entry = getAircraft('fms-super-cub-1300-floats');
const { def } = entry;
const deg = 180 / Math.PI;
const bottom = { heightAt: () => -3, baseHeightAt: () => -3, bumpAt: () => 0, normalAt: (x, z, o) => o.set(0, 1, 0) };
/** Open water at height 0, flowing east at `flow`; the wind blowing along (wx, wz). */
function sea({ flow = 0, wx = 0, wz = 0 } = {}, d = def) {
  const ac = new Aircraft(d, {
    ground: bottom,
    wind: { at: (p, t, o) => o.set(wx, 0, wz) },
    water: { at: (x, z, o = {}) => Object.assign(o, { level: 0, flowX: flow, flowZ: 0, waves: 1 }) },
  });
  ac.assistMode = 'off';
  ac.resetOnGround(0, 0, 0);
  return ac;
}
const att = (ac) => {
  const e = new Euler().setFromQuaternion(ac.orientation, 'YZX');
  return { pitch: e.z * deg, roll: e.x * deg };
};
function run(ac, seconds, fly) {
  for (let t = 0; t < seconds; t += 1 / 60) {
    fly?.(ac, t);
    ac.update(1 / 60);
    expect(Number.isFinite(ac.position.y)).toBe(true);
  }
  return ac;
}
/** A pilot's take-off: stick back, then hold a little nose up. */
const takeOff = (ac, t) => {
  const { pitch, roll } = att(ac);
  ac.controls.throttle = Math.min(1, t / 1.5);
  ac.controls.pitch = ac.airspeed < 5 ? 0.5 : Math.max(-0.5, Math.min(0.6, (8 - pitch) * 0.06));
  ac.controls.roll = -roll * 0.03;
};

describe('the float plane on the water', () => {
  it('floats level, with its floats about half under and its prop clear', () => {
    const ac = run(sea(), 10);
    expect(ac.crashed).toBe(false);
    expect(ac.onWater).toBe(true);
    const { pitch, roll } = att(ac);
    expect(Math.abs(roll)).toBeLessThan(1);
    expect(pitch).toBeGreaterThan(0);
    expect(pitch).toBeLessThan(6);
    const draught = -(ac.position.y + def.floats.keel);
    expect(draught).toBeGreaterThan(0.2 * def.floats.height);
    expect(draught).toBeLessThan(0.7 * def.floats.height);
    expect(ac.velocity.length()).toBeLessThan(0.05);
  });

  it('climbs onto the step and lifts off, sooner into a wind', () => {
    const off = (wx) => {
      const ac = sea({ wx });
      let at = null;
      run(ac, 6, (a, t) => {
        takeOff(a, t);
        if (at === null && a.position.y > 0.6) at = a.position.x;
      });
      expect(ac.crashed).toBe(false);
      expect(at).not.toBeNull();
      return at;
    };
    const calm = off(0);
    expect(calm).toBeGreaterThan(6);
    expect(calm).toBeLessThan(35);
    expect(off(-4)).toBeLessThan(calm);
  });

  it('noses in if you hold the stick forward at full power', () => {
    const ac = run(sea(), 4, (a, t) => { a.controls.throttle = Math.min(1, t); a.controls.pitch = -1; });
    expect(ac.crashed).toBe(true);
  });

  it('taxis round on its water rudders', () => {
    const ac = sea();
    let turned = 0;
    let last = 0;
    run(ac, 16, (a, t) => {
      a.controls.throttle = 0.2;
      a.controls.yaw = t > 3 ? 1 : 0;
      const f = new Vector3(1, 0, 0).applyQuaternion(a.orientation);
      const h = Math.atan2(f.z, f.x);
      turned += Math.atan2(Math.sin(h - last), Math.cos(h - last));
      last = h;
    });
    expect(turned).toBeGreaterThan(3); // (right rudder, to the right)
    expect(ac.crashed).toBe(false);
  });

  it('weathercocks into a breeze, and drifts with a river', () => {
    const ac = run(sea({ wz: 4 }), 25);
    const nose = new Vector3(1, 0, 0).applyQuaternion(ac.orientation);
    expect(nose.z).toBeLessThan(-0.6);
    expect(ac.crashed).toBe(false);
    expect(run(sea({ flow: 1.5 }), 6).velocity.x).toBeCloseTo(1.5, 0);
  });

  it('lands and stays the right way up; too hard a landing breaks it', () => {
    const arrive = (vy, pitch) => {
      const ac = sea();
      ac.resetInAir(new Vector3(0, 0.6, 0), 0, 9.5);
      ac.velocity.y = vy;
      ac.orientation.setFromAxisAngle(new Vector3(0, 0, 1), pitch / deg);
      return run(ac, 8);
    };
    const good = arrive(-1.2, 4);
    expect(good.crashed).toBe(false);
    expect(good.velocity.length()).toBeLessThan(1);
    expect(Math.abs(att(good).roll)).toBeLessThan(3);
    const bad = arrive(-8, -30);
    expect(bad.crashed).toBe(true);
    expect(bad.broken.size).toBeGreaterThan(0);
  });

  it('can be blown over by a strong wind on its side', () => {
    expect(run(sea({ wz: 10 }), 20).crashed).toBe(true);
  });

  it('has a model with a float and water rudder each side, where the physics has them', () => {
    const m = createFileModel(entry.fileScene, {});
    const box = new Box3().setFromObject(m.root);
    expect(box.min.y).toBeGreaterThan(def.floats.keel - 0.03);
    expect(box.min.y).toBeLessThan(def.floats.keel + 0.005);
    expect(m.parts.wheelL.length).toBeGreaterThan(0);
    expect(m.parts.wheelR.length).toBeGreaterThan(0);
  });
});

describe('any other plane in the water', () => {
  it('ends up afloat, still and wet, whatever it is', () => {
    for (const a of AIRCRAFT) {
      if (a.def.floats) continue;
      const ac = sea({}, a.def);
      ac.resetInAir(new Vector3(0, 0.3, 0), 0, 0.1);
      run(ac, 8);
      expect(ac.crashed, a.id).toBe(true);
      expect(Math.abs(ac.position.y), a.id).toBeLessThan(0.25);
      expect(ac.velocity.length(), a.id).toBeLessThan(0.3);
    }
  });

  it('does nothing on dry land', () => {
    const { position } = run(sea(), 0.1);
    expect(position.y).toBeGreaterThan(0);
    expect(waterAt(0, 0)).toBeNull();
    expect(waterAt(LAKE.x, LAKE.z).level).toBe(LAKE.level);
  });
});

describe('the club lake', () => {
  const obstacles = new Obstacles();
  it('starts on open water with room to take off, whatever the wind', () => {
    for (let dir = 0; dir < 360; dir += 30) {
      const base = waterBase(dir, 3, obstacles);
      const [x, z] = base.start;
      expect(waterAt(x, z).level - heightAt(x, z)).toBeGreaterThan(0.3);
      const from = (dir * Math.PI) / 180;
      const ac = new Aircraft(def, { ground, obstacles, water, wind: { at: (p, t, o) => o.set(-Math.sin(from) * 3, 0, Math.cos(from) * 3) } });
      ac.assistMode = 'off';
      ac.resetOnGround(x, z, base.heading);
      run(ac, 5.5, takeOff);
      expect(ac.crashed, `wind from ${dir}`).toBe(false);
      expect(ac.position.y, `wind from ${dir}`).toBeGreaterThan(LAKE.level + 2);
    }
    const [px, pz] = waterBase(0, 3, obstacles).pilot;
    expect(waterAt(px, pz) === null || heightAt(px, pz) > LAKE.level).toBe(true);
  });

  it('raises small waves in a wind', () => {
    expect(windWaves(0).height).toBe(0);
    expect(windWaves(4).height).toBeGreaterThan(0.005);
    expect(windWaves(8).height).toBeGreaterThan(windWaves(4).height);
    expect(windWaves(8).height).toBeLessThan(0.1);
  });

  it('leaves a wake and throws spray, which die away', () => {
    const wake = new Wake();
    const light = { r: 1, g: 1, b: 1, isColor: true };
    const ac = sea();
    run(ac, 2, (a, t) => { takeOff(a, t); wake.update(1 / 60, a, light); });
    expect(wake.foam.n).toBeGreaterThan(10);
    expect(wake.drops.n).toBeGreaterThan(10);
    run(ac, 7, (a) => { a.position.set(0, 50, 0); a.velocity.set(12, 0, 0); wake.update(1 / 60, a, light); });
    expect(wake.foam.n + wake.drops.n).toBe(0);
  });
});

it('spreads ripples from wet floats, then settles after the plane leaves', () => {
  const wake = new Wake();
  const light = { r: 1, g: 1, b: 1, isColor: true };
  const ac = sea();
  wake.update(1 / 60, ac, light);
  expect(wake.ripples.life).toBe(0);
  run(ac, 1, (a, t) => { takeOff(a, t); wake.update(1 / 60, a, light); });
  expect(wake.ripples.life).toBeGreaterThan(0);
  const waves = wake.ripples;
  const reach = () => {
    const width = Math.sqrt(waves.current.length);
    let max = 0;
    waves.current.forEach((v, i) => {
      if (Math.abs(v) > .0001) max = Math.max(max, Math.abs(Math.floor(i / width) - width / 2));
    });
    return max;
  };
  const width = reach();
  for (let i = 0; i < 30; i++) wake.update(1 / 60, { water: null }, light);
  expect(reach()).toBeGreaterThan(width);
  for (let i = 0; i < 245; i++) wake.update(1 / 60, { water: null }, light);
  expect(waves.life).toBe(0);
  expect(reach()).toBe(0);
});
