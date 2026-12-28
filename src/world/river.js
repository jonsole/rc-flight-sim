// The river (src/sim/routes.js): its banks and bed as a fine mesh (the
// terrain grid leaves them out), and the water running down it.
//
// The water is a strip along the river, so every point knows how far
// downstream and how far from its bank it is. Its surface is broken by
// turbulence carried along with the current, quick in the middle and slack
// by the banks (each piece of the pattern travels a few metres, then a new
// one fades in: two at a time). Glacier melt: milky grey-green, clear only
// in the last few decimetres at the edge.
import { BufferGeometry, ShapeUtils, Vector2, Color, DataTexture, DataUtils, Float32BufferAttribute, Group, HalfFloatType, IcosahedronGeometry, InstancedMesh, Mesh, MeshBasicMaterial, MeshLambertMaterial, Object3D, RedFormat, Vector3 } from 'three';
import { BANK, JOIN, OUTLET, RIVER, RIVER_REACH, carved, riverAt, stations } from '../sim/routes.js';
import { riverRocks, rockRadius } from '../sim/rocks.js';
import { SCAN, SCAN_GLSL, scanUniform } from './scans.js';
import { gridSurfaceAt, heightAt } from '../sim/terrain.js';
import { hang, hangSkirts } from './skirts.js';
import { LOCATION } from '../sim/location.js';
import { addGroundDetail, groundTint } from './ground.js';
import { addCloudShadows, WATER_SHADE_GLSL } from './clouds.js';
import { addTurfRelief } from './relief.js';
import { addSnowCover } from './snow.js';
import { FLOAT_GLSL } from '../view/floatRipples.js';
import { BOHINJ_WATER, waterUniforms } from './water.js';
import { LAYER } from './layers.js';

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
  const tint = new Color();
  const out = [-11.8, -10.3, -9.1, -7.5, -6, -4.6, -3.3, -2.2, -1.2, -0.5, 0, 0.5, 1.3, 2.6, 4.6, 8];
  const index = strip(
    stations(4, (o) => Math.max(Math.abs(o.x), Math.abs(o.z)) < RIVER_REACH + 6),
    (o) => {
      // The terrain leaves out all within BANK of the water's nearest point.
      // Where the bank widens just up or down from here, that's further out
      // than straight across: stretch this row to reach it, or there's a gap.
      const row = [1, -1].map((side) => {
        const w = side > 0 ? o.left : o.right;
        let far = -out[0];
        while (far < 24 && (riverAt(o.x + side * o.dz * (w + far), o.z - side * o.dx * (w + far), true)?.d ?? 99) < BANK + 2.5) far += 0.5;
        return out.map((d) => side * (w - (d < 0 ? (d * far) / -out[0] : Math.min(d, w))));
      });
      return [...row[0], ...row[1].reverse()];
    },
    (o, u, x, z) => {
      const h = heightAt(x, z);
      // (Its edges just above the ground, not to leave a slit between them.)
      pos.push(x, h + ((riverAt(x, z, true)?.d ?? 99) > BANK - 0.1 ? 0.03 : 0), z);
      uv.push(x / 6, -z / 6);
      groundTint(x, z, h, tint).toArray(col, col.length);
    },
  );
  // (On steep banks they aren't quite as high as each other.)
  const add = (x, y, z) => {
    pos.push(x, y, z);
    uv.push(x / 6, -z / 6);
    groundTint(x, z, y, tint).toArray(col, col.length);
  };
  const skirts = hangSkirts(pos, index, add, (x, z) => riverAt(x, z, true)?.d ?? 99, BANK + 0.2, (y, x, z) => [Math.max(y, gridSurfaceAt(x, z)), Math.min(y, gridSurfaceAt(x, z)) - 1]);
  // (And across its end by a lake, where the terrain stops being cut.)
  if (OUTLET) for (let u = -30; u < 30; u += 0.5) {
    const up = (v) => {
      const [x, z] = [OUTLET.x - OUTLET.dz * v, OUTLET.z + OUTLET.dx * v];
      const [y, h] = [heightAt(x, z), gridSurfaceAt(x, z)];
      return [x, Math.max(y, h), Math.min(y, h) - 1, z];
    };
    hang(pos, index, add, [up(u), up(u + 0.5)], skirts);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  for (const k of skirts) g.attributes.normal.setXYZ(k, 0, 1, 0); // (lit as the ground is)
  const map = texture.clone();
  map.repeat.set(1, 1);
  // (The same meadow and forest floor as the ground it meets.)
  const alpine = !!LOCATION.layout.alpine;
  const ground = addGroundDetail(new MeshLambertMaterial({ map, vertexColors: true }), { riverBed: true, alpine });
  const mat = addSnowCover(addCloudShadows(alpine ? addTurfRelief(ground) : ground));
  const mesh = new Mesh(g, mat);
  mesh.receiveShadow = true;
  mesh.userData.kind = 'terrain';
  return mesh;
}

