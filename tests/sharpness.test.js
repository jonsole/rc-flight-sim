// Fewer pixels when the graphics card can't keep up (src/view/sharpness.js),
// and leaving out what can't be seen (src/world/blocks.js).
import { describe, expect, it } from 'vitest';
import { BufferGeometry, Float32BufferAttribute, Mesh, MeshBasicMaterial } from 'three';
import { Sharpness, STEPS } from '../src/view/sharpness.js';
import { inBlocks } from '../src/world/blocks.js';

/** Fly for `s` seconds on a card taking `fixed` + `pixels` ms at full sharpness; what it settles on. */
function fly(sh, s, { fixed = 2, pixels = 10, busy = 5, ratio = 2, screen = 1000 / 60, jumps = false } = {}) {
  let k = STEPS[sh.step];
  const seen = [];
  for (let t = 0; t < s * 1000;) {
    const work = Math.max(busy, fixed + pixels * k * k);
    // (`jumps`: only ever whole refreshes of the screen.)
    const ms = jumps ? Math.ceil(work / screen - 1e-6) * screen : Math.max(work, screen);
    t += ms;
    k = sh.frame(ms, ratio);
    seen.push(k);
  }
  return { k, seen, changes: seen.filter((v, i) => i && v !== seen[i - 1]).length };
}

describe('the picture\'s sharpness', () => {
  it('stays full on a card that keeps up', () => {
    expect(fly(new Sharpness(), 60).changes).toBe(0);
  });
  it('comes down as far as it takes to run well, within seconds', () => {
    const { k } = fly(new Sharpness(), 12, { pixels: 40 });
    expect(k).toBeLessThan(0.75);
    const work = 2 + 40 * k * k;
    expect(work).toBeLessThan(23);
  });
  it('comes down even where the frame rate only changes in jumps', () => {
    expect(fly(new Sharpness(), 14, { pixels: 28, jumps: true }).k).toBeCloseTo(0.72);
  });
  it('never goes below what still looks right', () => {
    const { seen } = fly(new Sharpness(), 40, { pixels: 400, ratio: 1 });
    expect(Math.min(...seen)).toBeGreaterThanOrEqual(0.75);
  });
  it('soon leaves it alone when the processor is what is slow', () => {
    const { k, seen } = fly(new Sharpness(), 600, { busy: 45 });
    expect(k).toBe(1);
    expect(seen.filter((v) => v === 1).length / seen.length).toBeGreaterThan(0.95);
  });
  it('goes back up when fewer pixels gain nothing', () => {
    expect(fly(new Sharpness(), 20, { fixed: 40, pixels: 0.1 }).k).toBe(1);
  });
  it('sharpens again once there is less to draw, and doesn\'t keep changing', () => {
    const sh = new Sharpness();
    expect(fly(sh, 15, { pixels: 40 }).k).toBeLessThan(1);
    expect(fly(sh, 120, { pixels: 6 }).k).toBe(1);
    const busy = new Sharpness();
    fly(busy, 15, { pixels: 40 });
    expect(fly(busy, 300, { pixels: 40 }).changes).toBeLessThan(12);
  });
  it('is content with the frame rate limit, and can be switched off', () => {
    const sh = new Sharpness();
    sh.limit = 30;
    expect(fly(sh, 30, { screen: 1000 / 30 }).changes).toBe(0);
    const off = new Sharpness();
    off.on = false;
    expect(fly(off, 30, { pixels: 60 }).k).toBe(1);
  });
});

it('cuts a mesh into blocks with every triangle in just one, and a box round each', () => {
  const pos = [];
  for (let i = 0; i < 400; i++) {
    const [x, z] = [(i * 37) % 900 - 450, (i * 91) % 700 - 350];
    pos.push(x, 0, z, x + 5, i % 9, z, x, 0, z + 5);
  }
  const g = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(pos, 3));
  const mesh = new Mesh(g, new MeshBasicMaterial());
  mesh.castShadow = true;
  mesh.userData.kind = 'building';
  const blocks = inBlocks(mesh, 200);
  expect(blocks.children.length).toBeGreaterThan(8);
  const all = blocks.children.flatMap((b) => [...b.geometry.index.array]).sort((a, b) => a - b);
  expect(all).toEqual([...Array(1200).keys()]);
  for (const b of blocks.children) {
    expect(b.castShadow && b.material === mesh.material && b.userData.kind === 'building').toBe(true);
    const { min, max } = b.geometry.boundingBox;
    for (const i of b.geometry.index.array) expect(pos[i * 3] >= min.x && pos[i * 3] <= max.x && pos[i * 3 + 2] >= min.z && pos[i * 3 + 2] <= max.z).toBe(true);
  }
});
