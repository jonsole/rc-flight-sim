import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import { getAircraft } from '../src/aircraft/index.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { bodyForces, flexWings } from '../src/sim/airframe.js';

const start = new Vector3(0, 200, 0);
function jet() {
  const ac = new Aircraft(getAircraft('arrows-l39-50').def, { ground: { heightAt: () => 0 } });
  ac.resetInAir(start, 0, 14);
  ac.controls.throttle = ac.throttleActual = 0;
  ac.assistMode = 'off';
  return ac;
}

function hold(ac, angle, steps = 200) {
  for (let i = 0; i < steps; i++) {
    ac.orientation.identity();
    ac.omega.set(0, 0, 0);
    ac.velocity.set(14 * Math.cos(angle), -14 * Math.sin(angle), 0);
    ac.step(1 / 600);
  }
}

it('convects separation onto the stabilizer, clears it over time and resets', () => {
  const ac = jet();
  const tail = ac.surfaces.find(s => s.downwash);
  hold(ac, .32);
  expect(tail.blanket).toBeGreaterThan(.2);
  expect(tail.pressure).toBeLessThan(.8 * .5 * 1.225 * 14 ** 2);
  hold(ac, 0, 1);
  expect(tail.blanket).toBeGreaterThan(.1);
  hold(ac, 0);
  expect(tail.blanket).toBeLessThan(.01);
  hold(ac, .32);
  ac.resetInAir(start, 0, 14);
  expect(tail.blanket).toBe(0);
  expect(ac.wings.every(s => s.twist === 0)).toBe(true);
});

it('a wing that has broken away stops feeding the corresponding wake', () => {
  const ac = jet();
  ac.broken.add('wingR');
  hold(ac, .32);
  const loss = name => ac.surfaces.find(s => s.name === name).blanket;
  expect(loss('stab-R')).toBeLessThan(loss('stab-L') * .5);
});

it('opposite bending moments change incidence and local lift independently', () => {
  const ac = jet();
  flexWings(ac, 5, -5, .5);
  hold(ac, .08, 1);
  const left = ac.wings.find(s => s.name === 'wing-L5');
  const right = ac.wings.find(s => s.name === 'wing-R5');
  expect(left.twist).toBeLessThan(0);
  expect(right.twist).toBeCloseTo(-left.twist, 2);
  expect(left.cl).toBeLessThan(right.cl);
  expect(left.normal.dot(left.span)).toBeCloseTo(0);
});

it('body crossflow damps rotation and mirrored sideslips reverse the yaw moment', () => {
  const ac = jet();
  function sample(z) {
    const force = new Vector3(), moment = new Vector3(), v = new Vector3(15, -4, z);
    bodyForces(ac, v, force, moment, 1.225);
    expect(force.dot(v)).toBeLessThan(0);
    return moment;
  }
  expect(sample(5).y).toBeGreaterThan(0);
  expect(sample(5).y).toBeCloseTo(-sample(-5).y);
  ac.omega.set(0, 3, -4);
  const moment = new Vector3();
  bodyForces(ac, new Vector3(), new Vector3(), moment, 1.225);
  expect(moment.dot(ac.omega)).toBeLessThan(0);
});
