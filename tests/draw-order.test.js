import { BoxGeometry, Group, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { hillDepth } from '../src/world/world.js';
import { groundTiles } from '../src/world/groundLevels.js';
import { fluffyCrown } from '../src/world/fluffy.js';
import { SOLID, byDistance } from '../src/world/layers.js';

/** Ground 3.2 km across, 32 squares a side in 6 x 6 tiles, rising to `top` in the east. */
function ground(top) {
  const geo = new PlaneGeometry(3200, 3200, 32, 32).rotateX(-Math.PI / 2);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, Math.max(0, p.getX(i) / 1600) * top);
  return groundTiles(geo, new MeshBasicMaterial(), Array.from({ length: 33 }, (_, i) => i * 100 - 1600));
}

describe('drawing nearest first', () => {
  it('trees, then the rest, then the ground, then the sky, each by distance', () => {
    expect(SOLID.hills).toBeLessThan(SOLID.trees);
    expect(SOLID.trees + byDistance(1e6)).toBeLessThan(0);
    expect(SOLID.ground).toBeGreaterThan(0);
    expect(SOLID.ground + byDistance(1e6)).toBeLessThan(SOLID.sky);
    expect(byDistance(10)).toBeLessThan(byDistance(20));
  });

  it('lays down the depth of hills first, with no colour, and set back behind the ground', () => {
    const tiles = ground(150);
    const hills = hillDepth(tiles);
    expect(hills.children.length).toBe(36);
    for (const [i, m] of hills.children.entries()) {
      expect(m.geometry).toBe(tiles.children[i].geometry);
      expect(m.material.colorWrite).toBe(false);
      expect(m.material.depthWrite).toBe(true);
      expect(m.material.polygonOffset && m.material.polygonOffsetFactor > 0 && m.material.polygonOffsetUnits > 0).toBe(true);
      expect(m.renderOrder).toBe(SOLID.hills);
      expect(m.castShadow).toBe(false);
    }
  });

  it('not on flat ground, nor over the holes for a lake or river', () => {
    expect(hillDepth(ground(10))).toBe(null);
    const bed = new Mesh(new BoxGeometry(20, 1, 20), new MeshBasicMaterial());
    bed.position.set(-300, 0, -300); // (well inside one tile)
    new Group().add(bed);
    const hills = hillDepth(ground(150), [bed]);
    expect(hills.children.length).toBe(35);
    const at = new Vector3(-300, 0, -300);
    expect(hills.children.some((m) => m.geometry.boundingBox.distanceToPoint(at) < 40)).toBe(false);
  });

  it('a crown\'s outer leaves come before its inner ones, with none lost', () => {
    const geo = fluffyCrown(1, 2);
    const { array } = geo.index;
    const p = geo.attributes.position;
    const off = [];
    for (let i = 0; i < array.length; i += 6) off.push(new Vector3().fromBufferAttribute(p, array[i]).length());
    expect(off.length * 4).toBe(p.count);
    expect(new Set(array).size).toBe(p.count);
    for (let i = 1; i < off.length; i++) expect(off[i]).toBeLessThanOrEqual(off[i - 1] + 1e-6);
  });
});
