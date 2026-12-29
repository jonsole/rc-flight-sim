// Marks in the snow: where a wheel, skid, belly or any other part of the
// airframe (wing, nose, tail) runs through lying snow it presses a groove as
// deep as it's pushed in, and shoves up a rough little bank each side. A
// fuselage sliding on its belly scoops one wide trough, scored along its
// length; a hard landing leaves a dent, with lumps thrown out round it.
// Pieces that break off in a crash leave theirs where they tumble and slide.
//
// The snow's shape is kept as a fine height map: square tiles of it, only
// where something has touched (snowMarks below), so marks that cross or
// overlap make one surface, however many points pressed them. How deep is
// as a share of the snow there: thin on a road, deeper in rough grass, uneven
// everywhere (bedAt). So in thin snow a wheel goes right through, and what's
// under it shows: flattened grass, stones, wet tarmac. Each tile is a
// patch drawn just above the ground, shaded as the ground's own snow is
// (src/world/snow.js), leaning as the marks lean: sun on one side of a
// groove, shade on the other and down in it. Only where snow lies, and
// falling snow slowly fills them in.
//
// On a frozen lake or river (src/sim/ice.js) they're in the snow on the ice,
// where the wind has left any, with the ice showing through.
//
// The player's plane, its wreckage and the AI flyers all leave them.
//
// The wheels and skids leave theirs from the flight model's contacts; the
// rest of the airframe from points on the 3D model (setModel) that dip into
// the snow, which lies SNOW_DEPTH deep: a wing brushing the snow marks it,
// though the flight model only feels the ground under it.
//
// There's room for a set number of tiles, so a long session of circuits
// leaves its marks until the longest untouched give way. They go when the
// snow does.
import {
  BufferGeometry, BufferAttribute, DataArrayTexture, LinearFilter, Matrix4, Mesh, MeshLambertMaterial,
  Quaternion, RGFormat, UnsignedByteType, Vector3,
} from 'three';
import { LOCATION } from '../sim/location.js';
import { iceAt, iceNow, iceTop } from '../sim/ice.js';
import { SURFACES, bareSurfaceAt, footingAt, heightAt, normalAt } from '../sim/terrain.js';
import { addCloudShadows } from './clouds.js';
import { ICE_GLSL, RAISED, iceUniforms } from './ice.js';
import { addLandingShadows } from './landing.js';
import { addSnowCover } from './snow.js';
import { LAYER } from './layers.js';

const TILE = 128; // texels along a tile, with
const PAD = 8; // ...this many of its neighbours' round the edge (so none shows)
const CORE = TILE - 2 * PAD;
const FAR = 8; // texels to one of the small copy, for a distance
const GRID = 6; // the patch's own squares along a side, to follow the ground
const LIFT = 0.006; // m above the ground (and a polygon offset)
// Track width (m) by contact type, unless the contact gives its own
// (trackWidth: a belly, say).
const WIDTH = { wheel: 0.045, skid: 0.02, hard: 0.04 };
const FOOT = 0.03; // m: half the length of a wheel's print (its width, going sideways)
// Snow fallen since (arbitrary units: 1 = a few minutes of heavy snow): this
// much fills the deepest mark.
const FILL_RATE = 1 / 240;
const FILL = 1.3;
// Pressed this hard (times its share of the weight... or the whole
// weight) on first touching, a contact leaves a dent.
const DENT_LOAD = 2.5;
const SNOW_DEPTH = 0.04; // m, under a full cover
const MODEL_POINTS = 500; // points on the 3D model

/** How deep the lying snow is (m) for its cover (0-1). */
export function snowDepth(cover) {
  return cover > 0.01 ? SNOW_DEPTH * Math.min(1, cover) ** 1.35 : 0;
}

// What's under the snow: its colour (linear; pressed flat, and damp), and how
// much of the snow lies on it (1: a field's).
const BEDS = new Map([
  [SURFACES.piste, [0.62, 0.7, 0.8, 1]], // (hard, icy snow)
  [SURFACES.runway, [0.1, 0.11, 0.042, 0.85]],
  [SURFACES.pitch, [0.17, 0.145, 0.085, 0.8]],
  [SURFACES.pad, [0.2, 0.185, 0.16, 0.75]],
  [SURFACES.road, [0.062, 0.064, 0.068, 0.3]],
  [SURFACES.track, [0.17, 0.155, 0.13, 0.55]],
  [SURFACES.river, [0.17, 0.165, 0.15, 0.7]],
  [SURFACES.grass, [0.1, 0.105, 0.04, 0.95]],
  [SURFACES.rough, [0.115, 0.1, 0.045, 1.1]],
  [SURFACES.ice, [0.3, 0.38, 0.41, 0.6]], // (blown thin; its colour is worked out where it shows)
]);
const _bed = [0, 0, 0, 1];
/** [r, g, b, how much of the usual snow] at (x, z). (The same array each time.) */
export function bedAt(x, z) {
  let surface = iceNow() && iceTop(x, z) > heightAt(x, z) ? SURFACES.ice : bareSurfaceAt(x, z);
  // (In a ski area the tracks lie under the snow all winter.)
  if (LOCATION.data?.ski && (surface === SURFACES.road || surface === SURFACES.track)) surface = SURFACES.rough;
  const bed = BEDS.get(surface);
  // Blown thinner here and thicker there.
  const drift = surface === SURFACES.piste ? 0 : 0.13 * Math.sin(x * 0.83 + 1.3 * Math.sin(z * 0.41)) + 0.13 * Math.sin(z * 0.97 + 1.7 * Math.sin(x * 0.33 + 2));
  _bed[0] = bed[0];
  _bed[1] = bed[1];
  _bed[2] = bed[2];
  _bed[3] = bed[3] * (1 + drift);
  return _bed;
}
const _ice = {};
const MODEL_HALF = 0.03; // half the width of the groove each one leaves (m)
const _m = new Matrix4();
const _inv = new Matrix4();
const _p = new Vector3();
const _q = new Quaternion();
const _f = new Vector3();

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** A bank of pushed-up snow: up quickly from 0, falling away to 1. */
const bank = (t) => (t <= 0 || t >= 1 ? 0 : 6.75 * t * (1 - t) * (1 - t));

