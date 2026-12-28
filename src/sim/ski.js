// The ski area's lifts: one description for the drawing (src/world/lifts.js)
// and the collisions (src/sim/obstacles.js). Tower positions are the mapped
// ones (tools/bake_reiteralm.py); their heights are worked out from the
// ground, so the rope always carries its cabins clear of it.
import { skiStrips } from './skiLaunch.js';
import { clubAngle } from './location.js';
import { heightAt } from './terrain.js';

// half: half the distance between the two ropes (m); tower: the usual height
// of the rope at a tower; clear: the least height over the ground anywhere;
// station: the rope's height through the stations; sag: of a span's length;
// speed on the line (m/s), and through the stations where the carriers come
// off the rope (`slow`); gap between carriers (m).
export const LIFT_KINDS = {
  gondola: { half: 3, tower: 11, clear: 8, station: 5.6, sag: 0.011, speed: 5.5, slow: 0.9, gap: 88 },
  chair_lift: { half: 2.9, tower: 9.5, clear: 6.4, station: 4.4, sag: 0.012, speed: 5, slow: 1.1, gap: 34 },
  't-bar': { half: 1.25, tower: 5.4, clear: 3.6, station: 3.6, sag: 0.014, speed: 2.8, gap: 17, drag: true },
  platter: { half: 1, tower: 4.6, clear: 3.2, station: 3.2, sag: 0.014, speed: 2.4, gap: 13, drag: true },
};

/** `n` equal steps from a to b. */
const spread = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => [0, 1].map((k) => a[k] + ((b[k] - a[k]) * i) / n));

export function liftLines(ski) {
  return ski.lifts.map((lift) => {
    const K = LIFT_KINDS[lift.kind];
    const [x0, z0] = lift.path[0];
    const [x1, z1] = lift.path.at(-1);
    const length = Math.hypot(x1 - x0, z1 - z0);
    const dx = (x1 - x0) / length;
    const dz = (z1 - z0) / length;
    // (The little drag lifts have no towers on the map: some at usual spacing.)
    const path = lift.path.length > 2 ? lift.path : spread(lift.path[0], lift.path.at(-1), Math.ceil(length / 62));
    const last = path.length - 1;
    // A rope runs dead straight: the mapped towers, put on the line.
    const towers = path.map(([a, b], i) => {
      const s = i === 0 ? 0 : i === last ? length : (a - x0) * dx + (b - z0) * dz;
      const x = x0 + s * dx;
      const z = z0 + s * dz;
      const base = heightAt(x, z);
      const end = i === 0 || i === last;
      return { x, z, s, base, end, top: base + (end ? K.station : K.tower) };
    }).filter((t, i, all) => t.end || (t.s > 6 && t.s < length - 6 && t.s - all[i - 1].s > 3));
    const line = { ...lift, length, dx, dz, half: K.half, drag: !!K.drag, sag: K.sag, towers };
    // Raise the towers either side of any span that comes too near the ground.
    const p = { x: 0, y: 0, z: 0, set(a, b, c) { this.x = a; this.y = b; this.z = c; return this; } };
    for (let pass = 0; pass < 40; pass++) {
      let moved = false;
      for (let i = 1; i < towers.length; i++) {
        const a = towers[i - 1];
        const b = towers[i];
        const n = Math.max(2, Math.ceil((b.s - a.s) / 8));
        for (let k = 1; k < n; k++) {
          const f = k / n;
          const s = a.s + (b.s - a.s) * f;
          // (Close to a station it may come down to platform height.)
          const near = Math.min(s, length - s);
          const need = Math.min(K.clear, K.station - 0.4 + near * 0.25);
          let short = Infinity;
          for (const side of [-1, 1]) {
            cablePoint(p, line, s, side);
            short = Math.min(short, p.y - heightAt(p.x, p.z));
          }
          if (short >= need) continue;
          const up = need - short + 0.05;
          const grow = [!a.end && a.top - a.base < 34 ? 1 - f : 0, !b.end && b.top - b.base < 34 ? f : 0];
          const sum = grow[0] ** 2 + grow[1] ** 2;
          if (sum < 1e-3) continue;
          a.top += (up * grow[0]) / sum;
          b.top += (up * grow[1]) / sum;
          moved = true;
        }
      }
      // And a rope bends only a little over a tower: one standing well below
      // the line between its neighbours comes up to meet it.
      for (let i = 1; i < towers.length - 1; i++) {
        const [a, t, b] = [towers[i - 1], towers[i], towers[i + 1]];
        const line_ = a.top + ((b.top - a.top) * (t.s - a.s)) / (b.s - a.s);
        const low = line_ - 0.09 * Math.min(t.s - a.s, b.s - t.s);
        if (t.top >= low - 0.02) continue;
        t.top = low;
        moved = true;
      }
      if (!moved) break;
    }
    line.loop = 2 * length + 2 * Math.PI * K.half;
    line.timing = timing(line, K);
    line.count = Math.max(4, Math.round((line.timing.period * K.speed) / (K.gap * (lift.kind === 'chair_lift' ? 1 + (lift.seats - 4) * 0.12 : 1))));
    return line;
  });
}

