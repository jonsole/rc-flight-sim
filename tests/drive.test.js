import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import { AIRCRAFT, getAircraft } from '../src/aircraft/index.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { driveStep } from '../src/sim/drive.js';
import { tunedDef } from '../src/sim/tuning.js';
import { ground } from '../src/sim/terrain.js';

const jet = tunedDef(getAircraft('arrows-l39-50').def, { cells: 4, capacity: 1400 });
const start = new Vector3(0, 200, 0);
function run(def, speed, cross = 0) {
  const ac = new Aircraft(def, { ground });
  ac.resetInAir(start, 0, speed);
  ac.controls.throttle = ac.throttleActual = 1;
  ac.velocity.y = cross;
  ac.step(.001);
  return ac;
}

it('preserves fresh static calibration and unloads every rotor in forward flight', () => {
  // (A petrol engine takes its time: tests/petrol.test.js.)
  for (const d of [...AIRCRAFT.map(a => a.def).filter(d => !d.engine), jet]) {
    const fixed = run(d, 0);
    const moving = run(d, .55 * d.motor.pitchSpeed);
    expect(fixed.thrust).toBeCloseTo(d.motor.staticThrust, 3);
    expect(fixed.battery.current).toBeCloseTo(d.battery.maxCurrent);
    expect(moving.motorRpm).toBeGreaterThan(fixed.motorRpm);
    expect(moving.battery.current).toBeLessThan(fixed.battery.current);
    expect(moving.battery.used).toBeLessThan(fixed.battery.used);
    expect(moving.thrust).toBeLessThan(fixed.thrust);
    expect(moving.thrust).toBeGreaterThan(0);
  }
});

it('penalises off-axis fan inflow symmetrically with no static thrust penalty', () => {
  const straight = run(jet, 20);
  expect(run(jet, 20, -12).thrust).toBeCloseTo(run(jet, 20, 12).thrust);
  expect(run(jet, 20, 12).thrust).toBeLessThan(.95 * straight.thrust);
  expect(run(jet, 0).battery.current).toBeGreaterThan(jet.motor.escAmps);
});

it('coasts longer than it spools up and windmills after shutdown', () => {
  const ac = run(jet, 0);
  const air = new Vector3(20, 0, 0);
  ac.throttleActual = 0;
  driveStep(ac, air, jet.motor.spoolTime);
  const up = ac.throttleActual;
  ac.throttleActual = 1;
  ac.controls.throttle = 0;
  driveStep(ac, air, jet.motor.spoolTime);
  expect(1 - ac.throttleActual).toBeLessThan(up);
  for (let i = 0; i < 500; i++) driveStep(ac, air, .01);
  expect(ac.battery.current).toBe(0);
  expect(ac.motorRpm).toBe(0);
  expect(ac.rpm).toBeGreaterThan(0);
  expect(ac.thrust).toBeLessThan(0);
  ac.propBroken = true;
  driveStep(ac, air, .01);
  expect(ac.rpm).toBe(0);
  expect(ac.thrust).toBeCloseTo(0);
});

it('estimates heating under load and cooling after cutoff, then resets both', () => {
  const ac = run(jet, 0);
  const air = new Vector3();
  for (let i = 0; i < 1200; i++) driveStep(ac, air, .02);
  const { escTemp, motorTemp } = ac;
  expect(escTemp).toBeGreaterThan(25);
  expect(motorTemp).toBeGreaterThan(25);
  ac.controls.throttle = 0;
  air.x = 25;
  for (let i = 0; i < 1200; i++) driveStep(ac, air, .02);
  expect(ac.motorTemp).toBeLessThan(motorTemp);
  expect(ac.escTemp).toBeLessThan(escTemp);
  ac.resetInAir(start, 0, 10);
  expect(ac.motorTemp).toBe(20);
  expect(ac.escTemp).toBe(20);
});

it('increases high-speed form drag without making drag depend on battery mass', () => {
  function form(speed, mass) {
    const d = { ...jet, mass };
    const bare = { ...d, parasite: { ...d.parasite, x: 0 } };
    return (run(bare, speed).lastForces.aero.x - run(d, speed).lastForces.aero.x) / speed ** 2;
  }
  expect(form(40, .5)).toBeGreaterThan(1.1 * form(10, .5));
  expect(form(40, .5)).toBeCloseTo(form(40, .65), 8);
});