/**
 * Points spread over an aircraft's 3D model (src/aircraft/fileModel.js: root,
 * parts), leaving out the wheels and legs (their own tracks), the propeller
 * and any `broken` parts (ids): what of it can touch the snow.
 * @returns {{ p: Vector3, area: number }[]}
 */
export function modelPoints(model, broken = null) {
  const samples = [];
  if (!model?.root) return samples;
  const skip = new Set();
  for (const id of ['wheelL', 'wheelR', 'prop']) {
    for (const n of model.parts?.[id] ?? []) n.traverse((o) => skip.add(o));
  }
  for (const id of broken ?? []) {
    for (const n of model.parts?.[id] ?? []) n.traverse((o) => skip.add(o));
  }
  const root = model.root;
  // (A tail or nose wheel has a track of its own too.)
  root.traverse((o) => { if (/wheel/i.test(o.name)) o.traverse((c) => skip.add(c)); });
  root.updateMatrixWorld(true);
  _inv.copy(root.matrixWorld).invert();
  const meshes = [];
  root.traverse((o) => {
    if (!o.isMesh || skip.has(o) || o.userData.broken || !o.geometry?.attributes.position) return;
    if (o.material?.transparent && o.material.opacity < 0.5) return; // (prop discs, glows)
    meshes.push(o);
  });
  // Spread evenly over the surface (by area, not by vertices: a wing is
  // a few big triangles, a wheel hub hundreds of small ones), each point
  // standing for an equal share of it (area, m²: the flight model's drag
  // in snow, src/sim/aircraft.js setSnowPoints).
  const tris = [];
  let total = 0;
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  for (const o of meshes) {
    const pos = o.geometry.attributes.position;
    const idx = o.geometry.index;
    _m.multiplyMatrices(_inv, o.matrixWorld);
    const n = idx ? idx.count : pos.count;
    for (let i = 0; i + 2 < n; i += 3) {
      const at = (k) => (idx ? idx.getX(i + k) : i + k);
      a.fromBufferAttribute(pos, at(0)).applyMatrix4(_m);
      b.fromBufferAttribute(pos, at(1)).applyMatrix4(_m);
      c.fromBufferAttribute(pos, at(2)).applyMatrix4(_m);
      const area = b.clone().sub(a).cross(c.clone().sub(a)).length() / 2;
      if (!(area > 0)) continue;
      total += area;
      tris.push({ a: a.clone(), b: b.clone(), c: c.clone(), upto: total });
    }
  }
  if (!tris.length) return samples;
  let seed = 12345; // (the same points every time)
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const share = total / MODEL_POINTS;
  for (let i = 0; i < MODEL_POINTS; i++) {
    const target = ((i + rnd()) / MODEL_POINTS) * total;
    let lo = 0;
    let hi = tris.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tris[mid].upto < target) lo = mid + 1;
      else hi = mid;
    }
    const t = tris[lo];
    let u = rnd();
    let v = rnd();
    if (u + v > 1) {
      u = 1 - u;
      v = 1 - v;
    }
    const p = t.a.clone().addScaledVector(t.b.clone().sub(t.a), u).addScaledVector(t.c.clone().sub(t.a), v);
    samples.push({ p, area: share });
  }
  return samples;
}

export class SnowTracks {
  /**
   * @param {{ texel?: number, tiles?: number }} [opts]  metres a texel, and how many tiles to keep
   */
  constructor({ texel = 0.0125, tiles = 256 } = {}) {
    this.texel = texel;
    this.size = CORE * texel; // m along a tile
    this.max = tiles;
    // How pressed down (R) and pushed up (G) the snow is, 0-255.
    this.data = new Uint8Array(tiles * TILE * TILE * 2);
    const n = TILE / FAR;
    this.farData = new Uint8Array(tiles * n * n * 2);
    const array = (data, w) => {
      const t = new DataArrayTexture(data, w, w, tiles);
      t.format = RGFormat;
      t.type = UnsignedByteType;
      t.minFilter = t.magFilter = LinearFilter;
      t.needsUpdate = true;
      return t;
    };
    this.map = array(this.data, TILE);
    this.farMap = array(this.farData, n);
    this.tiles = new Map(); // by where they are: { key, ix, iz, layer, made, touched }
    this.free = Array.from({ length: tiles }, (_, i) => tiles - 1 - i);
    this.dirty = new Set();
    this.clock = 0;

    this.cover = 0;
    this.firm = 1; // how deep things sink in (less on a groomed strip)
    this.dt = 1 / 60;
    this.deep = { value: 0 }; // m: how deep the snow lies on a field
    this.fallen = { value: 0 }; // snow fallen so far (for filling in)
    this.state = new WeakMap(); // per thing pressing: where it last pressed
    this.reach = new WeakMap(); // per aircraft's points: how far out they go, and whether any are down
    this.mine = true; // (marks being made are the player's own, not another's)
    this.samples = []; // points on the 3D model (its own frame): { p }
    this.pressed = []; // where the contacts pressed this frame (x, z)
    this.seed = 4711;
    this.icy = false; // (the marks were made with ice about)
    this.mesh = this.#makeMesh();
  }

