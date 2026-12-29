// Lamps that come on after dark: street lamps through the villages, and the
// floodlights down the ski runs that are open in the evening. Where they
// stand, for the collisions (obstacles.js) and the drawing
// (src/world/nightLights.js).
import { LOCATION, clubToWorld, inField, worldToClub } from './location.js';
import { heightAt } from './terrain.js';
import { roadAt } from './routes.js';
import { fieldStart, launches } from './launch.js';
import { clearForFlight, onStrip } from './skiLaunch.js';

export const STREET = { height: 5.6, arm: 1.1, every: 34, apart: 24 };
export const FLOOD = { height: 11, every: 48 };
const NEAR_HOUSE = 42; // m: a road is lit where there are houses this close
const CLEAR = 45; // m round where planes take off and land

// The runs open after dark: down to the gondola's bottom station, the ones
// round the top station, and the race piste above it.
export const EVENING_RUNS = ['1', '1a', '7', '11', '12'];

/** Points by area, to ask what's near. */
class Spots {
  constructor(size) {
    this.size = size;
    this.cells = new Map();
  }

  add(o) {
    const k = `${Math.floor(o.x / this.size)},${Math.floor(o.z / this.size)}`;
    if (!this.cells.has(k)) this.cells.set(k, []);
    this.cells.get(k).push(o);
  }

  /** How many are within r (at most `size`) of (x, z). */
  count(x, z, r) {
    let n = 0;
    const [i, j] = [Math.floor(x / this.size), Math.floor(z / this.size)];
    for (let a = i - 1; a <= i + 1; a++) {
      for (let b = j - 1; b <= j + 1; b++) {
        for (const o of this.cells.get(`${a},${b}`) ?? []) if (Math.hypot(o.x - x, o.z - z) < r) n++;
      }
    }
    return n;
  }
}

/** Is (x, z) where planes take off, land or fly low over the field? */
export function keepClear(x, z) {
  if (inField(x, z)) return true;
  const R = LOCATION.layout.runway;
  if (R) {
    const [along, across] = worldToClub(x, z);
    if (Math.abs(along - R.x) < R.length / 2 + CLEAR + 45 && Math.abs(across - R.z) < R.width / 2 + CLEAR) return true;
  }
  const p = LOCATION.layout.takeoff ?? null;
  if (p && Math.hypot(x - p.x, z - p.z) < CLEAR) return true;
  for (const site of Object.values(launches[LOCATION.id] ?? {})) {
    if (site.x == null || site.bearing == null) continue;
    const { x: sx, z: sz, h } = fieldStart(site, 0, 0);
    const ahead = (x - sx) * Math.cos(h) - (z - sz) * Math.sin(h);
    const aside = Math.abs((x - sx) * Math.sin(h) + (z - sz) * Math.cos(h));
    if (ahead > -30 && ahead < 110 && aside < 24) return true;
  }
  return !!LOCATION.data?.ski && (onStrip(x, z, 12) || clearForFlight(x, z));
}

const inside = (b, x, z, by) => x > b.x0 - by && x < b.x1 + by && z > b.z0 - by && z < b.z1 + by;

/** Points every `step` m along a line ([x, z, ...] each): { x, z, dx, dz, w }. */
function* along(path, step, from = step / 2) {
  let left = from;
  for (let i = 1; i < path.length; i++) {
    const [x0, z0, w = 0] = path[i - 1];
    const [x1, z1] = path[i];
    const l = Math.hypot(x1 - x0, z1 - z0);
    if (l < 1e-6) continue;
    const [dx, dz] = [(x1 - x0) / l, (z1 - z0) / l];
    for (; left < l; left += step) yield { x: x0 + dx * left, z: z0 + dz * left, dx, dz, w };
    left -= l;
  }
}

