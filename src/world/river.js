// The river (src/sim/routes.js): its banks and bed as a fine mesh (the
// terrain grid leaves them out), and the water running down it.
//
// The water is a strip along the river, so every point knows how far
// downstream and how far from its bank it is. Its surface is broken by
// turbulence carried along with the current, quick in the middle and slack
// by the banks (each piece of the pattern travels a few metres, then a new
// one fades in: two at a time). Glacier melt: milky grey-green, clear only
// in the last few decimetres at the edge.
import { BufferGeometry, ShapeUtils, Vector2, Color, DataTexture, DataUtils, Float32BufferAttribute, Group, HalfFloatType, IcosahedronGeometry, InstancedMesh, Mesh, MeshLambertMaterial, Object3D, RedFormat, Vector3 } from 'three';
import { BANK, RIVER, RIVER_REACH, carved, riverAt } from '../sim/routes.js';
import { heightAt } from '../sim/terrain.js';
import { LOCATION } from '../sim/location.js';
import { addGroundDetail } from './ground.js';
import { addCloudShadows } from './clouds.js';
import { addSnowCover } from './snow.js';
import { waterUniforms } from './water.js';
import { LAYER } from './layers.js';

/** Stations every `step` m (smoothly between the baked ones), with the way it flows. */
function stations(step, keep) {
  const out = [];
  const n = Math.floor(RIVER.at(-1).s / step);
  let i = 1;
  const lerp = (a, b, t) => a + (b - a) * t;
  for (let k = 0; k <= n; k++) {
    const s = k * step;
    while (i < RIVER.length - 1 && RIVER[i].s < s) i++;
    const a = RIVER[i - 1];
    const b = RIVER[i];
    const t = Math.min(1, Math.max(0, (s - a.s) / (b.s - a.s)));
    const p = RIVER[Math.max(0, i - 2)];
    const q = RIVER[Math.min(RIVER.length - 1, i + 1)];
    // The heading changes evenly from piece to piece.
    const dx = lerp(b.x - p.x, q.x - a.x, t);
    const dz = lerp(b.z - p.z, q.z - a.z, t);
    const l = Math.hypot(dx, dz);
    const o = { s, x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t), left: lerp(a.left, b.left, t), right: lerp(a.right, b.right, t), level: lerp(a.level, b.level, t), dx: dx / l, dz: dz / l };
    o.keep = keep(o);
    out.push(o);
  }
  return out;
}

/** A strip across the river at each station: `across(o)` gives the offsets (m, + left). */
function strip(list, across, vertex) {
  const index = [];
  let row = -1;
  let count = 0;
  for (const o of list) {
    if (!o.keep) { row = -1; continue; }
    const us = across(o);
    us.forEach((u) => vertex(o, u, o.x + o.dz * u, o.z - o.dx * u));
    if (row >= 0) {
      for (let k = 1; k < us.length; k++) {
        const [a, b, c, d] = [row + k - 1, row + k, count + k - 1, count + k];
        index.push(a, b, c, b, d, c);
      }
    }
    row = count;
    count += us.length;
  }
  return index;
}

function bed(texture) {
  const pos = [];
  const uv = [];
  const col = [];
  const out = [-9.3, -7.5, -6, -4.6, -3.3, -2.2, -1.2, -0.5, 0, 0.5, 1.3, 2.6, 4.6, 8];
  const index = strip(
    stations(4, (o) => Math.max(Math.abs(o.x), Math.abs(o.z)) < RIVER_REACH + 6),
    (o) => [...out.map((d) => o.left - d), ...out.slice().reverse().map((d) => d - o.right)],
    (o, u, x, z) => {
      pos.push(x, heightAt(x, z), z);
      uv.push(x / 6, -z / 6);
      col.push(0.9, 0.97, 0.8);
    },
  );
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const map = texture.clone();
  map.repeat.set(1, 1);
  const mat = addSnowCover(addCloudShadows(addGroundDetail(new MeshLambertMaterial({ map, vertexColors: true }), { riverBed: true })));
  const mesh = new Mesh(g, mat);
  mesh.receiveShadow = true;
  mesh.userData.kind = 'terrain';
  return mesh;
}

