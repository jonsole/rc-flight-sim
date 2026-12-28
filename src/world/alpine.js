// Alpine ground (LOCATION.layout.alpine: from `from` m above the field up).
//
// The aerial photo gives a mountainside its broad colours and says where the
// woods are; at over a metre a pixel it's a blur from a model plane. Over it
// goes what a mountain meadow is made of: lush hollows and dry, tawny
// fescue, dark patches of dwarf heath, a scanned meadow's own mottling, the
// little steps that grazing cattle tread along the contours of steep slopes,
// and stony ground where the turf has slid. Woods get the grain of their
// treetops.
//
// Near you, off the pistes, there are also boulders and bushes of alpenrose
// standing in it (AlpineScatter).
import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, IcosahedronGeometry, InstancedMesh, MeshLambertMaterial, Object3D, Vector3,
} from 'three';
import { onStrip } from '../sim/skiLaunch.js';
import { LOCATION, inField, worldToClub } from '../sim/location.js';
import { heightAt, normalAt, RUNWAY } from '../sim/terrain.js';
import { roadAt } from '../sim/routes.js';
import { noise3, rng } from '../sim/treeShapes.js';
import { insideFootprint } from '../sim/buildings.js';
import { addCloudShadows } from './clouds.js';
import { addSnowCover, snowUniforms } from './snow.js';
import { SCAN } from './scans.js';

/**
 * GLSL functions for alpineGround (outside main). drift(): the turf's picture
 * with no repeat to it, however many times over it's laid: at each place one
 * of many shifted copies, one running into the next (after Inigo Quilez's
 * texture repetition).
 */
export const ALPINE_GLSL = /* glsl */ `
  // (dx, dz: how uv changes from pixel to pixel, so it can be left out where it won't show.)
  vec3 drift(sampler2D map, vec2 uv, vec2 du, vec2 dv) {
    float k = 9.0 * (0.7 * gNoise(uv * 0.83 + 3.7) + 0.3 * gNoise(uv * 2.1 + 11.0));
    float i = floor(k), f = k - i;
    vec3 a = textureGrad(map, uv + sin(vec2(3.0, 7.0) * i) * 7.3, du, dv).rgb;
    vec3 b = textureGrad(map, uv + sin(vec2(3.0, 7.0) * (i + 1.0)) * 7.3, du, dv).rgb;
    return mix(a, b, smoothstep(0.2, 0.8, f - 0.2 * (a.b - b.b)));
  }`;

