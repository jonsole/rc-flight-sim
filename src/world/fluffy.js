// Broadleaf crowns carry sprays of leaves around the ends of branching
// limbs. The leaf cards face the camera, with normals set by the shoots.
// Both the wood and foliage grow from the collision clumps in treeShapes.js.
//
// The seasons work card by card: leaves come out (cards grow) through the
// spring and fall (shrink away) in autumn, in each card's own order, leaving
// the branches (crownBranches) bare in winter.
import {
  BufferGeometry, Float32BufferAttribute, CanvasTexture, DoubleSide, MeshLambertMaterial,
  MeshDepthMaterial, RGBADepthPacking, Sphere, Vector3, InstancedMesh, IcosahedronGeometry, MeshBasicMaterial,
  CatmullRomCurve3, TubeGeometry,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng, noise3, crownShape, CROWN_SEEDS } from '../sim/treeShapes.js';
import { SPECIES } from './species.js';
import { leafLighting, leafUniforms } from './trees.js';
import { TREE_SUN_VERTEX, treeSunLight } from './treeSun.js';
import { Sprays } from './twigs.js';

/** Cards per clump for a detail level (2 full, 1, 0, 'blob' for far away). */
const CARDS = { 2: 16, 1: 10, 0: 6, blob: 4 };

/**
 * Leaves: about LEAF_M long on every tree and bush. A card's leaf picture
 * scales with the card, and cards with their tree, so the picture comes in
 * four versions, from big leaves to many small ones, and each card picks the
 * one that gives leaves of that size (CARD_VERTEX). And each species has its
 * own leaf shape: one row of the atlas each (LEAF_ROWS, src/world/species.js).
 */
const LEAF_M = 0.16;
/** The versions' leaf sizes, relative to the first (the atlas's columns). */
const LEAF_SIZES = [1, 0.7, 0.5, 0.35];
/** Leaf length in the first version, as a fraction of the card's width. */
const LEAF_FRAC = 0.1;
/** The atlas's rows: a leaf shape each (in the species' order, SPECIES_ORDER). */
export const LEAF_ROWS = ['oak', 'ash', 'beech', 'sycamore', 'horseChestnut', 'birch', 'hawthorn', 'scotsPine', 'spruce', 'leyland', 'larch', 'yew', 'cedar'];
// Bright leaf tips pass more light than overlapping leaves at the stalk.
// Sample brightness before seasonal tinting so autumn keeps its own hue.
// The distant atlas already contains the occlusion of the whole spray.
export const LEAF_EXPOSURE = /* glsl */ `
  #ifdef IMPOSTOR
    float leafRow = vSpecies;
    float tip = smoothstep(0.18, 0.79, alb.g / max(alb.a, 0.01));
  #else
    float leafRow = vLeafCell.y;
    float tip = smoothstep(0.38, 1.06, diffuseColor.g) * mix(0.64, 1.0, vCardUp);
  #endif
  float leafExposure = mix(0.16, 1.0, tip)
    * (leafRow < ${LEAF_ROWS.indexOf('scotsPine').toFixed(1)} ? 1.0 : 0.28);
`;

// Use the same bend for leaf cards, their shadows and the distant atlas.
// The central leader stays fixed. Most of the bend is at the tips.
export const TIP_BEND = 0.75;
export const bendGLSL = `float crownBend(float row) {
  const float bends[${LEAF_ROWS.length}] = float[](${LEAF_ROWS.map(name =>
    ((SPECIES[name]?.bend ?? 0) * TIP_BEND).toFixed(5)).join(', ')});
  return bends[int(row + 0.5)];
}`;

/**
 * Which way a flat spray lies: the way along it (aFlat, in the crown's
 * space, stretched `tall`) and across it. A whole bough's aFlat is 3 + its
 * roll about that way (radians) long: its two halves hang down either side.
 */
export const boughGLSL = `
vec3 boughAlong(vec3 way, float tall, out vec3 across) {
  float l = length(way);
  vec3 along = normalize(way * vec3(1.0, tall, 1.0));
  across = normalize(cross(vec3(0.0, 1.0, 0.0), along) + vec3(1e-4, 0.0, 0.0));
  if (l > 1.5) {
    along = way / l; // (its slope is given as it's seen)
    float roll = l - 3.0;
    across = across * cos(roll) + cross(along, across) * sin(roll);
  }
  return along;
}
`;

/**
 * Each species' leaf: how big against the 16 cm average, how many more to
 * cover as much (open, compound leaves need more), and its outline, drawn
 * tip up from (0, -len) to the stalk at (0, len).
 */
const LEAF_FORMS = {
  // Lobed, wavy edged.
  oak: { size: 1, more: 1.15, draw: (g, len) => outline(g, len, (t) => 0.42 * Math.sin(Math.PI * Math.pow(t, 0.8)) * (0.62 + 0.38 * Math.abs(Math.sin(t * Math.PI * 4.5)))) },
  // Rows of small pointed leaflets along a stalk.
  ash: { size: 1.25, more: 1.7, draw: (g, len) => {
    for (let k = 0; k < 4; k++) {
      const y = -len * 0.55 + k * len * 0.42;
      for (const sd of [-1, 1]) leaflet(g, sd * len * 0.2, y, len * 0.3, len * 0.09, sd * (Math.PI / 2 - 0.5));
    }
    leaflet(g, 0, -len * 0.8, len * 0.28, len * 0.09, 0);
    g.fillRect(-len * 0.02, -len * 0.7, len * 0.04, len * 1.6);
  } },
  // Plain oval.
  beech: { size: 0.9, more: 1, draw: (g, len) => outline(g, len, (t) => 0.36 * Math.pow(Math.sin(Math.PI * t), 0.75)) },
  // Five pointed lobes, like a maple's.
  sycamore: { size: 1.15, more: 1.1, draw: (g, len) => palmate(g, len, 5, 0.42, 1.1) },
  // A hand of five to seven broad leaflets.
  horseChestnut: { size: 1.5, more: 1.8, draw: (g, len) => {
    for (let k = 0; k < 7; k++) {
      const a = (k - 3) * 0.42;
      const l = len * (k === 3 ? 0.95 : 0.8 - Math.abs(k - 3) * 0.08);
      leaflet(g, Math.sin(a) * l * 0.5, len * 0.45 - Math.cos(a) * l * 0.5, l * 0.5, l * 0.17, a);
    }
  } },
  // Small, triangular, pointed.
  birch: { size: 0.7, more: 1, draw: (g, len) => outline(g, len, (t) => 0.4 * Math.min(1, t * 1.25) * Math.pow(1 - t, 0.35)) },
  // Small and deeply lobed.
  hawthorn: { size: 0.7, more: 1.25, draw: (g, len) => palmate(g, len, 3, 0.3, 0.85) },
  // Conifers' needles.
  // Scots pine: tufts of long paired needles.
  scotsPine: { size: 1.5, more: 1.3, draw: (g, len) => {
    for (let k = 0; k < 12; k++) needle(g, 0, len * 0.6, ((k / 11) - 0.5) * 2.2, len * 1.5, len * 0.07);
  } },
  // Spruce: a whole bough to a picture (see boughPicture).
  spruce: { bough: true },
  // Leyland cypress: flat feathery fronds of tiny scale-leaves.
  leyland: { size: 1.1, more: 1.05, draw: (g, len) => {
    for (let k = -2; k <= 2; k++) {
      const a = k * 0.35;
      for (let j = 0; j < 6; j++) {
        const d = len * (0.15 + j * 0.17);
        leaflet(g, Math.sin(a) * d, len * 0.8 - Math.cos(a) * d, len * 0.13, len * 0.07, a);
      }
    }
  } },
  // Larch: a whole bough too, airier.
  larch: { bough: true, airy: true },
  // Cedar: dense little rosettes of short stiff needles.
  cedar: { size: 0.8, more: 1.3, draw: (g, len) => {
    for (let k = 0; k < 22; k++) needle(g, 0, 0, (k / 22) * Math.PI * 2 + 0.1, len * 0.55, len * 0.09);
  } },
  // Yew: flat sprays of short flat needles either side of a twig.
  yew: { size: 0.9, more: 1.05, draw: (g, len) => {
    g.fillRect(-len * 0.03, -len, len * 0.06, len * 2);
    for (let k = 0; k < 11; k++) {
      const y = -len * 0.85 + (k / 10) * len * 1.7;
      for (const sd of [-1, 1]) needle(g, 0, y, sd * 1.35, len * 0.42, len * 0.1);
    }
  } },
};

/**
 * A spruce's spray, from its foot at the bottom of the picture (T across) to
 * its tip at the top. As a real one grows: a stem that wanders a little, side
 * shoots at uneven distances, of uneven lengths, curving forward, with
 * shoots of their own, each a brush of short needles; dark inside, bright at
 * the tips. A larch's (`airy`) has fewer, in soft tufts that fall one by one
 * in autumn.
 */
