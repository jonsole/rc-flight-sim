// Bare trees' fine twigs: sprays on the limbs (src/world/twigs.js).
import { describe, it, expect } from 'vitest';
import { crownWood } from '../src/world/fluffy.js';
import { WOOD } from '../src/world/species.js';
import { CROWN_SEEDS } from '../src/sim/treeShapes.js';

/** The feet of the sprays (points on no picture belong to solid wood). */
function sprays(geo) {
  const { position: p, aTwig: t } = geo.attributes;
  const out = [];
  for (let i = 0; i < t.count; i++) if (t.getY(i) > 0.5) out.push([p.getX(i), p.getY(i), p.getZ(i)]);
  return out;
}

describe('fine twigs on bare trees', () => {
  const kinds = ['oak', 'birch', 'ash', 'beech', 'horseChestnut', 'sycamore'];
  it.each(kinds)('%s: every crown is full of them, the same close up and further off', (sp) => {
    for (const seed of CROWN_SEEDS) {
      const plain = sprays(crownWood(seed, { wood: WOOD[sp].crown }));
      const close = sprays(crownWood(seed, { wood: WOOD[sp].crown, close: true }));
      // (Two cards of two triangles a spray.)
      expect(plain.length / 12).toBeGreaterThan(60);
      expect(plain.length / 12).toBeLessThan(260);
      expect(close.length).toBe(plain.length);
      for (const p of plain) expect(p.every(Number.isFinite)).toBe(true);
    }
  });

  it('bushes have them, and wood without twigs has none', () => {
    expect(sprays(crownWood(11, { from: -0.9 })).length).toBeGreaterThan(0);
    expect(sprays(crownWood(11, { twigs: false })).length).toBe(0);
  });
});