/** GLSL for addGroundDetail (ground.js), on its colour `g`; null on low land. */
export function alpineGround() {
  const from = LOCATION.layout.alpine?.from;
  if (from === undefined) return null;
  return /* glsl */ `
        alpK = smoothstep(${from.toFixed(1)}, ${(from + 40).toFixed(1)}, vGroundWorld.y);
        if (alpK > 0.0) {
          vec3 wn = normalize(mix(normalize((vec4(vNormal, 0.0) * viewMatrix).xyz), farN, farK));
          float steep = length(wn.xz) / max(wn.y, 0.2); // (1: 45 degrees)
          float lum = dot(g, vec3(0.2126, 0.7152, 0.0722));
          float top = max(g.r, max(g.g, g.b));
          float colourful = (top - min(g.r, min(g.g, g.b))) / max(top, 1e-3);
          // What the photo shows: turf (not grey rock or a track), or woods.
          float wood = 1.0 - smoothstep(0.035, 0.075, lum);
          {
            // Woods across the valley under snow: thick here and thin there,
            // spruce darker than beech, each stand its own, down to clumps
            // of crowns where they can be seen.
            float away = length(vGroundWorld - cameraPosition);
            farLook = alpK * max(farK, 0.85 * smoothstep(450.0, 1300.0, away));
            float res = max(length(dFdx(p)), length(dFdy(p)));
            // (Each part of all this is left out where it wouldn't show: it's
            // most of the picture, and the dearest thing in it.)
            if (farLook * wood > 0.0) {
            float stand = 0.55 * (gNoise(p / 310.0 + 1.7) - 0.5) + 0.6 * (gNoise(p / 97.0 + 4.1) - 0.5)
              + 0.8 * (gNoise(p / 34.0 + 8.3) - 0.5) * (1.0 - smoothstep(12.0, 34.0, res))
              + 1.0 * (gNoise(p / 11.0 + 2.9) - 0.5) * (1.0 - smoothstep(4.0, 11.0, res));
            farWood = farLook * wood * clamp(0.70 + 0.9 * stand + 7.0 * (0.034 - lum), 0.12, 1.0);
            }
          }
          alpMeadow = alpK * smoothstep(0.17, 0.33, colourful) * (1.0 - wood);

          // Broad and middling patches, pulled about so nothing repeats.
          vec2 pull = 11.0 * vec2(gNoise(p / 27.0), gNoise(p / 27.0 + 7.0));
          vec2 ax = dFdx(p), ay = dFdy(p);
          // Metres to a pixel. Where a patch is only a few pixels the next
          // size up takes its place: small ones side by side by the hundred
          // are a weave, not a hillside.
          float mpp = sqrt(length(ax) * length(ay));
          float far1 = smoothstep(0.10, 0.45, mpp), far2 = smoothstep(0.35, 1.6, mpp), far3 = smoothstep(1.5, 6.0, mpp);
          vec2 px = dFdx(pull), py = dFdy(pull);
          vec3 wide = drift(turfRelief, (p + 3.0 * pull) / 211.0, (ax + 3.0 * px) / 211.0, (ay + 3.0 * py) / 211.0);
          vec3 broad = drift(turfRelief, (p.yx + 5.0 * pull) / 970.0, (ax.yx + 5.0 * px) / 970.0, (ay.yx + 5.0 * py) / 970.0);
          vec3 mid = mix(texture2D(turfRelief, (p.yx + pull) / 53.0).rgb, wide, far2);
          vec3 small = mix(texture2D(turfRelief, (p - pull.yx) / 14.0).rgb, mid, far1);
          wide = mix(wide, broad, 0.35 + 0.65 * far3);
          // The scanned meadow, twice over, turned and at two sizes.
          const mat2 turnA = mat2(0.83, 0.558, -0.558, 0.83), turnB = mat2(-0.29, 0.957, -0.957, -0.29);
          vec3 mottle = vec3(1.0);
          if (far1 < 1.0) {
            vec3 scanA = 2.0 * textureGrad(scans, vec3(turnA * p / 13.0, ${SCAN.meadow}.0), turnA * ax / 13.0, turnA * ay / 13.0).rgb;
            vec3 scanB = 2.0 * textureGrad(scans, vec3(turnB * p / 31.0, ${SCAN.meadow}.0), turnB * ax / 31.0, turnB * ay / 31.0).rgb;
            mottle = mix(mix(scanA, scanB, smoothstep(0.35, 0.65, gNoise(p / 41.0 + 3.0)) * 0.6 + 0.2), mottle, far1);
          }

          float rise = vGroundWorld.y / 0.62 + 2.2 * gNoise(p / 9.0) + 0.7 * gNoise(p / 2.3);
          float thin = fwidth(rise), tread = fract(rise);
          if (alpMeadow > 0.0) {
          float dry = smoothstep(0.40, 0.66, 0.42 * wide.b + 0.36 * mid.b + 0.22 * small.b + 0.10 * (steep - 0.35));
          vec3 lush = vec3(0.098, 0.140, 0.040), tawny = vec3(0.225, 0.190, 0.084);
          vec3 turfCol = mix(lush, tawny, dry * 0.82);
          turfCol *= mix(vec3(1.0), mottle, 0.85) * (0.80 + 0.40 * small.b);
          // Dwarf heath and bilberry: dark, brownish, more of it higher up.
          float heath = smoothstep(0.55, 0.63, 0.55 * mid.b + 0.30 * wide.r + 0.15 * small.b + 0.05 * smoothstep(-150.0, 250.0, vGroundWorld.y) + 0.03 * (mottle.g - 1.0));
          turfCol = mix(turfCol, vec3(0.092, 0.080, 0.036) * mottle * (0.6 + 0.8 * small.b), heath * 0.8 * (1.0 - mown));
          // Cattle steps along the contours of the steeper slopes.
          float steps = smoothstep(0.24, 0.5, steep) * (1.0 - smoothstep(0.14, 0.45, thin)) * smoothstep(0.38, 0.6, mid.g) * (1.0 - mown);
          turfCol *= 1.0 + steps * (0.16 - 0.44 * smoothstep(0.0, 0.16, tread) * (1.0 - smoothstep(0.24, 0.5, tread)));
          // The photo's own broad light and dark, and some of its hue.
          turfCol *= mix(1.0, clamp(lum / 0.115, 0.6, 1.25), 0.55);
          vec3 meadowCol = mix(turfCol, min(g, vec3(0.24)) * (0.55 + 0.45 * mottle), 0.24);
          // Where it has slid: stones and bare earth, rarely, on the steep.
          vec4 stones = vec4(1.0, 1.0, 1.0, 0.5);
          if (mpp < 1.0) {
            stones = textureGrad(scans, vec3(turnA * p / 2.6, ${SCAN.trail}.0), turnA * ax / 2.6, turnA * ay / 2.6);
            stones.rgb *= 2.0;
          }
          float loose = 0.6 * mid.b + 0.4 * small.b + 0.26 * smoothstep(0.35, 0.95, steep) - 0.09;
          float slid = smoothstep(0.60, 0.80, loose + 0.16 * (stones.a - 0.5) + 0.10 * (mottle.r - 1.0)) * (1.0 - mown);
          meadowCol = mix(meadowCol, vec3(0.29, 0.262, 0.215) * stones.rgb, slid * 0.8);
          g = mix(g, meadowCol, alpMeadow);
          alpMeadow *= 1.0 - slid;
          }

          // Woods seen from above or across the valley: crown by crown.
          float clump = texture2D(turfRelief, (p.yx - pull) / 37.0).b;
          if (wood > 0.0) {
          float crowns = mix(clump, wide.b, far2) + (far3 < 1.0 ? mix(drift(turfRelief, (p + pull) / 83.0, (ax + px) / 83.0, (ay + py) / 83.0).b, broad.b, far3) : broad.b) - 1.0;
          g *= 1.0 + alpK * wood * clamp(crowns * 1.9, -0.5, 0.6) * (1.0 - 0.45 * smoothstep(900.0, 3000.0, length(vGroundWorld - cameraPosition)));
          // (And each crown, lit on one side, till they're too small to see.)
          if (mpp < 14.0) {
          float tops = (gNoise(p / 7.0) - gNoise((p + vec2(3.0, 2.0)) / 7.0)) * (1.0 - smoothstep(2.0, 5.0, mpp))
            + 0.8 * (gNoise(p / 19.0 + 5.0) - gNoise((p + vec2(8.0, 5.0)) / 19.0 + 5.0)) * (1.0 - smoothstep(6.0, 14.0, mpp));
          g *= 1.0 + alpK * wood * clamp(tops * 0.9, -0.5, 0.7);
          }
          // From among the trees you see what's under them instead: needles,
          // moss and bilberry.
          float within = wood * alpK * (1.0 - smoothstep(60.0, 220.0, length(vGroundWorld - cameraPosition)));
          vec3 forest = mix(vec3(0.112, 0.078, 0.044), vec3(0.070, 0.096, 0.030), smoothstep(0.42, 0.6, mid.b * 0.5 + small.b * 0.5));
          g = mix(g, forest * (0.55 + 0.45 * mottle) * (0.7 + 0.6 * small.b), within * 0.85);
          }
          // Bare rock and scree get some grain too.
          g *= mix(vec3(1.0), 0.6 + 0.4 * mottle + 0.35 * (small.b - 0.5), alpK * (1.0 - wood) * (1.0 - smoothstep(0.17, 0.33, colourful)));
        }`;
}

