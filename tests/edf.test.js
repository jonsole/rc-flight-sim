import { ground } from '../src/sim/terrain.js';
import { describe, expect, it } from 'vitest';
import { Box3, Vector3 } from 'three';
import { getAircraft } from '../src/aircraft/index.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { tunablesFor } from '../src/sim/tuning.js';

describe.each([
  ['eflite-habu-ss-50', 0.7, 0.775, 0.577, 50, 12],
  ['fms-futura-64', 0.9, 0.995, 1.15, 64, 11],
])('%s', (id, span, length, mass, diameter, blades) => {
  const entry = getAircraft(id);
  const { def } = entry;
  it('matches the model dimensions and fan', () => {
    const model = entry.createModel();
    model.root.traverse(node => { if (node.isMesh) expect(node.material.isMeshStandardMaterial).toBe(true); });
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