function boughPicture(g, T, rnd, airy = false) {
  const shoots = [];
  const wander = (rnd() - 0.5) * 0.12;
  const stem = (t) => [T * (0.5 + wander * Math.sin(t * Math.PI) + 0.03 * Math.sin(t * 7 + wander * 40)), T * (0.99 - 0.95 * t)];
  // A shoot: from (x, y) at angle a (0 up), l long, bending by `bend`.
  const grow = (x, y, a, l, bend, t, order) => {
    const pts = [[x, y]];
    const N = order ? 3 : 5;
    for (let k = 1; k <= N; k++) {
      const h = a + bend * (k / N);
      x += (Math.sin(h) * l) / N;
      y -= (Math.cos(h) * l) / N;
      pts.push([x, y]);
    }
    shoots.push({ pts, l, t, order });
    return pts;
  };
  shoots.push({ pts: Array.from({ length: 9 }, (_, k) => stem(k / 8)), l: T * 0.95, t: 0.5, order: 0 });
  let sd = rnd() < 0.5 ? -1 : 1;
  for (let t = 0.05; t < 0.94; t += (airy ? 0.055 : 0.044) * (0.6 + rnd() * 0.8)) {
    sd = rnd() < 0.8 ? -sd : sd;
    if (rnd() < 0.07) continue; // (one lost)
    const wide = Math.pow(Math.min(1, (t + 0.12) / 0.45), 0.8) * Math.pow(1 - t, 0.62);
    const l = T * (0.06 + 0.5 * wide * (0.55 + rnd() * 0.6));
    const [x, y] = stem(t);
    const a = sd * (1.02 - 0.42 * t + (rnd() - 0.5) * 0.4);
    const pts = grow(x, y, a, l, -sd * (0.15 + rnd() * 0.45), t, 0);
    // Its own shoots, shorter towards its tip.
    const n = Math.floor(l / (T * (airy ? 0.075 : 0.066)));
    for (let k = 1; k <= n; k++) {
      const u = (k - 0.3 + (rnd() - 0.5) * 0.5) / (n + 0.4);
      const i = Math.min(pts.length - 2, Math.floor(u * (pts.length - 1)));
      const f = u * (pts.length - 1) - i;
      const px = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f;
      const py = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f;
      const along = Math.atan2(pts[i + 1][0] - pts[i][0], pts[i][1] - pts[i + 1][1]);
      const s2 = (k % 2 ? 1 : -1) * (rnd() < 0.85 ? 1 : -1);
      grow(px, py, along + s2 * (0.6 + rnd() * 0.35), l * (0.42 - 0.24 * u) * (0.7 + rnd() * 0.6), -s2 * 0.3, t, 1);
    }
  }
  // (The inner ones first: the bright tips lie over them.)
  const LAYERS = 3;
  for (const { pts, l, t, order } of shoots.sort((p, q) => p.order - q.order)) {
    const fall = Math.round(5 + rnd() * 250);
    const tint = clampByte(70 + rnd() * 120);
    const bright = 0.78 + rnd() * 0.36;
    const needleL = T * (airy ? 0.026 : 0.03) * (order ? 0.9 : 1);
    const wide = Math.max(0.8, T * 0.0075);
    const n = Math.max(4, Math.round(l / (T * (airy ? 0.02 : 0.0095))));
    for (let layer = 0; layer < LAYERS; layer++) {
      const from = layer / LAYERS;
      const k2 = clampByte((118 + 96 * from + 24 * order + 18 * t + rnd() * 18) * bright * LEAF_K);
      g.fillStyle = `rgb(${k2},${airy ? Math.round(5 + rnd() * 250) : fall},${tint})`;
      g.beginPath();
      for (let k = Math.floor(from * n); k < ((layer + 1) / LAYERS) * n; k++) {
        const u = (k / n) * (pts.length - 1);
        const i = Math.min(pts.length - 2, Math.floor(u));
        const [x0, y0] = pts[i];
        const [x1, y1] = pts[i + 1];
        const d = Math.hypot(x1 - x0, y1 - y0) || 1;
        const [ux, uy] = [(x1 - x0) / d, (y1 - y0) / d];
        const x = x0 + (x1 - x0) * (u - i);
        const y = y0 + (y1 - y0) * (u - i);
        const len = needleL * (0.75 + rnd() * 0.5) * (1 - 0.35 * (k / n));
        // The stem between them, and a needle to each side and one along.
        for (const turn of [-(0.75 + rnd() * 0.3), 0.75 + rnd() * 0.3, (rnd() - 0.5) * 0.5]) {
          const c = Math.cos(turn);
          const s = Math.sin(turn);
          const nx = ux * c - uy * s;
          const ny = ux * s + uy * c;
          g.moveTo(x - ny * wide, y + nx * wide);
          g.lineTo(x + nx * len, y + ny * len);
          g.lineTo(x + ny * wide, y - nx * wide);
        }
      }
      g.fill();
    }
  }
}

/** A needle from (x, y), pointing at angle a (0 up), l long, w wide. */
function needle(g, x, y, a, l, w) {
  if (sprite) g.fillStyle = leafStyle(0.82 + hash() * 0.36, (hash() - 0.5) * 50);
  g.save();
  g.translate(x, y);
  g.rotate(a);
  g.beginPath();
  g.moveTo(-w / 2, 0);
  g.lineTo(0, -l);
  g.lineTo(w / 2, 0);
  g.closePath();
  g.fill();
  g.restore();
}

/** A leaf from its half-width along it (t 0 at the tip, 1 at the stalk), x len. */
function outline(g, len, half) {
  const N = 20;
  g.beginPath();
  g.moveTo(0, -len);
  for (let i = 1; i <= N; i++) g.lineTo(half(i / N) * len * 2, -len + (2 * len * i) / N);
  for (let i = N - 1; i >= 1; i--) g.lineTo(-half(i / N) * len * 2, -len + (2 * len * i) / N);
  g.closePath();
  leafDetail(g, len, 'pinnate', half);
}

/** A small pointed oval at (x, y), half-length l, half-width w, turned by a. */
function leaflet(g, x, y, l, w, a) {
  g.save();
  g.translate(x, y);
  g.rotate(a);
  g.beginPath();
  g.moveTo(0, -l);
  g.quadraticCurveTo(w * 2, 0, 0, l);
  g.quadraticCurveTo(-w * 2, 0, 0, -l);
  leafDetail(g, l, 'pinnate', (t) => (w / l) * 2 * t * (1 - t));
  g.restore();
}

/** A palmate leaf: `n` pointed lobes fanned over the top, `deep` how far the gaps cut in. */
function palmate(g, len, n, deep, spread) {
  const N = 48;
  g.beginPath();
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const a = (t - 0.5) * Math.PI * spread * 1.6; // fan, centred on straight up
    const lobe = Math.pow(Math.abs(Math.cos((t - 0.5) * Math.PI * n)), 3);
    const r = len * (1 - deep + deep * lobe);
    const x = Math.sin(a) * r;
    const y = len * 0.35 - Math.cos(a) * r;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.lineTo(0, len);
  g.closePath();
  leafDetail(g, len, 'palmate', null, n, spread);
}

// --- Leaf detail -------------------------------------------------------------
// Close up a leaf is more than a flat patch of colour: it's folded a little
// along its midrib (one half catching more light than the other), lighter
// towards its tip, with a paler midrib and veins and a darker rim. Each
// species' leaf is drawn once like that, big, as a sprite (leafSprite) of how
// much lighter or darker (red, 128 its own brightness) and yellower or bluer
// (blue, 128 its own tint) each part of it is. The atlas's leaves are drawn
// plain, as ever, and the sprite on a second canvas at the same place,
// size and turn; then the two are combined, pixel by pixel (far quicker than
// drawing the detail leaf by leaf). Only the brightness and tint change, never
// the fall time (green), so a leaf still falls as one. The brightness is
// stored scaled down by LEAF_K, leaving room for the highlights above the
// leaf's own (LEAF_FRAGMENT scales it back).
const LEAF_K = 0.72;
/** Leaf sprites: pixels across, and the leaf's half-length in them. */
const SPRITE = 160;
const SPRITE_LEN = 32;
/** Leaves shorter than this (half-length, pixels) are left plain: the detail wouldn't show. */
const DETAIL_PX = 3;
/** Drawing a sprite (detail on, in the sprite's colours) or the atlas's plain leaves. */
let sprite = false;
let hashN = 1;
/** A quick repeatable random number (leaf detail: the same on every load). */
function hash() {
  hashN = (hashN * 16807) % 2147483647;
  return (hashN - 1) / 2147483646;
}
const clampByte = (v) => Math.max(0, Math.min(255, Math.round(v)));
/** A sprite's colour: brightness x `dk`, tint + `dt` (alpha `a`). */
function leafStyle(dk, dt = 0, a = 1) {
  return `rgba(${clampByte(128 * dk)},0,${clampByte(128 + dt)},${a})`;
}

/**
 * Fill the leaf (its outline the current path); in a sprite, with its detail:
 * len its half-length (tip at y -len, stalk at +len).
 * @param {'pinnate'|'palmate'} veins  along a midrib, or fanned from the stalk
 * @param {(t: number) => number} half  half-width along it (pinnate), as `outline`
 */
function leafDetail(g, len, veins, half, lobes = 5, spread = 1) {
  if (!sprite) {
    g.fill();
    return;
  }
  // Lighter and yellower towards the tip, darker and bluer at the stalk.
  const grad = g.createLinearGradient(0, -len, 0, len);
  grad.addColorStop(0, leafStyle(1.18, 25));
  grad.addColorStop(1, leafStyle(0.94, -25));
  g.fillStyle = grad;
  g.fill();
  g.save();
  g.clip();
  const L = len * 1.3;
  // (Line widths: at least about a pixel once the leaf is drawn in the
  // atlas, whose leaves are a few to some 20 pixels long.)
  const w = (k, min) => Math.max(min * SPRITE_LEN / 8, len * k);
  // Folded along the midrib: one half in its own shade.
  if (veins === 'pinnate') {
    g.fillStyle = leafStyle(0.86, -10, 0.65);
    g.fillRect(0, -L, L, 2 * L);
  }
  // A darker rim (the clip keeps the inner half of the stroke).
  g.strokeStyle = leafStyle(0.72, -20, 0.7);
  g.lineWidth = w(0.18, 1.6);
  g.stroke();
  // Veins: paler and yellower.
  g.lineCap = 'round';
  if (veins === 'pinnate') {
    g.strokeStyle = leafStyle(1.3, 70, 0.9);
    g.lineWidth = w(0.07, 0.8);
    g.beginPath();
    g.moveTo(0, len);
    g.lineTo(0, -len * 0.85);
    g.stroke();
    if (len >= SPRITE_LEN * 0.4) {
      g.strokeStyle = leafStyle(1.18, 45, 0.6);
      g.lineWidth = w(0.035, 0.5);
      g.beginPath();
      const pairs = 5;
      for (let i = 0; i < pairs; i++) {
        const t = 0.2 + (0.65 * (i + 0.5)) / pairs; // along from the tip
        const y = -len + 2 * len * t;
        const reach = (half ? half(Math.max(0, t - 0.15)) : 0.3) * len * 2 * 0.85;
        for (const sd of [-1, 1]) {
          g.moveTo(0, y);
          g.quadraticCurveTo(sd * reach * 0.5, y - len * 0.08, sd * reach, y - len * 0.3);
        }
      }
      g.stroke();
    }
  } else {
    // Fanned from the stalk out to each lobe's tip.
    const y0 = len * 0.35;
    g.strokeStyle = leafStyle(1.28, 65, 0.9);
    g.lineWidth = w(0.06, 0.8);
    g.beginPath();
    for (let i = 0; i < lobes; i++) {
      const a = ((i + 0.5) / lobes - 0.5) * Math.PI * spread * 1.6;
      g.moveTo(0, y0);
      g.lineTo(Math.sin(a) * len * 0.85, y0 - Math.cos(a) * len * 0.85);
    }
    g.moveTo(0, y0);
    g.lineTo(0, len);
    g.stroke();
  }
  g.restore();
  g.fillStyle = leafStyle(1);
}

/**
 * A species' leaf, big, with its detail (see above): a canvas SPRITE across,
 * and smaller copies (halving), as quick to shrink to a leaf's size.
 */
