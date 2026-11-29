// How an AI flyer (src/ml/aiPilot.js) flies a challenge (src/game/courses.js):
// each guide looks at the flyer's own copy of the course (its own next hoop,
// bar height, lap) and says where to fly, as a command for AiPilot's
// "challenge" phase: a point { x, z, y } to fly to, or a line { x, z, dx, dz }
// to fly along at height y (see AiPilot #steer).
//
//   const guide = makeGuide(() => entrant.course);
//   pilot.challenge = guide;   // guide.wants(), guide.steer(pilot)
//
// A guide with nothing more to do (course done, or given up: the limbo bar
// lower than the flyer will go) returns null, and the flyer goes in to land.

const SETUP = 45; // m out from a hoop (or the limbo bar) to line up from
const TRANSIT = 30; // m up outside the arena (clear of the trees round it)

/** Unit direction of { x, z }. */
function unit(x, z) {
  const n = Math.hypot(x, z) || 1;
  return { x: x / n, z: z / n };
}

/** Along and to the right of a line through `o` the way `d`, for position `p`. */
function frame(p, o, d) {
  const dx = p.x - o.x;
  const dz = p.z - o.z;
  return { along: dx * d.x + dz * d.z, lat: -dx * d.z + dz * d.x };
}

/**
 * How far back from `c` (the way -d) a line-up point can go and stay inside
 * the arena's clear circle (with a margin), up to `want` m, at least `least`.
 */
function room(arena, c, d, want, least = 20) {
  if (!arena) return want;
  const R = arena.r - 8;
  // |c - t d - centre| = R, the larger root t.
  const ox = c.x - arena.x;
  const oz = c.z - arena.z;
  const b = -(ox * d.x + oz * d.z);
  const disc = b * b - (ox * ox + oz * oz - R * R);
  if (disc < 0) return least;
  return Math.max(least, Math.min(want, b + Math.sqrt(disc)));
}

class Guide {
  constructor(getCourse) {
    this.getCourse = getCourse;
    this.course = null;
    this.gaveUp = false;
  }

  /** The course to fly, starting afresh on a new copy. */
  get c() {
    const c = this.getCourse();
    if (c !== this.course) {
      this.course = c;
      this.gaveUp = false;
      this.reset();
    }
    return c;
  }

  reset() {}

  /**
   * The command, kept up at TRANSIT over the ground while the flyer is
   * outside the arena's clear circle (src/game/arena.js: trees round it).
   */
  steer(pilot) {
    const cmd = this.fly(pilot);
    if (!cmd) return null;
    const a = this.course?.env?.arena;
    const p = pilot.ac.position;
    if (a && Math.hypot(p.x - a.x, p.z - a.z) > a.r - 5) {
      cmd.y = Math.max(cmd.y, pilot.groundY(p.x, p.z) + TRANSIT);
      cmd.minAgl = Math.max(cmd.minAgl ?? 3, 15);
    }
    return cmd;
  }

  /** Anything left to fly? */
  wants() {
    const c = this.c;
    return !!c && c.state !== 'done' && !this.gaveUp;
  }
}

// --- Hoops -------------------------------------------------------------------
// Each hoop along its axis, the way it's facing from where the flyer is when
// it comes up (it counts either way through): straight in along the line if
// it's well out and roughly in front, else first out to a point back along
// the axis (as far as the arena has room for, up to SETUP m). Missed (past it
// and not counted): back out and in again.
// (Tried: a curving approach round an arc ending on the line. Slower, and
// it missed more: the straight line-up stays.)

class HoopsGuide extends Guide {
  reset() {
    this.k = -1;
  }

