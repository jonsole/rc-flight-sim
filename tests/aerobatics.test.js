import { expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { Aircraft } from '../src/sim/aircraft.js';
import { AIRCRAFT } from '../src/aircraft/index.js';
import { ground } from '../src/sim/terrain.js';
import { addPropMoments, addSwirl } from '../src/sim/propEffects.js';
import { SmokeTrail } from '../src/view/smoke.js';

it('gyroscopic moments oppose precession without adding kinetic energy', () => {
  const rates = new Vector3(2, 3, 4);
  const m = new Vector3();
  addPropMoments(m, { inertia: 0.00001, radius: 0.1 }, 8000, 0, new Vector3(), rates);
  expect(m.y).toBeLessThan(0);
  expect(m.z).toBeGreaterThan(0);
  expect(m.dot(rates)).toBeCloseTo(0);
});

it('reverses P-factor with angle of attack and applies swirl behind the prop only', () => {
  const m = new Vector3(), air = new Vector3(10, -2, 0);
  const prop = { inertia: 0.00001, radius: 0.1 };
  addPropMoments(m, prop, 6000, 4, air, new Vector3());
  expect(m.y).toBeGreaterThan(0);
  air.y = 2;
  addPropMoments(m, prop, 6000, 4, air, new Vector3());
  expect(m.y).toBeCloseTo(0);
  const fin = { pos: new Vector3(0.2, 0.1, 0), propwash: 0.8 };
  addSwirl(air, fin, new Vector3(), 0.1, 10);
  expect(air.z).toBe(0);
  fin.pos.x = -0.2;
  addSwirl(air, fin, new Vector3(), 0.1, 10);
  expect(air.z).toBeLessThan(0);
});

for (const { id, def } of AIRCRAFT) {
  it(id + ' handles a powered pitch and rudder input with extra effects', () => {
    const ac = new Aircraft(def, { ground });
    ac.resetInAir(new Vector3(0, 150, 0), 0, 14);
    ac.assistMode = 'off';
    ac.propEffects = true;
    ac.controls = { roll: 0, pitch: 0.5, yaw: 0.25, throttle: 0.8 };
    ac.update(0.6);
    expect(ac.crashed).toBe(false);
    expect(ac.omega.length()).toBeLessThan(30);
    expect(ac.orientation.length()).toBeCloseTo(1);
    expect(ac.motorRpm).toBeGreaterThan(0);
  });
}

it('fills the gaps between frames, drifts, pauses, fades and clears on reset', () => {
  const smoke = new SmokeTrail();
  const ac = { wingSpan: 1, airspeed: 20, orientation: new Quaternion(), position: new Vector3(), time: 0 };
  const wind = { at: (_, t, out) => out.set(0, 0, 1) };
  const step = (dt, on = true) => {
    ac.position.x += dt * ac.airspeed;
    ac.time += dt;
    smoke.update(dt, ac, wind, on);
  };
  step(0.05);
  step(0.05);
  expect(smoke.count).toBeGreaterThan(10);
  const z = smoke.position.getZ(0);
  step(0);
  expect(smoke.position.getZ(0)).toBe(z);
  step(0.05, false);
  expect(smoke.position.getZ(0)).toBeCloseTo(z + 0.05);
  for (let i = 0; i < 125; i++) step(0.05, false);
  expect(smoke.mesh.visible).toBe(false);
  ac.airspeed = 50;
  for (let i = 0; i < 160; i++) step(0.05);
  expect(smoke.count).toBe(smoke.position.count);
  smoke.clear();
  expect(smoke.mesh.geometry.drawRange.count).toBe(0);
});
