// Lights after dark: windows, street lamps, the floodlit ski runs, and the
// towns further off.
//
// What the lamps shine on is worked out once, as a map of the field from
// above: the colour and strength of the light at each spot, and how high it
// reaches. Everything that takes cloud shadows (clouds.js: the ground, snow,
// roads, walls and trees) looks it up, so hundreds of lamps cost no more than
// one. The lamps themselves, and houses' windows from a way off, are points of
// light, all drawn at once.
import {
  AdditiveBlending, BufferGeometry, DataTexture, DataUtils, DynamicDrawUsage, Float32BufferAttribute, Group, HalfFloatType, InstancedMesh, LinearFilter,
  Matrix4, MeshLambertMaterial, Points, RGBAFormat, ShaderMaterial, Vector2, Vector3, Vector4,
} from 'three';
import { LOCATION } from '../sim/location.js';
import { heightAt } from '../sim/terrain.js';
import { FLOOD, STREET, hutLamp, placeLamps } from '../sim/lamps.js';
import { church, churchAt } from '../sim/bohinj.js';
import { FIELD_GLSL, fog4 } from './volfog.js';
import { Solids } from './solids.js';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const dark = new DataTexture(new Uint8Array(4), 1, 1, RGBAFormat);
dark.needsUpdate = true;

export const BEAMS = 3; // headlights at once (groomers.js)
export const lampUniforms = {
  lampMap: { value: dark },
  beamAt: { value: Array.from({ length: BEAMS }, () => new Vector4()) }, // where each is, and how far on (0-1)
  beamTo: { value: Array.from({ length: BEAMS }, () => new Vector3(0, 0, 1)) },
  lampSet: { value: new Vector2(0, 1600) }, // how far on (0-1), half the map's width (m)
};

/** For the windows (facades.js): how far on, and how many are lit (0-1). */
export const windowUniforms = { uWindows: { value: new Vector2(0, 0) } };

export const LAMP_DECLS = /* glsl */ `
uniform sampler2D lampMap;
uniform vec2 lampSet;
uniform vec4 beamAt[${BEAMS}];
uniform vec3 beamTo[${BEAMS}];
// Headlights: far ahead, and work lights a little way behind.
vec3 beamLight(vec3 p, vec3 n) {
  float sum = 0.0;
  for (int i = 0; i < ${BEAMS}; i++) {
    if (beamAt[i].w <= 0.0) continue;
    vec3 d = p - beamAt[i].xyz;
    float l = length(d);
    if (l > 90.0) continue;
    d /= max(l, 0.01);
    float c = dot(d, beamTo[i]);
    float k = smoothstep(0.55, 0.99, c) / (1.0 + l * l / 500.0) + 0.45 * smoothstep(0.2, 0.98, -c) / (1.0 + l * l / 80.0)
      + 0.1 / (1.0 + l * l / 40.0); // (and a little all round, off the snow)
    sum += beamAt[i].w * k * smoothstep(1.0, 5.0, l) * (1.0 - smoothstep(55.0, 90.0, l)) * (0.4 + 0.6 * max(-dot(n, d), 0.0));
  }
  return vec3(2.5, 2.65, 2.75) * sum;
}
// The lamps' light on a surface at p facing n.
vec3 lampLight(vec3 p, vec3 n) {
  if (lampSet.x <= 0.0) return vec3(0.0);
  vec2 uv = p.xz / (2.0 * lampSet.y) + 0.5;
  vec3 beams = beamLight(p, n);
  if (uv.x <= 0.0 || uv.x >= 1.0 || uv.y <= 0.0 || uv.y >= 1.0) return beams;
  vec4 m = texture2D(lampMap, uv);
  // Above the lamps it soon fades, and roofs up there face away from them.
  float over = max(p.y - m.a, 0.0) / 6.0;
  float up = max(n.y, 0.0);
  return beams + m.rgb * lampSet.x * mix(0.4 + 0.6 * up, 0.4 * (1.0 - up), smoothstep(0.0, 0.3, over)) * exp(-over * over);
}
`;

