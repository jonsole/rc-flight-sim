import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { getAircraft } from '../src/aircraft/index.js';
import { Aircraft } from '../src/sim/aircraft.js';

const ground = { heightAt: () => 0, normalAt: (x, z, n) => n.set(0, 1, 0) };
const def = getAircraft('hobbyzone-aeroscout').def;
const dt = 1 / 600;

function model() {
  const ac = new Aircraft(def, { ground });
  ac.resetInAir(new Vector3(0, 50, 0), 0, 12);
  ac.assistMode = 'off';
  ac.throttleActual = ac.controls.throttle = 0;
  return ac;
}

// Put just the lowest contact into the ground to select a main wheel or tip.
function strike(bank, sink) {
  const ac = model();
  ac.orientation.setFromAxisAngle(new Vector3(1, 0, 0), bank);
  ac.position.y = Math.max(...ac.contacts.map(c => -c.pos.clone().applyQuaternion(ac.orientation).y)) - 0.0001;
  ac.velocity.set(8, -sink, 0);
  ac.step(dt);
  return ac;
}

it('distinguishes a gentle landing, a bent leg and gear collapse', () => {
  expect(strike(0.1, 1.5).damage).toEqual({});
  const ac = strike(0.1, 3.3);
  expect(ac.damage.wheelR).toBeGreaterThan(0);
  expect(ac.damage.wheelL).toBeUndefined();
  expect(ac.damageLabel).toContain('R gear');
  ac.update(0.6);
  expect(ac.crashed).toBe(false);
  expect(ac.broken.size).toBe(0);
  const crash = strike(0.1, 5);
  expect(crash.crashed).toBe(true);
  expect(crash.broken.has('wheelR')).toBe(true);
});

it('bent wheels pull in opposite directions and scrub speed on rollout', () => {
  function roll(part) {
    const ac = model();
    ac.resetOnGround(0, 0);
    ac.velocity.x = 5;
    if (part) ac.setDamage(part, 0.8);
    ac.update(0.6);
    return ac;
  }
  const left = roll('wheelL'), right = roll('wheelR');
  expect(left.attitude().heading * right.attitude().heading).toBeLessThan(0);
  expect(left.velocity.length()).toBeLessThan(roll().velocity.length());
  left.resetOnGround(0, 0);
  expect(left.contacts.every(c => !c.toe)).toBe(true);
  expect(left.damageLabel).toBe('');
});

it('a wingtip strike reduces lift and travel only on that side until reset', () => {
  const hit = strike(0.65, 3.3);
  const ac = model();
  ac.setDamage('wingR', hit.damage.wingR);
  expect(hit.crashed).toBe(false);
  const severity = ac.damage.wingR;
  expect(severity).toBeGreaterThan(0);
  ac.setDamage('wingR', severity / 2);
  expect(ac.damage.wingR).toBe(severity);
  // Compare identical airborne states with and without the strike.
  const clean = model();
  ac.step(dt);
  clean.step(dt);
  expect(ac.lastForces.aero.y).toBeLessThan(clean.lastForces.aero.y);
  expect(ac.lastForces.aero.x).toBeLessThan(clean.lastForces.aero.x);
  const travel = (plane, side) => Math.abs(plane.surfaces.find(s => s.part === side && s.controls.length).deflection);
  for (const plane of [ac, clean]) {
    plane.controls.roll = 1;
    plane.update(0.1);
  }
  expect(travel(ac, 'wingR')).toBeLessThan(travel(clean, 'wingR'));
  expect(travel(ac, 'wingL')).toBeCloseTo(travel(clean, 'wingL'));
  ac.resetInAir(new Vector3(0, 50, 0), 0, 12);
  expect(ac.damage).toEqual({});
  expect(ac.wingCL).toBe(0);
  expect(ac.wingStall).toBe(0);
  expect(ac.surfaces.every(s => !s.damage)).toBe(true);
});

it('uses closing speed into a solid wall, leaving a parallel pass undamaged', () => {
  for (const drift of [0, 3.4]) {
    const ac = model();
    const tip = ac.contacts.find(c => c.name === 'wing-tip-L');
    const wall = { type: 'box', name: 'wall', min: [-10, 49, -2], max: [10, 51, tip.pos.z + 0.001] };
    ac.env.obstacles = { near: () => [wall] };
    ac.velocity.z = -drift;
    ac.step(dt);
    expect(ac.damageLabel).toBe(drift ? 'L wing' : '');
    expect(ac.crashed).toBe(false);
  }
});
