import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import { AIRCRAFT } from '../src/aircraft/index.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { batteryDrive } from '../src/sim/battery.js';
import { ground } from '../src/sim/terrain.js';

const pack = { cells: 3, capacity: 1000, maxCurrent: 20, internalResistance: 0.06 };

it('preserves the calibrated throttle curve on a fresh pack', () => {
  for (const { def } of AIRCRAFT) {
    for (const throttle of [0, 0.3, 0.7, 1]) {
      expect(batteryDrive(def.battery, { used: 0 }, throttle, 0)).toBeCloseTo(throttle ** 0.75, 6);
    }
  }
});

it('loses more speed under load with higher resistance and recovers voltage at idle', () => {
  const state = { used: 700 };
  const stiff = batteryDrive({ ...pack, internalResistance: 0 }, state, 1, 0);
  const loaded = batteryDrive(pack, state, 1, 0);
  const voltage = state.voltage;
  expect(loaded).toBeLessThan(stiff);
  expect(batteryDrive(pack, state, 0, 0)).toBe(0);
  expect(state.voltage - voltage).toBeCloseTo(1.2);
  expect(state.used).toBe(700);
});

it('tapers power, consumes the last charge once and stops drawing current', () => {
  const state = { used: 950 };
  const before = batteryDrive(pack, state, 1, 0);
  state.used = 990;
  expect(batteryDrive(pack, state, 1, 0)).toBeLessThan(before);
  // Integrate I = Imax * sqrt(remaining / reserve) from 10 mAh to zero.
  const expected = 2 * 3.6 * Math.sqrt(10 * 0.05 * pack.capacity) / pack.maxCurrent;
  let elapsed = 0;
  while (state.used < pack.capacity && elapsed < expected + 1) {
    batteryDrive(pack, state, 1, 0.01);
    elapsed += 0.01;
  }
  expect(Math.abs(elapsed - expected)).toBeLessThan(0.1);
  expect(state.used).toBe(pack.capacity);
  expect(batteryDrive(pack, state, 1, 0.1)).toBe(0);
  expect(state.current).toBe(0);
});

it('an empty pack allows a glide and reset restores power', () => {
  const ac = new Aircraft(AIRCRAFT[0].def, { ground });
  const pos = new Vector3(0, 120, 0);
  ac.resetInAir(pos, 0, 14);
  ac.controls.throttle = 1;
  ac.battery.used = ac.def.battery.capacity;
  ac.update(0.1);
  expect(ac.motorRpm).toBe(0);
  expect(ac.rpm).toBeGreaterThan(0);
  expect(ac.thrust).toBeLessThan(0);
  ac.resetInAir(pos, 0, 14);
  ac.update(0.3);
  expect(ac.motorRpm).toBeGreaterThan(0);
  expect(ac.thrust).toBeGreaterThan(0);
});
