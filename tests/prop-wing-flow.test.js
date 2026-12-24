import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import { getAircraft } from '../src/aircraft/index.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { coefficients } from '../src/sim/aero.js';
import { ground } from '../src/sim/terrain.js';
import { tunedDef } from '../src/sim/tuning.js';
import { buffet } from '../src/sim/wingFlow.js';

const rad = Math.PI / 180;
function sample(id, degrees, tuning = {}) {
  const ac = new Aircraft(tunedDef(getAircraft(id).def, tuning), { ground });
  ac.resetInAir(new Vector3(0, 150, 0), 0, 10);
  ac.assistMode = 'off';
  ac.controls.throttle = ac.throttleActual = 0;
  ac.orientation.setFromAxisAngle(new Vector3(0, 0, 1), degrees * rad);
  ac.step(1e-6);
  return ac;
}
const right = ac => ac.surfaces.filter(s => s.wing && s.pos.z > 0);

it('staggered S.E.5a wings interact with the matching strip on the next step', () => {
  const ac = sample('eflite-se5a-900', 12);
  const [upper,, tip, lower] = right(ac);
  expect(upper.stalled).toBeGreaterThan(lower.stalled + .1);
  expect(upper.propwash).toBeGreaterThan(0);
  expect(tip.propwash).toBe(0);
  const initial = upper.stalled;
  ac.step(.001);
  expect(lower.wakeLoss).toBeCloseTo(initial * lower.interference, 8);
  expect(lower.wakeLoss).toBeGreaterThan(upper.wakeLoss);
  ac.resetInAir(new Vector3(0, 150, 0), 0, 10);
  ac.step(.001);
  expect(lower.wakeLoss).toBe(0);
});

it.each([['multiplex-easystar', 10], ['hobbyzone-aeroscout', 11.5]])(
  '%s keeps the tips flying after the root starts to separate', (id, degrees) => {
    const ac = sample(id, degrees);
    for (const side of [-1, 1]) {
      const panels = ac.surfaces.filter(s => s.wing && side * s.pos.z > 0);
      expect(panels[0].stalled).toBeGreaterThan(panels.at(-1).stalled + .04);
    }
    ac.update(1);
    expect(ac.wingStall).toBeLessThan(.1);
  });

it('distinguishes the slat gaps and tips on all three bush planes', () => {
  const [agro, cub, high] = ['agro', 'shockcub', 'highlander'].map(id =>
    right(sample('buschtrottel-' + id, 18)));
  expect(agro[0].stalled).toBeLessThan(high[0].stalled);
  expect(cub[2].stalled).toBeLessThan(high[2].stalled);
  for (const wing of [agro, cub, high]) expect(wing[1].stalled).toBeLessThan(wing[2].stalled);
});

it('adds F-22 vortex lift and drag up to breakdown on either side of zero lift', () => {
  const p = right(sample('ft-mini-f22', 16))[0].foil;
  const plain = { ...p, vortexGain: 0 };
  for (const sign of [-1, 1]) {
    const a = sign * 18 * rad;
    const v = coefficients(a, p);
    const base = coefficients(a, plain);
    expect(sign * (v.cl - base.cl)).toBeGreaterThan(.04);
    expect(v.cd).toBeGreaterThan(base.cd);
    expect(coefficients(a, p, 1)).toEqual(coefficients(a, plain, 1));
  }
});

it('limits alternating Kestrel buffet to the harrier range and scales wash with disc size', () => {
  const id = 'kestrel-3d';
  const ac = sample(id, 36);
  const [root,, tip] = right(ac);
  const left = ac.surfaces.find(s => s.wing && s.pos.z === -tip.pos.z);
  const force = s => buffet(s, .08, ac.wingSpan);
  expect(force(tip)).toBeGreaterThan(.03);
  expect(force(left)).toBeCloseTo(-force(tip));
  expect(force(right(sample(id, 85))[2])).toBe(0);
  expect(tip.propwash).toBe(0);
  expect(root.propwash).toBeGreaterThan(0);
  expect(right(sample(id, 36, { propDiameter: 9 }))[0].propwash).toBeGreaterThan(root.propwash);
});
