// The FPV video link: how strong the 5.8 GHz signal from the model reaches
// your goggles, and what each system makes of it. (Drawn by
// src/view/fpvVideo.js; radio control is assumed to reach much further.)
//
// A plain link budget: transmitter power, both antennas' doughnut patterns
// (weak along their axis: overhead, or banked with the wing's edge at you),
// distance, the ground's reflection when low, and whatever is in the way:
// hills and roofs (diffraction over them), walls, and the wood and leaves of
// trees. On top, fading: worse behind things and near the ground.

import { heightAt, TERRAIN_SIZE } from './terrain.js';
import { insideFootprint, roofAt } from './buildings.js';
import { getLeafiness, Obstacles } from './obstacles.js';

const HALF_EXTENT = TERRAIN_SIZE / 2;
const WAVELENGTH = 0.0517; // m at 5.8 GHz

/**
 * noise: what the receiver hears with no signal (dBm). clear / lost: signal to
 * noise (dB) for a perfect picture, and for none. fade: how much of the
 * fading gets through (more antennas and wideband digital smooth it). nullDb:
 * the least the antennas give along their axis. gain: what the goggles add
 * (dB): their directional antennas, picking the best of several, and with
 * digital, combining them. through: how much of what's in the way still tells
 * (wideband digital makes use of what comes round and through).
 */
export const VIDEO_SYSTEMS = {
  clear: { name: 'Perfect picture (no radio effects)' },
  // Static from half a kilometre or so, but never delayed or frozen.
  analog: { name: 'Analog', noise: -95, gain: 7, through: 0.8, clear: 26, lost: 0, fade: 0.65, nullDb: -9 },
  // Goes soft and blocky as the bit rate drops, then freezes.
  // (codec: compressed video, which sticks when packets are lost; `resync`:
  // how long a whole new picture takes to come, s.)
  dji: { name: 'DJI digital', codec: true, resync: 0.35, noise: -100, gain: 12, through: 0.55, clear: 14, lost: 1.5, fade: 0.3, nullDb: -6 },
  // Much like DJI, but a bit softer, a bit shorter-ranged, and it smears and
  // stutters for a good while before it freezes.
  walksnail: { name: 'Walksnail Avatar', codec: true, resync: 0.2, noise: -98, gain: 12, through: 0.58, clear: 17, lost: 1, fade: 0.38, nullDb: -6 },
  // Breaks up into coloured pixels, as gradually as analog, then drops out.
  hdzero: { name: 'HDZero digital', noise: -95, gain: 12, through: 0.65, clear: 16, lost: 0, fade: 0.5, nullDb: -7 },
};
export const videoSystem = (key) => VIDEO_SYSTEMS[key] ?? VIDEO_SYSTEMS.analog;

/** Transmitter powers, mW. */
export const VIDEO_POWERS = { 25: '25 mW', 200: '200 mW', 600: '600 mW', 1000: '1 W' };

const dBm = (mW) => 10 * Math.log10(mW);
const db = (ratio) => 20 * Math.log10(ratio);
const clamp01 = (v) => Math.min(1, Math.max(0, v));

/** Loss (dB) over an edge standing `h` above the straight line (negative: below). */
export function edgeLoss(h, d1, d2) {
  const v = h * Math.sqrt((2 * (d1 + d2)) / (WAVELENGTH * Math.max(d1, 0.5) * Math.max(d2, 0.5)));
  if (v <= -0.78) return 0;
  return db(Math.sqrt((v - 0.1) ** 2 + 1) + v - 0.1) + 6.9;
}

/** Metres of the line a→b inside an upright ellipsoid. */
function chord(a, b, len, cx, cy, cz, r, ry) {
  const ox = (a.x - cx) / r, oy = (a.y - cy) / ry, oz = (a.z - cz) / r;
  const dx = (b.x - a.x) / r, dy = (b.y - a.y) / ry, dz = (b.z - a.z) / r;
  const A = dx * dx + dy * dy + dz * dz;
  const B = ox * dx + oy * dy + oz * dz;
  const D = B * B - A * (ox * ox + oy * oy + oz * oz - 1);
  if (D <= 0 || A === 0) return 0;
  const q = Math.sqrt(D);
  return Math.max(0, Math.min(1, (q - B) / A) - Math.max(0, (-q - B) / A)) * len;
}

