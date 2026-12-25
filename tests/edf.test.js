import { ground } from '../src/sim/terrain.js';
import { describe, expect, it } from 'vitest';
import { Box3, Vector3 } from 'three';
import { getAircraft } from '../src/aircraft/index.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { tunablesFor, tunedDef, powerSummary } from '../src/sim/tuning.js';

const arrows = [
  ['arrows-viper-50', .7735, .696, .45, .105, .065],
  ['arrows-hawk-50', .6615, .725, .475, .086, .065],
  ['arrows-t33-50', .8005, .75, .495, .112, .065],
  ['arrows-avanti-50', .64, .75, .46, .089, .08],
];

describe.each([
  ...arrows.map(([id, span, length, mass]) => [id, span, length, mass, 50, 11]),
  ['arrows-l39-50', 0.659, 0.808, 0.48, 50, 11],
  ['eflite-habu-ss-50', 0.7, 0.775, 0.577, 50, 12],
  ['fms-futura-64', 0.9, 0.995, 1.15, 64, 11],
])('%s', (id, span, length, mass, diameter, blades) => {
  const entry = getAircraft(id);
  const { def } = entry;
  it('matches the model dimensions and fan', () => {
    const model = entry.createModel();
    model.root.traverse(node => {
      if (!node.isMesh) return;
      for (const material of [node.material].flat()) expect(material.isMeshStandardMaterial).toBe(true);
    });
    const size = new Box3().setFromObject(model.root, true).getSize(new Vector3());
    expect(size.x).toBeCloseTo(length, 4);
    expect(size.z).toBeCloseTo(span, 4);
    expect(def.mass).toBe(mass);
    expect(def.motor.blades).toBe(blades);
    expect(def.motor.discArea).toBeCloseTo(Math.PI * (diameter / 2000) ** 2, 7);
    expect(model.parts.prop).toBeUndefined();
    expect(tunablesFor(def).some(t => t.group === 'Propeller')).toBe(false);
    const panels = def.surfaces.filter(s => s.wing);
    expect(panels.reduce((a, p) => a + p.area, 0)).toBeCloseTo(def.wingArea, 6);
    if (id === 'fms-futura-64') expect(def.wingArea).toBeCloseTo(0.16, 6);
  });

  it('keeps the jet exhaust off the tail at rest', () => {
    const ac = new Aircraft(def, { ground });
    ac.resetInAir(new Vector3(0, 100, 0), 0, 0);
    ac.propEffects = true;
    ac.controls.throttle = ac.throttleActual = 1;
    ac.controls.pitch = ac.controls.yaw = 1;
    ac.step(1e-6);
    expect(ac.thrust).toBeGreaterThan(0);
    expect(ac.lastForces.moment.length()).toBeLessThan(1e-6);
  });
});

const trainers = [...arrows, ['arrows-l39-50', .659, .808, .48, .088, .0425]];
it.each(trainers)('%s matches wing area, CG and three-servo layout', (id, span, length, mass, area, cg) => {
  const entry = getAircraft(id);
  const model = entry.createModel();
  for (const side of ['L', 'R']) expect(model.parts['wing' + side][0].getObjectByName('aileron_' + side)).toBeTruthy();
  expect(model.parts.tail[0].getObjectsByProperty('name', 'elevator')).toHaveLength(2);
  expect(entry.def.battery).toMatchObject({ cells: 3, capacity: 1300 });
  expect(entry.def.wingArea).toBeCloseTo(area, 6);
  expect(entry.geometry.le).toBeCloseTo(cg);
  expect(entry.def.handLaunch).toBeTruthy();
  expect(entry.def.contacts.filter(c => c.type === 'skid')).toHaveLength(2);
  expect(entry.def.contacts.some(c => c.type === 'wheel')).toBe(false);
  expect(entry.def.surfaces.flatMap(s => s.controls).some(c => c.input === 'yaw')).toBe(false);
  expect(entry.createModel().root.getObjectByName('rudder')).toBeUndefined();
});

