import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import { getAircraft } from '../src/aircraft/index.js';
import { createFileModel } from '../src/aircraft/fileModel.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { stallBlend } from '../src/sim/aero.js';
import { ground } from '../src/sim/terrain.js';
import { wingFlex } from '../src/view/wingFlex.js';

const entry = getAircraft('kestrel-3d');
function aircraft() {
  const ac = new Aircraft(entry.def, { ground });
  ac.resetInAir(new Vector3(0, 100, 0), 0, 14);
  ac.assistMode = 'off';
  ac.controls.throttle = ac.throttleActual = 0;
  return ac;
}

it('reduces ground effect in a knife-edge pass', () => {
  const effect = bank => {
    const ac = aircraft();
    ac.position.y = 0.52 * ac.wingSpan;
    ac.orientation.setFromAxisAngle(new Vector3(1, 0, 0), bank);
    ac.step(0.001);
    return ac.groundEffect;
  };
  expect(effect(0)).toBeGreaterThan(0.01);
  expect(effect(Math.PI / 2)).toBeLessThan(effect(0) * 0.1);
});

it('delays separation and reattachment on a rapid change of incidence', () => {
  const ac = aircraft();
  const wing = ac.surfaces.find(s => s.wing);
  function sample(degrees) {
    const a = degrees * Math.PI / 180;
    ac.velocity.set(14 * Math.cos(a), -14 * Math.sin(a), 0);
    ac.step(0.001);
    return wing.stalled - stallBlend(wing.alpha, wing.foil);
  }
  expect(sample(15)).toBeCloseTo(0);
  expect(sample(21)).toBeLessThan(-0.001);
  expect(sample(15)).toBeGreaterThan(0.001);
});

it('bends the two wings independently and resets without changing shared geometry', () => {
  const model = createFileModel(entry.fileScene);
  const ac = aircraft();
  const flex = wingFlex(model, ac.wingSpan);
  ac.step(0.005);
  for (const s of ac.surfaces) if (s.wing) s.load = Math.sign(s.pos.z) * 100;
  flex(ac, 0.3);
  const meshes = [];
  model.root.traverse(m => { if (m.morphTargetInfluences?.length) meshes.push(m); });
  const bends = meshes.map(m => m.morphTargetInfluences[0]);
  expect(Math.min(...bends)).toBeLessThan(-0.9);
  expect(Math.max(...bends)).toBeGreaterThan(0.9);
  expect(bends.every(b => Math.abs(b) <= 1)).toBe(true);
  entry.fileScene.traverse(m => expect(m.morphTargetInfluences).toBeUndefined());
  ac.resetInAir(new Vector3(0, 100, 0), 0, 14);
  flex(ac, 0);
  expect(meshes.every(m => m.morphTargetInfluences[0] === 0)).toBe(true);
});
