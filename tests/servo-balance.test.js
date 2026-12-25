import { expect, test } from 'vitest';
import { Vector3 } from 'three';
import { AIRCRAFT } from '../src/aircraft/index.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { balance, tunedDef } from '../src/sim/tuning.js';
import { controlFlowText } from '../src/ui/osd.js';

const jet = 'arrows-l39-50';
const stock = id => AIRCRAFT.find(entry => entry.id === id).def;
function aircraft(id, speed, tuning, wind) {
  const ac = new Aircraft(tunedDef(stock(id), tuning), { ground: { heightAt: () => 0 }, wind });
  ac.resetInAir(new Vector3(0, 150, 0), 0, speed);
  ac.assistMode = 'off';
  ac.controls.throttle = ac.throttleActual = 0;
  return ac;
}

test('propwash loads a stationary elevator while the L-39 tail stays outside the jet', () => {
  for (const [id, throttle, washed] of [['kestrel-3d', 0, false], ['kestrel-3d', 1, true], [jet, 1, false]]) {
    const ac = aircraft(id, 0);
    ac.controls.throttle = ac.throttleActual = throttle;
    ac.controls.pitch = ac.servo.pitch = 1;
    ac.step(1 / 600);
    expect(ac.servoLoad.pitch > 0).toBe(washed);
    expect(controlFlowText(ac)).toMatch(washed ? /EL [1-9]/ : /EL 0/);
  }
});

test('a local gust changes travel on just the exposed wing on the same step', () => {
  const ac = aircraft(jet, 20, {}, { at: (pos, time, out) => out.set(pos.z > .1 ? -25 : 0, 0, 0) });
  ac.controls.roll = ac.servo.roll = 1;
  ac.step(1 / 600);
  const travel = name => Math.abs(ac.surfaces.find(s => s.name === name).deflection);
  expect(travel('wing-R5')).toBeLessThan(travel('wing-L5'));
  expect(controlFlowText(ac)).toContain('AIL 20/45');
});

test('greater available torque restores throw under load and travel time affects slew', () => {
  const weak = aircraft(jet, 40, { servoTorque: .4 });
  const strong = aircraft(jet, 40, { servoTorque: 1.6 });
  for (const ac of [weak, strong]) {
    ac.controls.pitch = ac.servo.pitch = 1;
    ac.step(1 / 600);
  }
  const elevator = ac => Math.abs(ac.surfaces.find(s => s.name === 'stab-R').deflection);
  expect(elevator(weak)).toBeLessThan(elevator(strong));
  expect(weak.servoLoad.pitch).toBeCloseTo(1);
  weak.resetInAir(new Vector3(0, 150, 0), 0, 0);
  expect(weak.servoLoad.pitch).toBe(0);
  const slow = aircraft(jet, 0, { servoTime: 200 });
  slow.controls.pitch = 1;
  slow.step(1 / 600);
  expect(slow.servo.pitch).toBeCloseTo(20 / 600);
});

test('mixed elevons report each side and exclude lost panels', () => {
  const ac = aircraft('ft-mini-f22', 20);
  ac.step(1 / 600);
  expect(controlFlowText(ac)).toContain('EVN 20/20');
  ac.broken.add('tail');
  ac.step(1 / 600);
  expect(controlFlowText(ac)).toContain('EVN –/–');
  const l39 = aircraft(jet, 20);
  l39.broken.add('wingR');
  l39.step(1 / 600);
  expect(controlFlowText(l39)).toContain('AIL 20/–');
});

test('battery travel moves the airframe relative to CG and increases pitch and yaw inertia', () => {
  for (const { def } of AIRCRAFT) {
    const base = balance(def).cg;
    const d = tunedDef(def, { batteryOffset: 10 });
    expect(balance(d).cg).toBeLessThan(base);
    expect(balance(d).cg).toBeCloseTo(balance(def, 10).cg);
    expect(balance(def).cg).toBe(base);
    expect(d.motor.position[0] - def.motor.position[0]).toBeCloseTo(d.bodyOffset);
    expect(d.inertia[0]).toBe(def.inertia[0]);
    for (const i of [1, 2]) expect(d.inertia[i]).toBeGreaterThan(def.inertia[i]);
  }
});

test('4S battery displacement uses the final pack mass and manual CG reference', () => {
  const d = tunedDef(stock(jet), { cells: 4, capacity: 1400, cgFromLE: 43, batteryOffset: 5 });
  expect(balance(stock(jet)).cg).toBeCloseTo(42.5);
  expect(balance(d).base).toBeCloseTo(43);
  expect(balance(d).cg).toBeCloseTo(43 - 5 * .1512 / d.mass);
});
