import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { crownShape, CROWN_SEEDS } from '../src/sim/treeShapes.js';
import { crownWood, fluffyCrown } from '../src/world/fluffy.js';

describe('broadleaf branch forks', () => {
  it('keeps the existing card budget and includes the outer corners in culling bounds', () => {
    const p = new Vector3();
    for (const seed of CROWN_SEEDS) {
      const limbs = crownShape(seed).clumps.length - 1;
      for (const [detail, count] of [[2, 16], [1, 10], [0, 6], ['blob', 4]]) {
        const geo = fluffyCrown(seed, detail);
        const { position, aCard } = geo.attributes;
        expect(position.count / 4).toBe(limbs * count + Math.ceil(count * 0.35));
        let radius = 0;
        for (let i = 0; i < position.count; i += 4) {
          const reach = p.fromBufferAttribute(position, i).length() + Math.SQRT2 * aCard.getX(i);
          radius = Math.max(radius, reach);
        }
        expect(radius).toBeLessThanOrEqual(geo.boundingSphere.radius + 1e-6);
      }
    }
  });

  it.each(CROWN_SEEDS)('keeps sprays near both wood meshes for seed %i', (seed) => {
    const p = new Vector3(), v = new Vector3();
    const { position, aCard } = fluffyCrown(seed, 1).attributes;
    for (const close of [false, true]) {
      const branches = crownWood(seed, { close }).attributes.position;
      let gap = 0;
      for (let i = 0; i < position.count; i += 4) {
        p.fromBufferAttribute(position, i);
        let nearest = Infinity;
        for (let j = 0; j < branches.count; j++) {
          nearest = Math.min(nearest, p.distanceToSquared(v.fromBufferAttribute(branches, j)));
        }
        gap = Math.max(gap, Math.sqrt(nearest) - aCard.getX(i));
      }
      // Allow small outlying tips up to 6% of the crown radius.
      expect(gap).toBeLessThan(0.06);
    }
  });
});
