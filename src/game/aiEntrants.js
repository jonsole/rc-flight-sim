// AI flyers having a go at the challenge (src/game/challenges.js): each gets
// its own copy of the course, not drawn, so it has its own next hoop, bar
// height or lap, and its own clock and score, while you see only yours. Its
// guide (src/ml/challengeGuides.js) tells its pilot where to fly. Each
// take-off is a fresh attempt; the best score of the session is kept (not
// with your best scores).
import { Vector3 } from 'three';
import { bodyShape } from './geom.js';
import { makeGuide } from '../ml/challengeGuides.js';

/** Per aircraft: how low under the limbo bar it will try (m). */
const LIMBO_FLOOR = {};

/** What an AI flyer is up to, in a few words, when it isn't flying the challenge. */
function activity(pilot) {
  if (pilot.ac.crashed) return 'crashed';
  const ph = pilot.phase;
  if (['parked', 'taxiOut', 'holding', 'lineUp', 'carry', 'carryHold'].includes(ph)) return 'getting ready';
  if (ph === 'takeoff' || ph === 'climbOut') return 'taking off';
  if (['final', 'landing', 'base', 'downwind', 'crosswind', 'lowPass', 'goAround'].includes(ph)) return 'coming in to land';
  if (['taxiIn', 'pickUp'].includes(ph)) return 'landed';
  return 'flying';
}

export class AiEntrants {
  constructor() {
    this.list = []; // { id, name, pilot, course, guide, ... }
    this.Course = null;
    this.mode = 'none';
    this.env = null;
  }

  /**
   * The challenge (`mode`, its Course class and the course env) and the AI
   * flyers to fly it: [{ id, name, aircraft, pilot }]. Everyone starts again.
   */
  set(mode, Course, env, flyers, shared = null) {
    this.clear();
    this.mode = mode;
    this.Course = Course;
    this.env = env;
    // Balloons and streamers: everyone after the same ones (yours), each
    // counting its own (Course.touch).
    this.shared = shared && typeof shared.touch === 'function' ? shared : null;
    for (const f of flyers) {
      const e = { id: f.id, name: f.name, aircraft: f.aircraft, pilot: f.pilot, course: null, best: null, last: null, tries: 0, count: 0 };
      e.guide = makeGuide(mode, () => e.course, { aircraft: f.aircraft, limboFloor: LIMBO_FLOOR[f.aircraft] });
      if (!e.guide) continue;
      this.#fresh(e);
      f.pilot.challenge = e.guide;
      this.list.push(e);
    }
  }

  /** Stop: the flyers go back to their day at the field. */
  clear() {
    for (const e of this.list) {
      if (e.pilot.challenge === e.guide) e.pilot.challenge = null;
      if (e.course !== this.shared) e.course?.dispose?.();
    }
    this.list = [];
  }

  /** A new attempt: a fresh course, the clock at zero. */
  #fresh(e) {
    if (this.shared) e.course = this.shared;
    else {
      e.course?.dispose?.();
      e.course = new this.Course({ ...this.env }); // (its own env: env.me is its aeroplane, not yours)
    }
    e.time = 0;
    e.hasPrev = false;
    e.prev = e.prev ?? new Vector3();
    e.scored = false;
    e.ac = e.pilot.ac;
    e.phase = e.pilot.phase;
  }

  /** Every frame (not while paused). */
  update(dt, wind, floor) {
    for (const e of this.list) {
      const pilot = e.pilot;
      const ac = pilot.ac;
      // A new flight: off the ground, or back after a crash.
      const takingOff = pilot.phase === 'takeoff' && e.phase !== 'takeoff';
      e.phase = pilot.phase;
      if (this.shared) {
        // Your course (it moves on with your update): just its pops or cuts.
        e.ac = ac;
        e.phase = pilot.phase;
      } else if (ac !== e.ac || takingOff) {
        if (e.course.state === 'running' && !e.scored) e.last = { text: 'not finished' };
        this.#fresh(e);
        if (takingOff || e.course.state === 'ready') e.tries++;
      }
      const p = ac.position;
      if (!e.hasPrev || p.distanceTo(e.prev) > 30) {
        e.prev.copy(p);
        e.hasPrev = true;
      }
      const span = pilot.def.wingSpan || 1;
      const ctx = {
        dt,
        time: (e.clock = (e.clock ?? 0) + dt),
        ac,
        pose: { p, q: ac.orientation },
        prev: e.prev,
        span,
        shape: (e.shape ??= bodyShape(span)),
        sweep: p.distanceTo(e.prev),
        wind,
        floor,
        say: () => {},
        sfx: () => {},
        sun: null,
        shade: 0,
      };
      // Checked against its course only while flying it (it isn't taught to
      // keep clear of the limbo poles taking off), unless the challenge is
      // the whole flight (spot landing).
      const flying = pilot.phase === 'challenge' || e.guide.always;
      if (this.shared) {
        if (flying && !ac.crashed) {
          const n = this.shared.touch(ctx);
          if (n) {
            e.count += n;
            e.best = { value: e.count, text: this.#counted(e.count) };
          }
        }
        e.prev.copy(p);
        continue;
      }
      if (flying) {
        e.course.env.me = ac;
        e.course.update(ctx);
        if (e.course.state === 'running' && !ac.crashed) e.time += dt;
      }
      if (!e.scored && (e.course.state === 'done' || e.guide.gaveUp)) this.#score(e);
      // Left it (battery low) with a count to show (limbo passes): that's its score.
      if (!e.scored && e.was === 'challenge' && pilot.phase !== 'challenge' && !ac.crashed && this.Course.higher && e.course.state === 'running') this.#score(e);
      e.was = pilot.phase;
      e.prev.copy(p);
    }
  }

  #score(e) {
    e.scored = true;
    const s = e.course.score(e.time);
    e.last = s;
    if (s.void || (this.Course.higher && !(s.value > 0))) return;
    const better = !e.best || (this.Course.higher ? s.value > e.best.value : s.value < e.best.value);
    if (better) e.best = s;
  }

  /** "3 balloons", "5 cuts". */
  #counted(n) {
    return this.mode === 'balloons' ? `${n} balloon${n === 1 ? '' : 's'}` : `${n} cut${n === 1 ? '' : 's'}`;
  }

  /** One line each for the HUD: what it's doing now, and its best. */
  lines() {
    return this.list.map((e) => {
      const c = e.course;
      const flying = e.pilot.phase === 'challenge';
      if (this.shared) return { id: e.id, name: e.name, now: flying ? this.#counted(e.count) : `${activity(e.pilot)} · ${this.#counted(e.count)}`, best: '' };
      let now;
      if (e.scored) now = e.last?.text ?? '';
      else if (flying) now = c.status().line;
      else now = activity(e.pilot);
      return { id: e.id, name: e.name, now, best: e.best?.text ?? '' };
    });
  }
}