/** The boulders along both banks and in the rapids (src/sim/rocks.js: planes hit them). */
function boulders() {
  const root = new Group();
  const stretches = [];
  const v = new Vector3();
  const [plain, lump] = [0, 1].map((detail) => {
    const g = new IcosahedronGeometry(1, detail);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).normalize();
      v.multiplyScalar(rockRadius(v.x, v.y, v.z));
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.deleteAttribute('uv');
    g.computeVertexNormals(); // (each face its own: broken stone)
    return g;
  });
  const dark = new MeshBasicMaterial();
  const mat = addSnowCover(addCloudShadows(stone(new MeshLambertMaterial({ color: '#ffffff' }))));
  const o = new Object3D();
  const c = new Color();
  const { rocks } = riverRocks();
  // (In stretches, so those out of sight aren't drawn.)
  for (let from = 0; from < rocks.length;) {
    let to = from;
    while (to < rocks.length && rocks[to].s >= rocks[from].s && rocks[to].s - rocks[from].s < 90) to++;
    const m = new InstancedMesh(lump, mat, to - from);
    for (let i = from; i < to; i++) {
      const k = rocks[i];
      o.position.set(k.x, k.y, k.z);
      o.quaternion.set(...k.q);
      o.scale.set(...k.size);
      o.updateMatrix();
      m.setMatrixAt(i - from, o.matrix);
      m.setColorAt(i - from, c.setRGB(...k.tone));
    }
    m.computeBoundingSphere();
    m.receiveShadow = true;
    // Its shadow: the plain shape, only for the shadow map (its layer: see
    // useShadowLayers), which is drawn once, wherever you were then.
    const sh = new InstancedMesh(plain, dark, to - from);
    sh.instanceMatrix = m.instanceMatrix;
    sh.boundingSphere = m.boundingSphere;
    sh.castShadow = true;
    sh.layers.set(1);
    root.add(m, sh);
    stretches.push(m);
    from = to;
  }
  // The full shape close by, a plainer one further off, and none at all
  // where the largest would be a pixel or two.
  root.userData.near = (at) => {
    for (const m of stretches) {
      const d = m.boundingSphere.center.distanceTo(at) - m.boundingSphere.radius;
      m.visible = d < 450;
      m.geometry = d < 45 ? lump : plain;
    }
  };
  return root;
}