/** How many of the windows are lit at an hour of the clock (0-24). */
export function windowsLit(hours) {
  const h = (hours + 24) % 24;
  if (h < 5) return 0.05 + 0.25 * (1 - smooth(0, 1.5, h));
  if (h < 12) return 0.05 + 0.45 * smooth(5, 7, h);
  return 0.5 + 0.12 * smooth(12, 17, h) - 0.32 * smooth(21.5, 24, h);
}

/** How far on the lamps are, by the sun's height (degrees). */
export const lampsOn = (elevation) => smooth(1, -4, elevation);

// Light colours (linear), and how strong on the ground right under them.
const WARM = [1, 0.68, 0.36];
const WHITE = [1, 0.86, 0.66];
const FLOODLIGHT = [0.86, 0.94, 1];
const COSY = [1, 0.56, 0.24];

const hash = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };

/** Homes and the like: how likely their windows are to be lit (0-1). */
export function occupied(b) {
  if (/shed|barn|hayrack|garage|stable|transformer|church|industrial|warehouse/.test(b.kind)) return 0;
  const h = hash(b.x0, b.z0);
  if (/hotel|station|retail|commercial/.test(b.kind)) return 1.2;
  return h < 0.14 ? 0 : 0.45 + 0.75 * h; // (some are out, or away)
}

/** Pools of light on the ground: { x, z, r (m across /2), up: how high it reaches, rgb }. */
function pools({ street, floods }, buildings, lifts, winter) {
  const out = [];
  const put = (x, z, r, up, colour, k, core) => out.push({ x, z, r, up, rgb: colour.map((c) => c * k), core });
  for (const [i, l] of street.entries()) put(l.x + l.dx * STREET.arm, l.z + l.dz * STREET.arm, 25, STREET.height, i % 5 ? WARM : WHITE, 2.4, 0.3);
  if (winter) {
    for (const l of floods) {
      const reach = Math.min(l.w + 2, 18);
      put(l.x + l.dx * reach, l.z + l.dz * reach, 48 + l.w, FLOOD.height, FLOODLIGHT, 1.35, 0.42);
    }
  }
  for (const line of lifts) {
    for (const t of [line.towers[0], line.towers.at(-1)]) put(t.x, t.z, line.drag ? 18 : 32, 8, WHITE, line.drag ? 1.2 : 1.8);
  }
  // What spills out of the windows.
  for (const b of buildings) {
    if (!occupied(b)) continue;
    const half = Math.hypot(b.x1 - b.x0, b.z1 - b.z0) / 2;
    put((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2, Math.min(half, 26) + 9, 3, COSY, 0.26, 0.8);
  }
  const hut = hutLamp();
  if (hut) put(...hut, 11, 3, WARM, 1.8);
  if (LOCATION.layout.bohinj) {
    // The church, lit up from below.
    for (const part of [church.tower, church.nave].filter(Boolean)) put(...churchAt(part.x, part.z), 25, 26, WHITE, 1.4, 0.7);
  }
  return out;
}

/** The map of light. */
export function bakeLamps(list, half, n) {
  const cell = (2 * half) / n;
  const light = new Float32Array(n * n * 3);
  const up = new Float32Array(n * n);
  const weight = new Float32Array(n * n);
  for (const { x, z, r, up: h, rgb, core = 0.4 } of list) {
    const reach = r + 1.5 * cell; // (heights a little past the light, to blend with)
    const at = (v) => (v + half) / cell - 0.5;
    const [i0, i1] = [Math.max(0, Math.ceil(at(x - reach))), Math.min(n - 1, Math.floor(at(x + reach)))];
    const [j0, j1] = [Math.max(0, Math.ceil(at(z - reach))), Math.min(n - 1, Math.floor(at(z + reach)))];
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const d = Math.hypot((i + 0.5) * cell - half - x, (j + 0.5) * cell - half - z);
        if (d > reach) continue;
        // (Bright underneath, falling away with no edge.)
        const k = Math.max(0, 1 - (d / r) ** 2) ** 2 / (1 + (d / (core * r)) ** 2);
        const w = k * rgb[1] + 1e-4;
        const o = j * n + i;
        for (let c = 0; c < 3; c++) light[o * 3 + c] += rgb[c] * k;
        up[o] += h * w;
        weight[o] += w;
      }
    }
  }
  const data = new Uint16Array(n * n * 4);
  for (let o = 0; o < n * n; o++) {
    if (!weight[o]) continue;
    const y = heightAt(((o % n) + 0.5) * cell - half, (Math.floor(o / n) + 0.5) * cell - half);
    for (let c = 0; c < 3; c++) data[o * 4 + c] = DataUtils.toHalfFloat(light[o * 3 + c]);
    data[o * 4 + 3] = DataUtils.toHalfFloat(y + up[o] / weight[o]);
  }
  const map = new DataTexture(data, n, n, RGBAFormat, HalfFloatType);
  map.minFilter = map.magFilter = LinearFilter;
  map.needsUpdate = true;
  return map;
}