  /** How many tiles are in use. */
  get used() {
    return this.tiles.size;
  }

  #makeMesh() {
    const verts = (GRID + 1) ** 2;
    const geo = new BufferGeometry();
    const tiles = this.max;
    const uv = new Float32Array(tiles * verts * 2);
    const index = new Uint32Array(tiles * GRID * GRID * 6);
    for (let t = 0, k = 0; t < tiles; t++) {
      for (let j = 0; j <= GRID; j++) {
        for (let i = 0; i <= GRID; i++) {
          uv.set([(PAD + (CORE * i) / GRID) / TILE, (PAD + (CORE * j) / GRID) / TILE], (t * verts + j * (GRID + 1) + i) * 2);
        }
      }
      for (let j = 0; j < GRID; j++) {
        for (let i = 0; i < GRID; i++, k += 6) {
          const a = t * verts + j * (GRID + 1) + i;
          const b = a + GRID + 1;
          index.set([a, b, a + 1, a + 1, b, b + 1], k);
        }
      }
    }
    geo.setAttribute('position', new BufferAttribute(new Float32Array(tiles * verts * 3), 3));
    geo.setAttribute('normal', new BufferAttribute(new Float32Array(tiles * verts * 3), 3));
    geo.setAttribute('aMarkUv', new BufferAttribute(uv, 2));
    geo.setAttribute('aTile', new BufferAttribute(new Float32Array(tiles * verts * 2), 2)); // layer, snow fallen when made
    geo.setAttribute('aBed', new BufferAttribute(new Float32Array(tiles * verts * 4), 4)); // what's under it (bedAt)
    geo.setAttribute('aIce', new BufferAttribute(new Float32Array(tiles * verts * 2), 2)); // m from the bank, how far the ice reaches (iceAt)
    geo.setIndex(new BufferAttribute(index, 1));
    this.geo = geo;

