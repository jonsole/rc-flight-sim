import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { getAircraft } from '../src/aircraft/index.js';
import { coefficients, liftSlope } from '../src/sim/aero.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { ground } from '../src/sim/terrain.js';
import { tunedDef } from '../src/sim/tuning.js';

const rad = Math.PI / 180;
function manual(id, speed, tuning = {}) {
  const ac = new Aircraft(tunedDef(getAircraft(id).def, tuning), { ground });
  ac.resetInAir(new Vector3(0, 350, 0), 0, speed);
  ac.assistMode = 'off';
  ac.controls = { pitch: 0, roll: 0, yaw: 0, throttle: 0 };
  return ac;
}

it('passes smoothly through zero lift while separation lingers after a stall', () => {
  const foil = { cla: liftSlope(5), alpha0: -2 * rad, alphaStall: 15 * rad,
    stallHysteresis: 4 * rad, ar: 5, cd0: 0.02, e: 0.8 };
  for (const delta of [-0.01, 0, 0.01]) {
    const { cl } = coefficients(foil.alpha0 + delta * rad, foil, 0.8);
    expect(Math.abs(cl)).toBeLessThan(0.002);
    expect(Math.sign(cl)).toBe(Math.sign(delta));
  }
});

function dive(id, throttle, powerPitchMix = 0, mode = 'off') {
  const ac = manual(id, 14, { powerPitchMix });
  ac.assistMode = mode;
  ac.controls.throttle = ac.throttleActual = throttle;
  ac.orientation.setFromAxisAngle(new Vector3(0, 0, 1), -60 * rad);
  ac.velocity.set(14, 0, 0).applyQuaternion(ac.orientation);
  ac.update(2);
  return ac.attitude().pitch / rad;
}

it('lets the Kestrel ease out of a powered dive progressively', () => {
  const pitch = dive('kestrel-3d', 1);
  expect(pitch).toBeLessThan(-20);
  expect(pitch).toBeGreaterThan(-50);
});

it('can trim out high-power pull-up without changing glide, cruise or SAFE', () => {
  const id = 'hobbyzone-aeroscout';
  expect(dive(id, 1, -10)).toBeLessThan(dive(id, 1) - 15);
  for (const throttle of [0, 0.55]) expect(dive(id, throttle, -10)).toBe(dive(id, throttle));
  expect(dive(id, 1, -10, 'safe')).toBe(dive(id, 1, 0, 'safe'));
});

it.each([-1, 1])('sustains a powered flat spin and unstalls after release, yaw %i', yaw => {
  const ac = manual('kestrel-3d', 12);
  for (let i = 0; i < 150; i++) {
    ac.controls.pitch = i / 150;
    ac.update(0.02);
  }
  Object.assign(ac.controls, { pitch: 1, yaw, throttle: 0.5 });
  ac.update(5);
  // Check the entire three-second window so a tumble averaging zero pitch fails.
  for (let i = 0; i < 150; i++) {
    ac.update(0.02);
    const { pitch, roll } = ac.attitude();
    expect(Math.abs(pitch)).toBeLessThan(15 * rad);
    expect(Math.abs(roll)).toBeLessThan(20 * rad);
    expect(ac.wingStall).toBeGreaterThan(0.8);
    expect(-yaw * ac.omega.y).toBeGreaterThan(4);
    expect(ac.velocity.y).toBeLessThan(-1);
  }
  Object.assign(ac.controls, { pitch: 0, yaw: 0, throttle: 0 });
  ac.update(2);
  expect(ac.wingStall).toBeLessThan(0.05);
  expect(Math.abs(ac.omega.y)).toBeLessThan(1);
  expect(ac.airspeed).toBeGreaterThan(10);
});