/** A real rock's face (scans.js), laid on from three sides; darker and wet by the water. */
function stone(material) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.scans = scanUniform();
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRockAt; varying vec3 vRockFace; varying mat3 vRockTurn;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          mat3 m = mat3(instanceMatrix);
          vec3 size = vec3(length(m[0]), length(m[1]), length(m[2]));
          // (In metres, along the rock's own axes; each its own part of the picture.)
          vRockAt = position * size + fract(instanceMatrix[3].xyz * 0.37) * 5.0;
          vRockFace = normalize(normal / size);
          vRockTurn = mat3(modelViewMatrix) * mat3(m[0] / size.x, m[1] / size.y, m[2] / size.z);
        }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vRockAt; varying vec3 vRockFace; varying mat3 vRockTurn;
        ${SCAN_GLSL}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          vec3 w = pow(abs(normalize(vRockFace)), vec3(4.0));
          w /= w.x + w.y + w.z;
          const float SIZE = 1.4; // m a picture covers
          vec3 at = vRockAt / SIZE, dx = dFdx(at), dy = dFdy(at);
          vec2 sx, sy, sz;
          vec4 cx = scanAt(at.zy, ${SCAN.rock}.0, dx.zy, dy.zy, sx);
          vec4 cy = scanAt(at.xz, ${SCAN.rock}.0, dx.xz, dy.xz, sy);
          vec4 cz = scanAt(at.xy, ${SCAN.rock}.0, dx.xy, dy.xy, sz);
          vec4 rock = cx * w.x + cy * w.y + cz * w.z;
          // (Its cracks dark, as they are.)
          diffuseColor.rgb *= rock.rgb * (0.55 + 0.9 * rock.a);
          vec3 lean = vec3(0.0, sx.y, sx.x) * w.x + vec3(sy.x, 0.0, sy.y) * w.y + vec3(sz.x, sz.y, 0.0) * w.z;
          normal = normalize(normal - vRockTurn * clamp(lean * 0.12, -0.9, 0.9));
        }`);
  };
  material.customProgramCacheKey = () => 'riverRock';
  return material;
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
  const root = new Group();
  const mat = waterMaterial(false);
  // Near the field every metre or so, to stand up in waves; coarse beyond.
  const FINE = 1.2;
  const all = stations(FINE, () => true);
  // A river that joins another runs on out into it, fading into its water.
  if (JOIN) {
    const o = all.findLast((q) => q.keep);
    for (let t = 1; t <= 14; t++) all.push({ ...o, s: o.s + t * FINE, x: o.x + o.dx * t * FINE, z: o.z + o.dz * t * FINE });
  }
  const joined = JOIN ? all.findLastIndex((q) => !q.keep) : Infinity;
  all.forEach((o, i) => (o.side = i > joined));
  const list = all.filter((o, i) => !o.keep || i % 6 === 0 || Math.max(Math.abs(o.x), Math.abs(o.z)) < RIVER_REACH);
  // (In stretches, so those out of sight aren't drawn.)
  let from = 0;
  for (let i = 1; i <= list.length; i++) {
    if (i < list.length && list[i].keep && list[i].s - list[from].s < 200) continue;
    if (i - from > 1) root.add(stretch(list.slice(from, Math.min(list.length, i + 1)), mat));
    from = list[i]?.keep === false ? i + 1 : i;
    if (from > i) i = from;
  }
  return root;
}

function stretch(list, mat) {
  const pos = [];
  const st = [];
  const flow = [];
  const run = [];
  const { side } = list.at(-2);
  const f = [0, 0.07, 0.15, 0.24, 0.33, 0.42, 0.5, 0.58, 0.67, 0.76, 0.85, 0.93, 1];
  const index = strip(
    list,
    (o) => f.map((t) => o.left + 0.6 - t * (o.left + o.right + 1.2)),
    (o, u, x, z) => {
      const c = carved(x, z);
      // (Beyond the carved part it lies on the ground, as the laser scan
      // found the water.)
      pos.push(x, c >= 1 ? o.level : Math.max(o.level, heightAt(x, z) + 0.7 * (1 - c)), z);
      const own = (u > 0 ? o.left : o.right) - Math.abs(u);
      let inside = own;
      let there = 1;
      // Where two rivers meet there's no bank between them.
      if (JOIN && Math.hypot(x - JOIN.x, z - JOIN.z) < 60) {
        inside = Math.max(own, -(riverAt(x, z)?.d ?? 99));
        if (side) {
          const main = -(riverAt(x, z, false, JOIN.from)?.d ?? 99);
          there = (1 - ease(main / 7)) * (1 - ease(main / 1.5) * (1 - ease(own / 3)));
        }
      }
      st.push(o.s, u, inside + Math.abs(u), c);
      flow.push(o.dx, o.dz, o.rapid);
      run.push(o.v, o.phase, there);
    },
  );
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('riverSt', new Float32BufferAttribute(st, 4));
  g.setAttribute('riverFlow', new Float32BufferAttribute(flow, 3));
  g.setAttribute('riverRun', new Float32BufferAttribute(run, 3));
  g.setIndex(index);
  const mesh = new Mesh(g, mat);
  mesh.renderOrder = LAYER.water + (side ? 0.5 : 0);
  mesh.receiveShadow = true;
  mesh.userData.kind = 'water';
  return mesh;
}

const ease = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

// The river's standing waves (standingWave in src/sim/routes.js): (height m,
// slope downstream, slope to the left) `s` m along, `u` m left of the middle,
// `inside` m from the bank; run: (speed, phase).
const STANDING_GLSL = /* glsl */ `
vec3 standing(float s, float u, float inside, vec2 run) {
  float len = clamp(6.28318 * run.x * run.x / 9.81, 2.4, 9.0);
  float size = 0.03 * len * smoothstep(1.9, 3.6, run.x) * (0.6 + 0.4 * sin(s * 0.071 + 1.3 * sin(s * 0.023))) * smoothstep(0.4, 4.0, inside);
  float p = run.y + 0.035 * u * u + 0.8 * sin(u * 0.8 + s * 0.13);
  float rise = cos(p) + 0.44 * cos(2.0 * p + 1.57);
  float bow = 0.8 * cos(u * 0.8 + s * 0.13);
  return size * vec3(sin(p) + 0.22 * sin(2.0 * p + 1.57), rise * (6.28318 / len + 0.13 * bow), rise * (0.07 * u + 0.8 * bow));
}
`;

// Running out of a lake (Bohinj's) it's the lake's own water: the same colour
// and nearly as smooth at first, paler and livelier as it picks up speed.
// `gone` (below): 0 at the lake, 1 where it's a river like any other.
const RIVER_COLOUR = [0.2, 0.3, 0.25];
const OUT_OF_LAKE = [0.07, 0.235, 0.2]; // ...though still greener than one off the glaciers

/** Running water (the river), or `still` (lakes and ponds: dark, ruffled only by the wind). */
function waterMaterial(still) {
  const mat = new MeshLambertMaterial({
    color: still ? new Color(0.052, 0.066, 0.042) : new Color(...(OUTLET ? OUT_OF_LAKE : RIVER_COLOUR)), transparent: true, depthWrite: false,
    polygonOffset: !still, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
  });
  if (still) mat.defines = { STILL: '' };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, waterUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n#ifdef STILL\nattribute float rim;\n#else\nattribute vec4 riverSt; attribute vec3 riverFlow; attribute vec3 riverRun; varying float vRapid; varying vec3 vRun;\nuniform float uWaterTime;\n' + STANDING_GLSL + '\n#endif\nvarying vec4 vSt; varying vec2 vFlow; varying vec3 vRiverWorld;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vRiverWorld = position;
        #ifdef STILL
        vSt = vec4(position.x, position.z, rim, 1.0); vFlow = vec2(1.0, 0.0);
        #else
        vSt = riverSt; vFlow = riverFlow.xy; vRapid = riverFlow.z; vRun = riverRun;
        transformed.y += riverSt.w * standing(riverSt.x, riverSt.y, riverSt.z - abs(riverSt.y), riverRun.xy).x;
        vRiverWorld = transformed;
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying vec4 vSt; varying vec2 vFlow; varying vec3 vRiverWorld;
        #ifndef STILL
        varying float vRapid;
        varying vec3 vRun; // (speed, phase; and how much of it is left, running into another)
        #endif
        ${FLOAT_GLSL}
        uniform float uWaterTime;
        ${still ? '' : STANDING_GLSL}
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
        // The same with no grid to it (gradient noise: value noise comes out
        // as squares, however smoothed), about 0.5.
        vec2 rvGrad(vec2 i) { float a = 6.2832 * rvHash(i); return vec2(cos(a), sin(a)); }
        vec3 rvFlow(vec2 p) {
          vec2 i = floor(p), f = p - i;
          vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
          vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
          vec2 ga = rvGrad(i), gb = rvGrad(i + vec2(1.0, 0.0)), gc = rvGrad(i + vec2(0.0, 1.0)), gd = rvGrad(i + vec2(1.0, 1.0));
          float a = dot(ga, f), b = dot(gb, f - vec2(1.0, 0.0)), c = dot(gc, f - vec2(0.0, 1.0)), d = dot(gd, f - vec2(1.0, 1.0));
          return vec3(0.5 + 0.7 * (a + u.x * (b - a) + u.y * (c - a) + u.x * u.y * (a - b - c + d)),
                      0.7 * (ga + u.x * (gb - ga) + u.y * (gc - ga) + u.x * u.y * (ga - gb - gc + gd)
                      + du * (vec2(b - a, c - a) + u.yx * (a - b - c + d))));
        }
        // The broken surface at q (m downstream, m across): (height 0-1, slope
        // down, slope across). Sizes too small for a pixel (pf m) are left out.
        vec3 rvSurface(vec2 q, float pf) {
          vec3 sum = vec3(0.0);
          #define RIPPLE(lx, ly, amp, off, turn) { const float c = cos(turn), s = sin(turn); vec2 e = vec2(c * q.x + s * q.y, c * q.y - s * q.x); vec3 n = rvFlow(vec2(e.x / (lx), e.y / (ly)) + (off)); vec2 g = n.yz * (amp) / vec2(lx, ly); float k = 1.0 - smoothstep(0.15 * (ly), 0.6 * (ly), pf); sum += vec3(n.x * (amp), c * g.x - s * g.y, s * g.x + c * g.y) * k; }
          RIPPLE(4.2, 2.6, 0.17, 3.1, 0.35)
          RIPPLE(1.5, 1.15, 0.085, 17.7, -0.6)
          RIPPLE(0.62, 0.5, 0.036, 41.3, 1.1)
          RIPPLE(0.24, 0.2, 0.011, 7.9, -0.25)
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
          #ifdef STILL
          float speed = 0.25;
          #else
          float fast = smoothstep(1.5, 3.4, vRun.x);
          float speed = vRun.x * (0.22 + 0.78 * smoothstep(-0.5, 8.0, inside));
          #endif
          #ifdef STILL
          inside = 8.0; depth = 2.0;
          #endif
          ${OUTLET && !still ? 'float gone = smoothstep(4.0, 150.0, vSt.x), stirred = smoothstep(0.0, 70.0, vSt.x);' : 'const float gone = 1.0, stirred = 1.0;'}
          // Livelier over shallow stretches, smooth between.
          float riffle = smoothstep(0.35, 0.75, rvFlow(vec2(vSt.x / 46.0, vSt.y / 24.0)).x);
          #ifndef STILL
          riffle = max(riffle * (0.45 + 0.55 * fast), max(vRapid, fast * 0.8));
          #endif
          const float LIFE = 5.0;
          float t = uWaterTime / LIFE;
          vec3 wave = vec3(0.0);
          float streak = 0.0;
          float lace = 0.0;
          float total = 0.0;
          for (int k = 0; k < 2; k++) {
            float ph = fract(t + 0.5 * float(k));
            float turn = floor(t + 0.5 * float(k)) + 0.5 * float(k);
            float w = 1.0 - abs(2.0 * ph - 1.0);
            vec2 q = vec2(vSt.x - speed * (ph - 0.5) * LIFE + turn * 37.3, vSt.y + turn * 11.9);
            vec3 broken = rvSurface(q, pf);
            wave += broken * w * w;
            #ifndef STILL
            // Foam gathers in thin winding lines where the currents meet, a
            // few here and there, drawn out downstream.
            vec2 drawn = q + vec2(1.1, 0.9) * (rvFlow(q / 2.3 + 5.0).yz + 0.4 * rvFlow(q / 0.7 + 25.0).yz);
            float line = 1.0 - abs(2.0 * rvFlow(vec2(drawn.x / 7.0, drawn.y / 1.5) + 60.0).x - 1.0);
            streak += smoothstep(0.86, 0.99, line) * smoothstep(0.52, 0.72, rvFlow(vec2(q.x / 11.0, q.y / 4.0) + 90.0).x) * w * w;
            #endif
            #ifndef STILL
            if (pf < 0.06) lace += (0.5 * rvNoise(q / 0.16 + 31.0).x + 0.32 * rvNoise(q / 0.062 + 7.0).x + 0.18 * rvNoise(q / 0.024).x) * w * w;
            #endif
            total += w * w;
          }
          wave /= sqrt(total);
          streak /= total;
          lace /= total;
          // Boils: smooth slicks welling up among the ripples, carried along.
          float boil = rvFlow(vec2(vSt.x - uWaterTime * 1.5, vSt.y * 1.3) / 6.5 + wave.yz * 0.6).x;
          float rough = (0.8 + 0.9 * riffle) * mix(0.45, 1.25, smoothstep(0.32, 0.62, boil));
          #ifndef STILL
          rough *= 0.75 + 0.65 * fast;
          #endif
          #ifdef STILL
          // (Gusts ruffle patches of it; between them it's glassy.)
          rough = (0.06 + 0.5 * min(length(uWaterWind) / 9.0, 1.0)) * (0.35 + 0.9 * riffle);
          riffle = 0.0;
          #endif
          rough *= mix(0.12, 1.0, stirred);
          vec2 sl = wave.yz * rough;
          #ifndef STILL
          // The standing waves, and their crests breaking back upstream.
          vec3 stand = vSt.w * standing(vSt.x, vSt.y, inside, vRun.xy);
          sl += stand.yz;
          float breaking = fast * smoothstep(-0.02, 0.13, stand.x + 0.3 * stand.y);
          #endif
          // Wind on top of it, a little.
          sl += (rvNoise((vRiverWorld.xz - uWaterWind * uWaterTime * 0.12) / 0.33).yz * 0.05) * min(length(uWaterWind) / 8.0, 1.0) * (1.0 - smoothstep(0.05, 0.2, pf));
          vec2 slope = vFlow * sl.x + vec2(vFlow.y, -vFlow.x) * sl.y;
          vec2 wake = floatSlope(vRiverWorld.xz, pf);
          slope += wake;
          vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
          vec3 p = vRiverWorld;
          ${WATER_SHADE_GLSL}
          float cosv = max(dot(n, v), 0.02);
          // (Far off, the ripples too small to see still tilt it: less like
          // a mirror at a low angle than flat water.)
          cosv = max(cosv, 0.17 * stirred * smoothstep(0.05, 0.6, pf));
          float fres = 0.02 + 0.98 * pow(1.0 - cosv, 5.0);
          vec3 r = reflect(-v, n);
          r.y = abs(r.y);
          vec3 sky = mix(uSkyHorizon, uSkyZenith, smoothstep(0.0, 0.6, r.y));
          // The trees along the banks, low down in it: taller seen from near them.
          float az = atan(r.z, r.x);
          float tops = 0.2 + 0.06 * sin(az * 9.0 + vSt.x / 31.0) + 0.04 * sin(az * 23.0 + vSt.x / 13.0);
          sky = mix(uTreeLine, sky, smoothstep(tops - 0.1, tops + 0.1, r.y));
          vec3 body = outgoingLight * waveLight(wake, v);
          ${OUTLET && !still ? `body = mix(mix(body * vec3(${BOHINJ_WATER.map((v, i) => (v / OUT_OF_LAKE[i]).toFixed(4)).join(', ')}), vec3(0.019, 0.166, 0.153) * uSkyHorizon, 0.21), body, gone);
          body *= .52+.48*smoothstep(3.,6.,abs(vRiverWorld.x)+max(0.,abs(vRiverWorld.z)-23.)); // (under the bridge, as lakeMirror.js has it)` : ''}
          // Boils of siltier water, brighter crests; browner at the edge.
          body *= mix(1.0, 0.86 + 0.28 * boil + 0.5 * (wave.x - 0.15) * rough, stirred);
          body = mix(body * vec3(1.05, 0.95, 0.78), body, smoothstep(0.2, 2.5, inside));
          float murk = mix(1.0, 1.0 - exp(-depth * 2.6), vSt.w);
          float spec = max(dot(r, uSunDir), 0.0);
          float glint = pow(spec, 380.0) * 26.0 + pow(spec, 50.0) * 0.45;
          // Foam: torn streaks where it runs fast and shallow, a line along the bank.
          float foam = streak * (0.25 + 0.75 * riffle 
            #ifndef STILL
            + 0.5 * fast
            #endif
            ) * smoothstep(0.5, 3.0, inside) * 0.7 * stirred;
          foam = max(foam, 0.5 * smoothstep(0.42, 0.62, rvFlow(vec2(vSt.x - uWaterTime * 0.5, vSt.y) / vec2(1.6, 0.5)).x) * (1.0 - smoothstep(0.1, 0.8, abs(inside - 0.35))) * vSt.w * stirred);
          #ifndef STILL
          // Rapids: broken white water, standing where the boulders are.
          float tumble = rvFlow(vRiverWorld.xz / vec2(3.4, 3.1) + 13.0).x * 0.6 + rvFlow(vec2(vSt.x - uWaterTime * 0.8 * max(vRun.x, 1.0), vSt.y) / vec2(2.2, 0.9)).x * 0.5;
          foam = max(foam, breaking * smoothstep(0.38, 0.6, tumble) * 0.95);
          foam = max(foam, vRapid * smoothstep(0.52, 0.76, tumble) * smoothstep(0.2, 1.5, inside) * 0.85);
          #endif
          foam *= 1.0 - 0.7 * smoothstep(0.1, 0.8, pf);
          // Close to, it's a lace of bubbles, not a sheet.
          foam *= mix(smoothstep(0.62, 0.8, lace + 0.24 * foam) * 1.1, 1.0, smoothstep(0.015, 0.06, pf));
          float a = 1.0 - (1.0 - fres) * (1.0 - murk);
          a *= smoothstep(-0.05, 0.25, inside + (1.0 - vSt.w) * 0.3 * (rvNoise(vRiverWorld.xz / 2.0).x - 0.3));
          vec3 colour = (sky * fres + body * (1.0 - fres) * murk) * surfaceShade + uSunGlint * glint * (1.0 - foam) * sunGlint;
          vec3 white = outgoingLight / max(diffuseColor.rgb, 0.01) * 0.72;
          colour = mix(colour, white, foam);
          a = max(a, foam);
          #ifndef STILL
          a *= vRun.z;
          #endif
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
      const r = riverAt((i + 0.5) * STEP - half, (j + 0.5) * STEP - half, true);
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
      ${OUTLET ? `vec2 fromLake = p - vec2(${OUTLET.x.toFixed(3)}, ${OUTLET.z.toFixed(3)});
      if (dot(fromLake, vec2(${OUTLET.dx.toFixed(5)}, ${OUTLET.dz.toFixed(5)})) < ${isBed ? '-0.02' : '0.02'} && length(fromLake) < ${OUTLET.reach.toFixed(1)}) riverOut = 99.0;` : ''}
      ${isBed ? `if (riverOut > ${(BANK + 2.3).toFixed(1)}) discard;` : `if (riverOut < ${(BANK - 0.3).toFixed(1)}) discard;`}`,
    bankColour: !isBed ? '' : /* glsl */ `
      {
        // Rough grass and willow scrub down the bank, shingle along
        // the water and silt under it.
        float nA = gNoise(p / 0.9), nB = gNoise(p / 3.4 + 8.0), nC = gNoise(p / 0.32 + 2.0);
        ${LOCATION.layout.alpine ? `// (Under the trees: the forest floor, mossier towards the water.)
        vec3 scrub = mix(g, vec3(0.046, 0.068, 0.02) * (0.6 + 0.8 * nB), 0.55);` : 'vec3 scrub = g * 0.55 + vec3(0.085, 0.115, 0.035) * (0.6 + 0.8 * nB);'}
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
