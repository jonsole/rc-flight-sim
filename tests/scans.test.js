import { existsSync, readdirSync, statSync } from 'node:fs';
import { expect, it } from 'vitest';
import { SCAN, joinScan, scanUniform } from '../src/world/scans.js';

const folder = new URL('../src/world/scans/', import.meta.url);

it('has a small picture for every scan, and no others', () => {
  const files = readdirSync(folder).sort();
  expect(files).toEqual([...Object.keys(SCAN), 'rock'].map((n) => `${n}.webp`).sort()); // (rock: the riverside's own texture)
  // (Every field loads the rest; the rock, only those with a river or mountains.)
  const size = (f) => statSync(new URL(f, folder)).size;
  expect(size('rock.webp')).toBeLessThan(80 * 1024);
  const sizes = files.filter((f) => f !== 'rock.webp').map(size);
  expect(sizes.reduce((a, b) => a + b)).toBeLessThan(800 * 1024);
  expect(existsSync(new URL('../tools/bake_scans.py', import.meta.url))).toBe(true);
});

it('changes no colour and tilts nothing until the pictures have loaded', () => {
  const { image } = scanUniform().value;
  expect(image.depth).toBe(Object.keys(SCAN).length);
  expect(image.data.every((v) => v === 128)).toBe(true);
});

it('joins colours and heights, turned so that v runs up the wall', () => {
  // Two by two: colours on the left, heights on the right, top row first.
  const p = (r, g, b) => [r, g, b, 255];
  const baked = new Uint8ClampedArray([
    ...p(1, 2, 3), ...p(4, 5, 6), ...p(70, 70, 70), ...p(71, 71, 71),
    ...p(7, 8, 9), ...p(10, 11, 12), ...p(72, 72, 72), ...p(73, 73, 73),
  ]);
  expect([...joinScan(baked, 2)]).toEqual([7, 8, 9, 72, 10, 11, 12, 73, 1, 2, 3, 70, 4, 5, 6, 71]);
});
