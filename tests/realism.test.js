import { it, expect } from 'vitest';
import { Vector3 } from 'three';
import { AIRCRAFT } from '../src/aircraft/index.js';
import { propBlur } from '../src/aircraft/prop.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { ground } from '../src/sim/terrain.js';
import { CameraRig } from '../src/view/cameras.js';

it('limits servo speed in both directions and resets with a fresh pack', () => {
  const ac = new Aircraft(AIRCRAFT[0].def, { ground });
  const start = new Vector3(0, 100, 0);
  ac.resetInAir(start, 0, 14);
  ac.assistMode = 'off';
  ac.controls = { roll: 1, pitch: 0, yaw: 0, throttle: 1 };
  ac.update(0.01);
  expect(ac.servo.roll).toBeCloseTo(0.444, 2);
  ac.update(0.1);
  expect(ac.servo.roll).toBe(1);
  ac.controls.roll = -1;
  ac.update(0.01);
  expect(ac.servo.roll).toBeCloseTo(0.556, 2);
  expect(ac.battery.restFrac).toBeLessThan(1);
  ac.resetInAir(start, 0, 14);
  expect(ac.servo.roll).toBe(0);
  expect(ac.battery.restFrac).toBe(1);
  expect(ac.battery.current).toBe(0);
});

it('blends blades into the disc progressively during spool-up', () => {
  expect([0, 400, 600, 800, 1000, 1200, 9000].map(propBlur))
    .toEqual([0, 0, 0.15625, 0.5, 0.84375, 1, 1]);
});

it.each([0.5, 16 / 9])('keeps a fast crossing in view at aspect %f', (aspect) => {
  const rig = new CameraRig({ pilotX: 0, pilotZ: 0, losFov: 55, losZoom: 0 });
  rig.resize(aspect);
  const position = rig.pilotEye().add(new Vector3(3, 0, -1));
  rig.update({ position }, 1 / 30);
  position.z += 2;
  rig.update({ position }, 1 / 30);
  rig.camera.updateMatrixWorld();
  const screen = position.clone().project(rig.camera);
  expect(Math.abs(screen.x)).toBeLessThan(0.22);
  expect(Math.abs(screen.y)).toBeLessThan(0.22);
});