/** Boulders laid along both banks, half in the water: the river's armour. */
function boulders() {
  const root = new Group();
  // A lump: an icosahedron pushed about.
  const lump = new IcosahedronGeometry(1, 0);
  const p = lump.attributes.position;
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    // (By where the corner is, so that the faces sharing it stay joined.)
    v.multiplyScalar(0.8 + 0.4 * Math.abs(Math.sin(v.x * 12.9 + v.y * 78.2 + v.z * 37.7)));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  lump.computeVertexNormals();
  const mat = addSnowCover(addCloudShadows(new MeshLambertMaterial({ color: '#ffffff' })));
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const o = new Object3D();
  const c = new Color();
  let batch = [];
  const finish = () => {
    if (!batch.length) return;
    const m = new InstancedMesh(lump, mat, batch.length);
    batch.forEach(([matrix, colour], i) => {
      m.setMatrixAt(i, matrix);
      m.setColorAt(i, colour);
    });
    m.computeBoundingSphere();
    m.receiveShadow = true;
    root.add(m);
    batch = [];
  };
  const list = stations(0.8, (q) => Math.max(Math.abs(q.x), Math.abs(q.z)) < RIVER_REACH - 70);
  let done = 0;
  for (const q of list) {
    if (!q.keep) continue;
    // (In stretches, so those out of sight aren't drawn.)
    if (q.s - done > 260) { finish(); done = q.s; }
    for (const side of [1, -1]) {
      // Thicker in some places than others; none on a few gravelly stretches.
      const heap = Math.sin(q.s / 23 + side) + Math.sin(q.s / 61 + 2 * side);
      if (rnd() > 0.62 + 0.28 * heap) continue;
      const size = 0.22 + 0.5 * rnd() ** 2;
      const u = side * ((side > 0 ? q.left : q.right) + (rnd() + rnd() - 0.75) * 1.3);
      const x = q.x + q.dz * u + (rnd() - 0.5) * 0.6;
      const z = q.z - q.dx * u + (rnd() - 0.5) * 0.6;
      o.position.set(x, heightAt(x, z) + size * 0.12, z);
      o.rotation.set(rnd() * 6.3, rnd() * 6.3, rnd() * 6.3);
      o.scale.set(size * (0.8 + 0.6 * rnd()), size * (0.55 + 0.35 * rnd()), size * (0.8 + 0.5 * rnd()));
      o.updateMatrix();
      const tone = 0.2 + 0.2 * rnd();
      batch.push([o.matrix.clone(), c.setRGB(tone, tone * (0.95 + 0.03 * rnd()), tone * (0.84 + 0.1 * rnd())).clone()]);
    }
  }
  finish();
  return root;
}

/**
 * Lakes and ponds (LOCATION.data.lakes, their beds carved into the baked
 * terrain): each a flat sheet a little wider than its outline, so that the
 * ground coming up out of it makes the shore.
 */
