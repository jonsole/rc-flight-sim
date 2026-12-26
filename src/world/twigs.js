// Fine twigs for bare trees. Real crowns end in thousands of twigs, far too
// many to model, so each branch carries a few sprays of them: pictures of a
// branching shoot with everything between the twigs cut out, two crossed
// cards each, so a spray has some depth from any side.
//
// They're part of the wood's own mesh (src/world/fluffy.js crownWood): the
// attribute aTwig is where on the picture a point is, plus one; solid wood
// has none (0, 0). They only show while a tree could be bare (uTwigs).
import { CanvasTexture, DoubleSide, MeshDepthMaterial, RGBADepthPacking, Vector3 } from 'three';
import { rng } from '../sim/treeShapes.js';
import { DITHER } from './shadows.js';

/** The pictures: spreading (two of them), hanging (birch) and stout (ash, horse chestnut). */
const FORMS = [
  { seed: 5, spread: 0.8, kids: 7, bend: 0.1, thick: 1 },
  { seed: 17, spread: 0.95, kids: 6, bend: 0.25, thick: 1 },
  { seed: 29, spread: 0.42, kids: 7, bend: 0.12, thick: 0.75 },
  { seed: 43, spread: 0.7, kids: 5, bend: -0.45, thick: 1.5 },
];
export const TWIG_FORMS = { spread: [0, 1], hang: [2], stout: [3] };
const COLS = FORMS.length;

/** Shared by every material with twigs: the picture, and whether they show (trees out of leaf). */
export const twigUniforms = { uTwigMap: { value: null }, uTwigs: { value: 1 } };

let px = 256;
/** How big to draw the pictures (pixels each): set before the first use. */
export function setTwigDetail(size) {
  px = size;
}

/** One shoot, from its foot (x, y) at angle a (0 up), and all that grows from it. */
function shoot(g, rnd, f, x, y, a, len, w, level) {
  const n = 7;
  const pts = [[x, y, a]];
  let h = a;
  for (let i = 0; i < n; i++) {
    h += (rnd() - 0.5) * 0.24 + (f.bend * (a - (level ? 0 : a))) / n;
    x += (Math.sin(h) * len) / n;
    y -= (Math.cos(h) * len) / n;
    pts.push([x, y, h]);
  }
  for (let i = 0; i < n; i++) {
    g.lineWidth = Math.max(px * 0.0035, w * (1 - (0.72 * i) / n));
    g.beginPath();
    g.moveTo(pts[i][0], pts[i][1]);
    g.lineTo(pts[i + 1][0], pts[i + 1][1]);
    g.stroke();
  }
  if (level >= 2) return;
  const kids = Math.max(2, Math.round(f.kids * [1, 0.55][level]));
  let side = rnd() < 0.5 ? -1 : 1;
  for (let k = 0; k < kids; k++) {
    const t = 0.12 + (0.82 * (k + rnd() * 0.7)) / kids;
    const [kx, ky, ka] = pts[Math.min(n, Math.round(t * n))];
    // Longest a third of the way up, so the spray is broad, then pointed.
    const reach = level ? 0.55 * (1 - 0.6 * t) : 0.62 * Math.min(1, 0.55 + t * 1.6) * (1.08 - 0.75 * t);
    shoot(g, rnd, f, kx, ky, ka + side * f.spread * (0.75 + rnd() * 0.5), len * reach * (0.8 + rnd() * 0.35), w * 0.55, level + 1);
    side = -side;
  }
}

/** The twig pictures, side by side (only their coverage is used). */
export function twigTexture() {
  if (twigUniforms.uTwigMap.value) return twigUniforms.uTwigMap.value;
  const c = document.createElement('canvas');
  c.width = px * COLS;
  c.height = px;
  const g = c.getContext('2d');
  g.strokeStyle = '#fff';
  g.lineCap = 'round';
  FORMS.forEach((f, k) => {
    g.save();
    g.beginPath();
    g.rect(k * px + 2, 2, px - 4, px);
    g.clip();
    shoot(g, rng(f.seed), f, (k + 0.5) * px, px, 0, px * 0.9, px * 0.011 * f.thick, 0);
    g.restore();
  });
  const t = new CanvasTexture(c);
  t.anisotropy = 4;
  twigUniforms.uTwigMap.value = t;
  return t;
}

/**
 * How much of this pixel is twig (GLSL, 1 on solid wood). Far off the
 * smaller copies of the picture thin the twigs to a haze: kept up a little,
 * as the eye joins them.
 */