    const mat = markSurface(addLandingShadows(addSnowCover(addCloudShadows(new MeshLambertMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    })), { sparkle: true })), this);
    const mesh = new Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.renderOrder = LAYER.snowMarks;
    mesh.visible = false;
    mesh.userData.kind = 'snowTracks';
    return mesh;
  }

  /** Remove every mark (the snow changed). */
  clear() {
    for (const t of [...this.tiles.values()]) this.#drop(t);
    this.state = new WeakMap();
    this.mesh.visible = false;
  }

  /** How deep the marks are (0-1) at (x, z), and how high the snow's pushed up. */
  at(x, z) {
    const ix = Math.floor(x / this.size);
    const iz = Math.floor(z / this.size);
    const t = this.tiles.get(`${ix},${iz}`);
    if (!t) return { deep: 0, pile: 0 };
    const i = PAD + Math.floor((x - ix * this.size) / this.texel);
    const j = PAD + Math.floor((z - iz * this.size) / this.texel);
    const o = (t.layer * TILE * TILE + j * TILE + i) * 2;
    const fill = (this.fallen.value - t.made) / FILL;
    return { deep: Math.max(0, this.data[o] / 255 - fill), pile: Math.max(0, this.data[o + 1] / 255 - fill) };
  }

  #rnd() {
    this.seed = (this.seed * 16807) % 2147483647;
    return this.seed / 2147483647;
  }

  /**
   * Something (`key`: a contact, a piece of wreckage) pressing into the snow
   * at (x, z): its groove carries on from where it last was.
   * @param {object} key
   * @param {number} half   half its width (m)
   * @param {number} depth  0-1
   * @param {number} [push]  how much snow it shoves aside (0-1)
   * @param {boolean} [soft]  rounded, to run into others beside it (a point on a wider thing)
   */
  press(key, x, z, half, depth, push = 1, soft = false) {
    if (!(this.cover > 0.01)) return;
    depth *= this.firm;
    const s = this.state.get(key);
    const d = s ? Math.hypot(x - s.x, z - s.z) : 0;
    if (!s || d > Math.max(0.5, 60 * this.dt)) {
      // Touching down (or moved a long way at once: reset, carried): start here.
      this.state.set(key, { x, z, half, depth });
      this.#groove(x, z, x, z, half, half, depth, depth, push, soft);
      return;
    }
    // (Not again for the same place, unless pressed in further.)
    if (d < this.texel * 0.6 && depth < s.depth + 0.04) return;
    this.#groove(s.x, s.z, x, z, s.half, half, s.depth, depth, push, soft);
    // Moving quickly it throws out crumbs of snow each side.
    const speed = d / this.dt;
    if (speed > 2.5 && this.#rnd() < d * push * Math.min(4, speed * 0.4)) {
      const side = (this.#rnd() < 0.5 ? -1 : 1) * (half + 0.025 + this.#rnd() ** 2 * (0.05 + 0.02 * speed));
      const back = this.#rnd();
      this.#lump(x + ((s.x - x) * back) - ((z - s.z) / d) * side, z + ((s.z - z) * back) + ((x - s.x) / d) * side);
    }
    s.x = x;
    s.z = z;
    s.half = half;
    s.depth = depth;
  }

  /** The 3D model of the player's aircraft. Again after parts break off (they're gone). */
  setModel(model) {
    for (const s of this.samples) this.lift(s);
    this.samples = modelPoints(model);
  }

  /** It's left the snow (its next touch starts a new groove). */
  lift(key) {
    this.state.delete(key);
  }

  /** A dent of radius r (m) at (x, z), depth 0-1: something hitting hard. */
  dent(x, z, r, depth = 1) {
    if (!(this.cover > 0.01)) return;
    depth *= this.firm;
    const turn = this.#rnd() * 6.283;
    this.#paint(x - r * 2, z - r * 2, x + r * 2, z + r * 2, (px, pz, out) => {
      const dx = px - x;
      const dz = pz - z;
      const a = Math.atan2(dz, dx) + turn;
      // (Never quite round, and the snow thrown further some ways than others.)
      const lobes = 0.5 * Math.sin(a * 3) + 0.5 * Math.sin(a * 5 + 1.7);
      const d = Math.hypot(dx, dz) / (r * (1 + 0.1 * lobes));
      out.deep = depth * (1 - smooth(0.45, 1.05, d));
      out.pile = depth * (0.65 + 0.35 * lobes) * bank((d - 0.85) / (0.75 + 0.25 * lobes));
    });
    for (let i = Math.round(4 + 60 * r); i > 0; i--) {
      const a = this.#rnd() * 6.283;
      const far = r * (1.4 + 2.2 * this.#rnd() ** 2);
      this.#lump(x + Math.cos(a) * far, z + Math.sin(a) * far);
    }
  }

  /** A crumb of snow thrown out, lying on the rest. */
  #lump(x, z) {
    const r = Math.max(this.texel * 1.1, 0.008 + 0.014 * this.#rnd() ** 2);
    const high = 0.35 + 0.45 * this.#rnd();
    this.#paint(x - r, z - r, x + r, z + r, (px, pz, out) => {
      out.deep = 0;
      out.pile = high * (1 - smooth(0.2, 1, Math.hypot(px - x, pz - z) / r));
    });
  }

  /** Pressed along a line, from one width and depth to another. */
  #groove(x0, z0, x1, z1, h0, h1, d0, d1, push, soft) {
    const dx = x1 - x0;
    const dz = z1 - z0;
    const L2 = dx * dx + dz * dz;
    const edge = this.texel * 1.7;
    const wide = Math.min(0.045, 0.012 + 1.6 * Math.max(h0, h1)); // of the bank (a narrow wheel shoves little aside)
    const reach = Math.max(h0, h1) + wide;
    this.#paint(Math.min(x0, x1) - reach, Math.min(z0, z1) - reach, Math.max(x0, x1) + reach, Math.max(z0, z1) + reach, (px, pz, out) => {
      const t = L2 > 1e-9 ? Math.min(1, Math.max(0, ((px - x0) * dx + (pz - z0) * dz) / L2)) : 0;
      const ax = px - x0 - t * dx;
      const az = pz - z0 - t * dz;
      const d2 = ax * ax + az * az;
      out.deep = out.pile = 0;
      if (d2 >= reach * reach) return; // (a corner: most of a slanting one's rectangle)
      const d = Math.sqrt(d2);
      const half = h0 + (h1 - h0) * t;
      const depth = d0 + (d1 - d0) * t;
      // Steep sides, a slightly rounded bottom.
      if (d < half + edge) out.deep = depth * (1 - smooth(soft ? half * 0.35 : half - edge * 0.8, half + edge, d)) * (1 - 0.18 * Math.min(1, d2 / (half * half)));
      out.pile = push * depth * bank((d - half + edge * 0.3) / wide);
    });
  }

  /**
   * Work the snow over a rectangle (m): `shape` gives how pressed and piled
   * each spot is, and the deepest (or highest) mark there stays.
   */
  #paint(x0, z0, x1, z1, shape) {
    const { size, texel, data } = this;
    const over = PAD * texel;
    const out = { deep: 0, pile: 0 };
    for (let iz = Math.floor((z0 - over) / size); iz <= Math.floor((z1 + over) / size); iz++) {
      for (let ix = Math.floor((x0 - over) / size); ix <= Math.floor((x1 + over) / size); ix++) {
        let tile = this.tiles.get(`${ix},${iz}`);
        const ox = ix * size - (PAD - 0.5) * texel; // the first texel's middle
        const oz = iz * size - (PAD - 0.5) * texel;
        const i0 = Math.max(0, Math.ceil((x0 - ox) / texel));
        const i1 = Math.min(TILE - 1, Math.floor((x1 - ox) / texel));
        const j0 = Math.max(0, Math.ceil((z0 - oz) / texel));
        const j1 = Math.min(TILE - 1, Math.floor((z1 - oz) / texel));
        for (let j = j0; j <= j1; j++) {
          for (let i = i0; i <= i1; i++) {
            shape(ox + i * texel, oz + j * texel, out);
            const r = Math.min(255, Math.round(out.deep * 255));
            const g = Math.min(255, Math.round(out.pile * 255));
            if (r <= 0 && g <= 0) continue;
            tile ??= this.#add(ix, iz);
            tile.mine ||= this.mine;
            const o = (tile.layer * TILE * TILE + j * TILE + i) * 2;
            // (Already deeper, and higher: most of a slide's points follow others.)
            if (tile.touched === this.clock && r <= data[o] && g <= data[o + 1]) continue;
            if (tile.touched !== this.clock) this.#touch(tile);
            if (r > data[o]) data[o] = r;
            if (g > data[o + 1]) data[o + 1] = g;
          }
        }
      }
    }
  }

  /** A tile about to change: its marks as filled in as they are by now. */
  #touch(tile) {
    tile.touched = this.clock;
    this.dirty.add(tile);
    const fill = Math.round(((this.fallen.value - tile.made) / FILL) * 255);
    if (fill < 1) return;
    const from = tile.layer * TILE * TILE * 2;
    for (let o = from; o < from + TILE * TILE * 2; o++) this.data[o] = Math.max(0, this.data[o] - fill);
    this.#made(tile);
  }

  /** Its vertices' layer, and the snow fallen when its marks were as stored. */
  #made(tile) {
    tile.made = this.fallen.value;
    const at = this.geo.attributes.aTile;
    const verts = (GRID + 1) ** 2;
    for (let v = tile.layer * verts; v < (tile.layer + 1) * verts; v++) at.setXY(v, tile.layer, tile.made);
    at.needsUpdate = true;
  }

  /**
   * A new tile, in place of the longest untouched if there's no room: one
   * only others have marked, unless the player's own take up over half.
   */
  #add(ix, iz) {
    if (!this.free.length) {
      let old = null;
      let other = null;
      let mine = 0;
      for (const t of this.tiles.values()) {
        if (!old || t.touched < old.touched) old = t;
        if (t.mine) mine++;
        else if (!other || t.touched < other.touched) other = t;
      }
      this.#drop(mine <= this.max / 2 && other ? other : old);
    }
    const layer = this.free.pop();
    const tile = { key: `${ix},${iz}`, ix, iz, layer, made: 0, touched: this.clock, mine: false };
    this.data.fill(0, layer * TILE * TILE * 2, (layer + 1) * TILE * TILE * 2);
    this.#made(tile);
    this.dirty.add(tile);
    this.tiles.set(tile.key, tile);
    // Its neighbours' marks run a little way into it.
    for (let b = -1; b <= 1; b++) {
      for (let a = -1; a <= 1; a++) {
        const from = (a || b) && this.tiles.get(`${ix + a},${iz + b}`);
        if (from) this.#share(from, tile, a, b);
      }
    }
    // Lie it on the ground, or the ice.
    const { position, normal, aBed, aIce } = this.geo.attributes;
    let v = layer * (GRID + 1) ** 2;
    for (let j = 0; j <= GRID; j++) {
      for (let i = 0; i <= GRID; i++, v++) {
        const x = (ix + i / GRID) * this.size;
        const z = (iz + j / GRID) * this.size;
        let y = heightAt(x, z);
        normalAt(x, z, _p);
        const ice = iceNow() ? iceAt(x, z, _ice) : null;
        aIce.setXY(v, ice ? Math.max(-3, ice.inside) : -3, ice ? ice.reach : 0);
        // (The sheet as it's drawn: ice.js. Past its edge none of this shows.)
        if (ice && ice.inside > 0 && ice.level + RAISED > y) {
          y = ice.level + RAISED;
          _p.set(0, 1, 0);
        }
        position.setXYZ(v, x, y + LIFT, z);
        normal.setXYZ(v, _p.x, _p.y, _p.z);
        aBed.setXYZW(v, ...bedAt(x, z));
      }
    }
    position.needsUpdate = true;
    normal.needsUpdate = true;
    aBed.needsUpdate = true;
    aIce.needsUpdate = true;
    return tile;
  }

  /** Copy what a tile (a, b) tiles away knows of this one's ground. */
  #share(from, to, a, b) {
    const range = (d) => [Math.max(0, d * CORE), Math.min(TILE, TILE + d * CORE)];
    const [i0, i1] = range(a);
    const [j0, j1] = range(b);
    const fill = Math.round(((this.fallen.value - from.made) / FILL) * 255);
    for (let j = j0; j < j1; j++) {
      for (let i = i0; i < i1; i++) {
        const o = (to.layer * TILE * TILE + j * TILE + i) * 2;
        const f = (from.layer * TILE * TILE + (j - b * CORE) * TILE + i - a * CORE) * 2;
        this.data[o] = Math.max(this.data[o], this.data[f] - fill, 0);
        this.data[o + 1] = Math.max(this.data[o + 1], this.data[f + 1] - fill, 0);
      }
    }
  }

  #drop(tile) {
    this.tiles.delete(tile.key);
    this.dirty.delete(tile);
    this.free.push(tile.layer);
    // (Nothing left to draw: all its corners in one place.)
    const { position } = this.geo.attributes;
    const verts = (GRID + 1) ** 2;
    position.array.fill(0, tile.layer * verts * 3, (tile.layer + 1) * verts * 3);
    position.needsUpdate = true;
  }

  /** Send the changed tiles to be drawn, and their small copies. */
  #send() {
    if (!this.dirty.size) return;
    const n = TILE / FAR;
    for (const t of this.dirty) {
      const base = t.layer * TILE * TILE;
      for (let j = 0; j < n; j++) {
        for (let i = 0; i < n; i++) {
          let r = 0;
          let g = 0;
          for (let v = j * FAR; v < (j + 1) * FAR; v++) {
            for (let u = i * FAR; u < (i + 1) * FAR; u++) {
              const o = (base + v * TILE + u) * 2;
              r += this.data[o];
              g += this.data[o + 1];
            }
          }
          const o = (t.layer * n * n + j * n + i) * 2;
          this.farData[o] = r / (FAR * FAR);
          this.farData[o + 1] = g / (FAR * FAR);
        }
      }
      this.map.addLayerUpdate(t.layer);
      this.farMap.addLayerUpdate(t.layer);
    }
    this.dirty.clear();
    this.map.needsUpdate = true;
    this.farMap.needsUpdate = true;
    this.mesh.visible = true;
  }

  /**
   * Every frame, after the flight model has moved.
   * @param {object} aircraft  flight model (position, orientation, contacts, mass)
   * @param {number} dt
   * @param {{ cover: number, falling: number }} snow
   * @param {object[]} [debris]  pieces broken off (src/view/debris.js items: touch, thud)
   * @param {number} [firm]  how deep things sink in (1; less where it's groomed)
   * @param {{ aircraft: object, samples: object[], firm: number }[]} [others]  AI flyers (samples: modelPoints)
   */
  update(aircraft, dt, snow, debris = [], firm = 1, others = []) {
    this.cover = snow.cover;
    this.deep.value = snowDepth(snow.cover);
    this.firm = firm;
    this.dt = Math.max(dt, 1e-3);
    this.clock++;
    this.fallen.value += snow.falling * dt * FILL_RATE;
    // (Frozen or thawed since: what they lay on has gone.)
    if (this.icy !== iceNow() > 0) {
      this.icy = !this.icy;
      if (this.used) this.clear();
    }
    if (!(snow.cover > 0.01)) {
      // No snow: nothing to leave marks in (and none left from before).
      if (this.used) this.clear();
      return;
    }
    if (aircraft) this.#plane(aircraft, this.samples);
    // Wreckage: a groove where each piece slides or rolls, a dent where it lands hard.
    for (const it of debris) {
      if (it.thud) {
        this.dent(it.thud.x, it.thud.z, it.markHalf * 1.8, 0.9);
        it.thud = null;
      }
      if (it.touch) this.press(it, it.touch.x, it.touch.z, it.markHalf, this.#sunk(0.7, it.touch.x, it.touch.z));
      else this.lift(it);
    }
    this.mine = false;
    for (const o of others) {
      this.firm = o.firm;
      this.#plane(o.aircraft, o.samples);
    }
    this.mine = true;
    this.#send();
  }

  /** Sinking `m` (as a share of a full field's depth) into the snow at (x, z), as a share of what's there. */
  #sunk(m, x, z) {
    return Math.min(1, m / Math.max(0.05, (this.deep.value / SNOW_DEPTH) * bedAt(x, z)[3]));
  }

  /** What an aircraft presses into the snow: its wheels and skids, then the rest of it. */
  #plane(aircraft, samples) {
    _q.copy(aircraft.orientation);
    const weight = (aircraft.mass || 1) * 9.81;
    const model = samples.length > 0;
    this.pressed.length = 0;
    for (const c of aircraft.contacts) {
      // (With the 3D model, the airframe's own points leave its marks.)
      if (c.type === 'prop' || (model && c.type === 'hard') || !c.onGround || aircraft.held) {
        this.lift(c);
        continue;
      }
      _p.copy(c.pos).applyQuaternion(_q).add(aircraft.position);
      let half = (c.trackWidth ?? WIDTH[c.type] ?? 0.04) / 2;
      const press = c.load / weight;
      const s = this.state.get(c);
      // Touching down hard: a dent first.
      if (!s && press > DENT_LOAD) this.dent(_p.x, _p.z, half * 2.2, 1);
      // Sliding sideways a wheel scrapes its whole print's length.
      if (s && c.type === 'wheel') {
        const dx = _p.x - s.x;
        const dz = _p.z - s.z;
        const d = Math.hypot(dx, dz);
        _f.set(1, 0, 0).applyQuaternion(_q).setY(0).normalize();
        if (d > this.texel * 0.6) half += Math.max(0, Math.min(FOOT, half * 2.5) - half) * Math.min(1, Math.abs(dx * _f.z - dz * _f.x) / d);
      }
      // Deeper the harder it's pressed (its share of the weight, or more).
      this.press(c, _p.x, _p.z, half, this.#sunk(Math.min(1, Math.max(0.35, 0.35 + press * 0.9)), _p.x, _p.z));
      this.pressed.push(_p.x, _p.z, half);
    }
    // The rest of the airframe: any point down in the snow.
    const deep = snowDepth(this.cover);
    let far = this.reach.get(samples);
    if (!far) this.reach.set(samples, (far = { radius: samples.reduce((m, s) => Math.max(m, s.p.length()), 0), low: false }));
    // (Flying: none of them near it.)
    const low = aircraft.position.y - footingAt(aircraft.position.x, aircraft.position.z) < far.radius + deep + 0.5;
    if (!low && !far.low) return;
    far.low = low;
    for (const s of samples) {
      if (aircraft.held) {
        this.lift(s);
        continue;
      }
      _p.copy(s.p).applyQuaternion(_q).add(aircraft.position);
      const over = _p.y - footingAt(_p.x, _p.z);
      if (over >= deep * 1.4) { // (clear of the deepest drift)
        this.lift(s);
        continue;
      }
      const lies = deep * bedAt(_p.x, _p.z)[3];
      const under = lies - over;
      if (under <= 0 || this.#nearPressed(_p.x, _p.z)) {
        this.lift(s);
        continue;
      }
      const into = Math.min(1, under / lies);
      this.press(s, _p.x, _p.z, MODEL_HALF, 0.35 + 0.65 * Math.sqrt(into), 0.3 + 0.6 * into, true);
    }
  }

  /** Within a contact's own track this frame (no second groove over it). */
  #nearPressed(x, z) {
    const P = this.pressed;
    for (let i = 0; i < P.length; i += 3) {
      const r = P[i + 2] + MODEL_HALF;
      if ((x - P[i]) ** 2 + (z - P[i + 1]) ** 2 < r * r) return true;
    }
    return false;
  }
}