export function makeLakes() {
  const lakes = LOCATION.data?.lakes;
  if (!lakes?.length) return null;
  const pos = [];
  const index = [];
  const rim = [];
  for (const { level, pts } of lakes) {
    const p = [];
    for (let i = 0; i < pts.length; i += 2) p.push(new Vector2(pts[i], pts[i + 1]));
    if (p.at(-1).distanceTo(p[0]) < 0.2) p.pop();
    const turn = ShapeUtils.isClockWise(p) ? 1 : -1;
    // Outlines so far out from the mapped one, the outer one with its shore
    // drawn ragged (rim: m in from its edge).
    const line = (out) => p.map((q, i) => {
      const a = p[(i + p.length - 1) % p.length];
      const b = p[(i + 1) % p.length];
      const [dx, dz] = [b.x - a.x, b.y - a.y];
      const l = Math.hypot(dx, dz) || 1;
      return new Vector2(q.x - (turn * dz * out) / l, q.y + (turn * dx * out) / l);
    });
    const [wide, inner] = [line(2.5), line(-0.5)];
    const n = p.length;
    const base = pos.length / 3;
    for (const q of wide) { pos.push(q.x, level, q.y); rim.push(0); }
    for (const q of inner) { pos.push(q.x, level, q.y); rim.push(3); }
    const all = [...wide, ...inner];
    const face = (a, b, c) => {
      const up = (all[b].y - all[a].y) * (all[c].x - all[a].x) - (all[b].x - all[a].x) * (all[c].y - all[a].y) > 0;
      index.push(base + a, base + (up ? b : c), base + (up ? c : b));
    };
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      face(i, j, n + i);
      face(j, n + j, n + i);
    }
    for (const [a, b, c] of ShapeUtils.triangulateShape(inner, [])) face(n + a, n + b, n + c);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('rim', new Float32BufferAttribute(rim, 1));
  g.setIndex(index);
  const mesh = new Mesh(g, waterMaterial(true));
  mesh.renderOrder = LAYER.water;
  mesh.receiveShadow = true;
  mesh.userData.kind = 'water';
  return mesh;
}

function water() {
  const pos = [];
  const st = [];
  const flow = [];
  const f = [0, 0.12, 0.3, 0.5, 0.7, 0.88, 1];
  const index = strip(
    stations(8, () => true),
    (o) => f.map((t) => o.left + 0.6 - t * (o.left + o.right + 1.2)),
    (o, u, x, z) => {
      const c = carved(x, z);
      // (Beyond the carved part it lies on the ground, as the laser scan
      // found the water.)
      pos.push(x, c >= 1 ? o.level : Math.max(o.level, heightAt(x, z) + 0.7 * (1 - c)), z);
      st.push(o.s, u, u > 0 ? o.left : o.right, c);
      flow.push(o.dx, o.dz);
    },
  );
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('riverSt', new Float32BufferAttribute(st, 4));
  g.setAttribute('riverFlow', new Float32BufferAttribute(flow, 2));
  g.setIndex(index);
  const mesh = new Mesh(g, waterMaterial(false));
  mesh.renderOrder = LAYER.water;
  mesh.receiveShadow = true;
  mesh.userData.kind = 'water';
  return mesh;
}

