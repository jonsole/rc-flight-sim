import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import { AIRCRAFT, getAircraft } from '../src/aircraft/index.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { ground } from '../src/sim/terrain.js';
import { tunedDef } from '../src/sim/tuning.js';
import { buffet, wingFlow } from '../src/sim/wingFlow.js';

const rad = Math.PI / 180;
const l39 = tunedDef(getAircraft('arrows-l39-50').def, { cells: 4, capacity: 1400 });

function sample(angle, speed = 10, roll = 0, def = l39) {
  const ac = new Aircraft(def, { ground });
  ac.resetInAir(new Vector3(0, 150, 0), 0, speed);
  ac.assistMode = 'off';
  ac.controls.throttle = ac.throttleActual = 0;
  ac.orientation.setFromAxisAngle(new Vector3(0, 0, 1), angle * rad);
  ac.omega.x = roll;
  ac.step(1e-6);
  return ac;
}
const wing = ac => ac.surfaces.filter(s => s.wing && s.pos.z > 0);

it('gives every EDF its own mirrored, twisted wing profile', () => {
  const jets = AIRCRAFT.filter(a => a.def.motor.edf);
  const profiles = new Set();
  for (const { def } of jets) {
    const ac = sample(15, 10, 0, def);
    const right = wing(ac);
    const left = ac.surfaces.filter(s => s.wing && s.pos.z < 0);
    expect(right.map(s => s.stalled)).toEqual(left.map(s => s.stalled));
    expect(right[0].chord.y).toBeGreaterThan(right.at(-1).chord.y);
    profiles.add(right.map(s => s.foil.alphaStall).join(','));
  }
  expect(profiles.size).toBe(jets.length);
});

it('separates progressively from the L-39 root and earlier at low Reynolds number', () => {
  const slow = wing(sample(15, 8));
  const fast = wing(sample(15, 16));
  expect(slow[0].reynolds).toBeCloseTo(fast[0].reynolds / 2);
  expect(slow[0].stalled).toBeGreaterThan(slow.at(-1).stalled + .06);
  expect(slow[0].stalled).toBeGreaterThan(fast[0].stalled + .1);
  expect(slow[0].reynolds).toBeGreaterThan(slow.at(-1).reynolds);
  const hawk = wing(sample(15, 10, 0, getAircraft('arrows-hawk-50').def));
  expect(hawk[0].stalled).toBeLessThan(hawk.at(-1).stalled);
});

it('retains separation after unloading and recovers faster with more airflow', () => {
  function remaining(speed, dt) {
    const s = wing(sample(25))[0];
    for (let i = 0; i < Math.round(.06 / dt); i++) wingFlow(s, 5 * rad, speed, dt);
    return s.stalled;
  }
  const slow = remaining(10, 1/600);
  expect(slow).toBeGreaterThan(.4);
  expect(slow).toBeGreaterThan(remaining(20, 1/600));
  expect(slow).toBeCloseTo(remaining(10, 1/300), 3);
});

it('loses aileron effectiveness with separation while keeping the hinge travel', () => {
  function response(alpha, command) {
    const ac = sample(alpha);
    ac.controls.roll = ac.servo.roll = command;
    ac.step(1e-6);
    return wing(ac).at(-1);
  }
  const stall = response(25, .5);
  const clean = response(3, .5);
  expect(stall.deflection).toBeCloseTo(clean.deflection);
  expect(Math.abs(stall.alpha - response(25, 0).alpha)).toBeLessThan(.5 * Math.abs(clean.alpha - response(3, 0).alpha));
});

it('buffets in transition, stays quiet outside it and clears history on reset', () => {
  const ac = sample(15);
  const s = wing(ac)[0];
  const waves = Array.from({ length: 100 }, (_, i) => buffet(s, i/200, ac.wingSpan));
  expect(Math.max(...waves)).toBeGreaterThan(.02);
  expect(Math.min(...waves)).toBeLessThan(-.02);
  expect(Math.max(...waves.map(Math.abs))).toBeLessThanOrEqual(.045);
  for (const a of [2, 40]) expect(wing(sample(a))[0].buffet).toBe(0);
  ac.resetInAir(new Vector3(0, 150, 0), 0, 10);
  expect(s).toMatchObject({ sep: null, stalled: 0, buffet: 0, reynolds: 0 });
});

it.each([-1, 1])('recovers after a power-off rolling stall on 4S, roll rate %i', rate => {
  const ac = sample(22, 10, rate);
  expect(ac.wingStall).toBeGreaterThan(.9);
  ac.update(.1);
  expect(ac.wingStall).toBeGreaterThan(.1);
  expect(ac.attitude().roll * rate).toBeGreaterThan(3 * rad);
  ac.update(.4);
  expect(ac.wingStall).toBeLessThan(.1);
  expect(ac.position.y).toBeGreaterThan(145);
});