it.each(trainers)('%s slides to a stop after a gentle power-off approach', id => {
  const ac = new Aircraft(getAircraft(id).def, { ground });
  ac.resetInAir(new Vector3(0, 0.13, 0), 0, 11);
  ac.controls.throttle = ac.throttleActual = 0;
  ac.velocity.set(11, -0.65, 0);
  ac.orientation.setFromAxisAngle(new Vector3(0, 0, 1), 0.045);
  ac.update(4);
  expect(ac.crashed).toBe(false);
  expect(ac.onGround).toBe(true);
  expect(ac.velocity.length()).toBeLessThan(0.1);
});

it('keeps the L-39 tip tanks, moving controls and high fin on their own assemblies', () => {
  const model = getAircraft('arrows-l39-50').createModel();
  for (const [side, wing] of [['L', 'wingL'], ['R', 'wingR']]) {
    const node = model.parts[wing][0];
    expect(node.getObjectByName('aileron_' + side)).toBeTruthy();
    const bounds = new Box3().setFromObject(node, true);
    expect(Math.max(bounds.max.z, -bounds.min.z)).toBeCloseTo(.659 / 2, 4);
  }
  const tail = model.parts.tail[0];
  expect(tail.getObjectsByProperty('name', 'elevator')).toHaveLength(2);
  expect(new Box3().setFromObject(tail, true).max.y).toBeCloseTo(.169, 3);
  model.root.traverse(node => {
    const uv = node.geometry?.attributes.uv;
    if (uv) expect(uv.array.every(Number.isFinite)).toBe(true);
  });
});

it.each(['eflite-habu-ss-50', 'fms-futura-64'])('%s aligns the gear and retains its control hinges', id => {
  const entry = getAircraft(id);
  const { root, parts } = entry.createModel();
  root.updateMatrixWorld(true);
  for (const side of ['L', 'R']) {
    const wheel = root.getObjectByName('wheel_' + side);
    const axle = new Vector3(1, 0, 0).transformDirection(wheel.matrixWorld);
    expect(Math.abs(axle.z)).toBeCloseTo(1, 6);
    const contact = entry.def.contacts.find(c => c.name === 'wheel-' + side);
    expect(new Box3().setFromObject(wheel, true).min.y).toBeCloseTo(contact.pos[1], 4);
    expect(parts['wing' + side][0].getObjectByName('aileron_' + side)).toBeTruthy();
  }
  expect(parts.tail[0].getObjectByName('rudder')).toBeTruthy();
  expect(parts.tail[0].getObjectsByProperty('name', 'elevator')).toHaveLength(2);
  root.traverse(node => {
    const uv = node.geometry?.attributes.uv;
    if (uv) expect(uv.array.every(Number.isFinite)).toBe(true);
  });
});

describe.each([...trainers.map(([id]) => id), 'eflite-habu-ss-50', 'fms-futura-64'])('%s pack tuning', id => {
  const { def } = getAircraft(id);
  const stock = def.battery;
  const tune = values => tunedDef(def, values);

  it('offers the motor and battery controls without propeller adjustments', () => {
    const controls = tunablesFor(def);
    const keys = controls.map(t => t.key);
    expect(keys).toEqual(expect.arrayContaining(['cells', 'capacity', 'cellResistance', 'kv', 'motorResistance']));
    expect(keys.some(key => key.startsWith('prop'))).toBe(false);
    const capacity = controls.find(t => t.key === 'capacity');
    expect((stock.capacity - capacity.min) % capacity.step).toBe(0);
    expect(tune({ propTips: 1, propBlades: 2, cells: 4 }).motor.prop).toBeUndefined();
  });

  it('increases fan speed, thrust and current from 3S to 4S at fixed capacity', () => {
    const three = tune({ cells: 3 });
    const four = tune({ cells: 4 });
    const ratio = four.motor.maxRpm / three.motor.maxRpm;
    expect(ratio).toBeGreaterThan(1);
    expect(four.motor.staticThrust / three.motor.staticThrust).toBeCloseTo(ratio ** 2, 6);
    expect(four.motor.pitchSpeed / three.motor.pitchSpeed).toBeCloseTo(ratio, 6);
    expect(four.battery.maxCurrent).toBeGreaterThan(three.battery.maxCurrent);
    expect(four.motor.discArea).toBe(def.motor.discArea);
    expect(four.motor.torqueFactor).toBe(0);
    expect(four.mass - three.mass).toBeCloseTo(stock.capacity * 0.000027, 6);
    expect(tune({ cellResistance: 30 }).motor.staticThrust).toBeLessThan(def.motor.staticThrust);
  });

  it('adds weight and endurance while retaining stock performance at fixed resistance', () => {
    const big = tune({ capacity: stock.capacity * 2 });
    expect(big.mass).toBeGreaterThan(def.mass);
    expect(big.inertia[0]).toBeGreaterThan(def.inertia[0]);
    expect(big.motor.maxRpm).toBeCloseTo(def.motor.maxRpm, 6);
    expect(big.motor.staticThrust).toBeCloseTo(def.motor.staticThrust, 6);
    expect(big.battery.maxCurrent).toBeCloseTo(stock.maxCurrent, 6);
    expect(powerSummary(big).fullThrottleMinutes).toBeCloseTo(2 * powerSummary(def).fullThrottleMinutes, 6);
    expect(big.wingStrength).toEqual(def.wingStrength);
  });
});