/** Loss (dB) through or over a building or box; 0 if the line misses it. */
function wallLoss(a, b, len, s) {
  const bd = s.type === 'building' ? s.b : null;
  const [x0, z0, x1, z1] = bd ? [bd.x0, bd.z0, bd.x1, bd.z1] : [s.min[0], s.min[2], s.max[0], s.max[2]];
  const top = bd ? bd.ridge : s.max[1];
  // The part of the line over its bounding rectangle.
  let t0 = 0, t1 = 1;
  for (const [o, d, lo, hi] of [[a.x, b.x - a.x, x0, x1], [a.z, b.z - a.z, z0, z1]]) {
    if (Math.abs(d) < 1e-9) {
      if (o < lo || o > hi) return 0;
      continue;
    }
    const p = (lo - o) / d, q = (hi - o) / d;
    t0 = Math.max(t0, Math.min(p, q));
    t1 = Math.min(t1, Math.max(p, q));
  }
  if (t0 >= t1 || Math.min(a.y + (b.y - a.y) * t0, a.y + (b.y - a.y) * t1) > top) return 0;
  const n = Math.min(24, Math.max(3, Math.ceil((t1 - t0) * len)));
  let inside = 0, over = 0;
  for (let i = 0; i < n; i++) {
    const t = t0 + ((t1 - t0) * (i + 0.5)) / n;
    const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
    if (s.arch != null && !Obstacles.test(s, x, a.y + (b.y - a.y) * t, z)) continue;
    if (bd && !insideFootprint(bd, x, z)) continue;
    const h = (bd ? roofAt(bd, x, z) : top) - (a.y + (b.y - a.y) * t);
    if (h <= 0) continue;
    inside++;
    over = Math.max(over, edgeLoss(h, t * len, (1 - t) * len));
  }
  if (!inside) return 0;
  // Through two walls and what's between, or bent over the roof: the easier.
  return Math.min(12 + 1.2 * ((inside / n) * (t1 - t0) * len), over);
}

/** Loss (dB) from everything between a and b: { ground, trees, walls, total }. */
export function obstruction(a, b, obstacles) {
  const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
  const out = { ground: 0, trees: 0, walls: 0, total: 0 };
  if (len < 1) return out;
  const n = Math.min(200, Math.max(6, Math.ceil(len / 5)));
  for (let i = 1; i < n; i++) {
    const t = i / n;
    const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
    if (Math.abs(x) > HALF_EXTENT || Math.abs(z) > HALF_EXTENT) continue;
    out.ground = Math.max(out.ground, edgeLoss(heightAt(x, z) - (a.y + (b.y - a.y) * t), t * len, (1 - t) * len));
  }
  if (obstacles) {
    const leaf = getLeafiness();
    for (const s of obstacles.along(a, b)) {
      if (s.type === 'crown') out.trees += chord(a, b, len, s.cx, s.cy, s.cz, s.sx, s.sy) * (0.25 + 0.75 * leaf);
      else if (s.type === 'ellipsoid') out.trees += chord(a, b, len, s.cx, s.cy, s.cz, s.rx, s.ry) * (0.25 + 0.75 * leaf);
      else if (s.type === 'cone' && !s.solid) out.trees += chord(a, b, len, s.x, s.y0 + s.h * 0.42, s.z, s.r * 0.72, s.h * 0.5);
      else if (s.type === 'box' ? s.max[0] - s.min[0] > 1.5 && s.max[1] - s.min[1] > 1 : s.type === 'building' && s.b.kind !== 'fence') {
        out.walls += wallLoss(a, b, len, s);
      }
    }
    // Over half a decibel a metre at first; behind a whole wood, what comes
    // through the gaps, round and over the top.
    out.trees = 20 * (1 - Math.exp((-0.6 * out.trees) / 20));
    out.walls = Math.min(38, out.walls);
  }
  out.total = Math.min(50, out.ground + out.trees + out.walls);
  return out;
}

/** An upright antenna's gain (dB) towards something `cos` of the angle off its axis. */
export const antennaGain = (cos, nullDb) => Math.max(nullDb, 2 + 10 * Math.log10(Math.max(1e-4, 1 - cos * cos)));

export class VideoLink {
  constructor(random = Math.random) {
    this.random = random;
    this.reset();
  }