  fly(pilot) {
    const c = this.c;
    if (!c || c.state === 'done') return null;
    const p = pilot.ac.position;
    const h = c.hoops[c.next];
    const speed = 1.2 * pilot.vCruise;
    if (c.next !== this.k) {
      this.k = c.next;
      // Through from the side it's on.
      const sgn = Math.sign((h.c.x - p.x) * h.n.x + (h.c.z - p.z) * h.n.z) || 1;
      this.dir = unit(h.n.x * sgn, h.n.z * sgn);
      const f = frame(p, h.c, this.dir);
      this.mode = f.along < -30 && Math.abs(f.lat) < -0.8 * f.along ? 'line' : 'setup';
    }
    const d = this.dir;
    const f = frame(p, h.c, d);
    if (this.mode === 'line' && f.along > 3) this.mode = 'setup'; // missed it
    if (this.mode === 'setup') {
      const back = room(c.env.arena, h.c, d, SETUP);
      const ex = h.c.x - d.x * back;
      const ez = h.c.z - d.z * back;
      if (Math.hypot(ex - p.x, ez - p.z) < 15 || (f.along < -back * 0.6 && Math.abs(f.lat) < 10)) this.mode = 'line';
      else return { x: ex, z: ez, y: Math.max(h.c.y, pilot.groundY(ex, ez) + 8), speed, id: `h${this.k}s` };
    }
    return { line: { x: h.c.x, z: h.c.z, dx: d.x, dz: d.z }, y: h.c.y, speed, id: `h${this.k}` };
  }
}

// --- Limbo -------------------------------------------------------------------
// As a pilot flies it: in along the course's axis (across between the
// poles), lined up well out and down to half the bar's height only once
// lined up; through, on out to LIMBO_OUT, then a teardrop turn (out to the
// side and back) to line up the other way, LIMBO_IN out. Not lined up close
// in: over the top instead (doesn't count, no harm done). It stops when the
// bar is lower than this flyer will go (`limboFloor`, m).

const LIMBO_OUT = 45; // m past the bar before turning round
const LIMBO_IN = 70; // m out where it lines up
const LIMBO_SIDE = 25; // m to the side for the teardrop
const LIMBO_HIGH = 8; // m up, away from the bar

class LimboGuide extends Guide {
  constructor(getCourse, o = {}) {
    super(getCourse);
    this.floor = o.limboFloor ?? 2;
  }

  reset() {
    this.dir = null;
  }

  fly(pilot) {
    const c = this.c;
    if (!c || c.state === 'done' || this.gaveUp) return null;
    if (c.barHeight < this.floor && !c.lower) {
      this.gaveUp = true;
      return null;
    }
    const p = pilot.ac.position;
    const o = c.centre;
    const g = o.y;
    if (!this.dir) {
      // The first way in: from the side it's on.
      const sgn = Math.sign((o.x - p.x) * c.normal.x + (o.z - p.z) * c.normal.z) || 1;
      this.dir = unit(c.normal.x * sgn, c.normal.z * sgn);
      this.mode = 'turn';
      this.n = 0;
      // Out and back within the arena's clear circle (trees round it).
      const span = Math.min(room(c.env.arena, o, this.dir, LIMBO_IN, 30), room(c.env.arena, o, { x: -this.dir.x, z: -this.dir.z }, LIMBO_IN, 30));
      this.inD = span;
      this.outD = Math.max(20, Math.min(LIMBO_OUT, span - 12));
    }
    const d = this.dir;
    const f = frame(p, o, d);
    if (this.mode === 'out' && f.along > this.outD) {
      // Far enough out: round for the next go, the other way.
      this.dir = { x: -d.x, z: -d.z };
      this.mode = 'turn';
      this.n++;
      return this.fly(pilot);
    }
    if (this.mode === 'turn') {
      // Out to the side, then in to the line well out.
      const side = 1;
      const tx = o.x - d.x * this.inD + d.z * side * LIMBO_SIDE;
      const tz = o.z - d.z * this.inD - d.x * side * LIMBO_SIDE;
      const v = pilot.ac.velocity;
      const along = (v.x * d.x + v.z * d.z) / (Math.hypot(v.x, v.z) || 1);
      if ((Math.hypot(tx - p.x, tz - p.z) < 20 || f.along < -this.inD + 10) && along > 0.3) this.mode = 'in';
      else return { x: tx, z: tz, y: g + Math.max(LIMBO_HIGH, c.barHeight + 3), id: `l${this.n}t` };
    }
    const line = { x: o.x, z: o.z, dx: d.x, dz: d.z };
    if (this.mode === 'in') {
      if (f.along > 0) this.mode = 'out';
      else {
        // Down to the bar only once lined up; close in and off the line:
        // over the top instead.
        const low = g + Math.max(0.5, 0.5 * c.barHeight);
        if (f.along > -15 && Math.abs(f.lat) > 0.25 * c.width) {
          // Not lined up close in: no go this time. Stays above the bar and
          // keeps clear of the poles: between them if nearer the middle,
          // else outside them.
          // (Between them it holds the line it's on: steering back to the
          // middle swung it through to the far pole.)
          const half = c.width / 2;
          const span = pilot.def.wingSpan || 1;
          const inner = half - span / 2 - 1;
          this.offset = Math.abs(f.lat) < half ? Math.max(-inner, Math.min(inner, f.lat)) : Math.sign(f.lat) * (half + span + 2);
          this.mode = 'over';
        }
        else {
          // (Lined up: on the line and along it, not swinging across it.)
          const v = pilot.ac.velocity;
          const along = (v.x * d.x + v.z * d.z) / (Math.hypot(v.x, v.z) || 1);
          const lined = (Math.abs(f.lat) < 2.5 && along > 0.94) || this.lowered === this.n;
          if (lined && f.along > -60) this.lowered = this.n;
          // (Waiting a little above the bar till then: from higher it didn't
          // get down in time, and touched the bar.)
          return { line, y: this.lowered === this.n ? low : g + c.barHeight + 1.5, minAgl: 0.4, id: `l${this.n}` };
        }
      }
    }
    if (this.mode === 'over') {
      if (f.along > 0) this.mode = 'out';
      else {
        const off = this.offset ?? 0;
        const side = { x: o.x - d.z * off, z: o.z + d.x * off, dx: d.x, dz: d.z };
        return { line: side, y: g + Math.max(LIMBO_HIGH, c.barHeight + 3), id: `l${this.n}o` };
      }
    }
    // Out: straight on, climbing away.
    return { line, y: g + LIMBO_HIGH, id: `l${this.n}x` };
  }
}

