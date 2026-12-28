// The boulders along a real site's river: laid along both banks, half in the
// water, and standing out of it across the rapids. Drawn by
// src/world/river.js; solid to planes (obstacles.js).
import { Euler, Quaternion } from 'three';
import { RIVER, RIVER_REACH, stations } from './routes.js';
import { heightAt } from './terrain.js';

// Every rock is the same lump, turned and stretched: a ball with blunt faces
// knocked off it.
const FACES = [[0.8, 0.5, 0.33, 0.78], [-0.6, 0.62, 0.5, 0.76], [0.1, 0.9, -0.42, 0.72], [-0.75, 0.1, -0.65, 0.82], [0.5, 0.05, -0.86, 0.84], [0.2, 0.2, 0.96, 0.86], [0.1, -0.95, 0.2, 0.8]]
  .map(([x, y, z, d]) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l, d]; });

/** How far the lump's surface is from its middle along the unit direction (x, y, z). */
export function rockRadius(x, y, z) {
  let r = 1;
  for (const [a, b, c, d] of FACES) {
    const facing = x * a + y * b + z * c;
    if (facing > 0.01) r = Math.min(r, d / facing);
  }
  return r * (0.96 + 0.05 * Math.sin(x * 5.1 + 1) * Math.sin(y * 4.3 + 2) + 0.04 * Math.sin(z * 6.7 + x * 3));
}

let made = null;

/** { rocks: [{ x, y, z, q: its turn, size: [x, y, z], tone: [r, g, b], s: m down the river }] }, in order down the river. */
export function riverRocks() {
  if (made) return made;
  const rocks = [];
  made = { rocks };
  if (!RIVER) return made;
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const turn = new Euler();
  const q4 = new Quaternion();
  const add = (s, x, y, z, size, tone) => {
    turn.set(rnd() * 6.3, rnd() * 6.3, rnd() * 6.3);
    rocks.push({ s, x, y, z, q: q4.setFromEuler(turn).toArray(), size, tone });
  };
  for (const q of stations(0.8, (o) => Math.max(Math.abs(o.x), Math.abs(o.z)) < RIVER_REACH - 70)) {
    if (!q.keep) continue;
    for (const side of [1, -1]) {
      // Thicker in some places than others; none on a few gravelly stretches.
      const heap = Math.sin(q.s / 23 + side) + Math.sin(q.s / 61 + 2 * side);
      if (rnd() > 0.62 + 0.28 * heap) continue;
      const size = 0.22 + 0.5 * rnd() ** 2;
      const u = side * ((side > 0 ? q.left : q.right) + (rnd() + rnd() - 0.75) * 1.3);
      const x = q.x + q.dz * u + (rnd() - 0.5) * 0.6;
      const z = q.z - q.dx * u + (rnd() - 0.5) * 0.6;
      const tone = 0.2 + 0.2 * rnd();
      add(q.s, x, heightAt(x, z) + size * 0.12, z,
        [size * (0.9 + 0.6 * rnd()), size * (0.65 + 0.35 * rnd()), size * (0.9 + 0.5 * rnd())],
        [tone, tone * (0.95 + 0.03 * rnd()), tone * (0.84 + 0.1 * rnd())]);
    }
    // And right across a rapid, standing out of the water.
    if (q.rapid && rnd() < 0.55 * q.rapid) {
      const size = 0.45 + 0.75 * rnd() ** 2;
      const u = -q.right + (q.left + q.right) * rnd();
      const [x, z] = [q.x + q.dz * u, q.z - q.dx * u];
      const tone = 0.24 + 0.2 * rnd();
      add(q.s, x, Math.max(heightAt(x, z), q.level - 0.35 * size) + size * 0.1, z,
        [size * (0.9 + 0.6 * rnd()), size * (0.7 + 0.3 * rnd()), size * (0.9 + 0.5 * rnd())],
        [tone, tone * 0.97, tone * 0.9]);
    }
  }
  return made;
}

/** As collision shapes. */
export const rockShapes = () => riverRocks().rocks.map((k) => ({ type: 'rock', name: 'a rock', x: k.x, y: k.y, z: k.z, q: k.q, size: k.size, r: Math.max(...k.size) }));

/** Obstacles.test's answer for one of those. */
export function rockContact(s, x, y, z) {
  const px = x - s.x;
  const py = y - s.y;
  const pz = z - s.z;
  if (px * px + py * py + pz * pz > s.r * s.r) return null;
  // Into the lump's own frame.
  const [a, b, c, w] = s.q;
  const [i, j, k] = turned(px, py, pz, -a, -b, -c, w);
  const [sx, sy, sz] = s.size;
  const u = i / sx;
  const v = j / sy;
  const t = k / sz;
  const l = Math.hypot(u, v, t);
  if (l < 1e-4) return { depth: Math.min(sx, sy, sz), nx: 0, ny: 1, nz: 0 };
  const r = rockRadius(u / l, v / l, t / l);
  if (l >= r) return null;
  // Out square to the ellipsoid through it.
  const n = Math.hypot(u / sx, v / sy, t / sz);
  const [nx, ny, nz] = turned(u / sx / n, v / sy / n, t / sz / n, a, b, c, w);
  // (That far along it: how much l shrinks a metre is n / l.)
  return { depth: ((r - l) * l) / n, nx, ny, nz };
}

function turned(x, y, z, a, b, c, w) {
  const tx = 2 * (b * z - c * y);
  const ty = 2 * (c * x - a * z);
  const tz = 2 * (a * y - b * x);
  return [x + w * tx + b * tz - c * ty, y + w * ty + c * tx - a * tz, z + w * tz + a * ty - b * tx];
}
