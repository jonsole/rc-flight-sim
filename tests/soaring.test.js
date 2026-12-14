import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import { getAircraft } from '../src/aircraft/index.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { ground } from '../src/sim/terrain.js';
import { Wind } from '../src/sim/wind.js';
import { slopeLift, thermalLift } from '../src/sim/soaring.js';

it('lifts on windward slopes and sinks more gently in the lee', () => {
  const lift = (dx, dz, agl = 25, speed = 6) =>
    slopeLift(x => 0.5 * x, 0, 0, agl, dx, dz, speed);
  expect(lift(1, 0)).toBeGreaterThan(2);
  expect(lift(-1, 0)).toBeLessThan(0);
  expect(-lift(-1, 0)).toBeLessThan(lift(1, 0));
  expect(lift(0, 1)).toBe(0);
  expect(lift(1, 0, 25, 0)).toBe(0);
  expect(lift(1, 0, 300)).toBe(0);
});

it('leans the rising core downwind and surrounds it with sink', () => {
  const lift = (x, speed = 0, height = 60) => thermalLift(x, 0, height, speed, 0, 0, 4);
  expect(lift(0)).toBeCloseTo(4);
  expect(lift(45)).toBeLessThan(0);
  expect(lift(45, 4.5)).toBeCloseTo(4);
  expect(lift(0, 0, 0)).toBe(0);
  expect(lift(0, 0, 400)).toBe(0);
});

it('lets an unpowered EasyStar gain height crossing a thermal', () => {
  function glide(strength) {
    const wind = new Wind();
    wind.speed = 0;
    if (strength) wind.thermalStrength = strength;
    const ac = new Aircraft(getAircraft('multiplex-easystar').def, { ground, wind });
    ac.resetInAir(new Vector3(-30, 60, 0), 0, 10);
    ac.assistMode = 'off';
    ac.controls.throttle = ac.throttleActual = 0;
    for (let i = 0; i < 120; i++) {
      wind.update(0.05);
      ac.update(0.05);
    }
    expect(ac.motorRpm).toBe(0);
    return ac.position.y - 60;
  }
  expect(glide()).toBeLessThan(0);
  expect(glide(4)).toBeGreaterThan(10);
});
