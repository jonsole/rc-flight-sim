// The E-flite Extra 300 3D: its published size, and what an aerobat must do.
import { describe, it, expect } from 'vitest';
import { Box3, Quaternion, Vector3 } from 'three';
import { Aircraft } from '../src/sim/aircraft.js';
import { getAircraft } from '../src/aircraft/index.js';
import { createFileModel } from '../src/aircraft/fileModel.js';
import { ground } from '../src/sim/terrain.js';

const entry = getAircraft('eflite-extra-300-1300');
const { def } = entry;
const deg = Math.PI / 180;
const clamp = (v) => Math.max(-1, Math.min(1, v));
const X = new Vector3(1, 0, 0);

function flying(speed, throttle) {
  const ac = new Aircraft(def, { ground });
  ac.resetInAir(new Vector3(0, 200, 0), 0, speed);
  ac.assistMode = 'off';
  ac.controls = { roll: 0, pitch: 0, yaw: 0, throttle };
  return ac;
}

describe('E-flite Extra 300 3D', () => {
  it('has the published span, length, weight, wing area and balance point', () => {
    expect(entry.id).toBe('eflite-extra-300-1300');
    expect(def.wingSpan).toBeCloseTo(1.308, 3);
    expect(def.mass).toBeGreaterThan(1.51);
    expect(def.mass).toBeLessThan(1.696);
    expect(Math.abs(def.wingArea - 0.369)).toBeLessThan(0.008);
    const size = new Box3().setFromObject(createFileModel(entry.fileScene).root, true).getSize(new Vector3());
    expect(size.z).toBeCloseTo(1.308, 2);
    expect(Math.abs(size.x - 1.26)).toBeLessThan(0.015);
    // 90-100 mm behind the leading edge where the wing meets the body.
    const back = entry.geometry.leAt(entry.geometry.rootZ);
    expect(back).toBeGreaterThanOrEqual(0.09);
    expect(back).toBeLessThanOrEqual(0.1);
  });

  it('has hinged surfaces that swing about their own (swept) hinge lines', () => {
    const { root, update, setPilotVisible } = createFileModel(entry.fileScene);
    expect(root.getObjectByName('prop').position.x).toBeCloseTo(def.motor.position[0]);
    const names = ['aileron_L', 'aileron_R', 'rudder', 'elevator'];
    const nodes = names.map((n) => root.getObjectByName(n));
    const rest = nodes.map((n) => n.quaternion.clone());
    const box = () => new Box3().setFromObject(nodes[1], true);
    const before = box();
    const ac = flying(14, 0.5);
    Object.assign(ac.controls, { roll: 1, pitch: 0.6, yaw: 0.6 });
    ac.update(0.2);
    update(ac, 0.02);
    nodes.forEach((n, i) => expect(n.quaternion.angleTo(rest[i]), names[i]).toBeGreaterThan(0.1));
    // Right roll: the right aileron's trailing edge goes up, its front stays put.
    expect(box().max.y).toBeGreaterThan(before.max.y + 0.02);
    expect(Math.abs(box().max.x - before.max.x)).toBeLessThan(0.004);
    setPilotVisible(false, entry.views.cockpit);
    expect(root.getObjectByName('canopy').visible).toBe(false);
    expect(root.getObjectByName('pilot').visible).toBe(false);
  });

  it('rolls right round in a second', () => {
    const ac = flying(16, 0.7);
    ac.controls.roll = 1;
    let angle = 0;
    for (let i = 0; i < 100; i++) {
      ac.update(0.01);
      angle += ac.omega.x * 0.01;
    }
    expect(angle).toBeGreaterThan(2 * Math.PI);
  });

  it('lets go of a bank only slowly', () => {
    for (const side of [1, -1]) {
      const ac = flying(12, 0.51); // (about level flight)
      ac.update(3);
      ac.orientation.multiply(new Quaternion().setFromAxisAngle(X, side * 30 * deg));
      ac.update(5);
      const bank = (side * ac.attitude().roll) / deg;
      expect(bank).toBeGreaterThan(15);
      expect(bank).toBeLessThan(35);
    }
  });

  it('hovers on its prop with throttle to spare', () => {
    const ac = flying(3, 0.6);
    ac.orientation.setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
    ac.velocity.set(0, 0, 0);
    const start = ac.position.y;
    let tilt = 0;
    let most = 0;
    for (let i = 0; i < 1200; i++) {
      const up = new Vector3(0, 1, 0).applyQuaternion(ac.orientation.clone().invert());
      ac.controls.pitch = clamp(3 * up.y - 0.6 * ac.omega.z);
      ac.controls.yaw = clamp(3 * up.z + 0.6 * ac.omega.y);
      ac.controls.roll = clamp(-0.6 * ac.omega.x);
      ac.controls.throttle = clamp(0.7 + 0.15 * (start - ac.position.y) - 0.25 * ac.velocity.y);
      ac.update(0.01);
      if (i > 300) {
        tilt = Math.max(tilt, Math.acos(Math.min(1, X.clone().applyQuaternion(ac.orientation).y)));
        most = Math.max(most, ac.controls.throttle);
      }
    }
    expect(tilt).toBeLessThan(12 * deg);
    expect(most).toBeLessThan(0.85);
    expect(Math.abs(ac.position.y - start)).toBeLessThan(2);
  });

  it('holds its height in knife edge without full rudder', () => {
    const ac = flying(16, 0.8);
    ac.orientation.setFromAxisAngle(X, Math.PI / 2);
    const start = ac.position.y;
    for (let i = 0; i < 500; i++) {
      ac.controls.yaw = -clamp(0.5 + 0.08 * (start - ac.position.y) - 0.15 * ac.velocity.y);
      ac.controls.roll = clamp(3 * new Vector3(0, 1, 0).applyQuaternion(ac.orientation).y - 0.3 * ac.omega.x);
      ac.update(0.01);
    }
    expect(Math.abs(ac.position.y - start)).toBeLessThan(2);
    expect(Math.abs(ac.controls.yaw)).toBeLessThan(0.85);
    expect(ac.airspeed).toBeGreaterThan(12);
  });
});
