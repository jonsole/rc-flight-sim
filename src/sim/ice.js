// Ice on the lakes, ponds and rivers in the depth of winter. It grows out from
// the banks: furthest in quiet corners, hardly at all where a river runs fast
// or a lake flows out into one, and never right across. It holds a plane up
// (terrain.js physicsGround asks here), with next to no grip; past its edge
// there's open water (water.js). Drawn by src/world/ice.js, from the same map.
import { LOCATION } from './location.js';
import { LAKE, lakeQ } from './lake.js';
import { REACH as SHORE_REACH, shoreDistance } from './bohinj.js';
import { nearestLake, setIceTop } from './terrain.js';
import { OUTLET, carved, riverAt } from './routes.js';

const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/**
 * How far the ice has come (0 none .. 1 as far as it gets) on a day of the
 * year: from mid December, furthest from mid January to late February, gone
 * by late March. Or as set (Menu → Weather → Ice).
 */
export function iceFor(settings, day) {
  if (settings.ice === 'off') return 0;
  if (settings.ice === 'deep') return 1;
  const d = day < 200 ? day + 365 : day;
  return ease((d - 350) / 30) * (1 - ease((d - 418) / 28));
}

let cold = 0;
/** Freeze (or thaw) the water: 0-1, as iceFor. */
export function setIce(amount) {
  cold = Math.min(1, Math.max(0, amount));
  setIceTop(cold > 0 ? iceTop : null);
}
export const iceNow = () => cold;

// Smooth noise, 0-1.
const hash = (i, j) => {
  let h = Math.imul(i, 374761393) + Math.imul(j, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
function noise(x, z) {
  const [i, j] = [Math.floor(x), Math.floor(z)];
  const [u, v] = [ease(x - i), ease(z - j)];
  const a = hash(i, j) + (hash(i + 1, j) - hash(i, j)) * u;
  const b = hash(i, j + 1) + (hash(i + 1, j + 1) - hash(i, j + 1)) * u;
  return a + (b - a) * v;
}
/** How unevenly it grows, about 1: bays and tongues tens of metres across, and smaller. */
const uneven = (x, z, size) => 0.3 + 0.95 * noise(x / size + 31, z / size + 7) + 0.45 * noise((x * 3.1) / size, (z * 3.1) / size + 57);

/** How wide the ice gets round a real site's lake, from how big it is (kept for each level: one lake). */
const widths = new Map();
function lakeWidth(level) {
  if (!widths.has(level)) {
    const { pts } = LOCATION.data.lakes.find((l) => l.level === level);
    let [area, round] = [0, 0];
    for (let i = 0; i < pts.length; i += 2) {
      const [x, z, x1, z1] = [pts[i], pts[i + 1], pts[(i + 2) % pts.length], pts[(i + 3) % pts.length]];
      area += (x * z1 - x1 * z) / 2;
      round += Math.hypot(x1 - x, z1 - z);
    }
    widths.set(level, Math.min(26, (0.8 * Math.abs(area)) / round));
  }
  return widths.get(level);
}

const START = LOCATION.layout.water?.start;
/**
 * The water at (x, z) as ice sees it: { level, inside (m from the bank;
 * negative: on land), reach (how far out the ice comes there at its most, m) }
 * in `out`, or null where there's no water near.
 */
export function iceAt(x, z, out = {}) {
  if (!iceMap(x, z, out)) return null;
  // Kept open where float planes start.
  if (START) out.reach *= ease((Math.hypot(x - START[0], z - START[1]) - 9) / 16);
  return out;
}
function iceMap(x, z, out) {
  if (LAKE?.bohinj) {
    const past = (x - OUTLET.x) * OUTLET.dx + (z - OUTLET.z) * OUTLET.dz;
    if (past < 0) {
      const d = shoreDistance(x, z);
      if (d >= SHORE_REACH) return false;
      out.level = LAKE.level;
      out.inside = -d;
      // (The current keeps it open towards the river.)
      out.reach = 25 * uneven(x, z, 130) * ease((-past - 30) / 110);
      return true;
    }
  } else if (LAKE) {
    const q = lakeQ(x, z);
    if (q < 1.45) {
      const r = Math.min(LAKE.rx, LAKE.rz);
      out.level = LAKE.level;
      out.inside = (1 - q) * r;
      out.reach = Math.min(30, 0.32 * r) * uneven(x, z, 34);
      return true;
    }
  }
  if (LOCATION.data?.lakes) {
    const l = nearestLake(x, z);
    if (l && l.d < 14) {
      out.level = l.level;
      out.inside = -l.d;
      out.reach = lakeWidth(l.level) * uneven(x, z, 40);
      return true;
    }
  }
  const r = riverAt(x, z);
  if (r && r.d < 3 && carved(x, z) > 0.99) {
    const half = Math.abs(r.u) - r.d;
    out.level = r.level;
    out.inside = -r.d;
    out.reach = Math.min(0.45 * half, 2.4 + 6 * (1 - ease((r.v - 0.4) / 2.4))) * uneven(x, z, 17);
    return true;
  }
  return false;
}

const _at = {};
/** How far in from the ice's edge (x, z) is (m; negative: open water, or none near). */
export function onIce(x, z) {
  if (!cold || !iceAt(x, z, _at) || _at.inside < -3) return -1;
  return cold * _at.reach - _at.inside;
}

const EDGE = 0.8; // m: it thins to nothing over this, for a float to nose up on
/** Is it frozen hard here: ice, not water? */
export const frozen = (x, z) => onIce(x, z) > 0.6 * EDGE;

/** The top of the ice at (x, z), or -Infinity without any. (For physicsGround.) */
export function iceTop(x, z) {
  const e = onIce(x, z);
  return e > 0 ? _at.level + 0.02 - 0.35 * (1 - ease(e / EDGE)) : -Infinity;
}
