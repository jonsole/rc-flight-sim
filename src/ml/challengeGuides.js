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

import { blocked } from '../game/arena.js';

const SETUP = 45; // m out from a hoop (or the limbo bar) to line up from
const TRANSIT = 30; // m up well outside the arena (clear of the trees round it)
const LOOK = [8, 16, 25, 35, 45, 60]; // m ahead checked for trees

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

const G = 9.81;

/**
 * The circle (radius `r`) that ends on the line through `e` the way `d`, at
 * e, on whichever side is the shorter way round from `p` (or, given the
 * `arena`, nearer its middle): { x, z, r, turn } (src/ml/autopilot.js flies
 * round it).
 */
function arcOnto(p, e, d, r, arena = null) {
  let best = null;
  for (const s of [1, -1]) {
    const cx = e.x - d.z * s * r;
    const cz = e.z + d.x * s * r;
    const dist = Math.hypot(p.x - cx, p.z - cz);
    const a0 = Math.atan2(p.z - cz, p.x - cx);
    const a1 = Math.atan2(e.z - cz, e.x - cx);
    let arc = s * (a1 - a0);
    while (arc < 0) arc += 2 * Math.PI;
    // (In an arena, the side nearer its middle: the other may be in the trees.)
    const cost = arena ? Math.hypot(cx - arena.x, cz - arena.z) : Math.abs(dist - r) + r * arc;
    if (!best || cost < best.cost) best = { x: cx, z: cz, r, turn: s, cost };
  }
  return best;
}

class Guide {
  constructor(getCourse, o = {}) {
    this.getCourse = getCourse;
    this.aircraft = o.aircraft ?? ''; // (its id)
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
    const env = this.course?.env;
    const a = this.free ? null : env?.arena;
    const p = pilot.ac.position;
    // Well outside the arena (on the way from the runway), or for a race
    // (height doesn't matter) outside it at all: up at TRANSIT.
    if (a && Math.hypot(p.x - a.x, p.z - a.z) > a.r + (this.highOutside ? -5 : 15)) {
      cmd.y = Math.max(cmd.y, pilot.groundY(p.x, p.z) + TRANSIT);
      cmd.minAgl = Math.max(cmd.minAgl ?? 3, 15);
    }
    // Trees (or anything) on the way ahead at that height: over them.
    if (env?.obstacles) cmd.y = Math.max(cmd.y, this.#clearAhead(pilot, cmd.y, env, cmd.circle));
    return cmd;
  }

  /** The height to fly at to clear what's ahead (up to 60 m, round the circle if it's flying one), from `y`. */
  #clearAhead(pilot, y, env, circle = null) {
    const ac = pilot.ac;
    const p = ac.position;
    const v = ac.velocity;
    const h = Math.hypot(v.x, v.z) || 1;
    const span = (pilot.def.wingSpan || 1) / 2 + 1.5;
    // The way ahead: straight on, or round the circle.
    const ahead = (d) => {
      if (!circle) return [p.x + (v.x / h) * d, p.z + (v.z / h) * d, v.x / h, v.z / h];
      const a = Math.atan2(p.z - circle.z, p.x - circle.x) + (circle.turn * d) / circle.r;
      const r = Math.max(circle.r, Math.hypot(p.x - circle.x, p.z - circle.z));
      return [circle.x + Math.cos(a) * r, circle.z + Math.sin(a) * r, -Math.sin(a) * circle.turn, Math.cos(a) * circle.turn];
    };
    let need = y;
    for (const d of LOOK) {
      const [ax, az, dx, dz] = ahead(d);
      for (const side of [-span, 0, span]) {
        const x = ax - dz * side;
        const z = az + dx * side;
        let k = 0;
        while (k < 15 && (blocked(env.obstacles, env.ground, x, need - 1.5, z) || blocked(env.obstacles, env.ground, x, need, z))) {
          need += 2.5;
          k++;
        }
      }
    }
    return need > y ? need + 2 : y;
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
  far = SETUP; // m, after a miss

  reset() {
    this.k = -1;
  }

  fly(pilot) {
    const c = this.c;
    if (!c || c.state === 'done') return null;
    const p = pilot.ac.position;
    const k = c.at ?? c.next;
    const h = c.hoops[k];
    const arena = this.free ? null : c.env.arena;
    // (Slower in a small arena: tighter turns.)
    const speed = (arena?.r ?? 75) < 65 ? pilot.vCruise : 1.2 * pilot.vCruise;
    if (k !== this.k) {
      this.k = k;
      // Through from the side it's on (or the only way that counts).
      const sgn = h.oneWay ? 1 : Math.sign((h.c.x - p.x) * h.n.x + (h.c.z - p.z) * h.n.z) || 1;
      this.dir = unit(h.n.x * sgn, h.n.z * sgn);
      const f = frame(p, h.c, this.dir);
      // Straight in if it's ahead and roughly that way already (the next
      // hoop round the loop is only 20-30 m on in a small arena).
      const v = pilot.ac.velocity;
      const toward = (v.x * this.dir.x + v.z * this.dir.z) / (Math.hypot(v.x, v.z) || 1);
      this.missed = false;
      this.mode = f.along < -12 && Math.abs(f.lat) < -0.7 * f.along && toward > 0.65 ? 'line' : 'setup';
    }
    const d = this.dir;
    const f = frame(p, h.c, d);
    if (this.mode === 'line' && f.along > 3) {
      this.mode = 'setup'; // missed it
      this.missed = true;
    }
    if (this.mode === 'setup') {
      const back = room(arena, h.c, d, this.missed ? this.far : SETUP);
      const ex = h.c.x - d.x * back;
      const ez = h.c.z - d.z * back;
      if (Math.hypot(ex - p.x, ez - p.z) < 15 || (f.along < -back * (this.missed && this.far > SETUP ? 0.95 : 0.6) && Math.abs(f.lat) < 10)) this.mode = 'line';
      else return { x: ex, z: ez, y: Math.max(h.c.y, pilot.groundY(ex, ez) + 8), speed, id: `h${this.k}s` };
    }
    return { line: { x: h.c.x, z: h.c.z, dx: d.x, dz: d.z }, y: h.c.y, speed, id: `h${this.k}` };
  }
}

// --- A field's own race -------------------------------------------------------
// Ring to ring like the hoops, but one way through each and out over the
// country (its rings are set clear of everything: src/game/siteRuns.js).

class RunGuide extends HoopsGuide {
  far = 100;
  free = true;
}

// --- Limbo -------------------------------------------------------------------
// As a pilot flies it: in along the course's axis (across between the
// poles), lined up well out and down to half the bar's height only once
// lined up; through, on out to LIMBO_OUT, then round an arc that ends on the
// line the other way, LIMBO_IN out (both less in a small arena). Not lined up close
// in: over the top instead (doesn't count, no harm done). It stops when the
// bar is lower than this flyer will go (`limboFloor`, m).

const LIMBO_OUT = 45; // m past the bar before turning round
const LIMBO_IN = 70; // m out where it lines up
const LIMBO_HIGH = 8; // m up, away from the bar

class LimboGuide extends Guide {
  constructor(getCourse, o = {}) {
    super(getCourse, o);
    this.floor = o.limboFloor ?? 2;
  }

