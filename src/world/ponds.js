// The lakes and ponds of a real site: their bed and banks, finer than the
// terrain grid (which leaves them out: ground.js), and the map of their shores
// for shaders. The shape is src/sim/ponds.js's, as the physics has it.
import { BufferGeometry, Color, DataTexture, DataUtils, Float32BufferAttribute, Group, HalfFloatType, LinearFilter, Mesh, MeshLambertMaterial, RedFormat, Vector3, Vector4 } from 'three';
import { BANK, FLAT, REACH, STEP, lakes } from '../sim/ponds.js';
import { TERRAIN_SIZE, gridIndex, gridSurfaceAt, heightAt, nearestLake, normalAt, pondMaps } from '../sim/terrain.js';
import { addCloudShadows } from './clouds.js';
import { addGroundDetail, groundTint } from './ground.js';
import { addTurfRelief } from './relief.js';
import { addSnowCover } from './snow.js';

let uniforms = null;

/** GLSL: pondShore(vec2 p), m from the nearest water's edge (negative in it; at most REACH). Needs withPonds. */
export const PONDS_GLSL = /* glsl */ `
uniform sampler2D pondMap; uniform vec4 pondBox;
float pondShore(vec2 p) {
  vec2 uv = (p - pondBox.xy) * pondBox.zw;
  return any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0))) ? ${REACH}.0 : texture2D(pondMap, uv).r;
}`;

/** Add the shores' map to a shader about to be compiled. */
export function withPonds(shader) {
  if (!uniforms) {
    const maps = pondMaps();
    const x0 = Math.min(...maps.map((m) => m.x0)), z0 = Math.min(...maps.map((m) => m.z0));
    const w = Math.max(...maps.map((m) => (m.x0 - x0) / STEP + m.w)), h = Math.max(...maps.map((m) => (m.z0 - z0) / STEP + m.h));
    const all = new Float32Array(w * h).fill(REACH);
    for (const m of maps) for (let j = 0; j < m.h; j++) for (let i = 0; i < m.w; i++) {
      const k = (j + (m.z0 - z0) / STEP) * w + i + (m.x0 - x0) / STEP;
      all[k] = Math.min(all[k], m.d[j * m.w + i]);
    }
    const map = new DataTexture(Uint16Array.from(all, (v) => DataUtils.toHalfFloat(v)), w, h, RedFormat, HalfFloatType);
    map.minFilter = map.magFilter = LinearFilter;
    map.needsUpdate = true;
    uniforms = { pondMap: { value: map }, pondBox: { value: new Vector4(x0 - STEP / 2, z0 - STEP / 2, 1 / (w * STEP), 1 / (h * STEP)) } };
  }
  Object.assign(shader.uniforms, uniforms);
}

const FINE = 2; // m: the bank's squares
const BLOCK = 16; // m: the flat bottom's
const LIP = 0.03; // m: the bank lies this far over the ground where it runs out

/** f(x, z, nearest, furthest) for each BLOCK by a lake: how far from its shore it gets. */
function blocks({ x0, z0, w, h, d }, f) {
  const n = BLOCK / STEP;
  for (let j = 0; j < h - 1; j += n) for (let i = 0; i < w - 1; i += n) {
    let [near, far] = [Infinity, -Infinity];
    for (let b = j; b <= Math.min(h - 1, j + n); b++) for (let a = i; a <= Math.min(w - 1, i + n); a++) {
      near = Math.min(near, d[b * w + a]);
      far = Math.max(far, d[b * w + a]);
    }
    f(x0 + i * STEP, z0 + j * STEP, near, far);
  }
}

/** The beds and banks, a mesh for each lake; null where there are none. */
export function makePondBeds(texture) {
  if (!lakes?.length) return null;
  const mat = addSnowCover(addCloudShadows(addTurfRelief(addGroundDetail(new MeshLambertMaterial({ map: texture, vertexColors: true }), { alpine: true, pond: true }))), { sparkle: true });
  const group = new Group();
  const [tint, normal] = [new Color(), new Vector3()];
  for (const lake of pondMaps()) {
    const [pos, nor, uv, col, wet, index] = [[], [], [], [], [], []];
    const known = new Map();
    const corner = (x, z) => {
      const key = x * 65536 + z;
      let k = known.get(key);
      if (k === undefined) {
        const out = nearestLake(x, z)?.d ?? REACH;
        const y = heightAt(x, z) + LIP * Math.min(1, Math.max(0, out - BANK + 1));
        known.set(key, k = pos.length / 3);
        pos.push(x, y, z);
        nor.push(...normalAt(x, z, normal));
        uv.push(0.5 + x / TERRAIN_SIZE, 0.5 - z / TERRAIN_SIZE);
        col.push(...groundTint(x, z, y, tint));
        wet.push(out < 0 ? lake.level - y : 0);
      }
      return k;
    };
    const square = (x, z, size) => {
      const [a, b, c, d] = [corner(x, z), corner(x, z + size), corner(x + size, z), corner(x + size, z + size)];
      index.push(a, b, c, c, b, d);
    };
    blocks(lake, (x, z, near, far) => {
      if (far < -FLAT) { square(x, z, BLOCK); return; }
      if (near > REACH - 2) return;
      for (let i = 0; i < BLOCK; i += FINE) for (let j = 0; j < BLOCK; j += FINE) {
        const [px, pz] = [x + i, z + j];
        const at = [[px, pz], [px + FINE, pz], [px, pz + FINE], [px + FINE, pz + FINE]];
        // (Past the bank, only where the grid's ground is too low.)
        if (at.every(([a, b]) => (nearestLake(a, b)?.d ?? REACH) >= BANK && heightAt(a, b) - gridSurfaceAt(a, b) < 0.01)) continue;
        square(px, pz, FINE);
      }
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new Float32BufferAttribute(col, 3));
    g.setAttribute('wet', new Float32BufferAttribute(wet, 1));
    g.setIndex(index);
    const mesh = new Mesh(g, mat);
    mesh.receiveShadow = true;
    mesh.userData.kind = 'terrain';
    group.add(mesh);
  }
  group.userData.perfPart = 'Ground';
  return group;
}

/** The water's own surface: squares over all of it, the shader cutting it at the shore. { pos, index } */
export function pondSheets() {
  const [pos, index] = [[], []];
  for (const lake of pondMaps()) blocks(lake, (x, z, near) => {
    if (near > 1) return;
    const k = pos.length / 3;
    pos.push(x, lake.level, z, x, lake.level, z + BLOCK, x + BLOCK, lake.level, z, x + BLOCK, lake.level, z + BLOCK);
    index.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
  });
  return { pos, index };
}

/** Whether a corner of the terrain grid (`n` each way) is one the banks meet the ground on: keep(ix, iz) for groundTiles. Null without lakes. */
export function byPonds(n) {
  if (!lakes) return null;
  const kept = new Set();
  for (const { x0, z0, w, h, d } of pondMaps()) for (let k = 0; k < d.length; k++) {
    if (Math.abs(d[k]) > REACH / 2) continue;
    const i = Math.floor(gridIndex(x0 + (k % w) * STEP)), j = Math.floor(gridIndex(z0 + Math.floor(k / w) * STEP));
    for (const c of [j * n + i, j * n + i + 1, (j + 1) * n + i, (j + 1) * n + i + 1]) kept.add(c);
  }
  return (ix, iz) => kept.has(iz * n + ix);
}