// --- Pylon race --------------------------------------------------------------
// Over the start line (left to right, or the way the race was started), then
// round the outside of the lit pylon: through a point 12 m out from it on the
// side away from the course's middle, 12 m up (clear of the pylons, 7 m
// tall), and so on round, and back over the line.

const PYLON_OUT = 12;
const RACE_H = 12;

class PylonsGuide extends Guide {
  reset() {
    this.way = 0;
    this.lineMode = null;
  }

  fly(pilot) {
    const c = this.c;
    if (!c || c.state === 'done') return null;
    const p = pilot.ac.position;
    const speed = 1.3 * pilot.vCruise;
    const g = (x, z) => pilot.groundY(x, z);
    const P = c.nextPylon;
    if (P) {
      this.lineMode = null;
      const wx = P.base.x + P.dir.x * PYLON_OUT;
      const wz = P.base.z + P.dir.z * PYLON_OUT;
      return { x: wx, z: wz, y: g(wx, wz) + RACE_H, speed, id: `p${c.next}` };
    }
    // The start (finish) line, from lineA (near the pilot) to lineB.
    const mx = (c.lineA.x + c.lineB.x) / 2;
    const mz = (c.lineA.z + c.lineB.z) / 2;
    const ld = unit(c.lineDir.x, c.lineDir.z);
    if (c.state === 'running') this.way = c.sign;
    else if (!this.way) this.way = Math.sign((mx - p.x) * ld.x + (mz - p.z) * ld.z) || 1;
    const d = { x: ld.x * this.way, z: ld.z * this.way };
    const f = frame(p, { x: mx, z: mz }, d);
    if (!this.lineMode) this.lineMode = f.along < -25 && Math.abs(f.lat) < -f.along ? 'line' : 'setup';
    if (this.lineMode === 'line' && f.along > 20) this.lineMode = 'setup'; // over it, outside the line's ends
    if (this.lineMode === 'setup') {
      const ex = mx - d.x * SETUP;
      const ez = mz - d.z * SETUP;
      if (Math.hypot(ex - p.x, ez - p.z) < 15) this.lineMode = 'line';
      else return { x: ex, z: ez, y: g(ex, ez) + RACE_H, speed, id: 'ls' };
    }
    return { line: { x: mx, z: mz, dx: d.x, dz: d.z }, y: g(mx, mz) + RACE_H, speed, id: 'line' };
  }
}

const GUIDES = { hoops: HoopsGuide, limbo: LimboGuide, pylons: PylonsGuide };

/** Can AI flyers fly this challenge? */
export function aiCanFly(mode) {
  return !!GUIDES[mode];
}

/** A guide for the course `getCourse()` returns (a challenge id from src/game/challenges.js MODES), or null. */
export function makeGuide(mode, getCourse, o = {}) {
  const G = GUIDES[mode];
  return G ? new G(getCourse, o) : null;
}