function leafSprite(form, seed) {
  const c = document.createElement('canvas');
  c.width = c.height = SPRITE;
  const g = c.getContext('2d');
  g.translate(SPRITE / 2, SPRITE / 2);
  g.fillStyle = leafStyle(1);
  sprite = true;
  hashN = seed;
  form.draw(g, SPRITE_LEN);
  sprite = false;
  // On average neither lighter nor darker, yellower nor bluer than the leaf
  // drawn plain (as the smallest leaves are): the same tree whichever
  // leaf size its cards show.
  const im = g.getImageData(0, 0, SPRITE, SPRITE);
  const p = im.data;
  let sk = 0;
  let st = 0;
  let sa = 0;
  for (let i = 0; i < p.length; i += 4) {
    const a = p[i + 3] / 255;
    sk += (p[i] / 128) * a;
    st += (p[i + 2] - 128) * a;
    sa += a;
  }
  const mk = sk / sa;
  const mt = st / sa;
  for (let i = 0; i < p.length; i += 4) {
    p[i] = clampByte(p[i] / mk);
    p[i + 2] = clampByte(p[i + 2] - mt);
  }
  g.putImageData(im, 0, 0);
  const copies = [c];
  for (let n = SPRITE / 2; n >= SPRITE / 8; n /= 2) {
    const s = document.createElement('canvas');
    s.width = s.height = n;
    const sg = s.getContext('2d');
    sg.imageSmoothingQuality = 'high';
    sg.drawImage(copies[copies.length - 1], 0, 0, n, n);
    copies.push(s);
  }
  return copies;
}

/**
 * Put the detail (dg, the sprites, drawn for one row of pictures) into the
 * atlas (canvas c's brightness and tint): the picture at x, y (w x h).
 */
function applyDetail(c, dg, x, y, w, h) {
  const g = c.getContext('2d');
  const a = g.getImageData(x, y, w, h);
  const b = dg.getImageData(x, 0, w, h).data;
  const p = a.data;
  for (let i = 0; i < p.length; i += 4) {
    if (p[i + 3] === 0 || b[i + 3] === 0) continue;
    const k = b[i + 3] / 255;
    p[i] = clampByte(p[i] * (1 + (b[i] / 128 - 1) * k));
    p[i + 2] = clampByte(p[i + 2] + (b[i + 2] - 128) * k);
  }
  g.putImageData(a, x, y);
}

let leafTex = null;
let leafSpecies = null;
/** The leaf pictures needed (species' leaf names: species.js leafName): set before the first leafy tree. */
export function setLeafSpecies(names) {
  if (!leafTex) leafSpecies = new Set(names);
}
let leafPx = 192;
/** Pixels per picture in the leaf atlas (set before the first leafy tree: smaller on phones). */
export function setLeafDetail(px) {
  if (!leafTex) leafPx = px;
}
/**
 * The leaf pictures: clusters of small leaves, white-ish (tinted per tree),
 * cut out round a ragged edge; a row per species, a column per leaf size.
 */
export function leafTexture() {
  if (leafTex) return leafTex;
  const T = leafPx;
  const cols = LEAF_SIZES.length;
  const rows = LEAF_ROWS.length;
  const c = document.createElement('canvas');
  c.width = T * cols;
  c.height = T * rows;
  const g = c.getContext('2d');
  // Where each leaf big enough for its detail went (see addDetail): its
  // species (row), picture (col), place, turn and size.
  const stamps = [];
  LEAF_ROWS.forEach((name, row) => {
    // Only the species at this site (setLeafSpecies): the rest left blank.
    if (leafSpecies && !leafSpecies.has(name)) return;
    const rnd = rng(77 + row * 101); // (each its own: the same whichever are drawn)
    const form = LEAF_FORMS[name];
    LEAF_SIZES.forEach((size, col) => {
      const ox = col * T;
      // (Canvas rows run downwards; texture rows upwards.)
      const oy = (rows - 1 - row) * T;
      const sz = size * form.size;
      // About the same cover whatever the leaf size: more, smaller ones.
      const count = Math.round((230 * form.more) / (sz * sz));
      g.save();
      g.beginPath();
      g.rect(ox, oy, T, T); // (leaves stay in their own picture)
      g.clip();
      if (form.bough) {
        g.translate(ox, oy);
        boughPicture(g, T, rnd, form.airy);
        g.restore();
        return;
      }
      // The leaves grow in sprigs: little bunches (the same few per picture
      // whatever the leaf size) with gaps between, so a crown of small
      // leaves still shows tufts, not an even fuzz.
      const broadleaf = row < LEAF_ROWS.indexOf('scotsPine');
      const sprigs = [[0, 0, 0.13 * T, 0]];
      const nSprig = broadleaf ? 13 : 7;
      for (let k = 1; k < nSprig; k++) {
        const a = (k / (nSprig - 1)) * Math.PI * 2 + rnd() * 0.6;
        const r = T * (broadleaf ? 0.16 + rnd() * 0.20 : 0.17 + rnd() * 0.09);
        sprigs.push([Math.cos(a) * r, Math.sin(a) * r, T * (broadleaf ? 0.061 + rnd() * 0.055 : 0.1 + rnd() * 0.04), (rnd() - 0.5) * 30]);
      }
      // Connect the outer sprays to the centre with thin, tapering stems.
      // Packed like the leaves below, they darken the spine of each shoot
      // and fall away with it. The winter skeleton is separate geometry.
      if (broadleaf) {
        g.fillStyle = 'rgb(91,216,176)';
        for (const [x, y] of sprigs.slice(1)) {
          const u = ox + T / 2, v = oy + T / 2;
          g.beginPath();
          g.moveTo(u - y * 0.015, v + x * 0.015);
          g.quadraticCurveTo(u + x * 0.6, v + y * 0.42, u + x, v + y);
          g.quadraticCurveTo(u + x * 0.6 + y * 0.018, v + y * 0.42 - x * 0.018, u, v);
          g.fill();
        }
      }
      for (let i = 0; i < count; i++) {
        const [sx, sy, sr, sk] = sprigs[Math.floor(rnd() * sprigs.length)];
        const a = rnd() * Math.PI * 2;
        // Within its sprig (a few strays reaching further).
        const d = rnd() < 0.05 ? sr * (1 + rnd() * 0.6) : sr * Math.sqrt(rnd());
        const x = ox + T / 2 + sx + Math.cos(a) * d;
        const y = oy + T / 2 + sy + Math.sin(a) * d;
        // Half the length (tip to stalk), varying a little.
        const len = (T * LEAF_FRAC * sz * (0.88 + rnd() * 0.24)) / 2;
        // Dark overlaps at the stalk, bright new growth at the outside.
        const k = broadleaf
          ? 116 + 55 * (i / count) + 50 * Math.min(1, d / sr) + rnd() * 64 + sk
          : 170 + (i / count) * 35 + rnd() * 30 + sk * 0.6;
        // Red: the leaf's brightness (x LEAF_K). Green: when it falls (it's
        // gone once the season's leaf fall passes this; see LEAF_FALL). Blue:
        // its own tint, from bluer-green (0) to yellower (255), leaf to leaf
        // and a little sprig to sprig (some sprigs fresher than others).
        const fall = Math.round(5 + rnd() * 250);
        const tint = clampByte(rnd() * 255 * 0.8 + 25 + sk * 2.5);
        g.fillStyle = `rgb(${clampByte(k * LEAF_K)},${fall},${tint})`;
        // Leaves point roughly outwards from the middle of their sprig.
        const turn = a + Math.PI / 2 + (rnd() - 0.5) * 1.6;
        if (len < 3) {
          // Only a few pixels: a plain lozenge looks the same, far quicker.
          const ux = -Math.sin(turn) * len;
          const uy = Math.cos(turn) * len;
          const w = 0.4;
          g.beginPath();
          g.moveTo(x - ux, y - uy);
          g.lineTo(x - uy * w, y + ux * w);
          g.lineTo(x + ux, y + uy);
          g.lineTo(x + uy * w, y - ux * w);
          g.fill();
          continue;
        }
        g.save();
        g.translate(x, y);
        g.rotate(turn);
        form.draw(g, len);
        g.restore();
        // (Detail only where it would show: not on leaves a few pixels long.)
        if (len >= DETAIL_PX) stamps.push([row, col, x, y, turn, len]);
      }
      g.restore();
    });
  });
  const t = new CanvasTexture(c);
  // (Not colour: brightness and fall time, read by LEAF_FRAGMENT, which
  // divides them by coverage: so they're stored multiplied by it, which
  // also keeps the smaller copies (mipmaps) right at the leaves' edges.)
  t.premultiplyAlpha = true;
  t.anisotropy = 4;
  leafTex = t;
  addDetail(t, stamps);
  return t;
}

/**
 * Put the leaves' detail into the leaf pictures (see Leaf detail), a
 * species at a time when the browser has a moment to spare: after the
 * scenery is up, not keeping it waiting (it takes a while). Till then the
 * leaves are plain, and on average they look the same, just flat.
 */
function addDetail(tex, stamps) {
  const c = tex.image;
  const T = leafPx;
  const rows = LEAF_ROWS.length;
  // (A picture at a time: a short pause each, not one long one.)
  const todo = [...new Set(stamps.map((s) => s[0] * 16 + s[1]))].map((k) => [Math.floor(k / 16), k % 16]);
  if (!todo.length) return;
  const d = document.createElement('canvas');
  d.width = c.width;
  d.height = T;
  const dg = d.getContext('2d', { willReadFrequently: true });
  const sprites = [];
  const later = (f) => (globalThis.requestIdleCallback ? requestIdleCallback(f, { timeout: 100 }) : setTimeout(f, 50));
  const next = () => {
    const [row, col] = todo.shift();
    if (!sprites[row]) sprites[row] = leafSprite(LEAF_FORMS[LEAF_ROWS[row]], 1 + row * 7919);
    const spr = sprites[row];
    dg.setTransform(1, 0, 0, 1, 0, 0);
    dg.clearRect(0, 0, d.width, d.height);
    const oy = (rows - 1 - row) * T;
    for (const [r, cl, x, y, turn, len] of stamps) {
      if (r !== row || cl !== col) continue;
      dg.setTransform(1, 0, 0, 1, 0, 0);
      dg.translate(x, y - oy);
      dg.rotate(turn);
      // (The smallest copy at least as big as the leaf.)
      const sc = len / SPRITE_LEN;
      const copy = spr[Math.max(0, Math.min(spr.length - 1, Math.floor(-Math.log2(sc))))];
      const k = sc * (SPRITE / copy.width);
      dg.scale(k, k);
      dg.drawImage(copy, -copy.width / 2, -copy.width / 2);
    }
    // (Only this picture's part: each picture's leaves stay in it.)
    applyDetail(c, dg, col * T, oy, T, T);
    if (todo.length) later(next);
    else {
      d.width = d.height = 0; // (done with)
      tex.needsUpdate = true;
    }
  };
  later(next);
}

