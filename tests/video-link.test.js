import { describe, expect, it } from 'vitest';
import { VideoLink, VIDEO_SYSTEMS, edgeLoss, obstruction, antennaGain } from '../src/sim/videoLink.js';
import { EFFECTS } from '../src/view/fpvVideo.js';
import { Obstacles, setLeafiness } from '../src/sim/obstacles.js';
import { prepareBuilding } from '../src/sim/buildings.js';
import { heightAt } from '../src/sim/terrain.js';

// (Repeatable "random" numbers.)
const seeded = () => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; };
const at = (x, y, z) => ({ x, y: heightAt(x, z) + y, z });
const eye = at(0, 1.7, 12);
const fly = (system, from, o = {}) => {
  const link = new VideoLink(seeded());
  const seen = { q: 0, frozen: 0, none: 0, n: 0, link };
  for (let i = 0; i < 600; i++) {
    link.update(1 / 60, { system, power: 25, from, up: { x: 0, y: 1, z: 0 }, speed: 12, to: eye, obstacles: null, ...o });
    seen.q += link.quality / 600;
    seen.frozen += link.frozen / 600;
    seen.none += link.noPicture / 600;
  }
  return seen;
};

describe('the FPV video link', () => {
  it('is clean near you, and gets worse with range, for every system', () => {
    for (const system of ['analog', 'dji', 'walksnail', 'hdzero']) {
      const [near, mid, far] = [60, 1500, 6000].map((d) => fly(system, at(d, Math.min(60, d / 4), 0)));
      expect(near.q, system).toBeGreaterThan(0.95);
      expect(near.frozen, system).toBe(0);
      expect(mid.q, system).toBeLessThan(near.q);
      expect(far.q, system).toBeLessThan(0.1);
    }
  });

  it('reaches furthest with DJI, and further with more power', () => {
    const p = at(1000, 80, 0);
    expect(fly('dji', p).q).toBeGreaterThan(fly('hdzero', p).q);
    expect(fly('analog', p, { power: 600 }).q).toBeGreaterThan(fly('analog', p).q + 0.2);
  });

  it('never freezes on analog; DJI freezes, then says there is no signal', () => {
    const p = at(6000, 60, 0);
    expect(fly('analog', p).frozen).toBe(0);
    const dji = fly('dji', p);
    expect(dji.frozen).toBeGreaterThan(0.8);
    expect(dji.none).toBeGreaterThan(0.5);
    expect(dji.none).toBeLessThan(dji.frozen);
    // ... and it comes back when the signal does.
    const { link } = dji;
    for (let i = 0; i < 60; i++) link.update(1 / 60, { system: 'dji', power: 25, from: at(60, 40, 0), up: { x: 0, y: 1, z: 0 }, speed: 12, to: eye, obstacles: null });
    expect(link.frozen).toBe(false);
  });

  it('Walksnail sits between DJI and HDZero, shows trouble first, then freezes', () => {
    const p = at(1000, 80, 0);
    expect(fly('walksnail', p).q).toBeLessThan(fly('dji', p).q);
    expect(fly('walksnail', p).q).toBeGreaterThan(fly('hdzero', p).q);
    const gone = fly('walksnail', at(6000, 60, 0));
    expect(gone.frozen).toBeGreaterThan(0.8);
    expect(gone.none).toBeLessThan(gone.frozen);
    // Its picture is already sticking while DJI's is only soft.
    expect(EFFECTS.walksnail(8).sparkle).toBeGreaterThan(0.1);
    expect(EFFECTS.dji(8).sparkle).toBe(0);
    expect(EFFECTS.walksnail(45).fade).toBeGreaterThan(0.1);
    expect(EFFECTS.walksnail(45).fade).toBeLessThan(0.25);
    expect(EFFECTS.walksnail(45).sparkle).toBe(0);
  });

  it('is weak along the antenna: a steep bank with the wingtips upright', () => {
    expect(antennaGain(0, -14)).toBeCloseTo(2);
    expect(antennaGain(1, -14)).toBe(-14);
    const p = at(400, 60, 12);
    expect(fly('analog', p, { up: { x: 1, y: 0, z: 0 } }).q).toBeLessThan(fly('analog', p).q - 0.2);
  });

  it('loses more behind an edge the deeper you are behind it', () => {
    expect(edgeLoss(-10, 100, 100)).toBe(0);
    expect(edgeLoss(0, 100, 100)).toBeCloseTo(6, 0);
    expect(edgeLoss(10, 100, 100)).toBeGreaterThan(edgeLoss(3, 100, 100));
  });

  it('is blocked by buildings and trees, less by bare ones', () => {
    const obstacles = new Obstacles();
    const y = heightAt(0, 0);
    const b = prepareBuilding({ pts: [[-10, -5], [10, -5], [10, 5], [-10, 5]], h: 8, eave: 5, kind: 'house' });
    const house = { along: () => [{ type: 'building', b }] };
    const through = (h) => obstruction({ x: 0, y: y + h, z: -60 }, { x: 0, y: y + h, z: 60 }, house).walls;
    expect(through(2)).toBeGreaterThan(10);
    expect(through(7.5)).toBeLessThan(through(2)); // (just under the ridge)
    expect(through(20)).toBe(0);

    const t = obstacles.shapes.find((s) => s.type === 'crown');
    const a = { x: t.cx - t.sx - 3, y: t.cy, z: t.cz }, c = { x: t.cx + t.sx + 3, y: t.cy, z: t.cz };
    setLeafiness(1);
    const leafy = obstruction(a, c, obstacles).trees;
    setLeafiness(0);
    const bare = obstruction(a, c, obstacles).trees;
    setLeafiness(1);
    expect(leafy).toBeGreaterThan(2);
    expect(bare).toBeGreaterThan(0);
    expect(bare).toBeLessThan(leafy);
  });

  it('has nothing to do for a perfect picture', () => {
    const { link, q } = fly('clear', at(6000, 5, 0));
    expect(q).toBeCloseTo(1);
    expect(link.noPicture).toBe(false);
    expect(Object.keys(VIDEO_SYSTEMS)).toEqual(['clear', 'analog', 'dji', 'walksnail', 'hdzero']);
  });
});

describe('the goggles\' picture close by', () => {
  it('HDZero and analog are never quite clean; DJI is', () => {
    const best = Object.fromEntries(Object.entries(EFFECTS).map(([k, f]) => [k, f(45)]));
    expect(best.analog.grain).toBeGreaterThan(0.1);
    expect(best.hdzero.grain).toBeGreaterThan(0.2);
    expect(best.hdzero.sparkle).toBeGreaterThan(0);
    expect(best.hdzero.sparkle).toBeLessThan(0.05);
    expect(best.dji.grain + best.dji.sparkle + best.dji.fade).toBe(0);
    for (const k of ['analog', 'hdzero']) {
      expect(EFFECTS[k](8).grain).toBeGreaterThan(best[k].grain);
      expect(EFFECTS[k](4).sparkle).toBeGreaterThan(best[k].sparkle + 0.2);
    }
  });
});