/** A point on the rope, `s` m from the bottom station, on the way up (side 1) or down (-1). */
export function cablePoint(out, line, s, side) {
  const { towers, dx, dz } = line;
  let i = 1;
  while (i < towers.length - 1 && towers[i].s < s) i++;
  const a = towers[i - 1];
  const b = towers[i];
  const span = b.s - a.s;
  const k = Math.min(1, Math.max(0, (s - a.s) / span));
  const o = side * line.half;
  return out.set(a.x + (b.x - a.x) * k + o * dz, a.top + (b.top - a.top) * k - 4 * line.sag * span * k * (1 - k), a.z + (b.z - a.z) * k - o * dx);
}

/**
 * Where a carrier is `d` m round the whole loop: up one side, round the top
 * wheel, down the other and round the bottom one. Returns its heading
 * (rotation about y, facing the way it's going).
 */
export function loopPoint(out, line, d) {
  const { length: L, half: r, dx, dz, towers } = line;
  const turn = Math.PI * r;
  d = ((d % line.loop) + line.loop) % line.loop;
  if (d < L) {
    cablePoint(out, line, d, 1);
    return Math.atan2(dx, dz);
  }
  if (d >= L + turn && d < 2 * L + turn) {
    cablePoint(out, line, 2 * L + turn - d, -1);
    return Math.atan2(-dx, -dz);
  }
  const top = d < L + turn;
  const c = top ? towers.at(-1) : towers[0];
  const a = (top ? d - L : d - 2 * L - turn) / r;
  const f = top ? 1 : -1; // which way the line points, out of this station
  const co = Math.cos(a) * f;
  const si = Math.sin(a) * f;
  out.set(c.x + r * (co * dz + si * dx), c.top, c.z + r * (-co * dx + si * dz));
  return Math.atan2(-si * dz + co * dx, si * dx + co * dz);
}

/** How far round the loop a carrier is, at even steps of time: slow in the stations, fast on the line. */
function timing(line, K) {
  const { loop, length: L, half } = line;
  const turn = Math.PI * half;
  const step = 1;
  const n = Math.ceil(loop / step);
  const t = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) {
    const d = (i + 0.5) * (loop / n);
    // How far outside a station (the wheel and 12 m of line before it).
    const at = d < L ? Math.min(d, L - d) : d < L + turn ? 0 : d < 2 * L + turn ? Math.min(d - L - turn, 2 * L + turn - d) : 0;
    const k = Math.min(1, Math.max(0, (at - 7) / 16));
    const v = K.slow ? K.slow + (K.speed - K.slow) * k * k * (3 - 2 * k) : K.speed;
    t[i + 1] = t[i] + loop / n / v;
  }
  const period = t[n];
  const m = Math.ceil(period * 2);
  const at = new Float64Array(m + 1);
  let i = 0;
  for (let q = 0; q <= m; q++) {
    const want = (q / m) * period;
    while (i < n - 1 && t[i + 1] < want) i++;
    at[q] = ((i + (want - t[i]) / (t[i + 1] - t[i])) * loop) / n;
  }
  at[m] = loop;
  return { period, at };
}

/** Distance round the loop at a time (s), for the carrier that starts `phase` (0-1) round. */
export function carrierAt(line, time, phase) {
  const { period, at } = line.timing;
  const f = (((time / period + phase) % 1) + 1) % 1 * (at.length - 1);
  const i = Math.floor(f);
  return at[i] + (at[i + 1] - at[i]) * (f - i);
}

// Separate lanes on the level strip or farther downhill for the explicit air start.
export function skiStart(lane, high, launch = 'gondola') {
  const strip = skiStrips[launch];
  if (strip) {
    const x = strip.x + lane * 4;
    const z = strip.z - (high ? 45 : 6);
    return { x, z, y: heightAt(x, z) + (high ? 30 : 0), h: Math.PI / 2 };
  }
  const distance = high ? 45 : 8;
  const h = -clubAngle();
  const x = distance * Math.cos(h) + lane * 4 * Math.sin(h);
  const z = -distance * Math.sin(h) + lane * 4 * Math.cos(h);
  return { x, z, y: heightAt(x, z) + (high ? 30 : 0), h };
}