/** The leaf pictures' brightness scale (see Leaf detail), for the shaders. */
export const LEAF_BRIGHT = LEAF_K;

/** The atlas's grid (columns, rows), for the shaders. */
const LEAF_GRID = `vec2(${LEAF_SIZES.length}.0, ${LEAF_ROWS.length}.0)`;

/**
 * Which leaf picture (atlas cell, see leafTexture) a card of half-size h
 * metres shows: its species' row (aSpecies), and the column giving leaves of
 * about LEAF_M whatever the card's size.
 */
function leafCellGlsl() {
  // Leaf length = LEAF_FRAC x card width x version size = LEAF_FRAC 2h size.
  // Switch half way between the versions.
  const want = (size) => LEAF_M / (LEAF_FRAC * 2 * size); // h at which a version is just right
  const edges = [0, 1, 2].map((k) => Math.sqrt(want(LEAF_SIZES[k]) * want(LEAF_SIZES[k + 1])).toFixed(3));
  return `vLeafCell = vec2(h < ${edges[0]} ? 0.0 : h < ${edges[1]} ? 1.0 : h < ${edges[2]} ? 2.0 : 3.0, aSpecies);`;
}

// Two unequal forks per limb. A separate seed keeps the wood, the leaf
// cards at every detail level and the distant tree pictures aligned.
function limbForks(seed, index, [x, y, z, r], lo, hi) {
  const rnd = rng(971 * seed + 7919 * index);
  const angle = Math.atan2(z, x);
  const lift = rnd() * 0.85 - 0.32;
  return [-1, 1].map((side) => {
    const a = angle + side * (0.48 + rnd() * 1.04);
    const reach = r * (0.48 + rnd() * 0.39);
    const rise = lift + side * (0.23 + rnd() * 0.32);
    const fork = new Vector3(x + Math.cos(a) * reach, y + rise * r, z + Math.sin(a) * reach);
    fork.y = Math.max(lo + 0.09, Math.min(hi - 0.07, fork.y));
    return fork;
  });
}

/**
 * A leafy crown (unit size, like broadleafCrown): cards over its clumps.
 * Every card is four vertices at its centre; the shader spreads them out to
 * face the camera (aCorner), at its size, turned (aCard: size, the point in
 * the year's leafing it comes and goes at, spin).
 */
export function fluffyCrown(seed, detail = 2, shrub = false) {
  const { clumps, lo, hi } = crownShape(seed);
  const per = CARDS[detail] ?? CARDS[2];
  const rnd = rng(seed * 7 + 3);
  const pos = [];
  const nrm = [];
  const col = [];
  const uv = [];
  const corner = [];
  const card = [];
  const index = [];
  const p = new Vector3();
  const n = new Vector3();
  const out = new Vector3();
  // Bigger cards when there are fewer, so the crown stays as full.
  let bound = 1.35;
  const sizeK = (shrub ? 0.78 : 0.84) * Math.sqrt(CARDS[2] / per);
  clumps.forEach(([cx, cy, cz, r], ci) => {
    const core = ci === clumps.length - 1; // the big one in the middle: mostly hidden
    const count = core ? Math.ceil(per * 0.35) : per;
    const forks = shrub || core ? null : limbForks(seed, ci, clumps[ci], lo, hi);
    for (let k = 0; k < count; k++) {
      // A point in the clump, mostly towards its surface, more on top.
      let ux;
      let uy;
      let uz;
      do {
        ux = rnd() * 2 - 1;
        uy = rnd() * 2 - 1;
        uz = rnd() * 2 - 1;
      } while (ux * ux + uy * uy + uz * uz > 1 || ux * ux + uy * uy + uz * uz < 0.05);
      const l = Math.hypot(ux, uy, uz);
      const depth = core ? 0.4 + rnd() * 0.5 : 0.45 + Math.sqrt(rnd()) * 0.45;
      p.set(cx + (ux / l) * r * depth, cy + ((uy + 0.15) / l) * r * depth, cz + (uz / l) * r * depth);
      // Smaller sprays at the ends of shoots break up the outline.
      // Hawthorn branches spread from the base and leave a lower skirt.
      const tip = !core && (k + ci) % 4 === 0 && (shrub ? k !== 1 : k >= 5);
      if (forks) {
        // Retain a tuft at the junction and fan the rest around the two
        // shoots. A thinner vertical spread leaves light between tiers.
        const fork = k % 3 === 2 ? null : forks[k % 3];
        // Bridge the fork to the parent limb before filling out its tip.
        // This keeps the outer tufts connected when thin twigs disappear
        // at distance, even on Low where there are only four cards.
        p.set(cx, cy, cz);
        if (fork) p.lerp(fork, k < 2 ? 0.53 : 1);
        // A tip without its own fork stays tucked against the parent limb.
        const spread = k < 2 ? 0.18 : tip ? (fork ? 0.50 : 0.32) : depth * 0.62;
        p.addScaledVector(out.set(ux, uy * 0.72 + 0.09, uz), r * spread / l);
      } else if (tip) p.addScaledVector(out.set(ux, uy, uz), 0.32 * r / l);
      // Redistribute existing cards along the leader and the inside of
      // each limb. Keep gaps between neighbouring outer forks.
      if (!shrub && core) {
        p.multiplyScalar(0.55);
        p.y = hi * (0.83 - 0.84 * k / Math.max(1, count - 1));
      } else if (forks && k === 2) {
        p.multiplyScalar(0.52);
        p.y += 0.06;
      }
      if (shrub) {
        // Shorter spreading skirts with occasional upright shoots.
        p.y = p.y * 1.02 - 0.16;
        if (k === 0 && cy > 0) p.y += 0.23;
        p.x *= 1.08;
        p.z *= 1.08;
        if (tip) p.y += 0.19;
        // Reuse a spray on each low limb to cover the base of the hedge.
        // Its root is at -0.9 in shrub space (bushMatrix).
        if (k === 1 && cy < 0.12) p.y = -0.74 + 0.1 * uy;
      }
      // Lit as the crown and its clump: out from the middle of both.
      out.copy(p).normalize();
      n.set(p.x - cx, p.y - cy, p.z - cz).normalize().multiplyScalar(0.85).add(out).normalize();
      // Lit softly top to bottom: leaves let light through and catch it at
      // all angles, so their normals lean only a little up or down (else
      // the top faces the midday sun square on and the underside none of it).
      n.y = n.y * 0.57 + 0.32;
      n.normalize();
      // Shade: darker deep inside and underneath, lighter on top.
      const inner = Math.min(1, p.length());
      // Estimate sky occlusion once per spray. Overlapping branches
      // above cast cool shade, exposed tips catch warmer light.
      let cover = 0;
      for (const [x, y, z, radius] of clumps) {
        const dy = y - p.y;
        if (dy < -radius) continue;
        const d2 = (x - p.x) ** 2 + (z - p.z) ** 2 + 0.35 * dy * dy;
        cover += Math.max(0, 1 - d2 / (radius * radius * 1.8)) * Math.min(1, 1 + dy / radius);
      }
      const sky = 1 / (1 + 0.64 * cover);
      const shade = (0.53 + 0.64 * sky) * (0.68 + 0.42 * inner)
        * (0.72 + 0.58 * noise3(p.x * 6, p.y * 6, p.z * 6 + seed));
      const scale = shrub ? (core ? 0.72 : 1) : core ? 0.85 : tip ? 0.83 : 0.82;
      const size = r * sizeK * scale * (tip ? 0.48 : 0.78) * (0.85 + rnd() * 0.45);
      bound = Math.max(bound, p.length() + Math.SQRT2 * size);
      // Outer, sunnier cards leaf first in spring and drop last (a little).
      const when = Math.min(0.999, Math.max(0, rnd() * 0.85 + inner * 0.15));
      const spin = rnd();
      const base = pos.length / 3;
      for (const [ax, ay] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        pos.push(p.x, p.y, p.z);
        nrm.push(n.x, n.y, n.z);
        col.push(shade * (0.72 + 0.55 * sky), shade, shade * (1.36 - 0.61 * sky));
        uv.push(ax * 0.5 + 0.5, ay * 0.5 + 0.5);
        corner.push(ax, ay);
        card.push(size, when, spin);
      }
      index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  });
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new Float32BufferAttribute(nrm, 3));
  geo.setAttribute('color', new Float32BufferAttribute(col, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geo.setAttribute('aCorner', new Float32BufferAttribute(corner, 2));
  geo.setAttribute('aCard', new Float32BufferAttribute(card, 3));
  geo.setIndex(index);
  // The cards reach out past their centres: bounds for culling.
  geo.boundingSphere = new Sphere(new Vector3(), bound);
  return geo;
}

const typical = {};
/** The average card half-size (unit crowns) at a detail level, to pick one leaf size per tree. */
export function typicalCard(detail = 2) {
  if (typical[detail] == null) {
    const a = fluffyCrown(CROWN_SEEDS[0], detail).attributes.aCard;
    let sum = 0;
    for (let i = 0; i < a.count; i++) sum += a.getX(i);
    typical[detail] = sum / a.count;
  }
  return typical[detail];
}

function tube(points, r0, r1, radial, segs) {
  const curve = new CatmullRomCurve3(points);
  const g = new TubeGeometry(curve, segs, 1, radial, false);
  const pp = g.attributes.position;
  const v = new Vector3();
  const c = new Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, c);
    const r = r0 + (r1 - r0) * t;
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      v.fromBufferAttribute(pp, k).sub(c).multiplyScalar(r).add(c);
      pp.setXYZ(k, v.x, v.y, v.z);
    }
  }
  g.deleteAttribute('uv');
  return g.toNonIndexed();
}

/**
 * How a tree's wood grows, in its crown's own space (unit crown; clump radii
 * r): where its limbs leave the trunk, how they bow and wander, how many
 * side branches and twigs, at what angles and how long, drooping or turned
 * up. Each species has its own (src/world/species.js `wood`); this is an
 * average tree.
 */