/** The points of light: { x, y, z, size (m across), rgb, from: not drawn nearer than this (m), when: lit once this many windows are }. */
function points({ street, floods }, buildings, lifts, winter) {
  const out = [];
  const put = (x, y, z, size, colour, k = 1, from = 0, when = 0) => out.push({ x, y, z, size, rgb: colour.map((c) => c * k), from, when });
  for (const [i, l] of street.entries()) put(l.x + l.dx * STREET.arm, l.y + STREET.height - 0.12, l.z + l.dz * STREET.arm, 2.6, i % 5 ? WARM : WHITE);
  if (winter) for (const l of floods) put(l.x + l.dx * 0.7, l.y + FLOOD.height + 0.1, l.z + l.dz * 0.7, 4.6, FLOODLIGHT, 1.2);
  for (const line of lifts) {
    for (const t of [line.towers[0], line.towers.at(-1)]) put(t.x, t.top + (line.drag ? 0.6 : 1.6), t.z, 2.8, WHITE);
  }
  // Each house's windows, from too far off to see them as windows: on both
  // long sides.
  for (const b of buildings) {
    const home = occupied(b);
    if (!home) continue;
    const [cx, cz] = [(b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2];
    const p = b.pts;
    const sides = p.map(([x, z], i) => {
      const [u, v] = p[(i + 1) % p.length];
      return { x: (x + u) / 2, z: (z + v) / 2, l: Math.hypot(u - x, v - z), nx: v - z, nz: x - u };
    }).sort((a, c) => c.l - a.l).slice(0, 2);
    for (const [k, s] of sides.entries()) {
      const out2 = Math.sign(s.nx * (s.x - cx) + s.nz * (s.z - cz)) || 1;
      const l = s.l || 1;
      const y = b.y0 + 1.9 + (b.eave - b.y0 > 5 ? 2.7 * Math.round(hash(b.z0, k)) : 0);
      put(s.x + (s.nx / l) * out2 * 0.4, y, s.z + (s.nz / l) * out2 * 0.4, 1.5, COSY, 0.8, 130, hash(b.x1 + k * 3, b.z1) / home);
    }
  }
  const hut = hutLamp();
  if (hut) put(hut[0], heightAt(...hut) + 2.4, hut[1], 1.4, WARM);
  return out;
}

/** Lamps over the towns beyond the detailed map, from their outlines ([x, z, ...] each, m). */
export function townPoints(towns, edge, most) {
  const out = [];
  let seed = 5;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const areas = towns.map((p) => {
    let a = 0;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) a += p[j] * p[i + 1] - p[i] * p[j + 1];
    return Math.abs(a) / 2;
  });
  const each = Math.max(1100, areas.reduce((a, b) => a + b, 0) / most); // m2 a lamp
  towns.forEach((p, t) => {
    const xs = p.filter((_, i) => i % 2 === 0);
    const zs = p.filter((_, i) => i % 2);
    const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    const tries = Math.ceil(((x1 - x0) * (z1 - z0)) / each);
    for (let k = 0; k < tries; k++) {
      const [x, z] = [x0 + rnd() * (x1 - x0), z0 + rnd() * (z1 - z0)];
      const [c, bright] = [rnd(), rnd()];
      if (Math.max(Math.abs(x), Math.abs(z)) < edge) continue;
      let within = false;
      for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
        if (p[i + 1] > z !== p[j + 1] > z && x < ((p[j] - p[i]) * (z - p[i + 1])) / (p[j + 1] - p[i + 1]) + p[i]) within = !within;
      }
      if (within) out.push({ x, y: heightAt(x, z) + 7, z, size: 4.2, rgb: (c < 0.55 ? WARM : c < 0.85 ? WHITE : COSY).map((v) => v * (0.75 + 0.9 * bright)), from: 0, when: 0 });
    }
  });
  return out;
}

