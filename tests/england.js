// Checks shared by the two English sites (tools/bake_england.py).
import { describe, it, expect, beforeAll } from 'vitest';
import { inField, inMown, inPolygon, setLocation } from '../src/sim/location.js';

export function checkEnglishSite(id, data, want) {
  let terrain;
  let ob;
  beforeAll(async () => {
    setLocation(id, data);
    terrain = await import('../src/sim/terrain.js');
    const { Obstacles } = await import('../src/sim/obstacles.js');
    ob = new Obstacles();
  });

  describe(id, () => {
    it('has its ponds and lakes in hollows, none on the flying field', () => {
      expect(data.lakes.length).toBeGreaterThanOrEqual(want.lakes);
      for (const { level, pts } of data.lakes) {
        let [deepest, x0, x1, z0, z1] = [Infinity, Infinity, -Infinity, Infinity, -Infinity];
        for (let i = 0; i < pts.length; i += 2) {
          expect(inField(pts[i], pts[i + 1])).toBe(false);
          x0 = Math.min(x0, pts[i]); x1 = Math.max(x1, pts[i]);
          z0 = Math.min(z0, pts[i + 1]); z1 = Math.max(z1, pts[i + 1]);
        }
        let [inside, under] = [0, 0];
        const ring = Array.from({ length: pts.length / 2 }, (_, i) => [pts[2 * i], pts[2 * i + 1]]);
        for (let k = 0; k < 400; k++) deepest = Math.min(deepest, terrain.heightAt(x0 + ((k % 20) / 19) * (x1 - x0), z0 + (Math.floor(k / 20) / 19) * (z1 - z0)));
        for (let k = 0; k < 1600; k++) {
          const [x, z] = [x0 + (((k % 40) + 0.5) / 40) * (x1 - x0), z0 + ((Math.floor(k / 40) + 0.5) / 40) * (z1 - z0)];
          if (!inPolygon(ring, x, z)) continue;
          inside++;
          if (terrain.heightAt(x, z) < level) under++;
        }
        // (The rest: islands, and shallows at the shore.)
        expect(under / inside).toBeGreaterThan(0.5);
        expect(level - deepest).toBeGreaterThan(0.2);
        expect(level - deepest).toBeLessThan(6);
      }
    });

    it('hangs its power lines clear of the ground, solid to fly into', () => {
      expect(ob.power.some((l) => l.kind === want.power)).toBe(true);
      for (const { wires } of ob.power) {
        for (const w of wires) for (const p of w) expect(p.y - terrain.heightAt(p.x, p.z)).toBeGreaterThan(3);
      }
      expect(ob.shapes.some((s) => s.name === 'a power line')).toBe(true);
    });

    it('has its landmark, solid and with no trees growing through it', () => {
      const m = ob.landmarks.find((l) => l.kind === want.landmark);
      expect(m).toBeTruthy();
      const name = want.landmark === 'windmill' ? 'the windmill' : 'the water tower';
      expect(ob.shapes.filter((s) => s.name === name).length).toBeGreaterThan(2);
      for (const t of ob.trees) expect(Math.hypot(t.x - m.x, t.z - m.z)).toBeGreaterThan(m.r);
    });

    it('goes on to the horizon: country, colours and trees beyond the laser scan', () => {
      expect(terrain.TERRAIN_SIZE).toBeGreaterThan(13000);
      expect(data.farGround.jpg.length).toBeGreaterThan(1e5);
      expect(ob.trees.filter((t) => Math.max(Math.abs(t.x), Math.abs(t.z)) > 1000).length).toBeGreaterThan(1000);
      // No step where the scan meets the country round about.
      for (let a = -900; a <= 900; a += 60) {
        for (const [x0, z0, x1, z1] of [[a, 985, a, 1040], [a, -985, a, -1040], [985, a, 1040, a], [-985, a, -1040, a]]) {
          expect(Math.abs(terrain.heightAt(x0, z0) - terrain.heightAt(x1, z1))).toBeLessThan(5);
        }
      }
    });

    it('has real roads to drive onto, and none across the mown grass', () => {
      expect(data.roads.length).toBeGreaterThan(300);
      const road = data.roads.find((r) => r.kind === 'asphalt');
      expect(terrain.surfaceAt(road.pts[4], road.pts[5]).name).toBe('road');
      for (const r of data.roads) {
        if (r.kind === 'line' || r.kind === 'drain') continue;
        for (let i = 0; i < r.pts.length; i += 2) expect(inMown(r.pts[i], r.pts[i + 1])).toBe(false);
      }
    });
  });
}