// --- Boulders and alpenrose ----------------------------------------------------

const CELL = 2.5; // m: at most one thing in each

function boulder() {
  const g = new IcosahedronGeometry(1, 2);
  const p = g.attributes.position;
  const v = new Vector3();
  const colors = [];
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // Blunt facets: flattened towards a few planes, then roughened.
    let r = 1;
    for (const [x, y, z, d] of [[0.8, 0.5, 0.33, 0.72], [-0.6, 0.62, 0.5, 0.7], [0.1, 0.9, -0.42, 0.66], [-0.75, 0.1, -0.65, 0.78], [0.5, 0.05, -0.86, 0.8], [0.2, 0.2, 0.96, 0.82]]) {
      const n = Math.hypot(x, y, z);
      const facing = (v.x * x + v.y * y + v.z * z) / n;
      if (facing > 0.01) r = Math.min(r, d / facing);
    }
    r *= 0.93 + 0.14 * noise3(v.x * 2.6 + 5, v.y * 2.6, v.z * 2.6);
    p.setXYZ(i, v.x * r, v.y * r * 0.72, v.z * r * 0.86);
    // Pale grey gneiss, darker at the foot, with lichen here and there.
    const k = 0.62 + 0.38 * noise3(v.x * 5 + 2, v.y * 5, v.z * 5 + 9);
    const lichen = noise3(v.x * 3 + 20, v.y * 3 + 4, v.z * 3) > 0.62 ? 1 : 0;
    const low = 0.65 + 0.35 * Math.min(1, Math.max(0, v.y + 0.7));
    colors.push((0.42 - 0.06 * lichen) * k * low, (0.41 + 0.02 * lichen) * k * low, (0.38 - 0.16 * lichen) * k * low);
  }
  g.setAttribute('color', new Float32BufferAttribute(colors, 3));
  g.deleteAttribute('uv');
  g.computeVertexNormals();
  return g;
}