const pointUniforms = {
  uOn: { value: new Vector4(0, 0, 500, 2) }, // how far on, windows lit, pixels a metre is at 1 m, the smallest point (pixels)
  uTime: { value: 0 },
  fogMistA: { value: fog4.a },
  fogMistB: { value: fog4.b },
  fogSun: { value: fog4.sun },
  fogUnder: { value: fog4.under },
  fogTop: { value: fog4.top },
};

function pointMaterial(mirror = null) {
  return new ShaderMaterial({
    uniforms: pointUniforms,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    premultipliedAlpha: true, // (just added on: what's behind keeps its alpha)
    vertexShader: /* glsl */ `
      attribute vec4 glow; // how bright and what colour, how big
      attribute vec2 when;
      uniform vec4 uOn;
      uniform float uTime;
      varying vec3 vGlow;
      varying vec3 vAt;
      void main() {
        vec3 p = position;
        ${mirror == null ? '' : `p.y = 2.0 * (${mirror.toFixed(2)}) - p.y;`}
        vec4 at = viewMatrix * vec4(p, 1.0);
        float far = length(at.xyz);
        at.xyz *= max(0.5, 1.0 - 0.45 / far); // (out in front of what it's fixed to)
        gl_Position = projectionMatrix * at;
        vAt = p;
        float size = glow.w * uOn.z / far * ${mirror == null ? '1.0' : '0.6'};
        // Too far off to see its size, it's a point that gets fainter.
        float faint = clamp(size / uOn.w, 0.0, 1.0);
        gl_PointSize = ${mirror == null ? 'clamp(size, uOn.w, 90.0)' : 'clamp(size * 5.0, 14.0, 90.0)'};
        // The air makes the far ones shimmer.
        float shimmer = 1.0 - 0.3 * smoothstep(900.0, 3000.0, far) * (0.5 + 0.5 * sin(uTime * (5.0 + 4.0 * fract(p.x * 0.37)) + p.z));
        vGlow = glow.rgb * uOn.x * shimmer * mix(0.72, 1.0, faint) * smoothstep(when.x * 0.7, when.x + 1.0, far) * step(when.y, max(uOn.y, 0.0001));
        if (vGlow.r + vGlow.g < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      ${FIELD_GLSL}
      varying vec3 vGlow;
      varying vec3 vAt;
      void main() {
        ${mirror == null ? 'float r = length(gl_PointCoord - 0.5) * 2.0;' : `// (Ripples draw it out into a streak towards you.)
        vec2 q = (gl_PointCoord - 0.5) * 2.0;
        float r = length(vec2(q.x * 5.0, q.y));`}
        if (r > 1.0) discard;
        float core = 1.0 - smoothstep(0.1, 0.34, r);
        float halo = (1.0 - r) * (1.0 - r);
        // (The middle of a lamp is white, whatever colour its light is.)
        vec3 c = vGlow * halo * 0.75 + mix(vGlow, vec3(max(vGlow.r, vGlow.g)), 0.6) * core;
        float range = distance(cameraPosition, vAt);
        float od = fogUnder.w * range + range * range * 2.5e-9;
        if (fogMistA.x > 0.0 || fogMistA.z > 0.0) od += vfAlong(cameraPosition, vAt, vec3(0.0)).x;
        gl_FragColor = vec4(c * exp(-od), 0.0);
        #include <colorspace_fragment>
        gl_FragColor.a = 0.0;
      }`,
  });
}