/** Running water (the river), or `still` (lakes and ponds: dark, ruffled only by the wind). */
function waterMaterial(still) {
  const mat = new MeshLambertMaterial({
    color: still ? new Color(0.052, 0.066, 0.042) : new Color(0.2, 0.3, 0.25), transparent: true, depthWrite: false,
    polygonOffset: !still, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  });
  if (still) mat.defines = { STILL: '' };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, waterUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n#ifdef STILL\nattribute float rim;\n#else\nattribute vec4 riverSt; attribute vec2 riverFlow;\n#endif\nvarying vec4 vSt; varying vec2 vFlow; varying vec3 vRiverWorld;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vRiverWorld = position;
        #ifdef STILL
        vSt = vec4(position.x, position.z, rim, 1.0); vFlow = vec2(1.0, 0.0);
        #else
        vSt = riverSt; vFlow = riverFlow;
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying vec4 vSt; varying vec2 vFlow; varying vec3 vRiverWorld;
        uniform float uWaterTime;
        uniform vec2 uWaterWind;
        uniform vec3 uSkyHorizon, uSkyZenith, uSunDir, uSunGlint, uTreeLine;
        float rvHash(vec2 p) {
          vec3 q = fract(vec3(p.xyx) * 0.1031);
          q += dot(q, q.yzx + 33.33);
          return fract((q.x + q.y) * q.z);
        }
        // Noise and its slope: (value, d/dx, d/dy).
        vec3 rvNoise(vec2 p) {
          vec2 i = floor(p), f = p - i;
          vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
          vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
          float a = rvHash(i), b = rvHash(i + vec2(1.0, 0.0)), c = rvHash(i + vec2(0.0, 1.0)), d = rvHash(i + vec2(1.0, 1.0));
          return vec3(a + (b - a) * u.x + (c - a) * u.y + (a - b - c + d) * u.x * u.y,
                      du * (vec2(b - a, c - a) + (a - b - c + d) * u.yx));
        }
        // The broken surface at q (m downstream, m across): (height 0-1, slope
        // down, slope across). Sizes too small for a pixel (pf m) are left out.
        vec3 rvSurface(vec2 q, float pf) {
          vec3 sum = vec3(0.0);
          #define RIPPLE(lx, ly, amp, off) { vec3 n = rvNoise(vec2(q.x / (lx), q.y / (ly)) + (off)); float k = 1.0 - smoothstep(0.15 * (ly), 0.6 * (ly), pf); sum += vec3(n.x * (amp), n.y * (amp) / (lx), n.z * (amp) / (ly)) * k; }
          RIPPLE(4.2, 2.6, 0.17, 3.1)
          RIPPLE(1.5, 1.15, 0.085, 17.7)
          RIPPLE(0.62, 0.5, 0.036, 41.3)
          RIPPLE(0.24, 0.2, 0.011, 7.9)
          return sum;
        }`)
      .replace('#include <opaque_fragment>', /* glsl */ `
        {
          float inside = vSt.z - abs(vSt.y); // m in from the bank
          float depth = 0.05 + 1.9 * (1.0 - exp(-max(inside, 0.0) / 4.5));
          vec3 toEye = cameraPosition - vRiverWorld;
          float dist = length(toEye);
          vec3 v = toEye / dist;
          vec2 fw = fwidth(vRiverWorld.xz);
          float pf = max(fw.x, fw.y);
          // The current (m/s): slack by the banks.
          float speed = 2.1 * (0.22 + 0.78 * smoothstep(-0.5, 8.0, inside));
          #ifdef STILL
          inside = 8.0; depth = 2.0; speed = 0.25;
          #endif
          // Livelier over shallow stretches, smooth between.
          float riffle = smoothstep(0.35, 0.75, rvNoise(vec2(vSt.x / 46.0, vSt.y / 24.0)).x);
          const float LIFE = 5.0;
          float t = uWaterTime / LIFE;
          vec3 wave = vec3(0.0);
          float streak = 0.0;
          float total = 0.0;
          for (int k = 0; k < 2; k++) {
            float ph = fract(t + 0.5 * float(k));
            float turn = floor(t + 0.5 * float(k)) + 0.5 * float(k);
            float w = 1.0 - abs(2.0 * ph - 1.0);
            vec2 q = vec2(vSt.x - speed * (ph - 0.5) * LIFE + turn * 37.3, vSt.y + turn * 11.9);
            wave += rvSurface(q, pf) * w * w;
            streak += rvNoise(vec2(q.x / 5.5, q.y / 0.7) + 60.0).x * rvNoise(q / 0.5 + 90.0).x * w * w;
            total += w * w;
          }
          wave /= sqrt(total);
          streak /= total;
          float rough = 0.8 + 0.9 * riffle;
          #ifdef STILL
          // (Gusts ruffle patches of it; between them it's glassy.)
          rough = (0.06 + 0.5 * min(length(uWaterWind) / 9.0, 1.0)) * (0.35 + 0.9 * riffle);
          riffle = 0.0;
          #endif
          vec2 sl = wave.yz * rough;
          // Wind on top of it, a little.
          sl += (rvNoise((vRiverWorld.xz - uWaterWind * uWaterTime * 0.12) / 0.33).yz * 0.05) * min(length(uWaterWind) / 8.0, 1.0) * (1.0 - smoothstep(0.05, 0.2, pf));
          vec2 slope = vFlow * sl.x + vec2(vFlow.y, -vFlow.x) * sl.y;
          vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
          float cosv = max(dot(n, v), 0.02);
          // (Far off, the ripples too small to see still tilt it: less like
          // a mirror at a low angle than flat water.)
          cosv = max(cosv, 0.17 * smoothstep(0.05, 0.6, pf));
          float fres = 0.02 + 0.98 * pow(1.0 - cosv, 5.0);
          vec3 r = reflect(-v, n);
          r.y = abs(r.y);
          vec3 sky = mix(uSkyHorizon, uSkyZenith, smoothstep(0.0, 0.6, r.y));
          // The trees along the banks, low down in it: taller seen from near them.
          float az = atan(r.z, r.x);
          float tops = 0.2 + 0.06 * sin(az * 9.0 + vSt.x / 31.0) + 0.04 * sin(az * 23.0 + vSt.x / 13.0);
          sky = mix(uTreeLine, sky, smoothstep(tops - 0.1, tops + 0.1, r.y));
          vec3 body = outgoingLight;
          // Boils of siltier water, brighter crests; browner at the edge.
          body *= 0.9 + 0.2 * rvNoise(vec2(vSt.x - uWaterTime * 1.2, vSt.y * 1.6) / 9.0).x + 0.5 * (wave.x - 0.15) * rough;
          body = mix(body * vec3(1.05, 0.95, 0.78), body, smoothstep(0.2, 2.5, inside));
          float murk = mix(1.0, 1.0 - exp(-depth * 2.6), vSt.w);
          float spec = max(dot(r, uSunDir), 0.0);
          float glint = pow(spec, 380.0) * 26.0 + pow(spec, 50.0) * 0.45;
          // Foam: torn streaks where it runs fast and shallow, a line along the bank.
          float foam = smoothstep(0.44, 0.62, streak + 0.13 * riffle + 0.25 * (wave.x - 0.15)) * riffle * smoothstep(0.5, 3.0, inside) * 0.75;
          foam = max(foam, 0.5 * smoothstep(0.32, 0.5, streak) * (1.0 - smoothstep(0.1, 0.8, abs(inside - 0.35))) * vSt.w);
          foam *= 1.0 - 0.7 * smoothstep(0.1, 0.8, pf);
          float a = 1.0 - (1.0 - fres) * (1.0 - murk);
          a *= smoothstep(-0.05, 0.25, inside + (1.0 - vSt.w) * 0.3 * (rvNoise(vRiverWorld.xz / 2.0).x - 0.3));
          vec3 colour = sky * fres + body * (1.0 - fres) * murk + uSunGlint * glint * (1.0 - foam);
          vec3 white = outgoingLight / max(diffuseColor.rgb, 0.01) * 0.72;
          colour = mix(colour, white, foam);
          a = max(a, foam);
          #ifdef STILL
          // The shore: reeds and wet mud, in clumps, thinning into the grass.
          float ragged = rvNoise(vRiverWorld.xz / 2.6).x * 1.5 + rvNoise(vRiverWorld.xz / 0.7).x * 0.7;
          float reed = (1.0 - smoothstep(0.0, 0.35 + pf, vSt.z - 0.75 - ragged)) * (1.0 - smoothstep(2.2, 2.8, vSt.z));
          vec3 reeds = white * mix(vec3(0.1, 0.12, 0.035), vec3(0.24, 0.22, 0.1), rvNoise(vRiverWorld.xz / 1.7 + 9.0).x) * (0.6 + 0.8 * rvNoise(vRiverWorld.xz * vec2(5.0, 1.6)).x) * 1.35;
          colour = mix(colour, reeds, reed);
          a = mix(a, 1.0, reed) * smoothstep(0.0, 0.5 + pf, vSt.z - 0.45 * ragged);
          #endif
          outgoingLight = colour / max(a, 0.001);
          diffuseColor.a = a;
        }
        #include <opaque_fragment>`);
  };
  mat.customProgramCacheKey = () => (still ? 'stillWater' : 'riverWater');
  return addCloudShadows(mat);
}

