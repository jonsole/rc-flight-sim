// Where there is water to float on: the made-up club lake (lake.js), a real
// site's lakes and ponds (terrain.js) and its river (routes.js), as one.
// What the water does to a plane is in hydro.js.
import { LOCATION } from './location.js';
import { LAKE, lakeQ } from './lake.js';
import { nearestLake, heightAt } from './terrain.js';
import { riverAt, carved, standingWave } from './routes.js';
import { Obstacles } from './obstacles.js';
import { frozen, iceTop } from './ice.js';

const SHORE = 3; // m: this far past the edge still counts (the ground, rising, ends it)

/** The river's current (m/s) `inside` m in from its bank, where the middle runs at `v`: slack at the edge. (River's shader draws the same.) */
export function riverSpeed(inside, v) {
  const t = Math.min(1, Math.max(0, (inside + 0.5) / 8.5));
  return v * (0.22 + 0.78 * t * t * (3 - 2 * t));
}

/**
 * The water at (x, z): { level, flowX, flowZ (m/s, its current), waves (how
 * freely the wind raises them, 0-1) } in `out`, or null on dry land or ice.
 */
export function waterAt(x, z, out = {}) {
  if (frozen(x, z)) return null;
  if (LAKE && lakeQ(x, z) < 1.06) return Object.assign(out, { level: LAKE.level, flowX: 0, flowZ: 0, waves: 1 });
  if (LOCATION.data?.lakes) {
    const l = nearestLake(x, z);
    if (l && l.d < SHORE) return Object.assign(out, { level: l.level, flowX: 0, flowZ: 0, waves: 1 });
  }
  const r = riverAt(x, z);
  if (r && r.d < SHORE && carved(x, z) > 0.99) {
    const v = riverSpeed(-r.d, r.v);
    return Object.assign(out, { level: r.level + standingWave(r.s, r.u, -r.d, r.v, r.phase), flowX: r.dx * v, flowZ: r.dz * v, waves: 0.5 });
  }
  return null;
}

/** For Aircraft's env. */
export const water = { at: waterAt };

const floats = (x, z) => {
  const at = waterAt(x, z);
  return !!at && at.level - heightAt(x, z) > 0.35;
};

/** How far it can go from (x, z) along (dx, dz), a run on the water then a climb, before it meets something (m). */
function clearRun(x, z, dx, dz, level, obstacles) {
  const near = [];
  const FAR = 160;
  for (let d = 2; d <= FAR; d += 1.5) {
    const [px, pz] = [x + dx * d, z + dz * d];
    const py = level + 0.3 + Math.max(0, d - 18) / 7;
    if (d < 18 ? !floats(px, pz) : py < heightAt(px, pz) + 0.3) return d;
    // (With room for its wings, and a little wandering.)
    for (const s of obstacles.near(px, pz, 5, near)) {
      for (const o of [0, -2.2, 2.2]) if (Obstacles.test(s, px - dz * o, py, pz + dx * o)) return d;
    }
  }
  return FAR;
}

/**
 * Where float planes fly from here: { pilot: [x, z] (on the shore), start:
 * [x, z], heading } (radians, as Aircraft's), or null with no water. Off a
 * lake into the wind, or as near to it as there is a clear way out, from a
 * little back to have a run ahead; off a river along it, against the wind,
 * or upstream in a light one.
 * @param {number} windDir  degrees the wind blows from
 */
export function waterBase(windDir, windSpeed, obstacles) {
  const w = LOCATION.layout.water;
  const [x, z] = w?.start ?? [0, 0];
  const here = w && waterAt(x, z);
  if (!here) return null;
  const flow = Math.hypot(here.flowX, here.flowZ);
  const from = (windDir * Math.PI) / 180;
  const way = (start, dx, dz) => ({ pilot: w.pilot, start, heading: Math.atan2(-dz, dx) });
  if (flow > 0.1) {
    const [ux, uz] = [-here.flowX / flow, -here.flowZ / flow];
    const head = (ux * Math.sin(from) - uz * Math.cos(from)) * windSpeed;
    return head < -1.5 ? way([x, z], -ux, -uz) : way([x, z], ux, uz);
  }
  const { level } = here;
  let best = null;
  let bestScore = -1;
  for (const turn of [0, 15, -15, 30, -30, 45, -45, 60, -60, 75, -75, 90, -90]) {
    const a = from + (turn * Math.PI) / 180;
    const [dx, dz] = [Math.sin(a), -Math.cos(a)];
    let [sx, sz] = [x, z];
    for (let back = 0; back < 16 && floats(sx - dx * 8, sz - dz * 8); back += 4) {
      sx -= dx * 4;
      sz -= dz * 4;
    }
    const score = clearRun(sx, sz, dx, dz, level, obstacles) * (0.5 + 0.5 * Math.cos(a - from));
    if (score > bestScore) {
      bestScore = score;
      best = way([sx, sz], dx, dz);
    }
  }
  return best;
}

const _top = {};
/** What a shadow falls on at (x, z): the ground, or the water or ice over it. */
export function surfaceAt(ground, x, z) {
  return Math.max(ground.heightAt(x, z), waterAt(x, z, _top)?.level ?? iceTop(x, z));
}
