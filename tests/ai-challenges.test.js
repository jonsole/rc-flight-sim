// AI flyers having a go at the challenges (src/game/aiEntrants.js,
// src/ml/challengeGuides.js, src/ml/autopilot.js), at the club field.
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { Vector3, Quaternion } from 'three';
import { physicsGround as ground, RUNWAY } from '../src/sim/terrain.js';
import { Obstacles } from '../src/sim/obstacles.js';
import { Wind } from '../src/sim/wind.js';
import { makeRng } from '../ml/env.js';
import { AiPilot } from '../src/ml/aiPilot.js';
import { skillsOf } from '../src/ml/aiFlyers.js';
import { chooseStrip } from '../src/ml/fieldStrip.js';
import { clubToWorld, pilotSpot } from '../src/sim/location.js';
import { findArena } from '../src/game/arena.js';
import { Hoops, Balloons } from '../src/game/courses.js';
import { SiteRun } from '../src/game/siteRun.js';
import { bodyShape } from '../src/game/geom.js';
import { AiEntrants } from '../src/game/aiEntrants.js';
import { aiCanFly } from '../src/ml/challengeGuides.js';
import { getAircraft } from '../src/aircraft/index.js';

const policyFile = (id) => JSON.parse(readFileSync(new URL(`../src/ml/policies/${id}.json`, import.meta.url), 'utf8'));
const skillFiles = (id) => Object.fromEntries([['fly', id], ...skillsOf(id).map((s) => [s, `${id}.${s}`])].map(([k, f]) => [k, policyFile(f)]));

const obstacles = new Obstacles();
const arena = findArena(obstacles, ground);

/** One flyer (`id`) at the challenge for `seconds`, with `shared` your course if it's shared. */
function fly(id, Course, seconds, shared = false) {
  const random = vi.spyOn(Math, 'random').mockImplementation(makeRng(5));
  try {
    const wind = new Wind();
    wind.setTrees(obstacles.trees);
    const [x, z] = clubToWorld(RUNWAY.x, RUNWAY.z);
    const [px, pz] = pilotSpot();
    const strip = chooseStrip({ windFromDeg: 270, windSpeed: 3, ground, obstacles, pilot: { x: px, z: pz } });
    const field = { x, z, radius: 150, strip, pilot: { x: px, z: pz }, runway: { owner: null }, windSpeed: 3 };
    const pilot = new AiPilot(getAircraft(id).def, skillFiles(id), { ground, wind, obstacles }, field, makeRng(3), { id: 'ai1', slot: 0 });
    const env = { arena, ground, obstacles, level: 'normal', minutes: 5, droneTypes: [], makeProxy: null };
    const course = shared ? new Course({ ...env }) : null;
    const entrants = new AiEntrants();
    entrants.set(Course.id, Course, env, [{ id: 'ai1', name: 'AI 1', aircraft: id, pilot }], course);
    const you = { position: new Vector3(0, -50, 0), orientation: new Quaternion(), velocity: new Vector3(), held: true, onGround: true, crashed: false };
    const windAt = (p, out) => wind.at(p, 0, out);
    const floor = (a, b) => ground.heightAt(a, b);
    const dt = 1 / 60;
    for (let t = 0; t < seconds; t += dt) {
      wind.update(dt);
      pilot.update(dt);
      course?.update({ dt, time: t, ac: you, pose: { p: you.position, q: you.orientation }, prev: you.position, span: 1, shape: bodyShape(1), sweep: 0, wind: windAt, floor, say() {}, sfx() {}, sun: null, shade: 0 });
      entrants.update(dt, windAt, floor);
    }
    return { e: entrants.list[0], pilot };
  } finally {
    random.mockRestore();
  }
}

describe('AI flyers at the challenges', () => {
  it('can fly every challenge but the insect net tow', () => {
    for (const m of ['hoops', 'balloons', 'limbo', 'pylons', 'streamers', 'spot']) expect(aiCanFly(m)).toBe(true);
    expect(aiCanFly('net')).toBe(false);
    expect(aiCanFly('none')).toBe(false);
  });

  it('flies through the hoops in order, without crashing', () => {
    const { e, pilot } = fly('buschtrottel-agro', Hoops, 150);
    expect(pilot.crashes).toBe(0);
    // All eight, in a time (it's up and at them about 45 s in).
    expect(e.best?.value).toBeGreaterThan(0);
    expect(e.best.value).toBeLessThan(100);
  }, 60000);

  it("flies the field's own race: round the lake at the club field", () => {
    const { e, pilot } = fly('eflite-se5a-900', SiteRun, 240);
    expect(pilot.ac.crashed).toBe(false);
    expect(e.best).not.toBeNull();
    expect(e.best.value).toBeLessThan(120);
  }, 60000);

  it('bursts balloons (yours: it counts its own, not yours)', () => {
    const { e, pilot } = fly('buschtrottel-agro', Balloons, 240, true);
    expect(pilot.crashes).toBe(0);
    expect(e.count).toBeGreaterThan(0);
    expect(e.course.burst).toBe(0);
  }, 60000);
});
