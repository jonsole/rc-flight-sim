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

it('joins secondary boughs to parent rings and keeps the same forks at both distances', () => {
  // Without side twigs each main tube has a fixed stride. The detailed
  // mesh also has a short extension (five rings of six vertices).
  function parents(seed, close) {
    const mesh = crownWood(seed, { close, twigs: false });
    const pos = mesh.attributes.position;
    const stride = close ? 9 * 8 : 2 * 3 * 6;
    function centre(offset) {
      const sum = new Vector3();
      const n = close ? 7 : 3;
      for (let j = 0; j < n; j++) {
        sum.add(new Vector3().fromBufferAttribute(pos, offset + j * (close ? 1 : 6)));
      }
      return sum.divideScalar(n);
    }
    const forks = [];
    const joined = [];
    for (let i = stride; i < pos.count; i += stride + (close ? 30 : 0)) {
      const a = centre(i);
      const parent = forks.findIndex(p => p.distanceTo(a) < 1e-5);
      if (parent < 0) expect(Math.hypot(a.x, a.z)).toBeLessThan(1e-5);
      joined.push(parent);
      forks.push(centre(i + (close ? 4 * 8 : 3 * 6)));
    }
    return joined;
  }
  for (const seed of CROWN_SEEDS) {
    const coarse = parents(seed, false);
    expect(coarse.some(i => i >= 0)).toBe(true);
    expect(parents(seed, true)).toEqual(coarse);
  }
});