/** A low, dense bush: small upright leaves over a dome, some tipped with flowers. */
function rose() {
  const rnd = rng(417);
  const pos = [], nor = [], colors = [];
  for (let i = 0; i < 190; i++) {
    const a = rnd() * 6.283, up = 0.12 + 0.88 * rnd(), out = Math.sqrt(1 - up * up);
    const r = 0.72 + 0.3 * rnd();
    const c = [Math.cos(a) * out * r, up * r * 0.62, Math.sin(a) * out * r];
    const flower = i < 34 && up > 0.45;
    const size = flower ? 0.085 : 0.12 + 0.07 * rnd();
    const t = rnd() * 6.283, tilt = 0.35 + 0.5 * rnd();
    const side = [Math.cos(t) * size, 0.2 * size, Math.sin(t) * size];
    const tip = [-Math.sin(t) * size * tilt * 1.6 + c[0] * 0.12, size * 1.5, Math.cos(t) * size * tilt * 1.6 + c[2] * 0.12];
    const k = (0.45 + 0.75 * up) * (0.75 + 0.5 * rnd());
    const col = flower ? [0.52 * k, 0.055 * k, 0.15 * k] : rnd() < 0.12 ? [0.14 * k, 0.09 * k, 0.03 * k] : [0.05 * k, 0.092 * k, 0.026 * k];
    for (const s of [-1, 1, 0]) {
      pos.push(...(s ? c.map((v, j) => v + side[j] * s * 0.62) : c.map((v, j) => v + tip[j])));
      nor.push(c[0] * 0.6, 0.8, c[2] * 0.6);
      colors.push(...col);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return g;
}

/** Runs, with how wide they are: `on(x, z)`, kept clear of stones. */
function onPiste(pistes) {
  const cells = new Map();
  const key = (x, z) => `${Math.floor(x / 64)},${Math.floor(z / 64)}`;
  for (const { path } of pistes) {
    for (const q of path) {
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
        const k = key(q[0] + i * 64, q[1] + j * 64);
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push(q);
      }
    }
  }
  return (x, z) => (cells.get(key(x, z)) ?? []).some(([a, b, w]) => (x - a) ** 2 + (z - b) ** 2 < (w + 2) ** 2);
}

export class AlpineScatter {
  /** @param {number} radius m round the camera; `buildings` (src/sim/buildings.js) are kept clear */
  constructor(radius, buildings = []) {
    this.radius = radius;
    this.known = new Map(); // by cell: what stands there
    this.buildings = buildings;
    this.piste = onPiste(LOCATION.data?.ski?.pistes ?? []);
    const cap = Math.ceil((Math.PI * (radius + 8) ** 2) / CELL ** 2);
    // Sinking into the ground at the edge of what's drawn, not popping.
    const make = (geo, mat, name, share) => {
      const prev = mat.onBeforeCompile;
      const key = mat.customProgramCacheKey?.();
      mat.customProgramCacheKey = () => `${key}|${name}${radius}`;
      mat.onBeforeCompile = (shader, renderer) => {
        prev?.call(mat, shader, renderer);
        if (name === 'rose') Object.assign(shader.uniforms, snowUniforms);
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', `#include <common>${name === 'rose' ? '\nuniform float uSnow, uSnowLine;' : ''}`)
          .replace('#include <begin_vertex>', `#include <begin_vertex>
          {
            vec3 root = instanceMatrix[3].xyz;
            float far = distance(cameraPosition, root) / ${radius.toFixed(1)} + 0.18 * fract(dot(root.xz, vec2(0.75488, 0.56984)));
            transformed *= 1.0 - smoothstep(0.78, 1.0, far);
            ${name === 'rose' ? 'transformed *= 1.0 - smoothstep(0.2, 0.8, max(uSnow, smoothstep(uSnowLine - 60.0, uSnowLine + 60.0, root.y)));' : ''}
          }`);
      };
      const mesh = new InstancedMesh(geo, mat, Math.ceil(cap * share));
      mesh.setColorAt(0, new Color());
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.receiveShadow = true;
      return mesh;
    };
    this.rocks = make(boulder(), addSnowCover(addCloudShadows(new MeshLambertMaterial({ vertexColors: true })), { flatness: 0.8 }), 'boulder', 0.3);
    this.rocks.castShadow = true;
    this.roses = make(rose(), addCloudShadows(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide })), 'rose', 0.6);
    this.group = new Group();
    this.group.add(this.rocks, this.roses);
  }

  /** What stands in cell (i, j), if anything: { rock, x, z, size, turn, tint }. */
  at(i, j) {
    const seed = (Math.imul(i, 73856093) ^ Math.imul(j, 19349663)) >>> 0;
    const rnd = rng(1 + (seed % 2147483646));
    const x = (i + rnd()) * CELL, z = (j + rnd()) * CELL;
    // In drifts: stony ground here, bushes there, open meadow between.
    const stony = noise3(x / 34, 3, z / 34) + 0.35 * noise3(x / 9, 8, z / 9);
    const bushy = noise3(x / 41 + 30, 5, z / 41) + 0.4 * noise3(x / 11, 1, z / 11 + 9);
    const pick = rnd();
    const rock = pick < 0.9 * Math.max(0, stony - 0.66);
    if (!rock && pick > 2.6 * Math.max(0, bushy - 0.74)) return null;
    if ((LOCATION.data?.ski && onStrip(x, z, 2)) || inField(x, z) || roadAt(x, z) || this.piste(x, z)) return null;
    const [cx, cz] = worldToClub(x, z);
    if (Math.abs(cx - RUNWAY.x) < RUNWAY.length / 2 + 12 && Math.abs(cz - RUNWAY.z) < RUNWAY.width / 2 + 6) return null;
    if (this.buildings.some((b) => x > b.x0 - 1 && x < b.x1 + 1 && z > b.z0 - 1 && z < b.z1 + 1 && insideFootprint(b, x, z))) return null;
    const big = rnd();
    return { rock, x, z, size: rock ? 0.14 + 0.2 * big + 0.75 * big ** 7 : 0.4 + 0.5 * big, turn: rnd() * 6.283, tint: 0.8 + 0.4 * rnd() };
  }

  /** ... remembered, as most of them are the same again a few metres on. */
  placed(i, j) {
    const key = (i + 32768) * 65536 + j + 32768;
    let it = this.known.get(key);
    if (it === undefined) {
      if (this.known.size > 3e4) this.known.clear();
      it = this.at(i, j);
      if (it) {
        it.y = heightAt(it.x, it.z);
        it.up = normalAt(it.x, it.z, new Vector3());
      }
      this.known.set(key, it);
    }
    return it;
  }

  /** Returns whether it had to be done again. */
  update(camera) {
    const x = Math.round(camera.x / 8), z = Math.round(camera.z / 8);
    const high = camera.y - heightAt(camera.x, camera.z) > this.radius;
    if (x === this.x && z === this.z && high === this.high) return false;
    Object.assign(this, { x, z, high });
    this.rocks.count = this.roses.count = 0;
    this.group.visible = !high;
    if (high) return true;
    const obj = new Object3D(), tint = new Color(), up = new Vector3(0, 1, 0);
    const reach = this.radius + 6;
    const [i0, i1, j0, j1] = [x * 8 - reach, x * 8 + reach, z * 8 - reach, z * 8 + reach].map((v) => Math.floor(v / CELL));
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        if (((i + 0.5) * CELL - x * 8) ** 2 + ((j + 0.5) * CELL - z * 8) ** 2 > reach * reach) continue;
        const it = this.placed(i, j);
        const mesh = it && (it.rock ? this.rocks : this.roses);
        if (!mesh || mesh.count >= mesh.instanceMatrix.count) continue;
        obj.position.set(it.x, it.y - (it.rock ? 0.18 * it.size : 0.05), it.z);
        obj.quaternion.setFromUnitVectors(up, it.up);
        obj.rotateY(it.turn);
        obj.scale.set(it.size, it.size * (0.75 + 0.4 * (it.tint - 0.8)), it.size);
        obj.updateMatrix();
        mesh.setMatrixAt(mesh.count, obj.matrix);
        mesh.setColorAt(mesh.count++, tint.setScalar(it.tint));
      }
    }
    for (const m of [this.rocks, this.roses]) {
      if (!m.count) continue;
      for (const a of [m.instanceMatrix, m.instanceColor]) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, m.count * a.itemSize);
        a.needsUpdate = true;
      }
    }
    return true;
  }

  dispose() {
    for (const m of [this.rocks, this.roses]) {
      m.geometry.dispose();
      m.material.dispose();
      m.dispose();
    }
  }
}
