// Each field's own race (src/game/siteRun.js, siteRuns.js).
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { FIELDS } from '../server/src/scores.js';

describe.each(FIELDS)('the race at %s', (field) => {
  let SiteRun, ground, obstacles, blocked, Vector3, Quaternion, bodyShape, MODES, waterAt;
  beforeAll(async () => {
    vi.resetModules();
    const { setLocation } = await import('../src/sim/location.js');
    if (field !== 'home') setLocation(field, JSON.parse(readFileSync(`src/locations/${field}.json`)));
    ({ Vector3, Quaternion } = await import('three'));
    ({ physicsGround: ground } = await import('../src/sim/terrain.js'));
    const { Obstacles } = await import('../src/sim/obstacles.js');
    obstacles = new Obstacles();
    ({ blocked } = await import('../src/game/arena.js'));
    ({ bodyShape } = await import('../src/game/geom.js'));
    ({ SiteRun } = await import('../src/game/siteRun.js'));
    ({ MODES } = await import('../src/game/challenges.js'));
    ({ waterAt } = await import('../src/sim/water.js'));
  }, 60000);
  const make = (level) => new SiteRun({ ground, obstacles, level });

  /** Straight from point to point. */
  function fly(c, pts, said = []) {
    const ac = { crashed: false, velocity: new Vector3(15, 0, 0) };
    const pose = { p: pts[0].clone(), q: new Quaternion() };
    const prev = pts[0].clone();
    for (let i = 1; i < pts.length; i++) {
      const n = Math.ceil(pts[i].distanceTo(pts[i - 1]) / 0.5) || 1;
      pose.q.setFromUnitVectors(new Vector3(1, 0, 0), pts[i].clone().sub(pts[i - 1]).normalize());
      for (let k = 1; k <= n; k++) {
        prev.copy(pose.p);
        pose.p.lerpVectors(pts[i - 1], pts[i], k / n);
        c.update({ dt: 0.02, time: 0, ac, pose, prev, span: 1, shape: bodyShape(1), sweep: 0.5, say: (t) => said.push(t), sfx() {} });
      }
    }
    return said;
  }
  /** Through every gate squarely, in order. */
  const wayRound = (c) => c.order.flatMap(({ gate, way }) => [-6, 6].map((d) => gate.aim.clone().addScaledVector(gate.n, d * way)));

  it('comes first in the list, and is this field\'s own', () => {
    expect(Object.keys(MODES).slice(0, 2)).toEqual(['none', 'run']);
    expect(MODES.run.title).not.toBe('Field race');
    expect(MODES.run.hint).toMatch(/Easy.*Hard/);
  });

  it.each(['easy', 'normal', 'hard'])('is flown through in order on %s', (level) => {
    const c = make(level);
    expect(c.gates.length).toBeGreaterThan(3);
    const said = fly(c, wayRound(c));
    expect(c.state).toBe('done');
    expect(c.penalty).toBe(0);
    expect(said[0]).toBe('Go!');
    // It ends where it started.
    expect(c.order.at(-1).gate).toBe(c.order[0].gate);
    expect(c.score(61.24)).toEqual({ value: 61.24, text: '1:01.2' });
  });

  it('has clear gates, and a clear way between the rings', () => {
    for (const level of ['easy', 'normal', 'hard']) {
      const c = make(level);
      c.order.forEach(({ gate }, i) => {
        expect(blocked(obstacles, ground, gate.aim.x, gate.aim.y, gate.aim.z), `${level} gate ${i}`).toBe(false);
        for (const q of gate.poles ?? []) expect(blocked(obstacles, ground, q.foot.x, q.foot.y + 1.5, q.foot.z), `${level} pole ${i}`).toBe(false);
        if (gate.poles || !i) return; // (a ski run bends through the woods: follow it)
        const a = c.order[i - 1].gate.aim;
        const p = new Vector3();
        for (let k = 0; k <= 60; k++) {
          p.lerpVectors(a, gate.aim, k / 60);
          let up = 0;
          while (up < 20 && blocked(obstacles, ground, p.x, p.y + up, p.z)) up++;
          expect(up, `${level} on the way to gate ${i} at ${p.x.toFixed(0)}, ${p.z.toFixed(0)}`).toBeLessThanOrEqual(2);
        }
      });
    }
  });

  it('counts a gate only from the right side, and the missed one stays next', () => {
    const c = make('normal');
    const g = c.order[0].gate;
    const off = (d, up = 0) => g.aim.clone().addScaledVector(g.n, d).setY(g.aim.y + up);
    fly(c, [off(6), off(-6)]);
    expect(c.at).toBe(0);
    const said = fly(c, [off(-6, 14), off(6, 14)]);
    expect(c.at).toBe(0);
    if (g.kind === 'poles') expect(said).toContain('Too high: between the poles');
    fly(c, [off(-6), off(6)]);
    expect(c.at).toBe(1);
    expect(c.state).toBe('running');
  });

  if (field === 'reiteralm') {
    it('a pole flown into goes over, and costs 2 seconds once', () => {
      const c = make('normal');
      const w = wayRound(c);
      fly(c, w.slice(0, 2));
      const pole = c.gates[1].poles[0].foot;
      const at = (d) => pole.clone().addScaledVector(c.gates[1].n, d).setY(pole.y + 4);
      fly(c, [at(-6), at(6), at(-6)]);
      expect(c.penalty).toBe(2);
      expect(c.score(50).value).toBe(52);
    });
    it('goes down the run and back up', () => {
      const c = make('hard');
      expect(c.gates[0].c.y - c.gates.at(-1).c.y).toBeGreaterThan(250);
    });
  }
  if (field === 'bohinj') {
    it('goes under the bridge, by either arch, not over it', () => {
      const c = make('normal');
      const k = c.gates.findIndex((g) => g.kind === 'under');
      const to = wayRound(c).slice(0, 2 * k);
      fly(c, to);
      expect(c.at).toBe(k);
      const said = fly(c, [new Vector3(-6, 4, 0), new Vector3(6, 4, 0)]);
      expect(said).toContain('Under it, not over!');
      expect(c.at).toBe(k);
      fly(c, [new Vector3(-6, -3, 9), new Vector3(6, -3, 9)]);
      expect(c.at).toBe(k + 1);
      expect(waterAt(-45, -8, {})?.level).toBeCloseTo(-5, 0);
    });
  }
});
