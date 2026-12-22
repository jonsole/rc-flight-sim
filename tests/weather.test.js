import { expect, it } from 'vitest';
import { LowCloud } from '../src/world/mist.js';

it('extends dense banks beyond the nominal cloud base and top', () => {
  const layer = new LowCloud();
  layer.set(1, 60, 100);
  layer.coverAt = () => 1;
  const at = y => layer.inside({ x: 0, y, z: 0 });
  expect(at(43)).toBe(0);
  expect(at(53)).toBeCloseTo(0.5);
  expect(at(80)).toBe(1);
  expect(at(104)).toBeCloseTo(0.5);
  expect(at(113)).toBe(0);
  layer.set(0, 60, 100);
  expect(at(80)).toBe(0);
});

it('keeps wispy edges thinner than the cloud core', () => {
  const layer = new LowCloud();
  layer.set(0.5, 60, 100);
  layer.coverAt = () => 0.25;
  expect(layer.inside({ x: 0, y: 53, z: 0 })).toBe(0);
  expect(layer.inside({ x: 0, y: 80, z: 0 })).toBeCloseTo(0.0625);
});