function pointCloud(list) {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(list.flatMap((q) => [q.x, q.y, q.z]), 3));
  g.setAttribute('glow', new Float32BufferAttribute(list.flatMap((q) => [...q.rgb, q.size]), 4));
  g.setAttribute('when', new Float32BufferAttribute(list.flatMap((q) => [q.from, q.when]), 2));
  return g;
}

/** How far on the lamps are now (0-1). */
export const lampsLit = () => pointUniforms.uOn.value.x;

/**
 * Points of light that move (a gondola's cabins), each { size, rgb, from }:
 * write their places in `at`, then `show(how many)`.
 */
export class MovingLights {
  constructor(lights) {
    const g = pointCloud(lights.map(({ size, rgb, from = 0 }) => ({ x: 0, y: 0, z: 0, size, rgb, from, when: 0 })));
    this.at = g.attributes.position;
    this.at.setUsage(DynamicDrawUsage);
    this.mesh = new Points(g, pointMaterial());
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.userData.perfPart = 'Lights';
    this.show(0);
  }

  show(n) {
    this.mesh.visible = n > 0;
    this.mesh.geometry.setDrawRange(0, n);
    if (!n) return;
    this.at.clearUpdateRanges();
    this.at.addUpdateRange(0, n * 3);
    this.at.needsUpdate = true;
  }
}

/** A street lamp, and a floodlight, reaching along +x. */
function streetPost() {
  const s = new Solids();
  const h = STREET.height;
  s.bar([0, -0.4, 0], [0, h - 0.1, 0], 0.07, '#4a5054', 6, 0.05);
  s.bar([0, h - 0.12, 0], [STREET.arm, h, 0], 0.035, '#4a5054', 5);
  s.box(STREET.arm, h - 0.01, 0, 0.62, 0.1, 0.24, '#3a3f43');
  s.box(STREET.arm, h - 0.075, 0, 0.5, 0.03, 0.18, '#e9e4d2');
  return s.geometry();
}

function floodPost() {
  const s = new Solids();
  const h = FLOOD.height;
  s.bar([0, -0.6, 0], [0, h, 0], 0.13, '#8b9498', 7, 0.08);
  s.bar([0.1, h - 0.1, -0.75], [0.1, h - 0.1, 0.75], 0.045, '#8b9498', 5);
  for (const z of [-0.5, 0.5]) {
    s.box(0.32, h + 0.06, z, 0.24, 0.5, 0.62, '#2c3135', [0, 0, -0.75]);
    s.box(0.44, h - 0.02, z, 0.03, 0.42, 0.54, '#e8eef0', [0, 0, -0.75]);
  }
  s.box(-0.02, 1.3, 0.16, 0.3, 0.6, 0.2, '#c8ced0'); // (its switch box)
  return s.geometry();
}

const POST_CELL = 400;
const POSTS_SEEN = 700; // m

export class NightLights {
  /**
   * @param {import('../sim/obstacles.js').Obstacles} obstacles
   * @param {{ mapSize: number, paint: (m: import('three').Material) => import('three').Material }} opts
   */
  constructor(obstacles, { mapSize, paint = (m) => m }) {
    this.mapSize = mapSize;
    this.group = new Group();
    this.on = 0;
    this.hours = 12;
    this.winter = null;
    this.towns = LOCATION.data?.towns ?? []; // (outlines of those beyond the detailed map: tools/bake_towns.py)
    this.mirrorIn = null;
    this.mat = pointMaterial();
    this.posts = new Group();
    this.group.add(this.posts);
    this.paint = paint;
    this.setObstacles(obstacles);
  }

  /** The buildings as they are now (after an edit too). */
  setObstacles(obstacles) {
    this.buildings = obstacles.buildings;
    this.lifts = obstacles.lifts;
    this.lamps = obstacles.lamps ?? placeLamps(this.buildings, this.lifts);
    this.#drawPosts();
    this.stale = true;
    this.refresh();
  }