it.each(trainers)('launches %s on 4S 1400 mAh with the stock motor, fan and ESC', id => {
  const { def, batteryPresets } = getAircraft(id);
  const pack = batteryPresets.find(p => p.cells === 4 && p.capacity === 1400);
  expect(pack).toBeDefined();
  const tuned = tunedDef(def, pack);
  expect(tuned.battery).toMatchObject({ cells: 4, capacity: 1400 });
  expect(tuned.motor).toMatchObject({ kv: 4500, blades: 11, escAmps: 30 });
  expect(tuned.motor.discArea).toBe(def.motor.discArea);
  expect(def.battery).toMatchObject({ cells: 3, capacity: 1300 });
  const ac = new Aircraft(tuned, { ground });
  ac.resetHandLaunch(0, 0, 0);
  ac.assistMode = 'off';
  ac.controls.throttle = 1;
  ac.update(3);
  expect(ac.held).toBeFalsy();
  expect(ac.crashed).toBe(false);
  expect(ac.position.y).toBeGreaterThan(2);
});

it.each(trainers)('keeps %s launchable on 3S with reduced high-angle wing lift', id => {
  const ac = new Aircraft(getAircraft(id).def, { ground });
  ac.assistMode = 'off';
  ac.resetInAir(new Vector3(0, 150, 0), 0, 10);
  ac.orientation.setFromAxisAngle(new Vector3(0, 0, 1), 12 * Math.PI / 180);
  ac.controls.throttle = ac.throttleActual = 0;
  ac.step(1 / 600);
  const cl = ac.wings.reduce((sum, s) => sum + s.cl * s.area, 0) / ac.def.wingArea;
  expect(cl).toBeGreaterThan(.7);
  expect(cl).toBeLessThan(id === 'arrows-l39-50' ? .8 : .9);
  ac.resetHandLaunch(0, 0, 0);
  ac.controls.throttle = 1;
  ac.update(3);
  expect(ac.crashed).toBe(false);
  expect(ac.position.y).toBeGreaterThan(2);
});

it('the 4S L-39 sinks at its old slow trim and sustains the faster trim', () => {
  const def = tunedDef(getAircraft('arrows-l39-50').def, { cells: 4, capacity: 1400 });
  function heightChange(speed, angle, throttle) {
    const ac = new Aircraft(def, { ground });
    ac.assistMode = 'off';
    ac.resetInAir(new Vector3(0, 150, 0), 0, speed);
    ac.orientation.setFromAxisAngle(new Vector3(0, 0, 1), angle * Math.PI / 180);
    ac.controls.throttle = ac.throttleActual = throttle;
    ac.controls.pitch = ac.servo.pitch = 1;
    ac.update(2);
    return ac.position.y - 150;
  }
  expect(heightChange(9.861, 12, .28)).toBeLessThan(-1.5);
  expect(Math.abs(heightChange(11.246, 11.5, .292))).toBeLessThan(.2);
});
