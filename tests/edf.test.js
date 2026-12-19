import { ground } from '../src/sim/terrain.js';
import { describe, expect, it } from 'vitest';
import { Box3, Vector3 } from 'three';
import { getAircraft } from '../src/aircraft/index.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { tunablesFor } from '../src/sim/tuning.js';

describe.each([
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

it('matches the Arrows L-39 wing, CG and three-servo layout', () => {
  const entry = getAircraft('arrows-l39-50');
  expect(entry.def.wingArea).toBeCloseTo(0.088, 6);
  expect(entry.geometry.le).toBeCloseTo(0.0425);
  expect(entry.def.handLaunch).toBeTruthy();
  expect(entry.def.contacts.filter(c => c.type === 'skid')).toHaveLength(2);
  expect(entry.def.contacts.some(c => c.type === 'wheel')).toBe(false);
  expect(entry.def.surfaces.flatMap(s => s.controls).some(c => c.input === 'yaw')).toBe(false);
  expect(entry.createModel().root.getObjectByName('rudder')).toBeUndefined();
});

it('slides to a stop on the L-39 belly after a gentle power-off approach', () => {
  const ac = new Aircraft(getAircraft('arrows-l39-50').def, { ground });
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