// How far from the water's edge each point is (m, negative in it), over the
// site: where the terrain leaves the channel to the bed's own mesh.
const STEP = 2;
let edgeMap = null;
function edges() {
  if (edgeMap) return edgeMap;
  const half = RIVER_REACH + 10;
  const n = Math.round((2 * half) / STEP);
  const data = new Uint16Array(n * n).fill(DataUtils.toHalfFloat(99));
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const r = riverAt((i + 0.5) * STEP - half, (j + 0.5) * STEP - half);
      if (r) data[j * n + i] = DataUtils.toHalfFloat(Math.min(99, r.d));
    }
  }
  const map = new DataTexture(data, n, n, RedFormat, HalfFloatType);
  map.needsUpdate = true;
  edgeMap = { map, half, n };
  return edgeMap;
}

/**
 * The ground's shader near the river: `cutOut` leaves its channel out of the
 * terrain, and `bankColour` colours the banks and the bed. (Hooked in by
 * addGroundDetail, src/world/ground.js.)
 */
export function riverGround(isBed) {
  if (!RIVER) return null;
  const { map, half, n } = edges();
  return {
    uniforms: { riverEdge: { value: map } },
    glsl: /* glsl */ `
      uniform highp sampler2D riverEdge;
      float riverEdgeAt(vec2 p) {
        vec2 q = (p + ${half.toFixed(1)}) / ${STEP.toFixed(1)} - 0.5;
        ivec2 i = ivec2(floor(q));
        vec2 f = q - floor(q);
        #define EDGE_AT(a, b) texelFetch(riverEdge, clamp(i + ivec2(a, b), ivec2(0), ivec2(${n - 1})), 0).r
        return mix(mix(EDGE_AT(0, 0), EDGE_AT(1, 0), f.x), mix(EDGE_AT(0, 1), EDGE_AT(1, 1), f.x), f.y);
      }`,
    cutOut: /* glsl */ `
      float riverOut = max(abs(p.x), abs(p.y)) < ${(RIVER_REACH - 1).toFixed(1)} ? riverEdgeAt(p) : 99.0;
      ${isBed ? `if (riverOut > ${BANK.toFixed(1)}) discard;` : `if (riverOut < ${(BANK - 0.3).toFixed(1)}) discard;`}`,
    bankColour: !isBed ? '' : /* glsl */ `
      {
        // Rough grass and willow scrub down the bank, shingle along
        // the water and silt under it.
        float nA = gNoise(p / 0.9), nB = gNoise(p / 3.4 + 8.0), nC = gNoise(p / 0.32 + 2.0);
        vec3 scrub = g * 0.55 + vec3(0.085, 0.115, 0.035) * (0.6 + 0.8 * nB);
        g = mix(g, scrub * (0.7 + 0.5 * nA), 1.0 - smoothstep(4.0, ${(BANK - 0.5).toFixed(1)}, riverOut + 2.0 * (nB - 0.5)));
        // Shingle, sand and earth between the boulders (see boulders()).
        float nD = gNoise(p / 0.11), nE = gNoise(p / 0.045 + 3.0);
        vec3 rock = mix(vec3(0.24, 0.225, 0.19), vec3(0.4, 0.385, 0.345), 0.5 * nD + 0.35 * nE + 0.15 * nC) * (0.55 + 0.35 * nA + 0.25 * nE);
        rock = mix(rock, scrub, smoothstep(0.4, 0.75, gNoise(p / 1.3 + 4.0) + 0.2 * (riverOut - 1.2)) * smoothstep(0.2, 1.1, riverOut));
        float stones = 1.0 - smoothstep(1.0, 2.6, riverOut + 1.6 * (nB - 0.5) + 0.6 * (nA - 0.5));
        // Wet and dark at the waterline.
        rock *= mix(0.5, 1.0, smoothstep(0.1, 0.9, riverOut + 0.3 * nA));
        g = mix(g, rock, stones);
        vec3 silt = vec3(0.3, 0.29, 0.22) * (0.7 + 0.35 * nA + 0.2 * nC);
        g = mix(silt, g, smoothstep(-2.0, -0.4, riverOut));
      }`,
  };
}

export function makeRiver(texture) {
  if (!RIVER) return null;
  return { bed: bed(texture), water: water(), boulders: boulders() };
}
