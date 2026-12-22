import { expect, it } from 'vitest';
import { Box3, Vector3 } from 'three';
import { getAircraft, loadModelFile } from '../src/aircraft/index.js';
import { createFileModel } from '../src/aircraft/fileModel.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { ground } from '../src/sim/terrain.js';

const entry = getAircraft('kestrel-3d');
function airborne() {
  const ac = new Aircraft(entry.def, { ground });
  ac.resetInAir(new Vector3(0, 100, 0), 0, 14);
  ac.assistMode = 'off';
  return ac;
}

it('loads a complete 900 mm model with working hinges and clear cockpit view', async () => {
  expect(entry.id).toBe('kestrel-3d');
  expect(await loadModelFile(entry.id)).toBe(true);
  const { root, update, setPilotVisible } = createFileModel(entry.fileScene);
  expect(new Box3().setFromObject(root).getSize(new Vector3()).z).toBeCloseTo(0.9);
  expect(root.getObjectByName('prop').position.x).toBeCloseTo(entry.def.motor.position[0]);
  const ac = airborne();
  const controls = ['aileron_L', 'aileron_R', 'rudder', 'elevator'];
  const nodes = controls.map(name => root.getObjectByName(name));
  const initial = nodes.map(node => node.quaternion.clone());
  Object.assign(ac.controls, { roll: 0.6, pitch: 0.6, yaw: 0.6 });
  ac.update(0.05);
  update(ac, 0.05);
  nodes.forEach((node, i) => expect(node.quaternion.angleTo(initial[i])).toBeGreaterThan(0.1));
  setPilotVisible(false, entry.views.cockpit);
  expect(root.getObjectByName('canopy').visible).toBe(false);
  setPilotVisible(true);
  expect(root.getObjectByName('canopy').visible).toBe(true);
});

it('can roll through a full turn within one second at 14 m/s entry speed', () => {
  const ac = airborne();
  ac.controls.roll = 1;
  ac.controls.throttle = 1;
  let angle = 0;
  for (let i = 0; i < 100; i++) {
    ac.update(0.01);
    angle += ac.omega.x * 0.01;
  }
  expect(angle).toBeGreaterThan(2 * Math.PI);
});

it('accelerates upwards from a stationary nose-up attitude under power', () => {
  const ac = airborne();
  ac.orientation.setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
  ac.velocity.set(0, 0, 0);
  ac.controls.throttle = ac.throttleActual = 1;
  ac.update(0.5);
  expect(ac.velocity.y).toBeGreaterThan(2);
  expect(ac.attitude().pitch).toBeGreaterThan(1.2);
});