/** Street lamps: { x, z, y, dx, dz: the way the arm reaches, over the road }. */
function streetLamps(data, buildings) {
  const houses = new Spots(60);
  for (const b of buildings) {
    if (!/shed|barn|hayrack|garage/.test(b.kind)) houses.add({ x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2, b });
  }
  const standing = new Spots(60);
  const out = [];
  const edge = data.size / 2 - 12;
  const alpine = !!LOCATION.layout.snowLine;
  for (const r of data.roads ?? []) {
    // (Up in the mountains the village streets are often gravel.)
    if (!(r.kind === 'asphalt' && r.w > 3 || data.ski && r.kind === 'gravel' && r.w >= 3)) continue;
    const path = [];
    for (let i = 0; i < r.pts.length; i += 2) path.push([r.pts[i], r.pts[i + 1]]);
    let side = 1;
    for (const q of along(path, STREET.every)) {
      if (Math.abs(q.x) > edge || Math.abs(q.z) > edge) continue;
      if (houses.count(q.x, q.z, NEAR_HOUSE) < (alpine ? 1 : 2)) continue;
      if (standing.count(q.x, q.z, STREET.apart) || keepClear(q.x, q.z)) continue;
      for (const s of [side, -side]) {
        const off = r.w / 2 + 0.8;
        const x = q.x - q.dz * s * off;
        const z = q.z + q.dx * s * off;
        if (roadAt(x, z) || keepClear(x, z) || buildings.some((b) => inside(b, x, z, 0.6))) continue;
        const lamp = { x, z, y: heightAt(x, z), dx: q.dz * s, dz: -q.dx * s };
        out.push(lamp);
        standing.add(lamp);
        side = s;
        break;
      }
    }
  }
  return out;
}

/** Floodlights down the evening's runs: { x, z, y, dx, dz: the way they face, w: half the run's width }. */
function floodlights(ski, buildings, lifts) {
  const runs = ski.pistes.filter((p) => EVENING_RUNS.includes(p.ref));
  const standing = new Spots(60);
  const out = [];
  const onRun = (x, z, by) => ski.pistes.some((o) => o.path.some(([a, b, w]) => Math.hypot(a - x, b - z) < w + by));
  for (const { path } of runs) {
    let side = 1;
    for (const q of along(path, FLOOD.every, 20)) {
      if (Math.abs(q.x) > 1590 || Math.abs(q.z) > 1590 || standing.count(q.x, q.z, q.w + 24) || keepClear(q.x, q.z)) continue;
      for (const s of [side, -side]) {
        const x = q.x - q.dz * s * (q.w + 2.6);
        const z = q.z + q.dx * s * (q.w + 2.6);
        if (onRun(x, z, 1) || roadAt(x, z) || keepClear(x, z) || buildings.some((b) => inside(b, x, z, 1.5))) continue;
        // (Clear of the lifts' ropes and what hangs from them.)
        if (lifts.some((l) => {
          const a = l.towers[0];
          const t = (x - a.x) * l.dx + (z - a.z) * l.dz;
          return t > -6 && t < l.length + 6 && Math.abs((z - a.z) * l.dx - (x - a.x) * l.dz) < l.half + 4;
        })) continue;
        const lamp = { x, z, y: heightAt(x, z), dx: q.dz * s, dz: -q.dx * s, w: q.w };
        out.push(lamp);
        standing.add(lamp);
        side = s;
        break;
      }
    }
  }
  return out;
}

/** { street, floods } for the field being flown; `buildings` as prepared, `lifts` as laid out (src/sim/ski.js). */
export function placeLamps(buildings, lifts = []) {
  const data = LOCATION.data;
  if (!data) return { street: [], floods: [] };
  return {
    street: data.roads ? streetLamps(data, buildings) : [],
    floods: data.ski ? floodlights(data.ski, buildings, lifts) : [],
  };
}

/** The posts, for the collisions. */
export function lampShapes({ street, floods }) {
  const post = (name, h, r) => ({ x, z, y }) => ({ type: 'cylinder', name, x, z, r, y0: y - 0.3, y1: y + h });
  return [...street.map(post('a street lamp', STREET.height, 0.07)), ...floods.map(post('a floodlight', FLOOD.height, 0.13))];
}

/** Where the clubhouse's outside light is, world [x, z], or null. */
export function hutLamp() {
  const h = LOCATION.layout.hut;
  return h ? clubToWorld(h.x, h.z - h.d / 2 - 0.4) : null;
}