/**
 * The marks' surface, on the material of the snow round them: how it leans
 * and is shaded where it's pressed in or pushed up (nothing elsewhere).
 */
function markSurface(material, tracks) {
  const prev = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => `${key}|snowMarks`;
  material.onBeforeCompile = (shader, renderer) => {
    prev.call(material, shader, renderer);
    Object.assign(shader.uniforms, {
      uMarks: { value: tracks.map },
      uMarksFar: { value: tracks.farMap },
      uFallen: tracks.fallen,
      uDeep: tracks.deep,
      uTexel: { value: tracks.texel },
      ...iceUniforms,
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aMarkUv;\nattribute vec2 aTile;\nattribute vec4 aBed;\nattribute vec2 aIce;\nvarying vec2 vIce;\nvarying vec4 vBed;\nvarying vec2 vMarkUv;\nflat out vec2 vTile;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMarkUv = aMarkUv;\nvBed = aBed;\nvIce = aIce;\nvTile = aTile;');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', /* glsl */ `
        uniform sampler2DArray uMarks;
        uniform sampler2DArray uMarksFar;
        uniform float uFallen;
        uniform float uTexel;
        varying vec2 vMarkUv;
        flat in vec2 vTile;
        varying vec4 vBed;
        uniform float uDeep;
        varying vec2 vIce; // (m from the bank; how far out the ice comes at its most)
        uniform float uIce;
        ${ICE_GLSL}
        #define THICK (uDeep * vBed.a) // m of snow here
        #define SINK (0.88 * THICK) // the deepest mark
        #define PILE (0.45 * min(THICK, 0.045)) // the highest bank
        // Pressed in and pushed up (0-1), less what's since fallen in them;
        // from the small copy far off.
        vec2 markAt(vec2 at, float far) {
          vec2 m = far < 1.0 ? textureLod(uMarks, vec3(at, vTile.x), 0.0).rg : vec2(0.0);
          if (far > 0.0) m = mix(m, textureLod(uMarksFar, vec3(at, vTile.x), 0.0).rg, far);
          return max(vec2(0.0), m - max(0.0, uFallen - vTile.y) / ${FILL.toFixed(2)});
        }
        float markHeight(vec2 m, float rough) {
          return PILE * rough * m.y * (1.0 - smoothstep(0.0, 0.3, m.x)) - SINK * m.x;
        }
        void main() {`)
      .replace('#include <map_fragment>', /* glsl */ `
        vec2 mkAt = vMarkUv;
        float mkPerM = 1.0 / (${TILE.toFixed(1)} * uTexel); // of the tile, a metre
        float mkPx = max(length(dFdx(vSnowWorld.xz)), length(dFdy(vSnowWorld.xz))) / uTexel; // texels a pixel
        float mkFar = smoothstep(2.0, 6.0, mkPx);
        vec2 mk = markAt(mkAt, mkFar);
        // Down in a groove is further along the line of sight.
        vec3 mkEye = normalize(cameraPosition - vSnowWorld);
        mkAt -= mkEye.xz / max(mkEye.y, 0.6) * 0.5 * SINK * mk.x * (1.0 - mkFar) * mkPerM;
        float mkStep = clamp(mkPx * 0.5, 1.0, 3.0) / ${TILE.toFixed(1)};
        vec2 mkL = markAt(mkAt - vec2(mkStep, 0.0), mkFar), mkR = markAt(mkAt + vec2(mkStep, 0.0), mkFar);
        vec2 mkU = markAt(mkAt - vec2(0.0, mkStep), mkFar), mkD = markAt(mkAt + vec2(0.0, mkStep), mkFar);
        mk = 0.25 * (mkL + mkR + mkU + mkD);
        if (max(mk.x, mk.y) < 0.012) discard;
        // Pushed-up snow is all lumps.
        float mkRough = 0.35 + 1.3 * snNoise(vSnowWorld.xz / 0.055 + 3.0);`)
      .replace('#include <lights_lambert_fragment>', /* glsl */ `
        float mkSun = 1.0;
        {
          float near = 1.0 - mkFar;
          vec2 g = vec2(markHeight(mkR, mkRough) - markHeight(mkL, mkRough), markHeight(mkD, mkRough) - markHeight(mkU, mkRough)) * mkPerM / (2.0 * mkStep);
          float loose = mk.y * (1.0 - smoothstep(0.0, 0.3, mk.x));
          g += near * (0.9 * loose * snSlope(vSnowWorld.xz / 0.03) + 0.12 * mk.x * snSlope(vSnowWorld.xz / 0.017));
          g /= 1.0 + 0.55 * length(g); // (crumbled, not cliffs)
          // On ice: the snow that lies there, on the flat (ice.js).
          float mkIce = smoothstep(-0.05, 0.05, vIce.x) * step(0.001, uIce);
          vec3 mkIceCol = vec3(0.0);
          if (mkIce > 0.0) {
            float in_ = iceIn(vIce), wide = iceWide(vIce);
            vec2 lies = iceSnowOn(vSnowWorld, in_, wide);
            snowMask = mix(snowMask, lies.y, mkIce);
            diffuseColor.rgb = mix(diffuseColor.rgb, snowColour(vSnowWorld.xz, lies.x), mkIce);
            normal = normalize(mix(normal, nonPerturbedNormal, mkIce));
            mkIceCol = iceColour(vSnowWorld.xz, in_, wide).rgb;
          }
          // (Pressed smooth in the bottom.)
          normal = normalize(mix(normal, nonPerturbedNormal, 0.5 * mk.x));
          vec3 mkLean = mat3(viewMatrix) * vec3(-g.x, 0.0, -g.y);
          normal = normalize(normal + mkLean - normal * dot(mkLean, normal));
          // Less sky reaches the bottom of a narrow groove than of a wide
          // trough; pressed snow is denser, a little bluer.
          float round = markAt(mkAt, 1.0).x;
          float shut = clamp(1.15 * mk.x - 0.55 * round, 0.0, 1.0);
          diffuseColor.rgb *= mix(vec3(1.0), vec3(0.72, 0.81, 0.93), smoothstep(0.0, 0.6, mk.x)) * (1.0 - 0.3 * shut);
          // Where hardly any is left under it, what it lay on shows: first
          // the tops of the grass or stones, then all of it.
          float grit = 0.6 * snNoise(vSnowWorld.xz / 0.021 + 7.0) + 0.4 * snNoise(vSnowWorld.xz / 0.009);
          grit = mix(0.5, grit, near);
          float left = THICK * (1.0 - mk.x) * (1.0 + 0.5 * (snNoise(vSnowWorld.xz / 0.19 + 11.0) - 0.5));
          left *= mix(1.0, smoothstep(0.35, 1.0, snowMask), mkIce); // (thinning out round a bare patch of ice)
          float bare = smoothstep(0.03, 0.2, mk.x) * (1.0 - smoothstep(0.0015, 0.009, left + 0.008 * (grit - 0.5)));
          vec3 bed = mix(vBed.rgb * (0.55 + 0.9 * grit), mkIceCol * (0.9 + 0.2 * grit), mkIce);
          diffuseColor.rgb = mix(diffuseColor.rgb, bed, bare);
          diffuseColor.a = max(snowMask, bare * step(0.02, snowMask)) * smoothstep(0.012, 0.09, max(mk.x, mk.y));
          // (A road's snow is mostly cleared: little to push up beside it.)
          diffuseColor.a *= mix(1.0, smoothstep(0.15, 0.6, vBed.a), smoothstep(0.0, 0.05, mk.y) * (1.0 - smoothstep(0.02, 0.12, mk.x)));
          #if NUM_DIR_LIGHTS > 0
          // The near side of a groove shades the bottom from a low sun.
          if (near > 0.0) {
            vec3 ray = inverseTransformDirection(directionalLights[0].direction, viewMatrix);
            float flatly = max(length(ray.xz), 1e-3);
            float here = markHeight(mk, mkRough), shade = 0.0;
            for (int i = 1; i <= 5; i++) {
              float go = float(i) * ${(PAD / 5.5).toFixed(3)} * uTexel;
              float over = markHeight(markAt(mkAt + ray.xz / flatly * go * mkPerM, 0.0), mkRough) - here - go * ray.y / flatly;
              shade = max(shade, smoothstep(0.0, 0.013, over) * (1.1 - 0.17 * float(i))); // (fading out: no hard end to it)
            }
            mkSun -= 0.7 * shade * near;
          }
          #endif
        }
        #include <lights_lambert_fragment>`)
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse *= mkSun;');
  };
  return material;
}