export const DEFAULT_WOOD = {
  leader: false, // a single stem on up through the crown (birch, ash)
  start: [-0.35, 0.05], // where limbs leave the trunk (crown y)
  bow: 0.12, // limbs bowing upwards (x their length)
  crook: 0.12, // and wandering
  thick: 1, // limb thickness (x)
  sides: [1, 5], // side branches per limb
  sideLen: [0.7, 1.2], // their length (x r)
  sideUp: [0.15, 1.05], // their angle up from level (radians)
  sideCrook: 0.2,
  sideDroop: 0, // their tips sagging (x length)
  twigs: [0, 4], // twigs per side branch
  twigLen: [0.25, 0.5], // their length (x r)
  twigUp: [0.4, 1.0], // their angle up (radians)
  twigDroop: 0, // hanging (x length)
  twigThick: 1,
  sprays: 3, // sprays of fine twigs (twigs.js) per side branch
  sprayLen: [0.75, 1.1], // their length (x r)
  sprayUp: 0.25, // turned up (+) or hanging (-)
  sprayForm: 'spread',
  sprayShade: 0.8, // their colour (x the bark's)
  twigDark: 0, // twigs darker than the trunk out towards the tips (birch: dark twigs on a white tree)
};

const between = (rnd, [a, b]) => a + rnd() * (b - a);
const intBetween = (rnd, [a, b]) => a + Math.floor(rnd() * (b - a + 1));

/** A direction at `up` radians above level, roughly away from `out` (horizontal). */
function heading(rnd, up, out, outK) {
  const a = rnd() * Math.PI * 2;
  const d = new Vector3(Math.cos(a) * Math.cos(up), Math.sin(up), Math.sin(a) * Math.cos(up));
  const o = new Vector3(out.x, 0, out.z);
  if (o.lengthSq() > 1e-6) d.addScaledVector(o.normalize(), outK);
  // (Keep the angle up after leaning it outwards.)
  const h = Math.hypot(d.x, d.z) || 1;
  return new Vector3((d.x / h) * Math.cos(up), Math.sin(up), (d.z / h) * Math.cos(up)).normalize();
}

// Each primary bough may support two nearby leaf clusters in addition
// to its own. Both wood detail levels use the same forks and endpoints.
function supportingBough(boughs, end, leader) {
  let best = null;
  let limit = leader ? 0.36 : 0.52;
  for (const b of boughs) {
    if (b.children >= 2 || b.mid.y > end.y + 0.08) continue;
    const distance = b.end.distanceTo(end);
    if (distance < limit && b.mid.distanceTo(end) < 0.85 * end.length()) {
      best = b;
      limit = distance;
    }
  }
  return best;
}

// A sideways sweep common to both distances. Keep the bends in the
// vertical plane proportional to horizontal reach, even on tall leaders.
function limbPath(a, b, wood, turn, detail) {
  const dx = b.x - a.x, dz = b.z - a.z;
  const reach = Math.hypot(dx, dz);
  const sweep = turn * (0.10 + wood.crook * 0.44);
  const mid = a.clone().lerp(b, 0.5);
  mid.x -= dz * sweep;
  mid.z += dx * sweep;
  mid.y += reach * (wood.bow - 0.055 + 0.07 * turn);
  if (!detail) return [a, mid, b];
  const knee = a.clone().lerp(mid, 0.52);
  const elbow = mid.clone().lerp(b, 0.48);
  knee.y += 0.08 * reach;
  elbow.y -= 0.055 * reach;
  elbow.x -= dz * sweep * 0.4;
  elbow.z += dx * sweep * 0.4;
  return [a, knee, mid, elbow, b];
}

/**
 * A crown's wood: limbs out to each leaf clump, side branches along them and
 * twigs off those, as the species grows them. `close`: detailed (round,
 * smooth, an extra level of fine twigs) for close up; else plain, for the
 * middle distance. `from`: where the stems start (a bush's at the ground).
 */
export function crownWood(seed, { from, wood = DEFAULT_WOOD, close = false, twigs = true, bend = 0 } = {}) {
  const W = { ...DEFAULT_WOOD, ...wood };
  const { clumps, lo, hi } = crownShape(seed);
  // Two sets of random choices: the skeleton (limbs and side branches),
  // made the same way plain or close up, so the two match and switching
  // between them doesn't rearrange the tree; and the close-up extras (bends,
  // fine twigs) apart from it.
  const rnd = rng(seed * 13 + 5);
  const rx = rng(seed * 29 + 11);
  const bush = from != null;
  const parts = [];
  // (The same plain or close up, so again their own random choices.)
  const sprays = new Sprays(seed * 41 + 7, W.sprayForm);
  const spray = (at, along, r) => {
    const k = sprays.rnd;
    const d = along.clone().add(new Vector3(k() - 0.5, (k() - 0.5) * 0.7, k() - 0.5).multiplyScalar(1.5));
    d.y += W.sprayUp;
    sprays.add(at, d.normalize(), r * between(k, W.sprayLen));
  };
  // Keep the same branching paths. Thin hedge twigs only span a few
  // pixels, so use fewer sides and samples along their curves.
  const T = (pts, r0, r1, radial, segs) => {
    if (bush) {
      radial = Math.max(3, radial - 2);
      segs = Math.max(2, segs - 2);
    }
    if (close) return roundTube(pts, r0, r1, radial, segs);
    return tube(pts, r0, r1, bush ? radial : 3, bush ? segs : 2);
  };
  const path = (a, b, n, bow, crookK) => (close ? crooked(rx, a, b, n, bow, crookK) : [a, a.clone().lerp(b, 0.5).add(new Vector3(0, bow * a.distanceTo(b), 0)), b]);
  // A shorter central stem supports the low forks of spreading trees.
  const top = W.leader ? hi * 0.78 : W.start[1] + 0.04;
  if (!bush) {
    parts.push(T([new Vector3(0, -0.65, 0), new Vector3(0, top, 0)],
      0.026 * W.thick, (W.leader ? 0.003 : 0.012) * W.thick, 7, 8));
  }
  if (W.leader && twigs && !bush) {
    // Short shoots all round the stem to its tip.
    const k = sprays.rnd;
    for (let j = 0; j < 7; j++) {
      const a = j * 2.4 + k();
      const y = top * (0.35 + 0.65 * ((j + k() * 0.5) / 7));
      spray(new Vector3(0, y, 0), new Vector3(Math.cos(a) * 1.4, 1.1, Math.sin(a) * 1.4), 0.24);
    }
    spray(new Vector3(0, top * 0.97, 0), new Vector3(0, 4, 0), 0.26);
  }
  const boughs = [];
  for (let i = 0; i < clumps.length - 1; i++) {
    const [cx, cy, cz, r] = clumps[i];
    const end = new Vector3(cx, cy, cz).multiplyScalar(0.85 + rnd() * 0.1);
    let y0 = bush ? from : between(rnd, W.start);
    if (W.leader && !bush) y0 = Math.min(y0, end.y - 0.05); // off the leader, below its clump
    if (end.y < y0 + 0.1 && !W.leader) y0 = end.y - 0.1; // low limbs leave the trunk lower
    if (!bush) y0 = Math.max(-0.65, Math.min(y0, top));
    const parent = bush ? null : supportingBough(boughs, end, W.leader);
    const start = parent ? parent.fork : new Vector3(0, y0, 0);
    const turn = Math.sin(seed * 1.83 + i * 2.4);
    const limb = bush ? path(start, end, 4, W.bow, W.crook) : limbPath(start, end, W, turn, close);
    const curve = new CatmullRomCurve3(limb);
    // The midpoint is a tube ring on both the two- and eight-segment
    // meshes. A child begins exactly on its parent's centreline.
    if (parent) parent.children++;
    else if (!bush) {
      // Select parents by the common control point, even if the extra
      // bends slightly change the arc length of the high-detail curve.
      boughs.push({ end, mid: limb[limb.length >> 1], fork: curve.getPointAt(0.5), children: 0 });
    }
    const lr0 = (bush ? 0.011 : parent ? 0.008 : W.leader ? 0.011 : 0.019) * W.thick;
    parts.push(T(limb, lr0, 0.0042 * Math.sqrt(W.thick), 7, 8));
    if (close) {
      // ... carrying on past the end as a twig, so no limb ends in a stub.
      const dir = curve.getTangentAt(1);
      const tipEnd = end.clone().addScaledVector(dir, r * 0.55).add(new Vector3(0, r * (0.1 - W.twigDroop * 0.3), 0));
      parts.push(T(crooked(rx, end, tipEnd, 2, 0.05, 0.2), 0.0042 * Math.sqrt(W.thick), 0.0009, 5, 4));
    }
    if (!twigs) continue;
    spray(end, end.clone().sub(limb[limb.length >> 1]).normalize(), r);
    if (!bush) spray(curve.getPointAt(0.72), end.clone().sub(start).normalize(), r);
    // Side branches along the limb (the same plain or close up), and close
    // up their twigs.
    const forks = bush ? null : limbForks(seed, i, clumps[i], lo, hi);
    const nSide = Math.max(bush ? 1 : 2, intBetween(rnd, W.sides));
    for (let k = 0; k < nSide; k++) {
      const fork = forks?.[k];
      const t = fork ? 0.5 + k * 0.25 : Math.min(0.97, 0.3 + ((k + rnd() * 0.8) / nSide) * 0.65);
      // On the coarse mesh, follow the actual straight tube sections.
      const at = close || bush ? curve.getPointAt(t) : curve.getPointAt(0.5)
        .lerp(t < 0.5 ? start : end, Math.abs(2 * t - 1));
      const d = fork ? fork.clone().sub(at).normalize() : heading(rnd, between(rnd, W.sideUp), end, 0.8);
      const len = fork ? at.distanceTo(fork) : r * between(rnd, W.sideLen);
      const tip = fork ?? at.clone().addScaledVector(d, len);
      if (!fork) tip.y -= W.sideDroop * len;
      const side = path(at, tip, 3, 0.08 + W.sideDroop * 0.25, W.sideCrook);
      const taper = fork ? 1.65 * Math.sqrt(W.thick) : 1;
      parts.push(T(side, 0.0048 * taper, 0.0018 * taper, 5, 5));
      const nSpray = bush ? 1 : W.sprays;
      for (let j = 0; j < nSpray; j++) {
        // Along it to its tip.
        const u = (j + 1) / nSpray;
        spray(u === 1 ? tip : at.clone().lerp(tip, u), d, r);
      }
      if (!close) continue;
      const sc = new CatmullRomCurve3(side);
      const nTwig = intBetween(rx, W.twigs);
      for (let j = 0; j < nTwig; j++) {
        const at2 = sc.getPointAt(Math.min(0.95, 0.3 + ((j + rx() * 0.8) / Math.max(1, nTwig)) * 0.6));
        const d2 = heading(rx, between(rx, W.twigUp), d, 0.9);
        const l2 = r * between(rx, W.twigLen);
        const tip2 = at2.clone().addScaledVector(d2, l2);
        tip2.y -= W.twigDroop * l2;
        parts.push(T(crooked(rx, at2, tip2, 2, 0.06 + W.twigDroop * 0.3, 0.25), 0.0018 * W.twigThick, 0.0008 * W.twigThick, 4, 3));
      }
    }
  }
  let geo = mergeGeometries(close ? parts : parts.map((g) => (g.index ? g.toNonIndexed() : g)));
  geo = withSprays(geo, sprays);
  if (bend) {
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const r2 = pos.getX(i) ** 2 + pos.getZ(i) ** 2;
      pos.setY(i, pos.getY(i) + TIP_BEND * bend * Math.min(1, r2));
    }
  }
  if (!close || bend) geo.computeVertexNormals();
  const solid = geo.attributes.position.count - sprays.pos.length / 3;
  geo.attributes.normal.array.set(sprays.nrm, solid * 3);
  barkShade(geo, W.twigDark);
  // Towards the tips, darker and a little redder than the bark.
  const col = geo.attributes.color;
  for (let i = solid; i < col.count; i++) {
    const k = W.sprayShade * (sprays.twig[(i - solid) * 2 + 1] > 1.5 ? 0.8 : 1);
    col.setXYZ(i, col.getX(i) * k, col.getY(i) * k * 0.95, col.getZ(i) * k * 0.88);
  }
  return geo;
}