  #drawPosts() {
    for (const m of [...this.posts.children]) {
      this.posts.remove(m);
      m.geometry.dispose();
      m.dispose();
    }
    this.postMat ??= this.paint(new MeshLambertMaterial({ vertexColors: true }));
    const at = new Matrix4();
    for (const [list, geo] of [[this.lamps.street, streetPost], [this.lamps.floods, floodPost]]) {
      const cells = new Map();
      for (const l of list) {
        const k = `${Math.floor(l.x / POST_CELL)},${Math.floor(l.z / POST_CELL)}`;
        if (!cells.has(k)) cells.set(k, []);
        cells.get(k).push(l);
      }
      const shape = list.length ? geo() : null;
      for (const some of cells.values()) {
        const m = new InstancedMesh(shape.clone(), this.postMat, some.length);
        some.forEach((l, i) => m.setMatrixAt(i, at.makeRotationY(Math.atan2(-l.dz, l.dx)).setPosition(l.x, l.y, l.z)));
        m.computeBoundingSphere();
        m.castShadow = m.receiveShadow = true;
        this.posts.add(m);
      }
      shape?.dispose();
    }
  }

  /** A scene to draw the lamps in upside down, for a lake to mirror (y: the water's level). */
  mirrorTo(scene, y) {
    this.mirrorIn = { scene, y };
    this.stale = true;
    this.refresh();
  }

  /** The sun's height (degrees), the clock (0-24), and whether the ski runs are open. */
  set(elevation, hours, winter) {
    this.on = lampsOn(elevation);
    this.hours = hours;
    if (winter !== this.winter) {
      this.winter = winter;
      this.stale = true;
    }
    this.refresh();
  }

  refresh() {
    const lit = windowsLit(this.hours);
    lampUniforms.lampSet.value.x = this.on;
    windowUniforms.uWindows.value.set(this.on, lit);
    pointUniforms.uOn.value.x = this.on;
    pointUniforms.uOn.value.y = lit;
    // (Nothing to work out until it first gets dark.)
    if (this.on > 0 && this.stale) this.#build();
    if (this.points) this.points.visible = this.on > 0;
    if (this.mirrored) this.mirrored.visible = this.on > 0;
  }

  #build() {
    this.stale = false;
    const half = (LOCATION.data?.size ?? 1200) / 2;
    if (lampUniforms.lampMap.value !== dark) lampUniforms.lampMap.value.dispose();
    lampUniforms.lampMap.value = bakeLamps(pools(this.lamps, this.buildings, this.lifts, this.winter), half, this.mapSize);
    lampUniforms.lampSet.value.y = half;
    const list = points(this.lamps, this.buildings, this.lifts, this.winter);
    list.push(...townPoints(this.towns, half - 20, 7000));
    this.points?.geometry.dispose();
    const g = pointCloud(list);
    if (this.points) this.points.geometry = g;
    else {
      this.points = new Points(g, this.mat);
      this.points.frustumCulled = false;
      this.points.renderOrder = 5;
      this.points.userData.perfPart = 'Lights';
      this.group.add(this.points);
    }
    if (this.mirrorIn) {
      if (this.mirrored) this.mirrored.geometry = g;
      else {
        this.mirrored = new Points(g, pointMaterial(this.mirrorIn.y));
        this.mirrored.frustumCulled = false;
        this.mirrored.renderOrder = 10;
        this.mirrorIn.scene.add(this.mirrored);
      }
    }
  }

  /** Each frame: `pixelsHigh` the picture's height, in pixels. */
  update(camera, pixelsHigh, time) {
    pointUniforms.uTime.value = time;
    pointUniforms.uOn.value.z = (camera.projectionMatrix.elements[5] * pixelsHigh) / 2;
    pointUniforms.uOn.value.w = Math.max(2.4, pixelsHigh / 330);
    const e = camera.matrixWorld.elements;
    for (const m of this.posts.children) {
      const { center, radius } = m.boundingSphere;
      m.visible = Math.hypot(center.x - e[12], center.y - e[13], center.z - e[14]) - radius < POSTS_SEEN;
    }
  }
}
