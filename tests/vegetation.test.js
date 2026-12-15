import { expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { fluffyCrown, fluffyConifer } from '../src/world/fluffy.js';
import { leafyBushShapes } from '../src/world/props.js';
import { QUALITY } from '../src/world/quality.js';
import { CONIFER } from '../src/world/species.js';
import { updateGrassWash, washUniforms } from '../src/world/grassWash.js';

it('uses repeatable leaf positions for live crowns and their distant pictures', () => {
  const { position, color } = fluffyCrown(11, 2).attributes;
  expect(position.array).toEqual(fluffyCrown(11, 2).attributes.position.array);
  const warmth = [];
  for (let i = 0; i < color.count; i += 4) warmth.push(color.getX(i) / color.getZ(i));
  expect(Math.min(...warmth)).toBeLessThan(0.85);
  expect(Math.max(...warmth)).toBeGreaterThan(1.15);
  expect(fluffyConifer(CONIFER.spruce, 11).attributes.color.array.every(Number.isFinite)).toBe(true);
});

it('keeps the base of both shrub shapes grounded at every detail level', () => {
  for (const quality of Object.values(QUALITY)) {
    for (const bush of leafyBushShapes(quality.bushNear)) {
      const { position, aCard } = bush.attributes;
      let base = Infinity;
      for (let i = 0; i < position.count; i += 4) base = Math.min(base, position.getY(i) - aCard.getX(i));
      expect(base).toBeLessThan(-0.9);
    }
  }
});

it('directs grass wash behind the prop and clears it on reset, breakage or loss of thrust', () => {
  const ac = {
    time: 1, thrust: 5, propWash: 9, propDynamics: { radius: 0.12 },
    position: new Vector3(1, 2, 3), motorPos: new Vector3(0.3, 0, 0),
    orientation: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2),
    def: { motor: {} },
  };
  updateGrassWash(ac);
  expect(washUniforms.washDisc.value.z).toBeCloseTo(2.7);
  expect(washUniforms.washFlow.value.z).toBeCloseTo(1);
  expect(washUniforms.washFlow.value.w).toBeCloseTo(0.5);
  for (const change of [{ time: 0 }, { thrust: 0 }, { propBroken: true }]) {
    updateGrassWash({ ...ac, ...change });
    expect(washUniforms.washFlow.value.w).toBe(0);
  }
});