/** The wood with its sprays of twigs added at the end (aTwig: twigs.js). */
function withSprays(wood, sprays) {
  const solid = wood.attributes.position.count;
  const n = sprays.pos.length / 3;
  const join = (a, b) => {
    const out = new Float32Array(a.length + b.length);
    out.set(a);
    out.set(b, a.length);
    return out;
  };
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(join(wood.attributes.position.array, sprays.pos), 3));
  geo.setAttribute('normal', new Float32BufferAttribute(join(wood.attributes.normal.array, sprays.nrm), 3));
  geo.setAttribute('aTwig', new Float32BufferAttribute(join(new Float32Array(solid * 2), sprays.twig), 2));
  if (wood.index) geo.setIndex([...wood.index.array, ...Array.from({ length: n }, (_, i) => solid + i)]);
  return geo;
}

/** The plain bare branches (middle distance): see crownWood. */
export function crownBranches(seed, opts = {}) {
  return crownWood(seed, { ...opts, close: false });
}

// The card-spreading part of the vertex shader, shared by the drawing and the
// shadow (depth) materials. Cards whose leaves aren't out (by the season,
// uBare) shrink to nothing: no pixels drawn for them at all.
// Leaf fall: how far through it this card is (0 in leaf, 1 bare), by its
// tree's own year (aBare, src/world/species.js) and the card (some lose their leaves sooner: aCard.y).
// Each leaf in the picture goes once this passes its own fall time, so the
// crown thins out leaf by leaf; a card with none left isn't drawn at all.
const LEAF_FALL = 'clamp(aBare * (1.0 + 0.8 * (1.0 - aCard.y)), 0.0, 1.0)';
const CARD_VERTEX = /* glsl */ `
  {
    vBough = -1.0;
    transformed.y += crownBend(aSpecies) * min(1.0, dot(position.xz, position.xz));
    vLeafDrop = ${LEAF_FALL};
    float grow = vLeafDrop < 0.995 ? 1.0 : 0.0;
    float an = aCard.z * 6.2831853;
    vec2 cr = mat2(cos(an), sin(an), -sin(an), cos(an)) * aCorner * aCard.x * grow;
    vec3 camR = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
    vec3 camU = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
    if (uFacePos > 0.5) {
      // Facing the camera's position, kept upright: turning, pitching or
      // rolling the camera changes nothing (as with real leaves); only moving
      // past turns them, smoothly. (Facing the screen, every card swings
      // round as the view turns, swapping which is in front and where its
      // shadows fall: popping.)
      #ifdef USE_INSTANCING
        vec3 cw = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;
      #else
        vec3 cw = (modelMatrix * vec4(position, 1.0)).xyz;
      #endif
      vec3 toCam = normalize(cameraPosition - cw);
      vec3 r = cross(vec3(0.0, 1.0, 0.0), toCam);
      camR = dot(r, r) < 1e-6 ? camR : normalize(r);
      camU = cross(toCam, camR);
    }
    vec3 off = camR * cr.x + camU * cr.y;
    // The tree's typical card half-size (m): one leaf size for all its cards.
    float h = uCardTypical;
    #ifdef USE_INSTANCING
      mat3 im = mat3(instanceMatrix);
      vec3 is2 = vec3(dot(im[0], im[0]), dot(im[1], im[1]), dot(im[2], im[2]));
      // Sized by the crown's width, in the (possibly squashed) crown's space.
      float isc = sqrt((is2.x + is2.z) * 0.5);
      h *= isc;
    #endif
    if (dot(aFlat, aFlat) > 1e-6) {
      // A flat spray (conifer boughs), not turned to the camera.
      #ifdef USE_INSTANCING
        float tall = sqrt(is2.y) / isc;
      #else
        float tall = 1.0;
      #endif
      vec3 across;
      vec3 along = boughAlong(aFlat, tall, across);
      vec2 cf = aCorner * aCard.x * grow;
      transformed += (along * cf.y * 1.2 + across * cf.x * 0.85) / vec3(1.0, tall, 1.0);
      if (length(aFlat) > 1.5) {
        // A whole bough: is it seen from above, where the snow lies?
        vec3 over = cross(along, across);
        over *= sign(over.y + 1e-5);
        #ifdef USE_INSTANCING
          vec3 eye = (transpose(im) * (cameraPosition - (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz)) / isc;
        #else
          vec3 eye = cameraPosition - position;
        #endif
        // (Gradually: from just below, the snow still shows between the shoots.)
        vBough = smoothstep(-0.45, 0.22, dot(normalize(eye), over));
      }
    } else {
      #ifdef USE_INSTANCING
        transformed += (transpose(im) * (off * isc)) / is2;
      #else
        transformed += off;
      #endif
    }
    ${leafCellGlsl()}
    // Lighter up the crown, darker underneath: by height in the whole crown
    // (unit crown, its leaves about -0.6 to 0.7), so it runs smoothly across
    // the cards rather than shading each as a ball of its own.
    vCardUp = clamp((transformed.y + 0.6) / 1.3, 0.0, 1.0);
    // For soft depth (makeFluffy): where on the card, and its half-size (m).
    vCardXY = aCorner;
    vCardR = h / max(uCardTypical, 1e-4) * aCard.x * grow;
    // Fading out as it nears the camera: a card faces the camera, all of it
    // at one depth, so at the near clipping plane it would vanish whole in
    // one frame. Gone (dithered away) before then, over the last few metres
    // plus its own size.
    {
      #ifdef USE_INSTANCING
        vec4 cv = viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
      #else
        vec4 cv = viewMatrix * modelMatrix * vec4(position, 1.0);
      #endif
      vNearFade = smoothstep(0.6, 2.5 + vCardR * 1.4, -cv.z);
    }
  }
`;
/** Leaf cards facing the camera's position (1, upright) or its screen (0, the old way). */
export const cardUniforms = { uFacePos: { value: 1 } };
const CARD_DECLS = bendGLSL + boughGLSL + '\nvarying float vBough;\nattribute vec2 aCorner;\nattribute vec3 aCard;\nattribute vec3 aFlat;\nattribute float aBare;\nattribute float aSpecies;\nuniform float uBare;\nuniform float uCardTypical;\nuniform float uFacePos;\nvarying float vNearFade;\nvarying float vCardUp;\nvarying vec2 vCardXY;\nvarying float vCardR;\nvarying float vLeafDrop;\nvarying vec2 vLeafCell;';
/**
 * How much snow a bough holds here (0-1; -1: not a whole bough): on its upper
 * side, deepest along the middle, the tips poking out. From underneath, only
 * where it hangs over the edges.
 */
export const boughSnowGLSL = `
float boughSnowAt(float side, vec2 uv) {
  if (side < -0.5) return -1.0;
  float e = abs(uv.x - 0.5) * 2.0;
  return max(side * (1.0 - 0.75 * e), 0.62 * smoothstep(0.1, 0.55, e)) * smoothstep(1.0, 0.8, uv.y);
}
`;
const CARD_FRAG_DECLS = boughSnowGLSL + 'varying float vBough;\nvarying float vNearFade;\nvarying float vLeafDrop;\nvarying vec2 vLeafCell;\nvarying float vCardUp;\nvarying vec2 vCardXY;\nvarying float vCardR;';

/**
 * Read the leaf picture (see leafTexture): its brightness (as colour) into
 * diffuseColor, and leave out the leaves fallen by now (vLeafDrop). Colours
 * are divided by coverage: the smaller copies of the picture (mipmaps) mix
 * leaf pixels with clear ones.
 */
export const LEAF_FRAGMENT = /* glsl */ `
  float boughSnow = boughSnowAt(vBough, vMapUv);
  float boughLit = 1.0;
  {
    vec4 tx = texture2D(map, (vMapUv + vLeafCell) / ${LEAF_GRID});
    float cov = max(tx.a, 0.01);
    float kk = pow(tx.r / cov / ${LEAF_K.toFixed(3)}, 2.2);
    diffuseColor.rgb *= vec3(kk, kk, kk * 0.83);
    boughLit = clamp(kk * 0.9, 0.0, 1.0);
    // Each leaf's own tint: yellower or bluer-green.
    float tint = tx.b / cov - 0.5;
    diffuseColor.rgb *= vec3(1.0 + tint * 0.36, 1.0 + tint * 0.07, 1.0 - tint * 0.45) * (1.0 + tint * 0.06);
    // Shaded up the crown (vCardUp).
    diffuseColor.rgb *= mix(0.86, 1.06, vCardUp);
    diffuseColor.a *= tx.a;
    // Leaves gone: fallen by now, and near the camera thinned away the same way,
    // a whole leaf at a time by its own fall time, so a card fades rather than
    // pops. (The fall time as it is: scrambled, with a multiple of it or the
    // tint, its smooth steps from leaf to leaf come out as contour lines.)
    if (tx.g / cov <= mix(1.0, vLeafDrop, vNearFade) * 1.02) discard;
  }
`;

/**
 * Turn a leaf material (after addCloudShadows and addLeafShading) into the
 * leafy-card one: cut-out leaf texture, cards facing the camera.
 */
