import { expect, it } from 'vitest';
import { airframeLevels } from '../src/audio/airframe.js';
import { getAircraft } from '../src/aircraft/index.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { ground } from '../src/sim/terrain.js';

it('buzzes for moving servos and stays quiet on hold, switch or reset', () => {
  const prev = {};
  const ac = { time: 1, servo: { pitch: 0, roll: 0, yaw: 0 } };
  expect(airframeLevels(ac, prev).servo).toBe(0);
  ac.time += 0.02;
  ac.servo.pitch = 0.5;
  expect(airframeLevels(ac, prev).servo).toBeGreaterThan(0);
  ac.time += 0.02;
  expect(airframeLevels(ac, prev).servo).toBe(0);
  ac.time = 0;
  ac.servo.pitch = 0;
  expect(airframeLevels(ac, prev).servo).toBe(0);
  const other = { time: 0.01, servo: { roll: 1, pitch: 0, yaw: 0 } };
  expect(airframeLevels(other, prev).servo).toBe(0);
});

it('only whistles in fast attached flow', () => {
  const level = (airspeed, wingStall) => airframeLevels({ airspeed, wingStall }, {}).whistle;
  expect(level(14, 0)).toBe(0);
  expect(level(22, 0)).toBeGreaterThan(0);
  expect(level(22, 0)).toBeLessThan(level(32, 0));
  expect(level(32, 1)).toBe(0);
});

it('makes more rolling noise on high-resistance ground and none airborne', () => {
  function level(roll, height = 0) {
    const terrain = { ...ground, surfaceAt: () => ({ roll, stiction: 0, drag: 1 }) };
    const ac = new Aircraft(getAircraft('hobbyzone-aeroscout').def, { ground: terrain });
    ac.resetOnGround(0, 0, 0);
    ac.update(1);
    ac.position.y += height;
    ac.velocity.set(3, 0, 0);
    ac.step(0.001);
    return airframeLevels(ac, {}).wheels;
  }
  expect(level(0.06)).toBeGreaterThan(0);
  expect(level(0.16)).toBeGreaterThan(level(0.06));
  expect(level(0.16, 5)).toBe(0);
});