export const twigGLSL = /* glsl */ `
  uniform sampler2D uTwigMap;
  float twigCover(vec2 at) {
    if (at.y < 0.5) return 1.0;
    vec2 uv = at - 1.0;
    vec2 sz = vec2(textureSize(uTwigMap, 0));
    vec2 dx = dFdx(uv * sz), dy = dFdy(uv * sz);
    float lod = max(0.0, 0.5 * log2(max(max(dot(dx, dx), dot(dy, dy)), 1e-6)));
    return min(1.0, texture2D(uTwigMap, uv).a * (1.0 + 0.3 * lod));
  }`;
/**
 * How much of a pixel to cover, in the quarters the screen's anti-aliasing
 * has (4 samples a pixel): phones draw anything between as a grid of dots.
 */
export const COVER_STEP = 'float coverStep(float a) { return floor(a * 4.0 + 0.6) * 0.25; }';
const TWIG_VERTEX_HEAD = 'attribute vec2 aTwig;\nvarying vec2 vTwig;\nuniform float uTwigs;';
/** (In leaf, folded away to nothing.) */
const TWIG_VERTEX = `
  vTwig = aTwig;
  if (aTwig.y > 0.5 && uTwigs < 0.5) transformed = vec3(0.0);`;

/** Let a wood material draw twig sprays, their edges soft by the screen's anti-aliasing. */
export function addTwigs(material) {
  twigTexture();
  material.side = DoubleSide;
  material.alphaToCoverage = true;
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    prev?.(shader, renderer);
    Object.assign(shader.uniforms, twigUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${TWIG_VERTEX_HEAD}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${TWIG_VERTEX}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vTwig;\n${COVER_STEP}\n${twigGLSL}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          float cover = coverStep(twigCover(vTwig));
          if (cover < 0.2) discard;
          diffuseColor.a *= cover;
        }`)
      // (A spray is lit the same whichever face you see.)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        if (vTwig.y > 0.5) normal *= faceDirection;`);
  };
  const prevKey = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}|twigs`;
  material.needsUpdate = true;
  return material;
}

let depthMat = null;
/** For the shadow map: the twigs' shadows, not their cards'. */
export function twigDepthMaterial() {
  if (depthMat) return depthMat;
  twigTexture();
  depthMat = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, side: DoubleSide });
  depthMat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, twigUniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${TWIG_VERTEX_HEAD}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${TWIG_VERTEX}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vTwig;\nuniform sampler2D uTwigMap;\n${DITHER}`)
      // (A shadow map pixel is much bigger than a twig: by how much of it they
      // cover. Each card's pattern is shifted, so overlapping ones add up.)
      .replace('#include <map_fragment>', 'if (vTwig.y > 0.5 && texture2D(uTwigMap, vTwig - 1.0).a < fract(shadowDither() + gl_FragCoord.z * 971.0)) discard;');
  };
  depthMat.customProgramCacheKey = () => 'twigDepth';
  return depthMat;
}

/** Collects sprays: `add` them, then read the arrays (six points a card, two cards a spray). */
export class Sprays {
  constructor(seed, form = 'spread') {
    this.rnd = rng(seed);
    this.forms = TWIG_FORMS[form];
    this.pos = [];
    this.nrm = [];
    this.twig = [];
  }

  /** A spray from `at`, growing along `dir` (unit), `len` long. */
  add(at, dir, len) {
    const { rnd } = this;
    const col = this.forms[Math.floor(rnd() * this.forms.length)];
    const flip = rnd() < 0.5;
    const a = new Vector3(0, 1, 0).cross(dir);
    if (a.lengthSq() < 1e-4) a.set(1, 0, 0);
    a.normalize().applyAxisAngle(dir, rnd() * Math.PI);
    const b = a.clone().cross(dir);
    const tip = at.clone().addScaledVector(dir, len);
    // Lit from outside the crown, a little from above.
    const n = new Vector3(tip.x, 0, tip.z);
    if (n.lengthSq() < 1e-6) n.set(1, 0, 0);
    n.normalize().setY(0.22).normalize();
    for (const side of [a, b]) {
      const p = [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]];
      for (const [u, v] of p) {
        const q = (v ? tip : at).clone().addScaledVector(side, u * len * 0.5);
        this.pos.push(q.x, q.y, q.z);
        this.nrm.push(n.x, n.y, n.z);
        this.twig.push(1 + (col + 0.5 + (flip ? -u : u) * 0.49) / COLS, 1.002 + v * 0.99);
      }
    }
  }
}