export function makeFluffy(material, { smooth = true, detail = 2, softDepth = false } = {}) {
  material.map = leafTexture();
  material.alphaTest = 0.5;
  // Soft cut-out edges with the screen's anti-aliasing (skipped on phones).
  material.alphaToCoverage = smooth;
  material.side = DoubleSide;
  // SPECIES: each tree's colour through the year is its instance colour
  // (src/world/species.js), not worked out here.
  material.defines = { ...(material.defines || {}), FLUFFY: '', SPECIES: '', CLOUD_PER_VERTEX: '' };
  // Soft depth: each card is a gentle dome in depth (its middle nearer the
  // camera than its edges), so where cards overlap the boundary is a curve
  // that slides as you move, not the whole overlap flipping from one card
  // to the other as the view turns. Costs the GPU its early depth test on
  // leaves (fine on desktops; off on Low).
  if (softDepth) material.defines.SOFT_DEPTH = '';
  const prev = material.onBeforeCompile;
  const cardTypical = { value: typicalCard(detail) };
  material.onBeforeCompile = (shader, renderer) => {
    prev?.(shader, renderer);
    shader.uniforms.uBare = leafUniforms.uBare;
    shader.uniforms.uCardTypical = cardTypical;
    shader.uniforms.uFacePos = cardUniforms.uFacePos;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${CARD_DECLS}`)
      .replace('#include <common>', '#include <common>\nvarying float vTreeSun;')
      .replace('#include <shadowmap_pars_vertex>', `#include <shadowmap_pars_vertex>\n${TREE_SUN_VERTEX}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${CARD_VERTEX}
        // What its neighbours, and all else, leave it of the sun.
        vTreeSun = 1.0;
        #if defined( TREE_SUN ) && defined( USE_INSTANCING )
        {
          vec3 stem = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xyz;
          stem.y = (modelMatrix * instanceMatrix * vec4(position, 1.0)).y;
          vTreeSun = treeSunAt(stem, length(instanceMatrix[0].xyz));
        }
        #endif`);
    // Far away the texture's smaller copies (mipmaps) blur the leaves'
    // edges and the cards would fade away: keep them solid.
    // Shadows on the leaves at part strength: the scenery shadow map is
    // coarse (most of a metre a texel), fine on the ground but blocky with
    // straight edges where leaves shade leaves; softened, the crowns keep
    // their darker hollows without the blocks.
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_begin>', `${treeSunLight('vTreeSun')}\n${leafLighting(0.45)}`);
    // (A whole bough is lit from outside the tree whichever face you see.)
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
      if (vBough > -0.5) normal *= faceDirection;`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
      #ifdef SOFT_DEPTH
      {
        float rr = dot(vCardXY, vCardXY) * 0.5; // 0 in the middle, 1 at the corners
        vec3 vp = -vViewPosition;
        vp.z += vCardR * 0.7 * sqrt(max(0.0, 1.0 - rr)); // (nearer the camera)
        vec4 cp = projectionMatrix * vec4(vp, 1.0);
        gl_FragDepth = (cp.z / cp.w) * 0.5 + 0.5;
      }
      #endif`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vTreeSun;\nuniform mat4 projectionMatrix;\n${CARD_FRAG_DECLS}`).replace('#include <map_fragment>', `${LEAF_FRAGMENT}
      ${LEAF_EXPOSURE}
      {
        vec2 tsz = vec2(textureSize(map, 0));
        vec2 ddx = dFdx(vMapUv * tsz / ${LEAF_GRID});
        vec2 ddy = dFdy(vMapUv * tsz / ${LEAF_GRID});
        float lod = 0.5 * log2(max(max(dot(ddx, ddx), dot(ddy, ddy)), 1e-6));
        diffuseColor.a *= 1.0 + max(lod, 0.0) * 0.21;
      }`);
  };
  const prevKey = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}|fluffy`;
  material.needsUpdate = true;
  return material;
}

const depthMats = {};
/** For the shadow map: the same cards (at this detail), facing the sun. */
export function fluffyDepthMaterial(detail = 2) {
  if (depthMats[detail]) return depthMats[detail];
  const depthMat = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, map: leafTexture(), alphaTest: 0.5 });
  depthMats[detail] = depthMat;
  depthMat.onBeforeCompile = (shader) => {
    shader.uniforms.uBare = leafUniforms.uBare;
    shader.uniforms.uCardTypical = { value: typicalCard(detail) };
    shader.uniforms.uFacePos = cardUniforms.uFacePos;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${CARD_DECLS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${CARD_VERTEX}
        // The card that casts faces the sun, the one you see faces you: they
        // cross, and part of each card would sit in its own shadow. Pushed
        // back from the sun by more than its half-diagonal (1.41 x its
        // half-size), a card shades the leaves behind it (and the ground)
        // but never itself.
        {
          vec3 away = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
          #ifdef USE_INSTANCING
            mat3 im2 = mat3(instanceMatrix);
            vec3 s2 = vec3(dot(im2[0], im2[0]), dot(im2[1], im2[1]), dot(im2[2], im2[2]));
            transformed += (transpose(im2) * (away * aCard.x * 1.5 * sqrt((s2.x + s2.z) * 0.5))) / s2;
          #else
            transformed += away * aCard.x * 1.5;
          #endif
        }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${CARD_FRAG_DECLS}`)
      .replace('#include <map_fragment>', LEAF_FRAGMENT);
  };
  depthMat.customProgramCacheKey = () => `fluffyDepth${detail}`;
  return depthMat;
}

const pickMat = new MeshBasicMaterial();
/**
 * Pointer picking (the editor): the cards' vertices all sit at their
 * centres, so pick against a plain ball of the same size instead.
 */
export function pickAsBall(mesh) {
  const proxy = new InstancedMesh(new IcosahedronGeometry(0.9, 1), pickMat, mesh.instanceMatrix.count);
  mesh.raycast = (raycaster, hits) => {
    proxy.instanceMatrix = mesh.instanceMatrix;
    proxy.count = mesh.count;
    proxy.matrixWorld.copy(mesh.matrixWorld);
    proxy.boundingSphere = null; // trees may have been moved (editor)
    const mine = [];
    proxy.raycast(raycaster, mine);
    for (const h of mine) hits.push({ ...h, object: mesh });
  };
}

// --- Close-up wood -----------------------------------------------------------
// Trees near the camera (src/world/lod.js, the close tier) get detailed
// trunks and branches: rounder (more sides), smoothly lit, gently crooked,
// and branching once more into fine twigs, ending in twigs rather than
// sharp points. Further out the plainer ones above do.

/** A smooth, indexed tapering tube (normals kept round). */
function roundTube(points, r0, r1, radial, segs) {
  const curve = new CatmullRomCurve3(points);
  const g = new TubeGeometry(curve, segs, 1, radial, false);
  const pp = g.attributes.position;
  const v = new Vector3();
  const c = new Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, c);
    const r = r0 + (r1 - r0) * Math.pow(t, 0.8);
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      v.fromBufferAttribute(pp, k).sub(c).multiplyScalar(r).add(c);
      pp.setXYZ(k, v.x, v.y, v.z);
    }
  }
  g.deleteAttribute('uv');
  return g;
}

/** Points from a to b, bowed by `bow` (upwards) and wandering by `crook`. */
function crooked(rnd, a, b, n, bow, crook) {
  const pts = [];
  const len = a.distanceTo(b);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = a.clone().lerp(b, t);
    const w = Math.sin(Math.PI * t);
    p.y += bow * len * w;
    if (i > 0 && i < n) p.add(new Vector3(rnd() - 0.5, (rnd() - 0.5) * 0.5, rnd() - 0.5).multiplyScalar(crook * len * w));
    pts.push(p);
  }
  return pts;
}

function barkShade(geo, twigDark = 0) {
  geo.computeBoundingSphere();
  const pp = geo.attributes.position;
  const col = new Float32Array(pp.count * 3);
  for (let i = 0; i < pp.count; i++) {
    // As crownBranches: lighter out towards the twigs, a little mottled.
    const out = Math.min(1, Math.hypot(pp.getX(i), pp.getZ(i)) * 1.2);
    let k = (1.35 + 0.45 * out) * (0.92 + 0.16 * noise3(pp.getX(i) * 40, pp.getY(i) * 40, pp.getZ(i) * 40));
    if (twigDark) k *= 1 - twigDark * 0.8 * out; // (birch: dark twigs)
    col.set([k, k * 1.08, k * 1.18], i * 3);
  }
  geo.setAttribute('color', new Float32BufferAttribute(col, 3));
  return geo;
}

/** Detailed branches for a crown (close up): see crownWood. */
export function detailedBranches(seed, opts = {}) {
  return crownWood(seed, { ...opts, close: true });
}

// --- Conifers ----------------------------------------------------------------
// Conifer crowns of needle cards, as the broadleaf ones (fluffyCrown) but
// shaped by species (src/world/species.js CONIFER): tiers of boughs (spruce,
// larch, pine), or a dense mass (Leyland cypress, yew). Unit space: the
// crown from y -0.5 (its base) to 0.5 (the top), radius 1 at its widest
// (drawn with the tree's crown radius and height: src/world/world.js).

/** A card's data, pushed onto the arrays (as fluffyCrown's cards). */
function cardPusher() {
  const a = { pos: [], nrm: [], col: [], uv: [], corner: [], card: [], flat: [], index: [] };
  a.push = (p, n, shade, size, when, spin, flat = null, foot = 1) => {
    const base = a.pos.length / 3;
    for (const [ax, ay] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      a.pos.push(p.x, p.y, p.z);
      a.nrm.push(n.x, n.y, n.z);
      const k = ay < 0 ? shade * foot : shade;
      a.col.push(k, k * 1.02, k * 0.9);
      a.uv.push(ax * 0.5 + 0.5, ay * 0.5 + 0.5);
      a.corner.push(ax, ay);
      a.card.push(size, when, spin);
      a.flat.push(flat?.x ?? 0, flat?.y ?? 0, flat?.z ?? 0);
    }
    a.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  a.geometry = (radius = 1.35) => {
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(a.pos, 3));
    geo.setAttribute('normal', new Float32BufferAttribute(a.nrm, 3));
    geo.setAttribute('color', new Float32BufferAttribute(a.col, 3));
    geo.setAttribute('uv', new Float32BufferAttribute(a.uv, 2));
    geo.setAttribute('aCorner', new Float32BufferAttribute(a.corner, 2));
    geo.setAttribute('aCard', new Float32BufferAttribute(a.card, 3));
    geo.setAttribute('aFlat', new Float32BufferAttribute(a.flat, 3));
    geo.setIndex(a.index);
    geo.boundingSphere = new Sphere(new Vector3(), radius);
    return geo;
  };
  return a;
}

/**
 * A spruce's or fir's boughs, up the trunk: where each leaves it (y, unit
 * crown), its bearing, length (in crown radii) and slope. Not in even
 * whorls (they'd look like stacked plates): round and up in uneven steps,
 * some shorter or longer than their neighbours (`ragged`).
 */
function boughs(c, seed) {
  const rnd = rng(seed);
  const n = Math.round(c.tiers * 5.9);
  const ragged = c.ragged ?? 1;
  const out = [];
  // A tree leans its weight to one side, a little.
  const lean = rnd() * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    // (Closer together towards the top.)
    const yn = Math.min(0.985, Math.max(0.004, 1 - Math.pow(1 - (i + 0.5) / n, 1.4) + ((rnd() - 0.5) * 0.8) / c.tiers));
    const a = i * 2.39996 + (rnd() - 0.5) * 0.9;
    let long = 0.86 + ragged * ((rnd() - 0.5) * 0.36 + 0.07 * Math.cos(a - lean) + 0.09 * Math.sin(yn * 23 + seed));
    if (rnd() < 0.1 * ragged) long *= 0.68;
    out.push({
      y: yn - 0.5,
      a,
      len: Math.max(0.07, c.profile(yn) * c.width * long),
      slope: -c.droop + (c.rise + c.droop) * Math.pow(yn, 1.5) + (rnd() - 0.5) * 0.24,
    });
  }
  return out;
}

/** How far a bough has risen (radii) at t (0-1) along it: it hangs, then lifts at the tip. */
const boughRise = ({ len, slope }, t) => len * ((slope - 0.22) * t + 0.22 * t * t * t);

/**
 * A conifer's crown of needle cards (unit space, see above).
 * @param {object} c  its shape (species.js CONIFER)
 */
export function fluffyConifer(c, seed, detail = 2) {
  const rnd = rng(seed);
  const A = cardPusher();
  const q = { 2: 1, 1: 0.7, 0: 0.5, blob: 0.35 }[detail] ?? 1;
  const sizeK = 1 / Math.sqrt(q);
  const p = new Vector3();
  const n = new Vector3();
  const card = (x, y, z, size, flat = null) => {
    p.set(x, y, z);
    const yn = y + 0.5;
    const out = Math.min(1, Math.hypot(x, z) / Math.max(0.05, c.profile(yn) * c.width));
    // Lit as the crown: out from its axis, and up.
    n.set(x, 0, z).normalize().multiplyScalar(0.8).add(new Vector3(0, 0.2, 0)).normalize();
    const shade = (0.62 + 0.38 * out) * (0.86 + 0.14 * yn) * (0.9 + 0.2 * noise3(x * 5, y * 5, z * 5 + seed));
    A.push(p, n, shade, size * sizeK * (0.85 + rnd() * 0.3), Math.min(0.999, rnd() * 0.85 + out * 0.15), rnd(), flat);
  };
  if (c.fronds) {
    const tall = (1 - c.base) / c.crownW;
    // (The same boughs at every detail, as the wood has: only their sprays differ.)
    // Each bough is a few sprays, overlapping: its inner part, its tip
    // (lifting), and side sprays that hang, like a curtain. Far off, one of
    // each.
    const few = detail === 'blob' || detail === 0;
    for (const bough of boughs(c, seed)) {
      const { y, a, len } = bough;
      const spray = (t, half, turn, roll, foot) => {
        const slope = (boughRise(bough, Math.min(1, t + half)) - boughRise(bough, Math.max(0, t - half))) / (len * (Math.min(1, t + half) - Math.max(0, t - half)));
        const cos = 1 / Math.hypot(1, slope);
        const size = (len * half) / (1.2 * cos);
        // A side spray leaves the bough at an angle.
        const [bx, bz] = [Math.cos(a), Math.sin(a)];
        const [wx, wz] = [Math.cos(a + turn), Math.sin(a + turn)];
        const at = turn ? t - half * 0.6 : t;
        const out = turn ? half * 0.6 : 0;
        p.set(len * (bx * at + wx * out), y + (boughRise(bough, t) - Math.abs(roll) * size * 0.35) / tall, len * (bz * at + wz * out));
        // Lit from its own side, up and out.
        const side = Math.sin(roll) * 0.7;
        n.set(bx - bz * side, 0.45, bz + bx * side).normalize();
        const flat = new Vector3(wx * cos, slope * cos, wz * cos).multiplyScalar(3 + roll);
        A.push(p, n, (0.86 + 0.2 * (y + 0.5)) * (0.86 + rnd() * 0.26) * (0.8 + 0.25 * t), size, 0.5 + rnd() * 0.49, rnd(), flat, foot);
      };
      const lean = (rnd() - 0.5) * 0.7;
      const s = rnd() < 0.5 ? -1 : 1;
      if (few) {
        spray(0.52, 0.53, 0, lean, 0.55);
        spray(0.62, 0.42, s * 0.42, s * (0.6 + rnd() * 0.4), 0.7);
      } else {
        spray(0.4, 0.42, 0, lean, 0.5);
        spray(0.72, 0.33, (rnd() - 0.5) * 0.2, -lean, 0.85);
        spray(0.56, 0.36, s * (0.45 + rnd() * 0.25), s * (0.55 + rnd() * 0.5), 0.7);
        if (detail === 2 || len > 0.5) spray(0.66, 0.34, -s * (0.4 + rnd() * 0.25), -s * (0.55 + rnd() * 0.5), 0.7);
      }
    }
    // The leader: a last thin upright shoot (two crossed sprays).
    const tip = 0.075;
    p.set(0, 0.5 - tip / tall, 0);
    for (const roll of [0, 1.57]) A.push(p, n.set(0, 1, 0), 1, tip, 0.9, 0, new Vector3(0, 3 + roll, 0));
  } else if (c.tiers) {
    // Tiers of boughs, a whorl at each, sprays of needles along them (more
    // out towards their tips), drooping or lifting.
    for (let i = 0; i < c.tiers; i++) {
      const yn = (i + 0.4 + rnd() * 0.2) / c.tiers;
      const R = c.profile(yn) * c.width;
      const nb = 5 + Math.floor(rnd() * 3);
      const turn = rnd() * Math.PI * 2;
      for (let b = 0; b < nb; b++) {
        const a = turn + (b / nb) * Math.PI * 2 + (rnd() - 0.5) * 0.5;
        const len = R * (0.75 + rnd() * 0.3);
        const nCards = Math.max(2, Math.round((3 + len * 9) * q * (1 - c.open * 0.4)));
        for (let k = 0; k < nCards; k++) {
          const t = 0.3 + 0.7 * Math.sqrt((k + rnd()) / nCards);
          const d = len * t;
          const y = yn - 0.5 + c.up * d * 0.25 - c.droop * d * d * 0.5 + (rnd() - 0.5) * 0.05;
          const sp = (rnd() - 0.5) * 0.35 * (1 - c.open * 0.5);
          // Mostly flat sprays along the bough (sloping as it droops), some
          // turned to the camera for body.
          const slope = c.up * 0.25 - c.droop * d;
          const flat = rnd() < 0.7 ? new Vector3(Math.cos(a + sp), slope, Math.sin(a + sp)) : null;
          card(Math.cos(a + sp) * d, y, Math.sin(a + sp) * d, (0.11 + 0.06 * t + (1 - yn) * 0.03) * (flat ? 1.3 : 1), flat);
        }
      }
    }
    // The top: a spire of sprays.
    for (let k = 0; k < Math.round(6 * q); k++) card((rnd() - 0.5) * 0.08, 0.38 + rnd() * 0.12, (rnd() - 0.5) * 0.08, 0.08);
  } else {
    // A dense mass of sprays near its surface (in clumps, for a yew).
    const nCards = Math.round(260 * q * (c.cards ?? 1));
    const clumps = Array.from({ length: 9 }, () => [rnd() * Math.PI * 2, rnd()]);
    for (let k = 0; k < nCards; k++) {
      let a = rnd() * Math.PI * 2;
      let yn = Math.pow(rnd(), 0.9);
      if (rnd() < c.clumpy) {
        const [ca, cy] = clumps[Math.floor(rnd() * clumps.length)];
        a = ca + (rnd() - 0.5) * 0.7;
        yn = Math.min(1, Math.max(0, cy + (rnd() - 0.5) * 0.25));
      }
      // Filled right through (thickest towards the outside).
      const R = c.profile(yn) * c.width * (0.25 + 0.75 * Math.pow(rnd(), c.fill ?? 0.4));
      card(Math.cos(a) * R, yn - 0.5, Math.sin(a) * R, 0.15 * (c.size ?? 1));
    }
  }
  return A.geometry(Math.max(1.35, c.width * 1.3));
}

/**
 * A conifer's wood (unit crown space, as fluffyConifer): the trunk on up
 * through the crown, and its boughs (plain, or detailed close up), which
 * show where the needles are thin (pine, larch in winter).
 */
export function coniferWood(c, seed, { close = false, wood = {} } = {}) {
  const rnd = rng(seed * 3 + 1);
  const parts = [];
  const T = close ? roundTube : (pts, r0, r1, radial, segs) => tube(pts, r0, r1, Math.max(3, radial - 3), Math.max(2, segs - 2));
  const th = wood.thick ?? 1;
  parts.push(T([new Vector3(0, -0.55, 0), new Vector3(0, 0, 0), new Vector3(0, 0.48, 0)], 0.045 * th, 0.004, 8, 6));
  if (c.fronds) {
    const tall = (1 - c.base) / c.crownW;
    for (const bough of boughs(c, seed)) {
      const { y, a, len } = bough;
      // (Under its needles: only its foot shows.)
      const pts = [0, 0.28, 0.56].map((t) => new Vector3(Math.cos(a) * len * t, y + (boughRise(bough, t) - 0.12 * len * t) / tall - 0.003, Math.sin(a) * len * t));
      parts.push(T(pts, 0.009 * th * (0.4 + 0.6 * len), 0.002, 5, 4));
    }
  }
  const tiers = c.fronds ? 0 : c.tiers || 6;
  for (let i = 0; i < tiers; i++) {
    const yn = (i + 0.5) / tiers;
    const R = c.profile(yn) * c.width;
    const nb = c.tiers ? 4 + Math.floor(rnd() * 3) : 3;
    const turn = rnd() * Math.PI * 2;
    for (let b = 0; b < nb; b++) {
      const a = turn + (b / nb) * Math.PI * 2;
      const len = R * (0.7 + rnd() * 0.25) * (c.tiers ? 1 : 0.6);
      const pts = [0, 0.5, 1].map((t) => {
        const d = len * t;
        return new Vector3(Math.cos(a) * d, yn - 0.5 + c.up * d * 0.25 - c.droop * d * d * 0.5, Math.sin(a) * d);
      });
      parts.push(T(pts, 0.012 * th * (1 - yn * 0.5), 0.002, 5, 4));
    }
  }
  const geo = mergeGeometries(close ? parts : parts.map((g) => (g.index ? g.toNonIndexed() : g)));
  if (!close) geo.computeVertexNormals();
  return barkShade(geo);
}