  reset() {
    this.block = null; // the last look at what's in the way
    this.blockAge = Infinity;
    this.fade = [1, 0]; // (complex: the reflections' sum)
    this.snr = 60;
    this.mean = 60; // (without the fading: the signal bars)
    this.frozen = false;
    this.outFor = 0; // s without a picture
    this.okFor = 0;
  }

  /**
   * @param from  the model's position, `up` its own up direction
   * @param to    your head (the goggles)
   */
  update(dt, { system, power, from, up, speed, to, obstacles }) {
    const sys = videoSystem(system);
    this.system = sys;
    if (sys.noise == null) {
      this.reset();
      this.system = sys;
      return this;
    }
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const d = Math.max(1, Math.hypot(dx, dy, dz));
    // What's in the way, 15 times a second.
    this.blockAge += dt;
    if (!this.block || this.blockAge > 1 / 15) {
      this.block = obstruction(to, from, obstacles);
      this.blockAge = 0;
    }
    const overGround = (p) => (Math.abs(p.x) > HALF_EXTENT || Math.abs(p.z) > HALF_EXTENT ? 100 : Math.max(0.15, p.y - heightAt(p.x, p.z)));
    const h1 = overGround(from), h2 = overGround(to);
    // Low and far, the ground's reflection cancels most of it.
    const low = Math.max(0, db((d * WAVELENGTH) / (4 * Math.PI * h1 * h2)));
    const blocked = sys.through * this.block.total;
    this.mean = dBm(power) - sys.noise + sys.gain
      + antennaGain((dx * up.x + dy * up.y + dz * up.z) / d, sys.nullDb) + antennaGain(dy / d, sys.nullDb)
      - db((4 * Math.PI * d) / WAVELENGTH) - low - blocked;

    // Fading: a steady part, and reflections that shift as it moves.
    const scatter = clamp01(0.12 + blocked / 25 + 0.35 * Math.exp(-h1 / 4));
    const k = dt > 0 ? 1 - Math.exp(-dt / (0.07 + 0.5 / (1 + speed))) : 0;
    const kick = Math.sqrt(k * (2 - k) / 2);
    for (let i = 0; i < 2; i++) {
      const g = Math.sqrt(-2 * Math.log(1 - this.random())) * Math.cos(2 * Math.PI * this.random());
      this.fade[i] += (0 - this.fade[i]) * k + g * kick;
    }
    const re = Math.sqrt(1 - scatter * scatter) + scatter * this.fade[0];
    const im = scatter * this.fade[1];
    this.snr = this.mean + sys.fade * Math.max(-25, db(Math.max(1e-3, Math.hypot(re, im))));
    this.#picture(dt, sys);
    return this;
  }

  /** Digital goggles hold the last picture through a gap; analog never does. */
  #picture(dt, sys) {
    if (system(sys, 'analog')) return;
    if (this.snr < sys.lost) {
      this.okFor = 0;
      this.outFor += dt;
      // (HDZero shows whatever arrives, until it can't find the picture at all.)
      if (sys.codec || this.outFor > 0.25) this.frozen = true;
    } else {
      this.okFor += dt;
      if (this.frozen) {
        this.outFor += dt;
        // Compressed video has to ask for a whole new picture and wait for it.
        if (this.okFor > (sys.resync ?? 0.08)) this.frozen = false;
      }
      if (!this.frozen) this.outFor = 0;
    }
  }

  /** How good the picture is: 1 perfect .. 0 none. */
  get quality() {
    const s = this.system;
    return s?.noise == null ? 1 : clamp01((this.snr - s.lost) / (s.clear - s.lost));
  }

  /** Nothing to see: the goggles say so (digital only). */
  get noPicture() {
    if (!this.frozen) return false;
    return !this.system.codec || this.outFor > 1.5;
  }

  /** The signal reading, 0..99. */
  get rssi() {
    return Math.round(99 * clamp01((this.mean + 2) / 42));
  }

  /** DJI's and Walksnail's bit rate, Mbps: it halves and halves again as the signal goes. */
  get bitrate() {
    return Math.max(2, Math.round(50 * clamp01((this.mean - 1) / 13) ** 1.3));
  }
}

const system = (sys, key) => sys === VIDEO_SYSTEMS[key];