  reset() {
    this.dir = null;
    this.arc = null;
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
      this.arc = null;
      this.n++;
      return this.fly(pilot);
    }
    if (this.mode === 'turn') {
      // Round an arc that ends on the line, inD out, lined up (from a
      // point there it was still swinging onto the line at the bar).
      const v = pilot.ac.velocity;
      const vh = Math.hypot(v.x, v.z) || 1;
      if (!this.arc) {
        const V = Math.max(pilot.vCruise, vh);
        const r = Math.max(10, (V * V) / (G * Math.tan(35 * (Math.PI / 180))));
        // (The arc reaches r further out than where it ends: all of it in the clear.)
        this.inE = Math.max(15, Math.min(this.inD, room(c.env.arena, o, d, LIMBO_IN, 15) - r));
        this.arc = arcOnto(p, { x: o.x - d.x * this.inE, z: o.z - d.z * this.inE }, d, r, c.env.arena);
      }
      const along = (v.x * d.x + v.z * d.z) / vh;
      if (f.along < -8 && f.along > -this.inE - 25 && Math.abs(f.lat) < 3 && along > 0.9) {
        this.mode = 'in';
        this.arc = null;
      } else return { circle: this.arc, y: g + Math.max(LIMBO_HIGH, c.barHeight + 3), id: `l${this.n}t` };
    }
    const line = { x: o.x, z: o.z, dx: d.x, dz: d.z };
    if (this.mode === 'in') {
      if (f.along > 0) this.mode = 'out';
      else {
        // Down to the bar only once lined up; close in and off the line:
        // over the top instead.
        const low = g + Math.max(0.5, 0.5 * c.barHeight);
        // Where it will cross the bar's line, at the rate it's drifting across.
        const v0 = pilot.ac.velocity;
        const closing = Math.max(3, v0.x * d.x + v0.z * d.z);
        const drift = -v0.x * d.z + v0.z * d.x;
        // (No more than 1.5 s ahead: it's correcting the drift as it goes.)
        const cross = f.lat + drift * Math.min(1.5, -f.along / closing);
        if (f.along > -30 && (Math.abs(f.lat) > 0.3 * c.width || Math.abs(cross) > 0.35 * c.width)) {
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
        // (Over the pole tops too: near them, it's no place to be at their height.)
        return { line: side, y: g + c.poleH + 3, id: `l${this.n}o` };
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
  highOutside = true;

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

// --- Spot landing -----------------------------------------------------------
// Off the ground and up (the take-off and climb-out as on any flight), then
// a wide 360° turn round a circle over the arena, above the climb height
// (the course counts it); then in to land the usual way (circuit, final,
// the landing network), aiming to touch down on the spot if its strip runs
// over it, and the throttle cut right back on the last stretch of final,
// under CUT_BELOW (where the landing network has the motor nearly at idle
// anyway), and kept off till it's stopped. Checked the whole flight.

const CUT_BELOW = 4; // m up on final (less float than cutting at touchdown)
const CUT_AT = { 'hobbyzone-aeroscout': 1 }; // (cut at 4 m, the AeroScout dropped a wing in the flare)
// How far past where they aim each model's landing network usually puts it
// down (median, m, with smoothed sticks: ml/eval.js touchFromAim): they aim
// that much short of the spot, where the strip has room before it.
const FLOATS = { 'hobbyzone-aeroscout': -5, 'buschtrottel-agro': 12, 'buschtrottel-highlander': 31, 'buschtrottel-shockcub': 28, 'multiplex-easystar': 5 };

class SpotGuide extends Guide {
  always = true;

  reset() {
    this.circle = null;
  }

  wants() {
    const c = this.c;
    return !!c && c.state !== 'done' && (c.stage === 'climb' || c.stage === 'circuit');
  }

  fly(pilot) {
    const c = this.c;
    if (!c || c.state === 'done' || (c.stage !== 'climb' && c.stage !== 'circuit')) return null;
    const a = c.env.arena;
    const g = pilot.groundY(a.x, a.z);
    if (!this.circle) {
      const V = pilot.vCruise;
      const r = Math.max(c.minR + 8, (V * V) / (G * Math.tan(25 * (Math.PI / 180))), 0);
      this.circle = { x: a.x, z: a.z, r: Math.min(r, Math.max(c.minR + 3, a.r - 15)), turn: 1 };
    }
    return { circle: this.circle, y: g + c.climb + 10, minAgl: c.climb + 3, id: 'spot360' };
  }

  /**
   * Where to aim to touch down ({ x, z }): the spot, less how far this model
   * floats (as far as the strip has room before it), if the spot's on or
   * beside this strip (within 10 m), well along it.
   */
  aimFor(strip) {
    const c = this.c;
    if (!c || c.state === 'done' || (c.stage !== 'cut' && c.stage !== 'glide')) return null;
    const along = strip.along(c.spot);
    if (Math.abs(strip.lateral(c.spot)) > 10 || along < -strip.length / 2 + 8 || along > strip.length / 2 - 15) return null;
    const float = FLOATS[this.aircraft] ?? 0;
    const aim = Math.max(-strip.length / 2 + 10, Math.min(along, along - float));
    const back = along - aim;
    if (!this.aimPt || this.aimPt.back !== back) this.aimPt = { x: c.spot.x - strip.dir.x * back, z: c.spot.z - strip.dir.z * back, back };
    return this.aimPt;
  }

  /** The throttle cut (and kept off). */
  motorOff(pilot) {
    const c = this.c;
    if (!c || c.state === 'done') return false;
    if (c.stage === 'glide' || c.stage === 'rolling') return true;
    if (c.stage !== 'cut' || pilot.phase !== 'landing') return false;
    const p = pilot.ac.position;
    return p.y - pilot.groundY(p.x, p.z) < (CUT_AT[this.aircraft] ?? CUT_BELOW);
  }
}

// --- Balloon burst and streamer cutting ------------------------------------------
// Your course, shared (src/game/aiEntrants.js): the same balloons and
// streamers. A target picked (a balloon getting away first, else the nearest
// at least CHASE_MIN off; a streamer's tail end, behind its plane), then
// along a line through it, the way it was from the flyer when picked (moved
// with the target as it drifts), at its height. Popped, cut, gone or missed
// (well past it): the next.

const CHASE_MIN = 30; // m: no closer than this when picking (room to line up)

class ChaseGuide extends Guide {
  reset() {
    this.t = null;
  }

  wants() {
    const c = this.c;
    return !!c && c.state !== 'done' && this.targets(c).length > 0;
  }

  fly(pilot) {
    const c = this.c;
    if (!c || c.state === 'done') return null;
    const p = pilot.ac.position;
    let t = this.t;
    const at = t && this.where(t);
    const f = at && frame(p, at, t.dir);
    if (!at || f.along > 8 || (this.since += 1 / 50) > 25) t = this.t = this.#pick(c, p);
    if (!t) return null;
    const q = this.where(t);
    return { line: { x: q.x, z: q.z, dx: t.dir.x, dz: t.dir.z }, y: q.y, minAgl: 2, speed: 1.1 * pilot.vCruise, id: `c${t.n}` };
  }

  #pick(c, p) {
    let best = null;
    let bd = Infinity;
    for (const t of this.targets(c)) {
      const q = this.where(t);
      if (!q) continue;
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      const score = (d < CHASE_MIN ? 1000 : 0) + d - (t.urgent ? 500 : 0);
      if (score < bd) {
        bd = score;
        best = { ...t, dir: unit(q.x - p.x, q.z - p.z) };
      }
    }
    this.n = (this.n ?? 0) + 1;
    this.since = 0;
    if (best) best.n = this.n;
    return best;
  }
}

class BalloonsGuide extends ChaseGuide {
  /** Live balloons: { b, urgent (getting away) }. */
  targets(c) {
    return c.balloons.filter((b) => !b.popped && !b.gone).map((b) => ({ b, urgent: b.free }));
  }

  where(t) {
    return t.b.popped || t.b.gone ? null : t.b.pos;
  }
}

class StreamersGuide extends ChaseGuide {
  /** Streamers with some left: { r (the ribbon), d (its plane) }. */
  targets(c) {
    const out = [];
    for (const d of c.drones) if (!d.out && !d.down) for (const r of d.ribbons) if (r.count >= 3) out.push({ r, d });
    return out;
  }

  where(t) {
    // Its tail end (furthest from the plane towing it).
    if (t.d.out || t.d.down || t.r.count < 3) return null;
    return t.r.points[Math.max(1, t.r.count - 1)];
  }

  // (Not along a line through it: the streamer planes go about as fast as
  // the flyers, so following it never closed. Across its way instead, at
  // where it will be by the time the flyer gets there.)
  fly(pilot) {
    const c = this.c;
    if (!c || c.state === 'done') return null;
    const p = pilot.ac.position;
    const speed = 1.3 * pilot.vCruise;
    let t = this.t;
    let q = t && this.where(t);
    if (!q || (this.since += 1 / 50) > 20 || (this.near && Math.hypot(q.x - p.x, q.z - p.z) > this.near + 15)) {
      t = this.t = this.pickNow(c, p);
      q = t && this.where(t);
      this.near = null;
    }
    if (!t) return null;
    const dist = Math.hypot(q.x - p.x, q.z - p.z);
    this.near = Math.min(this.near ?? dist, dist); // (passed it and going away: the next)
    const lead = Math.min(4, dist / speed);
    const v = t.d.vel;
    return { x: q.x + v.x * lead, z: q.z + v.z * lead, y: q.y + v.y * lead, minAgl: 3, speed, id: `s${t.n}` };
  }

  pickNow(c, p) {
    let best = null;
    let bd = Infinity;
    for (const t of this.targets(c)) {
      const q = this.where(t);
      const d = q ? Math.hypot(q.x - p.x, q.z - p.z) : Infinity;
      if (d < bd) {
        bd = d;
        best = t;
      }
    }
    this.n = (this.n ?? 0) + 1;
    this.since = 0;
    if (best) best.n = this.n;
    return best;
  }
}

const GUIDES = { run: RunGuide, hoops: HoopsGuide, limbo: LimboGuide, pylons: PylonsGuide, spot: SpotGuide, balloons: BalloonsGuide, streamers: StreamersGuide };

/** Can AI flyers fly this challenge (a field's own race only if it's all rings: not under a bridge or down a run)? */
export function aiCanFly(mode, course = null) {
  return !!GUIDES[mode] && (mode !== 'run' || !course || course.gates.every((g) => g.kind === 'ring'));
}

/** A guide for the course `getCourse()` returns (a challenge id from src/game/challenges.js MODES), or null. */
export function makeGuide(mode, getCourse, o = {}) {
  const G = GUIDES[mode];
  return G ? new G(getCourse, o) : null;
}
