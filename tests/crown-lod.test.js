import { expect, it } from 'vitest';
import { BoxGeometry, MeshBasicMaterial, PlaneGeometry } from 'three';
import { CrownLod } from '../src/world/lod.js';

function plants(items) {
  const material = new MeshBasicMaterial();
  return new CrownLod(items, {
    matrix: ([x, y, r], m) => m.makeScale(r, r, r).setPosition(x, y, 0),
    color: (_, out) => out,
    shape: () => 0,
    leafy: [new BoxGeometry()],
    solid: [new PlaneGeometry()],
    leafyMat: material, solidMat: material,
    radius: 140, onDraw() {},
  });
}

it('keeps small bushes detailed nearby and spends zoom detail within the quality range', () => {
  const lod = plants([[35, 1, 1], [100, 1, 2], [100, 1, 5], [160, 1, 5]]);
  lod.update(0, 0, true, 1, 1);
  expect(lod.isLeafy).toEqual([true, false, true, false]);
  expect(lod.update(0, 0, false, 1, 1.02)).toBe(false);
  lod.update(0, 0, false, 1, 2);
  expect(lod.isLeafy).toEqual([true, true, true, false]);
  // Retain the outgoing image for the crossfade.
  expect(lod.solid[0].count).toBe(2);
  expect(lod.leafy[0].count).toBe(3);
});

it('uses altitude relative to the crown and retains hysteresis at the threshold', () => {
  const lod = plants([[0, 500, 4]]);
  lod.update(0, 0, true, 500);
  expect(lod.isClose[0]).toBe(true);
  lod.update(0, 0, false, 640);
  expect(lod.isClose[0]).toBe(false);
  expect(lod.isLeafy[0]).toBe(true);
  lod.update(0, 0, false, 650);
  expect(lod.isLeafy[0]).toBe(false);
  lod.update(0, 0, false, 640);
  expect(lod.isLeafy[0]).toBe(false);
  lod.update(0, 0, false, 630);
  expect(lod.isLeafy[0]).toBe(true);
});
