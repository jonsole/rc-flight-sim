import { expect, it } from 'vitest';
import { Vector3 } from 'three';
import { AIRCRAFT, getAircraft } from '../src/aircraft/index.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { tunedDef } from '../src/sim/tuning.js';

const ground = { heightAt: () => 0, normalAt: (x, z, out) => out.set(0, 1, 0) };
const start = new Vector3(0, 300, 0);

function fly(id, speed, { pitch = 1, roll = 0, damage = true, step = 1 / 600, duration = 1 } = {}) {
  const ac = new Aircraft(getAircraft(id).def, { ground });
  ac.resetInAir(start, 0, speed);
  ac.assistMode = 'off';
  ac.wingOverstress = damage;
  ac.controls = { pitch, roll, yaw: 0, throttle: 0.55 };
  ac.throttleActual = 0.55;
  ac.update(duration, step);
  return ac;
}

it('reads about +1 G parked, zero in free fall and excludes touchdown impulses from flight peak', () => {
  const ac = new Aircraft(getAircraft('hobbyzone-aeroscout').def, { ground });
  ac.resetOnGround(0, 0);
  ac.update(1);
  expect(ac.loads.g).toBeCloseTo(1, 1);
  expect(ac.loads.peakG).toBeCloseTo(0, 3);
  ac.resetInAir(start, 0, 0);
  ac.throttleActual = 0;
  ac.step(1 / 600);
  expect(ac.loads.g).toBeCloseTo(0, 5);
  ac.loads.update(0.1, 12, 99, 99, ac.def.wingStrength, false);
  ac.loads.update(0.01, 1, 0, 0, ac.def.wingStrength, true);
  expect(ac.loads.peakG).toBeLessThan(1);
  expect(ac.loads.left).toBe(0);
});

it('keeps every stock model intact during a moderate-speed pull and a roll', () => {
  for (const { id } of AIRCRAFT) {
    for (const controls of [{ pitch: 1 }, { pitch: 0, roll: 1 }]) {
      const ac = fly(id, 14, controls);
      expect(ac.crashed, id).toBe(false);
      expect(ac.damage, id).toEqual({});
      expect(Number.isFinite(ac.loads.left), id).toBe(true);
    }
  }
});

it('bends the EasyStar before the Kestrel and repairs the wing and peak on reset', () => {
  const glider = fly('multiplex-easystar', 20);
  const aerobat = fly('kestrel-3d', 20);
  expect(glider.crashed).toBe(false);
  expect(glider.damage.wingL).toBeGreaterThan(0);
  expect(aerobat.damage).toEqual({});
  expect(aerobat.loads.peakG).toBeGreaterThan(glider.loads.peakG);
  glider.resetHandLaunch(0, 0);
  expect(glider.damage).toEqual({});
  expect(glider.loads.peakG).toBe(0);
  expect(glider.loads.left).toBe(0);
});

it('breaks only the overloaded side and emits one debris event without breaking the prop', () => {
  const ac = fly('multiplex-easystar', 22, { roll: 0.5 });
  expect(ac.crashReason).toBe('Left wing overstress');
  expect([...ac.broken]).toEqual(['wingL']);
  expect(ac.breakEvents.map(e => e.part)).toEqual(['wingL']);
  expect(ac.propBroken).toBe(false);
  expect(ac.loads.left).toBeGreaterThanOrEqual(1.5);
  expect(ac.loads.right).toBeLessThan(1.5);
});

it('retains negative G and bends down on a high-speed push', () => {
  const ac = fly('kestrel-3d', 24, { pitch: -1 });
  expect(ac.loads.peakG).toBeLessThan(-9);
  expect(ac.damage.wingR).toBeLessThan(0);
  expect(ac.surfaces.find(s => s.part === 'wingR').damage).toBeGreaterThan(0);
});

it('keeps measuring with failures disabled and rejects isolated spikes', () => {
  const ac = fly('multiplex-easystar', 26, { damage: false });
  expect(ac.loads.peakG).toBeGreaterThan(8);
  expect(ac.crashed).toBe(false);
  expect(ac.damage).toEqual({});
  const spike = fly('multiplex-easystar', 32, { duration: 0 });
  spike.orientation.setFromAxisAngle(new Vector3(0, 0, 1), 0.2);
  spike.step(1 / 600);
  expect(spike.damage).toEqual({});
  expect(spike.crashed).toBe(false);
});

it('keeps stock spar strength under mass tuning and agrees at two step sizes', () => {
  const def = getAircraft('multiplex-easystar').def;
  expect(tunedDef(def, { mass: 900 }).wingStrength).toEqual(def.wingStrength);
  const slow = fly('multiplex-easystar', 18, { step: 1 / 300 });
  const fast = fly('multiplex-easystar', 18);
  expect(Math.abs(slow.damage.wingR - fast.damage.wingR)).toBeLessThan(0.05);
});
