import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import { getAircraft } from '../src/aircraft/index.js';
import { createFileModel } from '../src/aircraft/fileModel.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { stallBlend } from '../src/sim/aero.js';
import { ground } from '../src/sim/terrain.js';
import { tunedDef } from '../src/sim/tuning.js';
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

it('keeps the crease and light on the struck side as the aileron turns, then repairs both', () => {
  const model = createFileModel(entry.fileScene);
  const ac = aircraft();
  const tips = {};
  const flex = wingFlex(model, ac.wingSpan, { bendTip(sign, offset) { tips[sign] = offset; } });
  const half = ac.wingSpan / 2;
  const vertices = () => {
    model.root.updateMatrixWorld(true);
    const result = [];
    model.root.traverse(mesh => {
      if (!mesh.morphTargetInfluences?.length) return;
      const p = mesh.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) result.push(new Vector3().fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld));
    });
    return result;
  };
  const deflect = angle => {
    for (const s of ac.surfaces) if (s.wing) s.deflection = angle;
    model.update(ac, 0);
  };
  const straight = vertices();
  deflect(0.45);
  const turned = vertices();
  deflect(0);
  ac.setDamage('wingL', 0.5);
  flex(ac, 0);
  const damaged = vertices();
  const rise = tips[-1];
  expect(rise).toBeCloseTo(half * 0.07);
  expect(tips[1]).toBe(0);
  deflect(0.45);
  flex(ac, 0);
  const moving = vertices();
  let maxRise = 0, movingTip = false, error = 0;
  for (let i = 0; i < straight.length; i++) {
    const shift = damaged[i].clone().sub(straight[i]);
    if (straight[i].z > -half * 0.6) expect(shift.length()).toBeLessThan(1e-6);
    maxRise = Math.max(maxRise, shift.y);
    if (shift.y > 0.02 && turned[i].distanceTo(straight[i]) > 0.01) movingTip = true;
    error = Math.max(error, moving[i].sub(turned[i]).distanceTo(shift));
  }
  expect(movingTip).toBe(true);
  expect(maxRise).toBeCloseTo(rise, 5);
  expect(error).toBeLessThan(1e-6);
  ac.setDamage('wingL', 0.9);
  flex(ac, 0);
  expect(tips[-1]).toBeCloseTo(1.8 * rise, 5);
  ac.resetInAir(new Vector3(0, 100, 0), 0, 14);
  model.update(ac, 0);
  flex(ac, 0);
  expect(tips[-1]).toBe(0);
  expect(vertices().every((v, i) => v.distanceTo(straight[i]) < 1e-6)).toBe(true);
});

it('keeps both T-33 wings visible when retuning between physics steps', () => {
  const jet = getAircraft('arrows-t33-50');
  const model = jet.createModel();
  const ac = new Aircraft(jet.def, { ground });
  ac.resetInAir(new Vector3(0, 100, 0), 0, 18);
  const flex = wingFlex(model, ac.wingSpan);
  ac.step(0.01);
  flex(ac, 0.01);

  // The tuning menu keeps the model and flight clock while physics is paused.
  const tuned = new Aircraft(tunedDef(jet.def, jet.batteryPresets[0]), { ground });
  tuned.position.copy(ac.position);
  tuned.velocity.copy(ac.velocity);
  tuned.time = ac.time;
  for (const dt of [0, 0.01]) {
    if (dt) tuned.step(dt);
    flex(tuned, dt);
    for (const side of ['wingL', 'wingR']) {
      const bends = [];
      model.parts[side][0].traverseVisible(mesh => {
        if (mesh.morphTargetInfluences) bends.push(...mesh.morphTargetInfluences);
      });
      expect(bends.length).toBeGreaterThan(0);
      expect(bends.every(Number.isFinite)).toBe(true);
    }
  }
});
