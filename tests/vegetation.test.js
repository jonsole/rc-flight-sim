import { expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { fluffyCrown, fluffyConifer, crownWood } from '../src/world/fluffy.js';
import { leafyBushShapes } from '../src/world/props.js';
import { trunk } from '../src/world/trees.js';
import { QUALITY } from '../src/world/quality.js';
import { CONIFER, SPECIES, WOOD } from '../src/world/species.js';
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

it('bends the outer branch tips while keeping the leader fixed at both distances', () => {
  for (const close of [false, true]) {
    const make = bend => crownWood(11, { close, bend, wood: WOOD.birch.crown }).attributes.position;
    const straight = make(0);
    const drooping = make(SPECIES.birch.bend);
    const rising = make(SPECIES.ash.bend);
    let lowest = 0, highest = 0;
    for (let i = 0; i < straight.count; i++) {
      const down = drooping.getY(i) - straight.getY(i);
      const up = rising.getY(i) - straight.getY(i);
      lowest = Math.min(lowest, down);
      highest = Math.max(highest, up);
      if (Math.hypot(straight.getX(i), straight.getZ(i)) < 0.02 && Math.abs(down) > 0.0001) {
        throw new Error('Leader moved with branch tips');
      }
    }
    expect(lowest).toBeLessThan(-0.1);
    expect(highest).toBeGreaterThan(0.05);
  }
});

it('reserves bark detail for close trunks and differentiates oak, beech and birch', () => {
  const relief = name => trunk(41, true, WOOD[name].trunk).attributes.aBark.getX(0);
  expect(relief('oak')).toBeGreaterThan(relief('beech'));
  expect(relief('birch')).toBeLessThan(0);
  expect(trunk(41, false, WOOD.oak.trunk).attributes.aBark).toBeUndefined();
});

it('keeps the trunk and root flare but drops duplicate limbs under leafy crowns', () => {
  for (const detailed of [false, true]) {
    const stem = trunk(41, detailed, WOOD.oak.trunk, { stemOnly: true });
    const full = trunk(41, detailed, WOOD.oak.trunk);
    const positions = stem.attributes.position.array;
    expect(positions.length).toBeLessThan(full.attributes.position.array.length);
    expect(positions).toEqual(full.attributes.position.array.slice(0, positions.length));
    stem.computeBoundingBox();
    expect(stem.boundingBox.min.y).toBeLessThan(0.01);
    expect(stem.boundingBox.max.y).toBeCloseTo(WOOD.oak.trunk.top, 2);
  }
});

it.each(['spruce', 'douglasFir', 'larch'])('hangs a full, tapering crown of whole boughs on a %s', (name) => {
  const c = CONIFER[name];
  const boughCards = (detail) => {
    const { position, aFlat } = fluffyConifer(c, 11, detail).attributes;
    const out = [];
    for (let i = 0; i < position.count; i += 4) {
      const way = new Vector3().fromBufferAttribute(aFlat, i);
      // A whole bough's direction is 3 + its roll long (the shader reads it back).
      expect(way.length()).toBeGreaterThan(1.5);
      expect(way.length()).toBeLessThan(4.6);
      out.push({ y: position.getY(i) + 0.5, r: Math.hypot(position.getX(i), position.getZ(i)) });
    }
    return out;
  };
  for (const detail of [2, 1, 0, 'blob']) {
    const cards = boughCards(detail);
    const mean = (lo, hi) => {
      const at = cards.filter((k) => k.y >= lo && k.y < hi);
      expect(at.length).toBeGreaterThan(4); // no bare stretch of trunk
      return at.reduce((a, k) => a + k.r, 0) / at.length;
    };
    const widths = [0.05, 0.25, 0.45, 0.65, 0.85].map((y) => mean(y, y + 0.1));
    for (let i = 1; i < widths.length; i++) expect(widths[i]).toBeLessThan(widths[i - 1]);
  }
  // Light enough for phones.
  expect(boughCards('blob').length).toBeLessThan(320);
});
