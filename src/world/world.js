import { skiArea } from './ski.js';
import { slopeSurface } from './pisteSnow.js';
// The flying field: sky, lighting, terrain, runway, trees and props.
import { updateGrassWind } from './grassWind.js';
import { bakeContacts } from './contacts.js';
import { addTurfRelief } from './relief.js';
import { Meadow } from './meadow.js';
import { lakeMirror } from './lakeMirror.js';
import { NightLights } from './nightLights.js';
import { village } from './bohinj.js';
import { viaduct } from './viaduct.js';
import { AlpineScatter } from './alpine.js';
import { Woodland } from './woodland.js';
import { addBark } from './bark.js';
import { setScanDetail } from './scans.js';
import {
  Scene, Color, FogExp2, HemisphereLight, Points, PointsMaterial, BufferGeometry, Sprite, SpriteMaterial, DirectionalLight, Mesh, PlaneGeometry, MeshStandardMaterial,
  CanvasTexture, RepeatWrapping, SRGBColorSpace, InstancedMesh, CylinderGeometry, IcosahedronGeometry,
  Object3D, BoxGeometry, ConeGeometry, Group, Vector3, MathUtils, DoubleSide, Float32BufferAttribute,
  MeshBasicMaterial, ShaderMaterial, SphereGeometry, BackSide, MeshLambertMaterial, Matrix4, ShaderChunk,
  Box3, Frustum,
} from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { heightAt, normalAt, gridHeight, gridCoordinate, TERRAIN_SIZE, TERRAIN_SEGMENTS, RUNWAY, PILOT_PAD } from '../sim/terrain.js';
import { BuildingDetails } from './buildingDetails.js';
import { RoofPlanes, RoofSnow } from './roofSnow.js';
import { buildingsMesh } from './buildings.js';
import { clubAngle, LOCATION } from '../sim/location.js';
import { LAKE } from '../sim/lake.js';
import { sunPosition, moonPosition, solarHours } from './sun.js';
import { CloudLayer, cloudUniforms, addCloudShadows, CLOUD_GLSL } from './clouds.js';
import { VolumetricClouds } from './volclouds.js';
import { addLandingShadows } from './landing.js';
import { updateHillShade } from './hillShade.js';
import { addStripGrass, addGroundDetail, groundTint, groundUniforms } from './ground.js';
import { seasonFor } from './seasons.js';
import { broadleafCrown, conifer, trunk, coniferTrunk, simpleTrunk, blobCrown, addLeafShading, leafUniforms } from './trees.js';
import { fluffyCrown, crownWood, fluffyConifer, coniferWood, makeFluffy, fluffyDepthMaterial, pickAsBall, setLeafDetail, setLeafSpecies, leafTexture, LEAF_ROWS } from './fluffy.js';
import { ChangingPictures, CrownLod, ViewCone, addLodFade, addCloseSwitch, closeUniforms } from './lod.js';
import { LAYER, SOLID, byDistance } from './layers.js';
import { LowCloud } from './mist.js';
import { crownDepthMaterial } from './shadows.js';
import { addSnowCover, snowUniforms, snowVisibility } from './snow.js';
import { Snowfall } from './snowfall.js';
import { makeLake, waterUniforms } from './water.js';
import { iceUniforms, makeIce } from './ice.js';
import { makeLakes, makeRiver } from './river.js';
import { byPonds, makePondBeds } from './ponds.js';
import { makeReeds } from './reeds.js';
import { drawRoads } from './roads.js';
import { inBlocks } from './blocks.js';
import { groundTiles } from './groundLevels.js';
import { shoreDistance, wellOut } from '../sim/bohinj.js';
import { drawGoals, drawPower } from './power.js';
import { drawLandmarks } from './landmarks.js';
import { installVolumetricFog, hazeStrength, fog4, FIELD_GLSL } from './volfog.js';
import { speciesOf, bushSpeciesAt, barkColor, trunkThickness, SPECIES, WOOD, CONIFER, leafName } from './species.js';
import { bareShadowMaterial, bakeImpostors, impostorGeometry, makeImpostor, CONIFER_FRAME } from './impostor.js';
import { addTwigs, setTwigDetail, twigDepthMaterial, twigUniforms } from './twigs.js';
import { QUALITY, grassRange } from './quality.js';
import { CROWN_SEEDS, crownOf } from '../sim/treeShapes.js';
import { fieldCabin, assemblyArea, fieldMarquee } from './fieldPits.js';
import { clubhouse, shippingContainer, car, gazebo, pyramidTent, gravelTexture, bushes, bushMatrix, siteFence, bushShapes, leafyBushShapes, bushTwigShapes } from './props.js';

const smooth = (e0, e1, x) => {
  const t = MathUtils.clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Direction (unit vector, +y up) for an elevation/azimuth in degrees (azimuth 0 = north/-z, 90 = east/+x). */
function skyDir(elevationDeg, azimuthDeg, out) {
  const el = MathUtils.degToRad(elevationDeg);
  const az = MathUtils.degToRad(azimuthDeg);
  return out.set(Math.cos(el) * Math.sin(az), Math.sin(el), -Math.cos(el) * Math.cos(az));
}

// Horizon haze colours by sun elevation (degrees): night, deep twilight,
// sunset glow, golden hour, day.
const HAZE = [
  [-12, new Color('#070b16')],
  [-5, new Color('#28334f')],
  [0, new Color('#ac8693')],
  [8, new Color('#b7baca')],
  [20, new Color('#a9c7ec')],
];
function hazeColour(el, out) {
  if (el <= HAZE[0][0]) return out.copy(HAZE[0][1]);
  for (let i = 1; i < HAZE.length; i++) {
    if (el <= HAZE[i][0]) {
      const [e0, c0] = HAZE[i - 1];
      const [e1, c1] = HAZE[i];
      return out.copy(c0).lerp(c1, (el - e0) / (e1 - e0));
    }
  }
  return out.copy(HAZE[HAZE.length - 1][1]);
}

const TWILIGHT_ZENITH = new Color('#2a4069');
const NIGHT_ZENITH = new Color('#02050d');
const TWILIGHT_HORIZON = new Color('#8b6f86');
const NIGHT_HORIZON = new Color('#0c1528');
const TWILIGHT_GLOW = new Color('#e08a4a');

/** A gradient dome for twilight and night (the day sky model only does day). */
function nightDome() {
  const m = new ShaderMaterial({
    uniforms: {
      zenith: { value: new Color('#02050d') },
      horizon: { value: new Color('#0c1528') },
      glow: { value: new Color('#3a2a3a') }, // last light on the horizon towards the sun
      sunDir: { value: new Vector3(0, -1, 0) },
      opacity: { value: 0 },
    },
    vertexShader: `varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `uniform vec3 zenith; uniform vec3 horizon; uniform vec3 glow; uniform vec3 sunDir; uniform float opacity;
      varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y, 0.0, 1.0);
        vec3 c = mix(horizon, zenith, pow(h, 0.45));
        // Faint glow low in the sky where the sun went down.
        vec2 a = normalize(vDir.xz + 1e-5);
        vec2 b = normalize(sunDir.xz + 1e-5);
        float toward = max(0.0, dot(a, b));
        c += glow * pow(toward, 3.0) * exp(-h * 8.0) * clamp(1.0 + sunDir.y * 6.0, 0.0, 1.0);
        gl_FragColor = vec4(c, opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    side: BackSide,
    transparent: true,
    depthWrite: false,
    fog: false,
  });
  const dome = new Mesh(new SphereGeometry(9800, 32, 16), m);
  dome.renderOrder = LAYER.nightSky;
  dome.frustumCulled = false;
  return dome;
}

function starField() {
  const n = 2500;
  const pos = [];
  const col = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < n; i++) {
    // Uniform on the upper sky (and a little below the horizon).
    const y = rnd() * 1.1 - 0.1;
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(1 - y * y);
    pos.push(Math.cos(a) * r * 9000, y * 9000, Math.sin(a) * r * 9000);
    // Mostly faint stars, a few bright ones.
    const b = 0.18 + rnd() ** 6 * 0.82;
    const warm = rnd();
    col.push(b, b * (0.92 + warm * 0.08), b * (0.85 + (1 - warm) * 0.15));
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  const m = new PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, fog: false });
  const pts = new Points(g, m);
  pts.renderOrder = LAYER.stars;
  pts.frustumCulled = false;
  return pts;
}

function moonSprite() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const glow = g.createRadialGradient(64, 64, 18, 64, 64, 64);
  glow.addColorStop(0, 'rgba(220,230,255,0.35)');
  glow.addColorStop(1, 'rgba(220,230,255,0)');
  g.fillStyle = glow;
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#eef0f4';
  g.beginPath();
  g.arc(64, 64, 20, 0, Math.PI * 2);
  g.fill();
  // A few darker "seas".
  g.fillStyle = 'rgba(150,155,170,0.5)';
  for (const [x, y, r] of [[58, 58, 6], [70, 66, 5], [62, 72, 4], [72, 55, 3]]) {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  const sp = new Sprite(new SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: false }));
  sp.scale.setScalar(900);
  sp.renderOrder = LAYER.stars;
  return sp;
}

export { RUNWAY } from '../sim/terrain.js';
export const PILOT_POS = new Vector3(0, 0, 0);

function grassTexture() {
  // 6 m of lawn: an even mid green covered in fine, low-contrast blade
  // strokes, so from a distance it reads as smooth grass, not camouflage.
  const N = 512;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const ctx = c.getContext('2d');
  let seed = 3;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  ctx.fillStyle = '#6a8c3e';
  ctx.fillRect(0, 0, N, N);
  ctx.lineCap = 'round';
  for (let i = 0; i < 30000; i++) {
    const x = rnd() * N;
    const y = rnd() * N;
    const len = 1.5 + rnd() * 3.5;
    const a = -Math.PI / 2 + (rnd() - 0.5) * 1.2;
    const l = 30 + rnd() * 16;
    ctx.strokeStyle = `hsla(${80 + rnd() * 16}, ${36 + rnd() * 14}%, ${l}%, 0.55)`;
    ctx.lineWidth = 0.8 + rnd() * 0.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }
  const t = new CanvasTexture(c);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function runwayTexture() {
  // The mown strip, lengthwise along the canvas: two-tone mowing stripes
  // running down the runway, worn patches where models touch down and
  // lift off, and white edge markers.
  const W = 2048;
  const H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  let seed = 11;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const lanes = 5;
  for (let i = 0; i < lanes; i++) {
    ctx.fillStyle = i % 2 ? '#86a253' : '#729246';
    ctx.fillRect(0, (i * H) / lanes, W, H / lanes + 1);
  }
  // Fine grass texture.
  for (let i = 0; i < 60000; i++) {
    const l = 30 + rnd() * 25;
    ctx.fillStyle = `hsla(${78 + rnd() * 25}, 40%, ${l}%, 0.35)`;
    ctx.fillRect(rnd() * W, rnd() * H, 2 + rnd() * 3, 1);
  }
  // Wear: touchdown and lift-off areas a third of the way in from each end,
  // and faint wheel tracks down the middle.
  for (const cx of [0.28, 0.72]) {
    for (let i = 0; i < 70; i++) {
      const x = (cx + (rnd() - 0.5) * 0.22) * W;
      const y = H / 2 + (rnd() - 0.5) * H * 0.5;
      const r = 6 + rnd() * 24;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(120,105,70,0.35)');
      g.addColorStop(1, 'rgba(120,105,70,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }
  ctx.fillStyle = 'rgba(110,100,70,0.12)';
  for (const y of [0.44, 0.56]) ctx.fillRect(W * 0.15, H * y - 3, W * 0.7, 6);
  // Edge markers.
  ctx.fillStyle = 'rgba(240,240,230,0.95)';
  for (let i = 0; i < W; i += 128) {
    ctx.fillRect(i, 3, 44, 7);
    ctx.fillRect(i, H - 10, 44, 7);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function cricketPitchTexture(r) {
  // A rolled cricket pitch, lengthwise along the canvas: pale, dry, worn
  // grass, darker roller bands, scuffed ends where bowlers land, and the
  // white creases (bowling crease at each end, popping crease 1.22 m in
  // front of it, return creases along the sides).
  const ppm = 64; // pixels per metre
  const W = Math.round(r.length * ppm);
  const H = Math.round(r.width * ppm);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d');
  let seed = 23;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  ctx.fillStyle = '#a7a467';
  ctx.fillRect(0, 0, W, H);
  // Roller bands along the pitch.
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 ? 'rgba(90,100,40,0.10)' : 'rgba(255,250,210,0.06)';
    ctx.fillRect(0, (i * H) / 4, W, H / 4 + 1);
  }
  for (let i = 0; i < 40000; i++) {
    const l = 45 + rnd() * 25;
    ctx.fillStyle = `hsla(${50 + rnd() * 25}, ${25 + rnd() * 20}%, ${l}%, 0.35)`;
    ctx.fillRect(rnd() * W, rnd() * H, 1 + rnd() * 3, 1);
  }
  // Bare, scuffed patches where the ball lands and the bowlers run in.
  const crease = (r.length - 20.12) / 2; // bowling creases 20.12 m apart
  for (const end of [0, 1]) {
    for (let i = 0; i < 60; i++) {
      const d = crease + 1.5 + rnd() * 5;
      const x = (end ? r.length - d : d) * ppm;
      const y = H / 2 + (rnd() - 0.5) * H * 0.7;
      const rad = 4 + rnd() * 14;
      const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
      g.addColorStop(0, 'rgba(150,125,85,0.45)');
      g.addColorStop(1, 'rgba(150,125,85,0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
    }
  }
  // Creases, 5 cm white lines.
  ctx.fillStyle = 'rgba(245,245,238,0.95)';
  const lw = 0.05 * ppm;
  for (const end of [0, 1]) {
    const bowl = end ? r.length - crease : crease;
    const pop = end ? bowl - 1.22 : bowl + 1.22;
    ctx.fillRect(bowl * ppm - lw / 2, H / 2 - 1.32 * ppm, lw, 2.64 * ppm);
    ctx.fillRect(pop * ppm - lw / 2, 0, lw, H);
    // Return creases: 1.32 m either side of the middle, from the popping
    // crease back 2.44 m towards the end of the pitch.
    const x0 = end ? pop : pop - 2.44;
    for (const side of [-1, 1]) ctx.fillRect(x0 * ppm, H / 2 + side * 1.32 * ppm - lw / 2, 2.44 * ppm, lw);
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

const _trunkM = new Matrix4();
const _crownM = new Matrix4();

/** A tree's trunk and crown matrices (unit trunk scaled by height; crown from crownOf). */
function treeMatrices(t, o, trunkM, crownM) {
  o.rotation.set(0, t.rot, 0);
  o.position.set(t.x, t.y - 0.15, t.z);
  // Thicker or slimmer for its species (src/world/species.js).
  const th = trunkThickness(t);
  // (A spruce's trunk above its lowest boughs is drawn with its crown.)
  const bough = t.conifer && CONIFER[speciesOf(t).name];
  o.scale.set(t.h * th, t.h * (bough?.fronds ? bough.base + 0.1 : 1), t.h * th);
  o.updateMatrix();
  trunkM.copy(o.matrix);
  const c = crownOf(t);
  if (t.conifer) {
    o.position.set(t.x, c.y0, t.z);
    o.scale.set(c.r, c.ch, c.r);
  } else {
    o.position.set(t.x, c.cy, t.z);
    // Preserve the surveyed height. Use the same spread on branches,
    // near leaves, distant pictures and editor moves.
    const width = c.sx * (SPECIES[speciesOf(t).name]?.spread ?? 1);
    o.scale.set(width, c.sy, width);
  }
  o.updateMatrix();
  crownM.copy(o.matrix);
}

/** Built scenery still drawn over Google's tiles. */
const KEEP_OVER_GOOGLE = new Set(['tree', 'bush', 'fence']);


/** The conifer species (src/world/species.js CONIFER), one shape each. */
const CONIFER_NAMES = Object.keys(CONIFER);
/** The conifers' shapes: one per species first, then the others some have (species.js `also`). */
const CONIFER_SHAPES = [
  ...CONIFER_NAMES.map((sp) => ({ sp, seed: 11, c: CONIFER[sp] })),
  ...CONIFER_NAMES.flatMap((sp) => (CONIFER[sp].also ?? []).map((d, k) => ({ sp, seed: 23 + 24 * k, c: { ...CONIFER[sp], ...d } }))),
];
function coniferShape(t) {
  const sp = speciesOf(t).name;
  const all = CONIFER_SHAPES.flatMap((s, k) => (s.sp === sp ? [k] : []));
  return all[t.pick % all.length] ?? 0;
}
/** The plain near trunks' designs (trunk seeds), picked by tree. */
const TRUNK_SEEDS = [3, 41, 67];
/** The bush shapes' seeds (src/world/props.js). */
const BUSH_SEEDS = [101, 131];

// Snow on trees and bushes (src/world/snow.js addSnowCover): the tops of
// branches hold it; leaves and needles catch it in clumps, mostly on the
// crown's upper side.
// Branches are thin round tubes: snow along their upper side, wide enough to
// show from the side (none on steep ones, where they leave the trunk).
// Twigs (fine branches drawn plain further out)
// and the distant trees' pictures (one normal for a mass of twigs and
// leaves) go only part white: dark wood shows between.
const SNOW_WOOD = { flatness: 0.34, amount: 0.9 };
// A trunk holds none: least of all where its foot spreads into the roots,
// steep as that is (it stood up out of the snow as a white collar).
const SNOW_TRUNK = { flatness: 0.8, amount: 0.9 };
// (Drawn with three flat sides, so a whole side of a limb goes white at once.)
const SNOW_TWIGS = { flatness: 0.55, amount: 0.9, strength: 0.4 };
const SNOW_LEAVES = { foliage: true, amount: 0.8 };
const ALPINE_NEEDLES = { foliage: true, amount: .56, strength: .52 };
// (Their pictures far off: the same, once the clumps have run together.)
const ALPINE_FAR_TREES = { foliage: true, amount: .36, strength: .34 };
const SNOW_NEEDLES = { foliage: true, amount: 1 };
const SNOW_FAR_TREES = { foliage: true, amount: 0.8, strength: 0.8 };

const _mistColour = new Color();
const _cloudTop = new Color();
const _cloudSun = new Color();

const TRUNK_CELL = 300; // m: distant trunks are drawn by squares this big

/** Trees (or anything with x and z) by the square of the map they're in. */
function inCells(list, size) {
  const cells = new Map();
  for (const t of list) {
    const key = `${Math.floor(t.x / size)},${Math.floor(t.z / size)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(t);
  }
  return [...cells.values()];
}

/** f(a, b) for small whole numbers, remembered (groundTiles asks for each square several times). */
function memo(f) {
  const known = new Map();
  return (a, b) => {
    const k = a * 65536 + b;
    if (!known.has(k)) known.set(k, f(a, b));
    return known.get(k);
  };
}

/** The ground's slope at (x, z) as a plane [nx, ny, nz, d]: nx x + ny y + nz z + d is the height above it. */
export function groundPlane(x, z) {
  const n = normalAt(x, z, new Vector3());
  return [n.x, n.y, n.z, -(n.x * x + n.y * heightAt(x, z) + n.z * z)];
}

const _seen = new Frustum();
const _seenMatrix = new Matrix4();
/** Whether any of Lake Bohinj is between two corners (its floor, just under the water, mustn't hide it). */
function lakeIn(min, max) {
  for (let x = min.x; x < max.x + 32; x += 32) for (let z = min.z; z < max.z + 32; z += 32) if (shoreDistance(Math.min(x, max.x), Math.min(z, max.z)) < 0) return true;
  return false;
}

const HILLY = 40; // m between a site's highest and lowest ground, to be worth hillDepth

/**
 * The hills' depth, drawn before anything else, so what's behind them costs
 * next to nothing: the ground's own tiles again, with no colour, set back a
 * touch so that the real ground still draws over them. Null where it's flat.
 * `beds`: the lakes', ponds' and river's, where the ground has holes for them: tiles
 * with any of those are left out (or they'd hide the bed).
 */
export function hillDepth(tiles, beds = [], wet = null) {
  const all = new Box3();
  for (const t of tiles.children) all.union(t.geometry.boundingBox);
  if (!(all.max.y - all.min.y > HILLY)) return null;
  const holes = [];
  for (const bed of beds) {
    bed.updateWorldMatrix(true, false);
    const p = bed.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) holes.push(new Vector3().fromBufferAttribute(p, i).applyMatrix4(bed.matrixWorld));
  }
  const material = new MeshBasicMaterial({ colorWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 4 });
  const group = new Group();
  for (const t of tiles.children) {
    const { min, max } = t.geometry.boundingBox;
    if (wet?.(min, max)) continue;
    const m = 40; // (a hole can reach a little past the bed's edge)
    if (holes.some((v) => v.x > min.x - m && v.x < max.x + m && v.z > min.z - m && v.z < max.z + m)) continue;
    const mesh = new Mesh(t.geometry, material);
    mesh.renderOrder = SOLID.hills;
    mesh.raycast = () => {}; // (the editor picks the ground itself)
    group.add(mesh);
  }
  group.userData.perfPart = 'Ground';
  return group.children.length ? group : null;
}

export class World {
  /** @param {import('../sim/obstacles.js').Obstacles} obstacles */
  /**
   * @param {{ quality?: object, viewDistance?: number }} opts  graphics preset
   *   (src/world/quality.js) and how far scenery is drawn (m)
   */
  constructor(obstacles, opts = {}) {
    this.obstacles = obstacles;
    this.quality = opts.quality ?? QUALITY.high;
    this.pixelsHigh = 1080; // the picture's height (set by main.js)
    setScanDetail(this.quality.scanPx);
    // The ground, trees, buildings and fences drawn from the site data, which
    // Google's photorealistic tiles replace when they're on.
    this.builtScenery = [];
    // Dense gardens use the existing blended tree impostors a little earlier.
    // Keep the close branches and the long-distance visibility unchanged.
    this.crownRadius = this.quality.leafy?.radius * (LOCATION.layout.bohinj ? .74 : 1);
    this.viewDistance = opts.viewDistance ?? Infinity;
    // Leafy crowns and bushes (src/world/fluffy.js), or the classic solid ones.
    this.fluffy = opts.treeStyle !== 'classic';
    this.renderer = opts.renderer; // for drawing the distant trees' pictures (impostors)
    if (this.quality.leafy?.leafPx) setLeafDetail(this.quality.leafy.leafPx);
    // Only the leaves this site's trees and bushes have are drawn.
    setLeafSpecies([
      ...obstacles.trees.map((t) => leafName(speciesOf(t).name)),
      ...(obstacles.bushes.length ? ['hawthorn'] : []),
      'beech', // (the distant pictures' broadleaf leaves)
    ]);
    this.twigMeshes = [];
    this.scene = new Scene();
    this.woodland = new Woodland(this.quality);
    this.setGrassDistance(opts.grassDistance);
    this.scene.add(...this.woodland.meshes);
    this.builtScenery.push(...this.woodland.meshes);
    this.scene.background = new Color('#9cc3e6');
    // Exponential haze: distant hills fade into the colour of the horizon.
    // A shorter scenery distance closes the haze in to match, except where
    // the site has the country round about baked (its mountains are cheap
    // to draw and the woods are on their map). Some sites have clearer air
    // (layout.haze: mountain air, where you see the peaks).
    const closeIn = LOCATION.data?.far || LOCATION.layout.dolomites || LOCATION.layout.bohinj ? 0 : 1.3 / (opts.viewDistance ?? Infinity);
    const haze = Math.max(0.00028 * (LOCATION.layout.haze ?? 1), closeIn);
    // Haze, mist and low cloud: src/world/volfog.js.
    installVolumetricFog(haze);
    this.scene.fog = new FogExp2('#c3d5e8', haze);
    this.hazeBase = new Color('#c3d5e8'); // the haze colour of the time of day
    this.weather = { mist: 0, lowCloud: { amount: 0, base: 60, top: 100 } };
    this.fogNow = 0; // how foggy it is where the camera is (0-1)
    this.sunDir = new Vector3(); // the sun, even below the horizon
    this.lightDir = new Vector3(); // where the main light comes from (sun, or moon at night)
    this.moonDir = new Vector3();
    this.night = 0; // 0 = day .. 1 = full night
    this.exposure = 0.9; // suggested renderer exposure

    this.#sky();
    this.clouds = new CloudLayer();
    this.scene.add(this.clouds.mesh);
    // Low cloud you can fly through: its pattern and drift (src/world/mist.js),
    // drawn by the volumetric fog (volfog.js).
    this.lowCloud = new LowCloud();
    // Snow lying (addSnowCover on the ground, roofs and so on) and falling
    // (src/world/snow.js, snowfall.js).
    this.snow = { cover: 0, falling: 0 };
    this.snowfall = new Snowfall(this.quality === QUALITY.low ? 8000 : this.quality === QUALITY.medium ? 18000 : 30000);
    this.scene.add(this.snowfall.mesh);
    this.#lights();
    // The rest, in steps (build): all now, or (opts.defer) by the caller,
    // with the start screen showing how far it's got.
    this.steps = [
      // [what, rough share of the time, do it]
      ['ground', 1, () => {
        this.#terrain();
        // The club's own things (runway, pad, fence, pits) in the club frame.
        this.club = new Group();
        this.club.rotation.y = -clubAngle();
        this.scene.add(this.club);
        this.#runway();
      }],
      ['leaves', 3, () => this.fluffy && leafTexture()],
      ['distant trees', 1, () => this.fluffy && this.#impostorMat()],
      ['trees and bushes', 4, () => this.#site()],
      ['the rest', 1, () => {
        this.#props();
        // Windows, street lamps and floodlit runs, after dark.
        this.lights = new NightLights(this.obstacles, {
          mapSize: this.quality === QUALITY.low ? 512 : 1024,
          paint: (m) => addSnowCover(addCloudShadows(m), { flatness: 0.8 }),
        });
        if (this.mirror) this.lights.mirrorTo(this.mirror.scene, LAKE.level);
        this.scene.add(this.lights.group);
        this.builtScenery.push(this.lights.group);
        this.setTime(14, 172);
      }],
    ];
    if (!opts.defer) for (const [, , run] of this.steps) run();
  }

  /**
   * Build the rest of the world (opts.defer), a step at a time, letting the
   * screen update between them. onProgress(fraction 0-1).
   */
  async build(onProgress = () => {}, between = () => Promise.resolve()) {
    const total = this.steps.reduce((a, [, w]) => a + w, 0);
    let done = 0;
    for (const [, w, run] of this.steps) {
      run();
      done += w;
      onProgress(done / total);
      await between();
    }
  }

  #sky() {
    const sky = new Sky();
    sky.scale.setScalar(20000);
    const u = sky.material.uniforms;
    // Clear English summer air: a deeper blue overhead (less haze, more
    // Rayleigh blue), paler only down towards the horizon.
    u.turbidity.value = 2.2;
    u.rayleigh.value = 2.0;
    u.mieCoefficient.value = 0.0025;
    u.mieDirectionalG.value = 0.85;
    // The Preetham sky comes out very bright; tone mapping squeezed that to
    // a pale, almost white blue. Scaled down (and its blue deepened a
    // touch) before tone mapping, the blue survives.
    u.skyGain = { value: 0.36 };
    // Mist: the sky fades into the fog colour (updateWeather).
    u.skyFog = { value: 0 };
    u.skyFogColor = { value: new Color() };
    // ... and mist and low cloud along each line of sight (volfog.js).
    Object.assign(u, { fogMistA: { value: fog4.a }, fogMistB: { value: fog4.b }, fogSun: { value: fog4.sun }, fogUnder: { value: fog4.under }, fogTop: { value: fog4.top } });
    // Sunbeams (crepuscular rays) under the clouds, and how strong (0 off).
    Object.assign(u, cloudUniforms, { godRays: { value: 1 } });
    // The sun's disc: a little larger than life (it reads better on a
    // screen), larger still and orange low down (setTime).
    u.sunDiscCos = { value: Math.cos((0.8 * Math.PI) / 180 / 2) };
    u.sunDiscTint = { value: new Color(1, 1, 1) };
    sky.material.fragmentShader = sky.material.fragmentShader
      .replace(/const float sunAngularDiameterCos = [0-9.]+;/, 'uniform float sunDiscCos;\nuniform vec3 sunDiscTint;')
      .replace('float sundisk = smoothstep( sunAngularDiameterCos, sunAngularDiameterCos + 0.00002, cosTheta );', 'float sundisk = smoothstep( sunDiscCos, sunDiscCos + ( 1.0 - sunDiscCos ) * 0.2, cosTheta );')
      .replace('L0 += ( vSunE * 19000.0 * Fex ) * sundisk;', 'L0 += ( vSunE * 19000.0 * Fex ) * sunDiscTint * sundisk;')
      .replace('void main() {', `uniform float skyGain;\nuniform float skyFog;\nuniform vec3 skyFogColor;\nuniform float godRays;\n${FIELD_GLSL}\n${CLOUD_GLSL}\nvoid main() {`)
      .replace('#include <tonemapping_fragment>', `{
        vec3 c = gl_FragColor.rgb * skyGain;
        float l = dot(c, vec3(0.3, 0.55, 0.15));
        gl_FragColor.rgb = max(mix(vec3(l), c, 1.4), 0.0);
      }
      #include <tonemapping_fragment>`)
      // Mist: faded into the fog colour as the scene's fog does it (after
      // tone mapping), so the sky meets misty ground seamlessly.
      .replace('#include <colorspace_fragment>', `#include <colorspace_fragment>
      {
        // Down to the horizon the sky turns into the haze the distant
        // ground fades into (the same colour, mixed the same way), so
        // there's no line where they meet.
        vec3 sd = normalize(vWorldPosition - cameraPosition);
        // A deeper blue above the daylight haze, retaining the bright
        // forward scattering around the sun and fading under cloud.
        float clearSky = smoothstep(0.08, 0.45, fogSun.y) * fogTop.w
                       * (1.0 - smoothstep(0.55, 0.97, dot(sd, fogSun.xyz)));
        float altitude = smoothstep(0.0, 0.46, sd.y);
        gl_FragColor.rgb *= 1.0 - clearSky * altitude * vec3(0.46, 0.21, 0.045);
        float toHaze = max(skyFog, 1.0 - smoothstep(-0.01, 0.16, sd.y));
        vec3 horizonRGB = vfHaze(sd, skyFogColor);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, horizonRGB, toHaze);
        // Restore the part of the solar disc lost in the horizon blend.
        float disc = sundisk * smoothstep(-0.01, 0.012, sd.y) * fogTop.w
                   * (1.0 - skyFog) * (1.0 - smoothstep(0.06, 0.16, sd.y));
        gl_FragColor.rgb = mix(gl_FragColor.rgb, max(gl_FragColor.rgb, vec3(1.0, 0.94, 0.78)), disc);
        // Sunbeams: looking towards the sun, the hazy air under the clouds
        // is lit where sunlight comes through the gaps and dark in the
        // clouds' shadows - shafts fanning out from the sun. Along the line
        // of sight (up to the cloud base), how much of it is in sunlight.
        float toSun = dot(sd, cloudSunDir);
        // (Only within ~50 degrees of the sun, where they show; sampled at
        // 12 points along the line of sight, each pixel's a little offset
        // so the samples don't stack up as bands.)
        if (cameraPosition.y < cloudShape.x && godRays > 0.0 && cloudCover > 0.01 && toSun > 0.6 && cloudSunDir.y > 0.02) {
          float phase = (toSun - 0.6) / 0.4;
          phase *= phase;
          float base = cloudShape.x;
          float tMax = sd.y > 0.02 ? min((base - cameraPosition.y) / sd.y, 5000.0) : 5000.0;
          float sunUp = max(cloudSunDir.y, 0.08);
          float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          float lit = 0.0;
          float t = cloudThreshold();
          for (int i = 0; i < 12; i++) {
            vec3 p = cameraPosition + sd * tMax * (float(i) + dither) / 12.0;
            vec2 at = p.xz + cloudSunDir.xz / sunUp * (base - p.y);
            lit += 1.0 - smoothstep(t, t + cloudShape.w * 2.0, cloudNoise(at));
          }
          lit /= 12.0;
          // Brighter shafts, darker streaks, gently (about the average, so
          // the sky doesn't change overall).
          gl_FragColor.rgb *= 1.0 + smoothstep(0.0, 100.0, base - cameraPosition.y) * godRays * cloudShadowStrength * phase * (lit - 0.6) * 0.9;
        }
        // Mist and low cloud in the way (out to 3 km).
        if (fogMistA.x > 0.0 || fogMistA.z > 0.0) {
          vec4 f = vfAlong(cameraPosition, cameraPosition + sd * 3000.0, horizonRGB);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, f.yzw, 1.0 - exp(-f.x));
        }
      }`);
    this.sky = sky;
    sky.renderOrder = SOLID.sky;
    this.scene.add(sky);
    this.nightDome = nightDome();
    this.stars = starField();
    this.moon = moonSprite();
    this.scene.add(this.nightDome, this.stars, this.moon);
  }

  #lights() {
    this.hemi = new HemisphereLight('#cfe3ff', '#4d5a33', 1.1);
    this.scene.add(this.hemi);
    // The sun (or moon at night). Its shadow map covers the flying area and
    // is redrawn only when it moves (shadows.js).
    const sun = new DirectionalLight('#fff3df', 2.6);
    this.sun = sun;
    // Layer 1: drawn into the shadow map only (the distant leafy trees'
    // shadows come from plain shapes; their pictures cast none).
    sun.shadow.camera.layers.enable(1);
    this.scene.add(sun, sun.target);
  }

  /**
   * Set the time of day: sun, moon, sky, light colours, haze and stars.
   * @param {number} hours  UK clock time (0-24: BST in summer)
   * @param {number} day    day of the year (1-366)
   */
  setTime(hours, day) {
    // (As at the site: the Alps' winter sun is five degrees higher than England's.)
    const { lat, lon } = LOCATION.data?.origin ?? {};
    const solar = solarHours(hours, day, lon == null ? undefined : lon - 15 * (LOCATION.zone ?? 0));
    const sun = sunPosition(solar, day, lat);
    const moon = moonPosition(solar, day, lat);
    this.hours = hours;
    this.sunElevation = sun.elevation;
    {
      // The sun's disc: 1° high in the sky (a bit bigger than its real
      // 0.53°), swelling to ~2.2° and turning orange as it sets.
      const low = 1 - smooth(0, 18, sun.elevation);
      const diam = 1.0 + 1.3 * low * low;
      const su = this.sky.material.uniforms;
      su.sunDiscCos.value = Math.cos((diam * Math.PI) / 180 / 2);
      su.sunDiscTint.value.setRGB(1, 1 - 0.4 * low, 1 - 0.75 * low);
    }
    skyDir(sun.elevation, sun.azimuth, this.sunDir);
    skyDir(moon.elevation, moon.azimuth, this.moonDir);
    const el = sun.elevation;
    // The sky shader (Preetham) handles day, sunset and twilight colours.
    this.sky.material.uniforms.sunPosition.value.copy(this.sunDir);
    // 0 in daylight, 1 once the sun is 10° below the horizon.
    const night = smooth(2, -10, el);
    this.night = night;
    // Daylight: strength and colour from the sun's height (warm and weak
    // near the horizon). At night the moon takes over, faint and blue.
    const daylight = smooth(-3, 14, el) ** 0.72;
    const warm = 1 - smooth(2, 22, el);
    const moonUp = smooth(-3, 8, moon.elevation);
    if (el > -3) {
      this.lightDir.copy(this.sunDir);
      if (this.lightDir.y < 0.03) this.lightDir.y = 0.03;
      this.lightDir.normalize();
      this.sun.intensity = 3.45 * daylight;
      this.sun.color.setRGB(1, 0.925 - warm * 0.275, 0.795 - warm * 0.415);
    } else {
      this.lightDir.copy(this.moonDir);
      if (this.lightDir.y < 0.05) this.lightDir.y = 0.05;
      this.lightDir.normalize();
      this.sun.intensity = 0.32 * moonUp * night;
      this.sun.color.setRGB(0.62, 0.72, 1);
    }
    // Sky light: blue by day, deep blue at night (never quite black, so the
    // ground and aeroplanes stay readable).
    this.hemi.intensity = 0.12 + 0.72 * daylight + 0.08 * (1 - night);
    this.hemi.color.setRGB(0.68 - 0.32 * night, 0.83 - 0.36 * night, 1 - 0.3 * night);
    this.hemi.groundColor.setRGB(0.3 * (1 - night) + 0.03, 0.35 * (1 - night) + 0.04, 0.2 * (1 - night) + 0.06);
    hazeColour(el, this.hazeBase);
    this.scene.fog.color.copy(this.hazeBase);
    this.scene.background.copy(this.scene.fog.color);
    // (Before mist dims them: updateWeather.)
    this.sunBase = this.sun.intensity;
    this.hemiBase = this.hemi.intensity;
    // The night dome takes over from the day sky through twilight.
    // Twilight: deep blue overhead, a warm band on the horizon where the sun
    // went down; then full night.
    const u = this.nightDome.material.uniforms;
    const deep = smooth(-2, -12, el);
    u.opacity.value = smooth(3, -3, el);
    this.nightDome.visible = u.opacity.value > 0;
    u.zenith.value.copy(TWILIGHT_ZENITH).lerp(NIGHT_ZENITH, deep);
    u.horizon.value.copy(TWILIGHT_HORIZON).lerp(NIGHT_HORIZON, smooth(0, -9, el));
    u.glow.value.copy(TWILIGHT_GLOW).multiplyScalar(1 - smooth(-4, -14, el));
    u.sunDir.value.copy(this.sunDir);
    // Stars fade in as it gets dark; the moon is shown when it is up.
    this.stars.material.opacity = night;
    this.stars.visible = night > 0;
    this.moon.visible = moon.elevation > -2;
    this.moon.material.opacity = 0.25 + 0.75 * smooth(0, -8, el);
    this.moon.position.copy(this.moonDir).multiplyScalar(8500);
    // Brighten the picture a little at night, as eyes adapt.
    this.exposure = 0.9 + 0.5 * night;
    // Clouds: lit by the light of the moment; their shadows follow the sun.
    cloudUniforms.cloudSunDir.value.copy(this.lightDir);
    cloudUniforms.cloudShadowStrength.value = 0.75 * daylight + 0.2 * night;
    this.clouds.setLight(this.sun.color, this.sun.intensity, this.scene.fog.color, night);
    // Tree shadows: soft in low sun, faint by moonlight.
    this.shadows?.setDirection(this.lightDir);
    updateHillShade(this.lightDir);
    this.lights?.set(el, hours, !!this.ski?.open);
  }

  /** Cloud cover, 0 (clear) to 1 (overcast). */
  /**
   * Snow ({ cover, falling }, 0-1 each: src/world/snow.js snowFor), and
   * a mountain site's snow line (m above the origin, and how much lower
   * facing north: snowLineFor). Call after setTime (snow on the ground
   * lights things from below).
   */
  setSnow(s, line = Infinity, aspect = 0, valleyCover = s.cover) {
    this.snow = s;
    this.ski?.setSnow(s.cover);
    this.lights?.set(this.sunElevation ?? 30, this.hours ?? 12, !!this.ski?.open);
    snowUniforms.uSnow.value = valleyCover;
    snowUniforms.uSnowLine.value = Number.isFinite(line) ? line : 1e5;
    snowUniforms.uSnowAspect.value = aspect;
    // Light reflected up off the snow: the sky light from below turns white.
    const g = this.hemi.groundColor;
    const lum = Math.max(g.r, g.g, g.b) * 2.2;
    g.lerp(_mistColour.setRGB(lum * 0.95, lum, lum * 1.05), 0.8 * s.cover);
  }

  /** How far the ice has come over the water, 0-1 (src/sim/ice.js iceFor). */
  setIce(amount) {
    iceUniforms.uIce.value = amount;
    if (this.ice) this.ice.visible = amount > 0;
  }

  /** Mist (0-1) and low cloud ({ amount, base, top }): src/world/mist.js weatherFor. */
  setWeather(w) {
    this.weather = w;
    this.lowCloud.set(w.lowCloud.amount, w.lowCloud.base, w.lowCloud.top);
  }

  /**
   * Mist and low cloud where the camera is (every frame): the haze thickens
   * and turns pale grey, the sky and high clouds fade into it, the sun dims;
   * inside a cloud you see a few tens of metres.
   */
  updateWeather(camPos, dt, wind) {
    const lc = this.lowCloud;
    lc.update(dt, wind, camPos);
    const mist = this.weather.mist;
    const fog = this.scene.fog;
    // Daylight (dims through dusk, not just once it's night).
    const day = smooth(-6, 14, this.sunElevation ?? 30);
    // The field (volfog.js): mist density (thick fog ~90 m at the ground,
    // light mist ~600 m) and top; low cloud (~35 m inside it).
    const mistD = mist > 0 ? 3 / (650 - 560 * Math.pow(mist, 0.7)) : 0;
    const top = this.weather.mistTop ?? 45;
    fog4.a.x = mistD;
    fog4.a.y = top;
    fog4.a.z = lc.amount;
    fog4.a.w = 3 / 35;
    fog4.b.x = lc.base;
    fog4.b.y = lc.top;
    fog4.b.z = lc.offset.x;
    fog4.b.w = lc.offset.y;
    fog4.sun.x = this.sunDir.x;
    fog4.sun.y = this.sunDir.y;
    fog4.sun.z = this.sunDir.z;
    fog4.sun.w = 0.25 * smooth(-2, 10, this.sunElevation ?? 30);
    // How much is over and around the camera (the sky's light, the sun's).
    const inCloud = lc.inside(camPos);
    const H = Math.max(top * 0.3, 4);
    const overhead = mistD * (Math.max(0, top - camPos.y) + H * Math.exp(-Math.max(0, camPos.y - top) / H));
    const veil = 1 - Math.exp(-overhead * 1.2);
    // Patchy fog cannot set a global far plane: a clear view through
    // a gap may extend kilometres beyond the bank around the camera.
    // Falling snow: the air thickens evenly (volfog.js); nothing is seen
    // much past twice the visibility.
    const falling = this.snow.falling;
    const snowVis = snowVisibility(falling);
    fog4.under.w = falling > 0 ? 3 / snowVis : 0;
    this.visibleFar = snowVis * 2.5;
    const grey = Math.max(veil, inCloud);
    fog4.top.w = hazeStrength(this.sunElevation ?? 30, grey, mist, falling, cloudUniforms.cloudCover.value);
    this.fogNow = grey;
    // The haze turns pale grey with mist: its own colour of the moment,
    // greyed and a little lighter (so it darkens through dusk with the sky).
    const h = this.hazeBase;
    const lum = 0.3 * h.r + 0.55 * h.g + 0.15 * h.b;
    // (No lighter than the haze itself: fogged trees shouldn't glow paler
    // than the sky behind them.)
    _mistColour.setRGB(lum, lum * 1.02, lum * 1.06).lerp(h, 0.35).multiplyScalar(0.92);
    fog.color.copy(h).lerp(_mistColour, Math.min(1, Math.max(mist * 1.2, falling * 1.5)));
    // Low cloud: underneath, the same grey as the mist (a shade darker);
    // on top, brighter in the sun (screen colours, as the fog uses them).
    _mistColour.setRGB(lum, lum * 1.02, lum * 1.06).lerp(h, 0.35).multiplyScalar(0.88);
    _cloudTop.copy(_mistColour);
    _mistColour.convertLinearToSRGB();
    Object.assign(fog4.under, { x: _mistColour.r, y: _mistColour.g, z: _mistColour.b });
    _cloudTop.lerp(_cloudSun.copy(this.sun.color).multiplyScalar(0.95), 0.6 * day).convertLinearToSRGB();
    Object.assign(fog4.top, { x: _cloudTop.r, y: _cloudTop.g, z: _cloudTop.b });
    this.scene.background.copy(fog.color);
    const su = this.sky.material.uniforms;
    // (In falling snow the sky is lost in it too.)
    su.skyFog.value = Math.min(1, falling * 1.4);
    su.skyFogColor.value.copy(fog.color).convertLinearToSRGB(); // (as the scene's fog uses it)
    this.clouds.uniforms.mistFade.value = Math.min(1, Math.max(grey * 1.3, falling * 1.5));
    // Sunlight through the mist above you, and below the low cloud.
    const overcast = lc.amount * 0.6 * (1 - smooth(lc.base - 10, lc.top, camPos.y));
    const dim = 1 - Math.max(veil * 0.75, overcast, inCloud * 0.8, Math.min(0.85, falling * 1.2));
    this.sun.intensity = (this.sunBase ?? this.sun.intensity) * dim;
    // Diffuse light fills shadows as the sky closes over.
    const fill = Math.max(grey, overcast, cloudUniforms.cloudCover.value ** 3);
    this.hemi.intensity = (this.hemiBase ?? this.hemi.intensity) * (1 + (.15 + .36 * day) * fill);
  }



  /**
   * The lake's or river's water (every frame): its ripples run with the wind; it
   * reflects the sky of the moment and glints in the sun.
   */
  updateWater(dt, wind) {
    if (!this.lake && !this.river && !this.ponds) return;
    const u = waterUniforms;
    u.uWaterTime.value = (u.uWaterTime.value + dt) % 10000;
    // The wind the water feels: the windsock's, with its gusts and swings
    // smoothed out over ~15 s (waves build and turn slowly; following every
    // gust, the ripples flicked back and forth).
    const ww = u.uWaterWind.value;
    if (!this.waterWindSet) {
      ww.set(wind.x, wind.z);
      this.waterWindSet = true;
    } else {
      const k = 1 - Math.exp(-dt / 15);
      ww.x += (wind.x - ww.x) * k;
      ww.y += (wind.z - ww.y) * k;
    }
    // The surface drifts downwind at ~3% of the wind's speed (wind drift:
    // 2.5-4%), added up as it goes (kept small for the GPU's precision).
    const drift = u.uWaterDrift.value;
    drift.x = (drift.x + ww.x * 0.03 * dt) % 2800;
    drift.y = (drift.y + ww.y * 0.03 * dt) % 2800;
    // The sky: the haze colour low down, the sky light's colour overhead.
    u.uSkyHorizon.value.copy(this.scene.fog.color);
    u.uSkyZenith.value.copy(this.hemi.color).multiplyScalar(0.55 * this.hemi.intensity * (1 - 0.8 * this.night)).lerp(this.scene.fog.color, 0.25);
    u.uSunDir.value.copy(this.lightDir);
    u.uSunGlint.value.copy(this.sun.color).multiplyScalar(this.sun.intensity * 0.5);
    // Trees round the far banks: dark green, lit by the sky and the sun.
    u.uTreeLine.value.setRGB(0.05, 0.075, 0.035).multiplyScalar(this.hemi.intensity * 0.9 + this.sun.intensity * 0.25).lerp(this.scene.fog.color, 0.12);
  }

  /**
   * Falling snow around the camera (every frame).
   * @param {number} screenH  drawing buffer height (pixels)
   */
  updateSnowfall(dt, wind, camera, screenH) {
    // Flakes take the colour of the light of the moment: the grey-white of
    // the snowy air, a little brighter.
    const c = this.scene.fog.color;
    this.snowfall.setLight(_cloudSun.setRGB(Math.min(1, c.r * 1.7), Math.min(1, c.g * 1.7), Math.min(1, c.b * 1.7)));
    this.snowfall.update(dt, wind, this.snow.falling, camera, screenH);
  }

  setClouds(cover) {
    this.clouds.setCover(cover);
  }

  /** Draw the 3D clouds for this frame, if they're on (before the scene). */
  renderClouds(renderer, camera) {
    // Re-centre the fallback sheet before its finite edge becomes visible.
    const e = camera.matrixWorld.elements;
    this.clouds.mesh.position.x = e[12];
    this.clouds.mesh.position.z = e[14];
    if (this.volClouds?.enabled) this.volClouds.render(renderer, camera);
  }

  /** Draw what Lake Bohinj reflects, if it's in view (before the scene). */
  drawReflection(renderer, camera) {
    if (!this.mirror) return;
    _seen.setFromProjectionMatrix(_seenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const { water, middle } = this.lake;
    if ([water, middle].some((m) => m?.visible && _seen.intersectsBox(m.geometry.boundingBox))) this.mirror.draw(renderer, camera);
  }

  /** 3D clouds (Medium and High graphics) on or off. */
  setVolumetricClouds(on) {
    // Avoid generating the 3D noise texture and allocating render targets
    // until the player actually uses volumetric clouds.
    if (!this.volClouds) {
      if (!on || !this.quality.volumetricClouds || !this.renderer?.capabilities?.isWebGL2 ||
          !this.renderer.extensions.has('EXT_color_buffer_float')) return;
      this.volClouds = new VolumetricClouds(this.clouds, this.quality === QUALITY.medium);
      this.scene.add(this.volClouds.mesh, this.volClouds.raysMesh);
    }
    this.volClouds.enabled = on;
    if (!on) this.volClouds.mesh.visible = this.volClouds.raysMesh.visible = false;
    this.clouds.setVolumetric(on);
    this.setGodRays(this.godRays ?? 1);
  }

  /**
   * Sunbeams through the gaps in the clouds (0 off .. 1): from the 3D
   * clouds' shapes when they're on (volclouds.js), else from the flat
   * clouds' pattern (the sky's shader).
   */
  setGodRays(k) {
    this.godRays = k;
    const vol = this.volClouds?.enabled && !this.volClouds.medium;
    this.sky.material.uniforms.godRays.value = vol ? 0 : k;
    if (this.volClouds) {
      this.volClouds.rays = vol && k > 0;
      this.volClouds.raysUniforms.godRays.value = k;
    }
  }

  /** The kind of clouds (src/world/clouds.js CLOUD_TYPES). */
  setCloudType(id) {
    if (id !== this.clouds.type) this.clouds.setType(id);
  }

  /** Let the clouds drift with the wind (world velocity, m/s). */
  updateClouds(dt, wind) {
    this.clouds.update(dt, wind);
  }

  /**
   * How much darker a shadow on open ground is than the sunlit ground
   * around it (0 none .. 1 black), as it comes out on screen: the shadow
   * removes the direct sun but keeps the sky's light. Used for aeroplane
   * shadows so they match the scenery's.
   */
  shadowDarkness() {
    const lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    const sky = this.hemi.intensity * lum(this.hemi.color);
    const direct = this.sun.intensity * lum(this.sun.color) * Math.max(0, this.lightDir.y);
    if (direct <= 0) return 0;
    const ratio = sky / (sky + direct); // in linear light
    return 1 - ratio ** (1 / 2.2); // as displayed (sRGB)
  }

  /** Scenery shadows (see shadows.js). */
  attachShadows(shadows) {
    this.shadows = shadows;
    shadows.setDirection(this.lightDir);
  }

  /** Every frame, after the camera has moved. */
  updateShadows() {
    this.shadows?.update();
  }

  #terrain() {
    // Same grid the physics uses (src/sim/terrain.js), so they always agree.
    const size = TERRAIN_SIZE;
    const seg = TERRAIN_SEGMENTS;
    const geo = new PlaneGeometry(size, size, seg, seg);
    geo.rotateX(-Math.PI / 2);
    const p = geo.attributes.position;
    const colors = [];
    const tmp = new Color();
    for (let i = 0; i < p.count; i++) {
      const ix = i % (seg + 1);
      const iz = Math.floor(i / (seg + 1));
      const x = gridCoordinate(ix);
      const z = gridCoordinate(iz);
      const h = gridHeight(ix, iz);
      p.setXYZ(i, x, h, z);
      geo.attributes.uv.setXY(i, x / size + .5, .5 - z / size);
      groundTint(x, z, h, tmp);
      colors.push(tmp.r, tmp.g, tmp.b);
    }
    geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const tex = grassTexture();
    tex.repeat.set(size / 6, size / 6);
    // Matte (no plastic sheen).
    const mat = addSnowCover(addCloudShadows(addTurfRelief(addGroundDetail(new MeshLambertMaterial({ map: tex, vertexColors: true }), { alpine: true }))), { sparkle: true });
    if (LOCATION.data?.ski) {
      slopeSurface(mat, LOCATION.data.ski, LOCATION.data.size / 2, this.quality === QUALITY.low ? 1 : this.quality === QUALITY.medium ? 2 : 4);
      this.liftTime = 0;
      this.ski = skiArea(LOCATION.data.ski, this.obstacles.lifts);
      this.scene.add(this.ski);
      this.builtScenery.push(this.ski);
      this.alpine = new AlpineScatter(this.quality === QUALITY.low ? 45 : this.quality === QUALITY.medium ? 80 : 120, this.obstacles.buildings);
      this.scene.add(this.alpine.group);
      this.builtScenery.push(this.alpine.group);
    }
    // (Not the bed of Lake Bohinj, out where the water hides it.)
    const under = LOCATION.layout.bohinj && memo((ix, iz) => wellOut(gridCoordinate(ix), gridCoordinate(iz), gridCoordinate(ix + 1), gridCoordinate(iz + 1)));
    // (The country round about has its slopes and tint from its picture: ground.js.)
    const site = LOCATION.data?.farGround && LOCATION.data.ground;
    const lit = site ? (x, z) => Math.min(x - site.x0, z - site.z0, site.x0 + site.size - x, site.z0 + site.size - z) > 30 : null;
    const shades = [{ of: geo.attributes.normal.array, where: lit }];
    if (!site) shades.push({ of: geo.attributes.color.array });
    const ground = groundTiles(geo, addLandingShadows(mat), Array.from({ length: seg + 1 }, (_, i) => gridCoordinate(i)), { shades, shore: LOCATION.layout.bohinj ? LOCATION.layout.lake.level : null, keep: byPonds(seg + 1), hidden: under });
    this.scene.add(ground);
    this.terrainMesh = ground;
    ground.userData.kind = 'terrain';
    this.builtScenery.push(ground);
    // A lake (src/sim/lake.js): its bed and banks, and the water (water.js).
    const lake = makeLake(tex, { bent: this.quality.bentShallows });
    if (lake) {
      if (lake.bed) lake.bed.renderOrder = SOLID.ground;
      const meshes = [lake.bed, lake.water, lake.middle].filter(Boolean);
      if (lake.middle) lake.middle.renderOrder = SOLID.ground;
      this.scene.add(...meshes);
      this.builtScenery.push(...meshes);
      this.lake = lake;
    }
    // A river (src/world/river.js) and the roads (roads.js) of a real site.
    this.river = makeRiver(tex);
    if (this.river) {
      this.river.bed.renderOrder = SOLID.ground;
      this.scene.add(...Object.values(this.river));
      this.builtScenery.push(...Object.values(this.river));
    }
    const beds = makePondBeds(tex);
    if (beds) {
      for (const m of beds.children) m.renderOrder = SOLID.ground;
      this.scene.add(beds);
      this.builtScenery.push(beds);
    }
    this.hills = hillDepth(ground, [this.lake?.bed, this.river?.bed, ...(beds?.children ?? [])].filter(Boolean), LOCATION.layout.bohinj ? lakeIn : null);
    if (this.hills) {
      this.scene.add(this.hills);
      this.builtScenery.push(this.hills);
    }
    // Ice on them all, in winter.
    this.ice = makeIce();
    if (this.ice) {
      this.ice.visible = iceUniforms.uIce.value > 0;
      this.scene.add(this.ice);
      this.builtScenery.push(this.ice);
    }
    this.ponds = makeLakes();
    const d = LOCATION.data;
    // (What each counts as in the drawing times: src/view/perf.js.)
    const part = (name, o) => {
      if (o) o.userData.perfPart = name;
      return o;
    };
    const town = LOCATION.layout.bohinj && village();
    if (town) {
      const width = this.quality === QUALITY.low ? 256 : this.quality === QUALITY.medium ? 512 : 768;
      this.mirror = lakeMirror(lake.water, town, width, waterUniforms);
    }
    const more = [
      this.ponds,
      town && part('Ribčev Laz', town),
      LOCATION.layout.dolomites && part('Stone bridge', viaduct()),
      part('Water', makeReeds()),
      part('Roads and rails', d?.roads && drawRoads(d)),
      part('Fences, cars, tents', d?.goals?.length && drawGoals(d.goals, heightAt)),
      part('Pylons and towers', this.obstacles.power.length && drawPower(this.obstacles.power)),
      part('Pylons and towers', this.obstacles.landmarks.length && drawLandmarks(this.obstacles.landmarks)),
    ].filter(Boolean);
    if (more.length) this.scene.add(...more);
    this.builtScenery.push(...more);
  }

  #runway() {
    // A strip to draw, unless take-offs are just from the field's grass.
    if (RUNWAY.style !== 'none') {
      const g = new PlaneGeometry(RUNWAY.length, RUNWAY.width);
      g.rotateX(-Math.PI / 2);
      const tex = RUNWAY.style === 'cricket' ? cricketPitchTexture(RUNWAY) : runwayTexture();
      const strip = new MeshLambertMaterial({ map: tex, polygonOffset: true, polygonOffsetFactor: -2 });
      const rw = new Mesh(g, addLandingShadows(addSnowCover(addTurfRelief(addStripGrass(addCloudShadows(strip)), true), { sparkle: true })));
      // Just above the physics ground, which is level there; polygonOffset prevents z-fighting.
      rw.position.set(RUNWAY.x, heightAt(RUNWAY.x, RUNWAY.z) + 0.002, RUNWAY.z);
      rw.receiveShadow = true;
      rw.userData.kind = 'runway';
      this.club.add(rw);
      this.builtScenery.push(rw);
    }

    // Pilot box (gravel pad) and safety fence line, where the club has them.
    if (PILOT_PAD) {
      const pad = new Mesh(new PlaneGeometry(PILOT_PAD.length, PILOT_PAD.width), addSnowCover(addCloudShadows(new MeshLambertMaterial({ map: gravelTexture(), polygonOffset: true, polygonOffsetFactor: -2 })), { sparkle: true }));
      addLandingShadows(pad.material);
      pad.rotation.x = -Math.PI / 2;
      pad.position.set(PILOT_PAD.x, 0.002, PILOT_PAD.z);
      pad.receiveShadow = true;
      this.club.add(pad);
    }
    const fence = this.obstacles.fence;
    if (!fence) return;
    const postGeo = new CylinderGeometry(0.04, 0.04, 1.1, 6);
    const postMat = new MeshStandardMaterial({ color: '#6b5b45' });
    const posts = new InstancedMesh(postGeo, postMat, fence.posts.length);
    const o = new Object3D();
    fence.posts.forEach((x, i) => {
      o.position.set(x, 0.55, fence.z);
      o.updateMatrix();
      posts.setMatrixAt(i, o.matrix);
    });
    posts.castShadow = true;
    this.club.add(posts);
    const rail = new Mesh(new BoxGeometry(fence.x1 - fence.x0, 0.04, 0.04), postMat);
    rail.position.set((fence.x0 + fence.x1) / 2, 1.0, fence.z);
    this.club.add(rail);
  }

  // Resize only the grass batches. The rest of the scene stays loaded.
  setGrassDistance(setting) {
    const range = grassRange(this.quality, setting);
    if (range === this.grassRange) return;
    this.grassRange = range;
    this.woodland.setGrassDistance(range.rough);
    for (const mesh of this.meadow?.meshes ?? []) {
      this.scene.remove(mesh);
      this.builtScenery.splice(this.builtScenery.indexOf(mesh), 1);
      mesh.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.meadow = null;
    if (!range.cut) return;
    this.meadow = new Meadow(this.quality, setting);
    if (this.seasonDay != null) this.meadow.season(this.seasonDay, seasonFor(this.seasonDay));
    for (const mesh of this.meadow.meshes) {
      mesh.visible = !this.googleMode;
      this.scene.add(mesh);
      this.builtScenery.push(mesh);
    }
  }

  /**
   * Google photorealistic tiles on (or off): they replace the ground,
   * buildings and runway; the trees, hedges and fences (yours included) stay
   * on top, as Google's own look melted close up.
   */
  setGoogleMode(on) {
    this.googleMode = on;
    for (const o of this.builtScenery) o.visible = !on || KEEP_OVER_GOOGLE.has(o.userData.kind);
    for (const m of this.twigMeshes) m.visible = !!this.twigsOn; // bare branches only out of leaf
    if (this.shadows) this.shadows.dirty = true;
  }

  /**
   * The time of year (day 1-366): leaves (bare in winter, autumn colours,
   * fresh in spring) and grass. Bare crowns stop casting leafy shadows.
   */
  setSeason(day) {
    this.seasonDay = day;
    const s = seasonFor(day);
    this.woodland.season(s);
    this.meadow?.season(day, s);
    leafUniforms.uBare.value = s.bare;
    leafUniforms.uAutumn.value = s.autumn;
    leafUniforms.uFresh.value = s.fresh;
    groundUniforms.uGrassTint.value.set(...s.grass);
    groundUniforms.uGrassDry.value = s.dry;
    groundUniforms.uGrassLen.value = s.length;
    // Branches show once leaves are going; leafy crowns' shadows follow their
    // leaves (the shadow map is only redrawn when they've changed a bit).
    // Leafy trees: each by its species (src/world/species.js).
    for (const lod of this.lods ?? []) {
      lod.setSeason(day);
      this.#syncTwigs(lod);
    }
    this.mirror?.season();
    // Reveal the seasonal brushwood as leaves fall.
    this.twigsOn = s.bare > 0.02 || (this.lods ?? []).some((l) => l.bare.some((b) => b > 0.02));
    for (const m of this.twigMeshes) m.visible = this.twigsOn;
    twigUniforms.uTwigs.value = this.twigsOn ? 1 : 0;
    // (Each tree by its own year, so by how much they've changed between them.)
    const bare = (this.lods ?? []).flatMap((l) => Array.from(l.bare));
    const was = this.shadowBare;
    const change = was?.length === bare.length ? bare.reduce((a, b, i) => a + Math.abs(b - was[i]), 0) / (bare.length || 1) : 1;
    if (this.fluffy && change > 0.03) {
      this.shadowBare = bare;
      if (this.shadows) this.shadows.dirty = true;
    }
    const leafy = s.bare < 0.5;
    if (leafy !== this.leafy) {
      this.leafy = leafy;
      // (Classic crowns only: leafy ones lose their shadow with their leaves.)
      const solid = (m) => !m.userData.leafCards && !m.userData.shadowOnly;
      for (const m of this.trees?.crowns ?? []) if (solid(m)) m.castShadow = leafy;
      for (const o of this.siteObjects ?? []) if (o.userData.kind === 'bush' && solid(o)) o.castShadow = leafy;
      if (this.shadows) this.shadows.dirty = true;
    }
  }

  /** Update the vegetation from the same wind and gust state as the aircraft. */
  updateTrees(t, wind, dt) {
    updateGrassWind(wind, dt);
    if (this.ski) this.liftTime += dt; // (moved in updateLod, once the view is known)
    leafUniforms.uLeafTime.value = t;
    leafUniforms.uWindSpeed.value = wind.speed + wind.gust.length() * 0.5;
    const from = (wind.directionDeg * Math.PI) / 180;
    leafUniforms.uWindDir.value.set(-Math.sin(from), 0, Math.cos(from));
  }

  /**
   * The site's trees, buildings and fences: what the scenery editor changes.
   * Built once, and again after each edit (rebuildSite).
   */
  #site() {
    bakeContacts(this.obstacles);
    this.woodland.index(this.obstacles.trees, this.obstacles.bushes);
    this.siteObjects = [];
    this.twigMeshes = [];
    this.lods = [];
    const before = this.scene.children.length;
    this.#trees();
    if (this.fluffy) this.mirror?.trees(this.lods, this.impAtlas);
    const ob = this.obstacles;
    const q = this.quality;
    const near = { nearDetail: q.bushNear, nearRadius: Math.min(q.nearRadius, 250) };
    const bushFar = Math.min(this.viewDistance, q.bushDistance ?? Infinity);
    if (this.fluffy) {
      // Leafy near the camera, solid further away (src/world/lod.js).
      const list = ob.bushes.filter((b) => Math.hypot(b.x, b.z) <= bushFar);
      this.#addLod(new CrownLod(list, {
        matrix: (b, out) => bushMatrix(b, out),
        color: (b, out) => out.setHSL(...b.tint),
        shape: (b) => b.shape,
        species: (b) => bushSpeciesAt(b.x, b.z),
        bark: (b, out) => barkColor({ x: b.x, z: b.z, species: 'hawthorn' }, out),
        leafy: leafyBushShapes(q.bushNear),
        solid: [0, 1].map((k) => impostorGeometry(CROWN_SEEDS.length + k)),
        leafyMat: this.cardMat,
        solidMat: this.#impostorMat(),
        fades: this.changing,
        ground: groundPlane,
        wood: {
          closeRadius: q.leafy.close ?? 0,
          plain: (k, sp) => this.#wood('plain', BUSH_SEEDS[k], sp, -0.9),
          close: (k, sp) => this.#wood('close', BUSH_SEEDS[k], sp, -0.9),
          plainMat: this.#plainWoodMat(),
          closeMat: this.#closeWoodMat(),
        },
        radius: this.crownRadius,
        onDraw: (b, mesh, slot) => (b.drawn = [mesh, slot]),
      }), bushShapes('blob'), 'bush', list);
    } else {
      for (const m of bushes(this.leafMat, ob.bushes, { detail: q.bushDetail, ...near, distance: bushFar })) {
        m.userData.kind = 'bush';
        this.scene.add(m);
      }
    }
    this.buildingDetails = null;
    this.roofSnow = null;
    if (ob.buildings.length) {
      this.buildingDetails = new BuildingDetails(this.quality);
      const all = buildingsMesh(ob.buildings, LOCATION.id, this.buildingDetails);
      all.userData.kind = 'building';
      const houses = inBlocks(all);
      addSnowCover(addCloudShadows(all.material), { roofs: true });
      snowUniforms.uRoofDepth.value = LOCATION.data?.ski ? 2.4 : 1; // (a mountain winter's)
      this.roofSnow = new RoofSnow(houses.userData.roofs, this.quality);
      this.scene.add(houses, this.buildingDetails.mesh, this.roofSnow.group);
    }
    for (const f of ob.fences) {
      const o = siteFence(f);
      o.userData.kind = 'fence';
      o.userData.fenceIndex = f.index;
      o.traverse((m) => {
        if (!m.isMesh) return;
        m.userData.kind = 'fence';
        if (m.material && !m.material.userData.clouds) {
          addSnowCover(addCloudShadows(m.material));
          m.material.userData.clouds = true;
        }
      });
      this.scene.add(o);
    }
    if (this.changing) this.scene.add(this.changing.clear().mesh);
    this.siteObjects = this.scene.children.slice(before);
    this.builtScenery.push(...this.siteObjects);
  }

  /** Redraw the site's trees, buildings and fences after the obstacles were reloaded with edits. */
  rebuildSite() {
    this.buildingDetails?.dispose();
    this.roofSnow?.dispose();
    for (const o of this.siteObjects) {
      this.scene.remove(o);
      this.builtScenery.splice(this.builtScenery.indexOf(o), 1);
      o.traverse((m) => m.geometry?.dispose());
    }
    this.#site();
    this.alpine?.known.clear(); // (boulders keep clear of buildings)
    this.placeWindsock();
    this.lights?.setObstacles(this.obstacles);
    if (this.seasonDay != null) {
      this.leafy = undefined; // the new crowns' shadows follow the season too
      this.setSeason(this.seasonDay);
    }
    if (this.googleMode) this.setGoogleMode(true);
    if (this.shadows) this.shadows.dirty = true;
  }

  /** Put the windsock where the obstacles say (edited), or hide it. */
  placeWindsock() {
    const at = this.obstacles.windsock;
    this.windsockGroup.visible = !!at;
    if (at) this.windsockGroup.position.set(at.x, heightAt(at.x, at.z), at.z);
  }

  /** Redraw one bush as `spec` changes it (editor, before committing). */
  moveBushDrawing(b, spec) {
    if (!b.drawn) return;
    const [m, i] = b.drawn;
    m.setMatrixAt(i, bushMatrix({ ...b, ...spec }, _trunkM));
    m.instanceMatrix.needsUpdate = true;
    m.frustumCulled = false;
    if (m.userData.twigs) m.userData.twigs.frustumCulled = false;
  }

  /**
   * Redraw one tree as `spec` (its own x, z, h, crownW, base...), in the
   * slots it was drawn in: instant, for the editor while dragging or sliding.
   * The obstacles aren't changed until the edit is committed.
   */
  moveTreeDrawing(t, spec) {
    if (!t.drawn) return;
    const p = { ...t, ...spec };
    p.y = heightAt(p.x, p.z);
    const o = new Object3D();
    treeMatrices(p, o, _trunkM, _crownM);
    const [tm, ti] = t.drawn.trunk;
    const [cm, ci] = t.drawn.crown;
    tm.setMatrixAt(ti, _trunkM);
    cm.setMatrixAt(ci, _crownM);
    tm.instanceMatrix.needsUpdate = true;
    cm.instanceMatrix.needsUpdate = true;
    // Moved out of its set's bounds: don't let it be culled.
    tm.frustumCulled = false;
    cm.frustumCulled = false;
    if (cm.userData.twigs) cm.userData.twigs.frustumCulled = false;
  }

  #trees() {
    // Full-detail crowns near the pilot, simple ones further out, none
    // beyond the scenery distance (src/world/quality.js). Same layout and
    // crown shapes the physics collides with (src/sim/obstacles.js).
    const q = this.quality;
    const near = [];
    const far = [];
    // Leafy crowns (the costly part on a phone) only near the pilot; solid
    // ones beyond (quality.js `leafy`).
    const nearR = this.fluffy ? Math.min(q.nearRadius, this.crownRadius) : q.nearRadius;
    for (const t of this.obstacles.trees) {
      const d = Math.hypot(t.x, t.z);
      if (d > this.viewDistance) continue;
      (d <= nearR ? near : far).push(t);
    }
    const leafMat = addSnowCover(addLeafShading(addCloudShadows(new MeshLambertMaterial({ vertexColors: true }))), LOCATION.data?.ski ? ALPINE_NEEDLES : SNOW_LEAVES);
    this.leafMat = leafMat;
    const cardMat = this.fluffy ? addLodFade(makeFluffy(addSnowCover(addLeafShading(addCloudShadows(new MeshLambertMaterial({ vertexColors: true }))), LOCATION.data?.ski ? ALPINE_NEEDLES : SNOW_LEAVES), { smooth: q.leafy.smooth, detail: q.leafy.detail, softDepth: q.leafy.softDepth }), 'leafy') : null;
    this.cardMat = cardMat;
    // Bark: its colour per tree (instance colour, by species).
    // (The classic trees' trunks carry their limbs too.)
    const barkMat = addSnowCover(addCloudShadows(new MeshLambertMaterial({ vertexColors: true })), this.fluffy ? SNOW_TRUNK : SNOW_WOOD);
    this.barkMat = barkMat;
    const broadTrunkMat = this.fluffy ? addCloseSwitch(addSnowCover(addCloudShadows(new MeshLambertMaterial({ vertexColors: true })), SNOW_TRUNK), false) : barkMat;
    if (this.fluffy) closeUniforms.uCloseR.value = q.leafy.close ?? 0;
    // Conifers are open tiers of boughs: double-sided so their undersides show.
    const needleMat = addSnowCover(addLeafShading(addCloudShadows(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }))), LOCATION.data?.ski ? ALPINE_NEEDLES : SNOW_NEEDLES);
    needleMat.defines = { CONIFER: '' };
    const conTrunk = coniferTrunk();
    // Leafy: the crowns are drawn by the level-of-detail sorters (leafy near
    // the camera, pictures beyond), so the classic solid crowns and conifers
    // aren't made at all (they took a good part of start-up).
    const SP = Object.keys(WOOD);
    const farTrunk = simpleTrunk();
    const sets = this.fluffy
      ? [
        // Near trunks grown as their species grows them (where it forks, its
        // main limbs): a design per trunk pick and species.
        { trees: near, crowns: [], conifers: [], trunks: TRUNK_SEEDS.flatMap((seed) => SP.map((sp) => trunk(seed, false, WOOD[sp].trunk, { stemOnly: true }))),
          trunkIndex: (t) => (t.pick % 3) * SP.length + Math.max(0, SP.indexOf(speciesOf(t).name)) },
        // (By area, so those out of view aren't drawn.)
        ...inCells(far, TRUNK_CELL).map((trees) => ({ trees, crowns: [], conifers: [], trunks: [farTrunk] })),
      ]
      : [
        { trees: near, crowns: CROWN_SEEDS.map((s) => broadleafCrown(s, q.nearDetail)), trunks: [trunk(3), trunk(41), trunk(67)], conifers: [conifer(5), conifer(17), conifer(29)] },
        { trees: far, crowns: CROWN_SEEDS.map((s) => (q.farDetail === 'blob' ? blobCrown(s) : broadleafCrown(s, q.farDetail))), trunks: [simpleTrunk()], conifers: [conifer(5)] },
      ];
    const lodTrees = [];
    const lodConifers = [];
    this.trees = { trunks: [], conTrunks: [], crowns: [], conifers: [] };
    this.farTrunks = [];
    for (const set of sets) {
      if (!set.trees.length) continue;
      const count = set.trees.length;
      const mk = (geo, mat) => new InstancedMesh(geo, mat, count);
      // (Leafy style: the plain trunks give way to detailed ones close up.)
      const trunks = set.trunks.map((g) => mk(g, broadTrunkMat));
      const conTrunks = mk(conTrunk, barkMat);
      const crowns = set.crowns.map((g) => mk(g, set.leafMat ?? leafMat));
      const conifers = set.conifers.map((g) => mk(g, needleMat));
      const nTrunk = trunks.map(() => 0);
      const nCrown = crowns.map(() => 0);
      const nCon = conifers.map(() => 0);
      let nConTrunk = 0;
      const o = new Object3D();
      const col = new Color();
      for (const t of set.trees) {
        // Where this tree's trunk and crown are drawn: kept, so the editor
        // can move and resize it on the spot (moveTreeDrawing).
        const ti = set.trunkIndex ? set.trunkIndex(t) : t.pick % trunks.length;
        const trunkMesh = t.conifer ? conTrunks : trunks[ti];
        const trunkSlot = t.conifer ? nConTrunk++ : nTrunk[ti]++;
        treeMatrices(t, o, _trunkM, _crownM);
        trunkMesh.setMatrixAt(trunkSlot, _trunkM);
        trunkMesh.setColorAt(trunkSlot, barkColor(t, col));
        if (this.fluffy) {
          // Leafy style: crowns drawn by the level-of-detail sorters.
          t.drawn = { trunk: [trunkMesh, trunkSlot], crown: null };
          (t.conifer ? lodConifers : lodTrees).push(t);
          continue;
        }
        const crownMesh = t.conifer ? conifers[t.pick % conifers.length] : crowns[t.variant]; // the shape the collisions use
        const crownSlot = t.conifer ? nCon[t.pick % conifers.length]++ : nCrown[t.variant]++;
        t.drawn = { trunk: [trunkMesh, trunkSlot], crown: [crownMesh, crownSlot] };
        crownMesh.setMatrixAt(crownSlot, _crownM);
        // Leaf colour per tree, a little brighter than before (the shapes
        // carry their own shading).
        col.setHSL(t.hue, t.sat, t.light * 1.12 + 0.02);
        crownMesh.setColorAt(crownSlot, col);
      }
      crowns.forEach((m, k) => (m.count = nCrown[k]));
      conifers.forEach((m, k) => (m.count = nCon[k]));
      trunks.forEach((m, k) => (m.count = nTrunk[k]));
      conTrunks.count = nConTrunk;
      for (const m of [...trunks, conTrunks, ...crowns, ...conifers]) {
        if (!m.count) continue;
        m.castShadow = true;
        m.receiveShadow = true;
        // Cull a whole set when it's out of view (bounds of all its trees).
        m.computeBoundingSphere();
        m.userData.kind = 'tree';
        m.userData.trees = set.trees; // instance order isn't tree order: see treeAt in the editor
        this.scene.add(m);
      }
      // (How thick the thickest here is, at the foot: see updateLod.)
      if (set.trunks[0] === farTrunk) {
        for (const [m, d] of [[trunks[0], 0.044], [conTrunks, 0.036]]) {
          if (!m.count) continue;
          let widest = 0;
          for (let i = 0; i < m.count; i++) widest = Math.max(widest, Math.hypot(...m.instanceMatrix.array.subarray(i * 16, i * 16 + 3)));
          this.farTrunks.push({ mesh: m, thick: d * widest });
        }
      }
      this.trees.trunks.push(...trunks);
      this.trees.conTrunks.push(conTrunks);
      this.trees.crowns.push(...crowns);
      this.trees.conifers.push(...conifers);
    }
    if (this.fluffy && lodTrees.length) {
      const o = new Object3D();
      const lod = new CrownLod(lodTrees, {
        matrix: (t, out) => {
          treeMatrices(t, o, _trunkM, out);
          return out;
        },
        // A little brighter than the solid shapes (which carry their own shading).
        color: (t, out) => out.setHSL(t.hue, t.sat, t.light * 1.12 + 0.02),
        shape: (t) => t.variant, // the shape the collisions use
        species: (t) => speciesOf(t),
        bark: (t, out) => barkColor(t, out),
        leafy: CROWN_SEEDS.map((sd) => fluffyCrown(sd, q.leafy.detail)),
        solid: CROWN_SEEDS.map((_, k) => impostorGeometry(k)),
        leafyMat: cardMat,
        solidMat: this.#impostorMat(),
        fades: this.changing,
        ground: groundPlane,
        radius: this.crownRadius,
        // Its species' wood: plain branches with the leafy crown, detailed
        // branches and trunk near the camera.
        wood: {
          closeRadius: q.leafy.close ?? 0,
          plain: (k, sp) => this.#wood('plain', CROWN_SEEDS[k], sp),
          close: (k, sp) => this.#wood('close', CROWN_SEEDS[k], sp),
          trunk: (kind, sp) => this.#wood('trunk', TRUNK_SEEDS[kind], sp),
          plainMat: this.#plainWoodMat(),
          closeMat: this.#closeWoodMat(),
          trunkMat: this.closeTrunkMat ||= addCloseSwitch(addBark(addSnowCover(addCloudShadows(new MeshLambertMaterial({ vertexColors: true })), SNOW_TRUNK)), true),
          trunkMatrix: (t, out) => {
            treeMatrices(t, o, out, _crownM);
            return out;
          },
          trunkKind: (t) => t.pick % 3, // as the plain near trunks
        },
        onDraw: (t, mesh, slot) => (t.drawn.crown = [mesh, slot]),
      });
      // Open crowns expose forks in summer too. Both sides of the
      // close/ordinary wood transition must draw or the limbs vanish.
      this.#addLod(lod, CROWN_SEEDS.map((sd) => blobCrown(sd)), 'tree', lodTrees, { woodAlways: true });
      this.trees.crowns.push(...lod.meshes, ...lod.shadows);
    }
    if (this.fluffy && lodConifers.length) {
      // Conifers: a shape per species (src/world/species.js CONIFER), the
      // crown drawn centred, its height from its base to the top.
      const o = new Object3D();
      const lod = new CrownLod(lodConifers, {
        matrix: (t, out) => {
          const c = crownOf(t);
          o.position.set(t.x, c.y0 + c.ch / 2, t.z);
          o.rotation.set(0, t.rot, 0);
          o.scale.set(c.r, c.ch, c.r);
          o.updateMatrix();
          return out.copy(o.matrix);
        },
        color: (t, out) => out.setHSL(t.hue, t.sat, t.light * 1.12 + 0.02),
        shape: coniferShape,
        species: (t) => speciesOf(t),
        bark: (t, out) => barkColor(t, out),
        leafy: CONIFER_SHAPES.map((s) => fluffyConifer(s.c, s.seed, q.leafy.detail)),
        solid: CONIFER_SHAPES.map((_, k) => impostorGeometry(CROWN_SEEDS.length + 2 + k)),
        leafyMat: cardMat,
        solidMat: this.#impostorMat(),
        fades: this.changing,
        ground: groundPlane,
        radius: this.crownRadius,
        wood: {
          closeRadius: q.leafy.close ?? 0,
          plain: (k) => this.#wood('coniferPlain', k, CONIFER_SHAPES[k].sp),
          close: (k) => this.#wood('coniferClose', k, CONIFER_SHAPES[k].sp),
          plainMat: this.#plainWoodMat(),
          closeMat: this.#closeWoodMat(),
        },
        onDraw: (t, mesh, slot) => (t.drawn.crown = [mesh, slot]),
      });
      // (Their boughs always show: evergreens' tiers hang on them.)
      this.#addLod(lod, CONIFER_SHAPES.map(() => new ConeGeometry(1, 1, 8)), 'tree', lodConifers, { woodAlways: true });
      this.trees.crowns.push(...lod.meshes, ...lod.shadows);
    }
  }

  /**
   * Add a level-of-detail crown set to the scene: its leafy meshes cast
   * leaf-card shadows and get bare branches (sharing their matrices).
   */
  #addLod(lod, shadowShapes, kind, list, { woodAlways = false } = {}) {
    this.lods.push(lod);
    // The pictures: no shadows of their own (and none falling on them, which
    // would cut across the card); plain shapes cast them instead.
    for (const m of lod.solid) {
      m.userData.leafCards = true;
      pickAsBall(m);
    }
    // Two for each: its leaves, and its bare branches once they show.
    lod.shadows = lod.solid.flatMap((m, k) => {
      const crown = shadowShapes[k].clone();
      crown.setAttribute('aBare', m.geometry.attributes.aBare);
      this.bareShadowMat ||= bareShadowMaterial(this.impAtlas);
      // (The renderer takes which sides cast from the mesh's own material,
      // whatever its depth material says: a card facing the sun needs both.)
      this.cardMat ||= new MeshBasicMaterial({ side: DoubleSide });
      return [[crown, this.leafMat, crownDepthMaterial()], [m.geometry, this.cardMat, this.bareShadowMat]].map(([geo, own, mat]) => {
        const sh = new InstancedMesh(geo, own, 1);
        sh.instanceMatrix = m.instanceMatrix;
        sh.layers.set(1);
        sh.userData.shadowOnly = true;
        sh.userData.of = m;
        sh.customDepthMaterial = mat;
        return sh;
      });
    });
    for (const m of lod.leafy) {
      m.userData.leafCards = true;
      m.customDepthMaterial = fluffyDepthMaterial(this.quality.leafy.detail);
      pickAsBall(m);
    }
    lod.update(this.lodAt?.x ?? 0, this.lodAt?.z ?? 0, true, this.lodAt?.y, this.lodAt?.zoom);
    if (this.seasonDay != null) lod.setSeason(this.seasonDay);
    this.#syncTwigs(lod);
    for (const m of [...lod.meshes, ...lod.shadows]) {
      m.castShadow = !lod.solid.includes(m);
      // Leaf cards take shadows too (the dark gaps between tufts); the
      // pictures do too, tree by tree (treeSun.js: not pixel by pixel, as
      // their own would cut across the card).
      m.receiveShadow = !lod.shadows.includes(m);
      m.userData.kind = kind;
      if (kind === 'tree') m.userData.trees = list;
      this.scene.add(m);
    }
    // The wood: plain branches (with the leafy crowns), and close up the
    // detailed branches and trunks, each kind made when first needed (so
    // set up as it arrives). Keep nearby branch structure visible through gaps in summer too.
    const addWood = (m) => {
      const role = m.userData.role;
      m.castShadow = role === 'twigs'; // (the plain ones cast the shadows)
      if (role === 'twigs') m.customDepthMaterial = twigDepthMaterial();
      m.receiveShadow = true;
      m.userData.kind = kind;
      if (kind === 'tree') m.userData.trees = list;
      this.scene.add(m);
      const summerWood = role === 'closeWood' && this.quality !== QUALITY.low;
      if (role !== 'closeTrunk' && !summerWood && !woodAlways) {
        this.twigMeshes.push(m);
        m.visible = this.twigsOn ?? true;
      }
      if (this.shadows && role === 'twigs' && !lod.preparing) this.shadows.dirty = true;
    };
    for (const m of lod.woodMeshes) addWood(m);
    if (lod.o.wood) lod.o.wood.added = addWood;
  }

  /** A species' wood (cached): plain or close-up branches for a crown shape, or a close-up trunk. */
  #wood(kind, seed, sp, from) {
    this.woodCache ||= new Map();
    const key = `${kind}|${seed}|${sp}|${from ?? ''}`;
    if (!this.woodCache.has(key)) {
      const w = WOOD[sp] ?? {};
      let geo;
      if (kind === 'trunk') geo = trunk(seed, true, w.trunk, { stemOnly: true });
      else if (kind.startsWith('conifer')) geo = coniferWood(CONIFER_SHAPES[seed].c, CONIFER_SHAPES[seed].seed, { close: kind === 'coniferClose' });
      else geo = crownWood(seed, { from, wood: w.crown, bend: SPECIES[sp]?.bend, close: kind === 'close' });
      this.woodCache.set(key, geo);
    }
    return this.woodCache.get(key);
  }

  /** The plain branches: bark coloured, fading with their crowns, away from the camera. */
  #plainWoodMat() {
    return (this.twigMat ||= addCloseSwitch(addLodFade(addSnowCover(addTwigs(addCloudShadows(new MeshLambertMaterial({ color: 0xaaaaaa, vertexColors: true }))), SNOW_TWIGS), 'leafy'), false));
  }

  #syncTwigs(lod) {
    lod.shadows.forEach((sh) => {
      sh.count = sh.userData.of.count;
      sh.boundingSphere = lod.sphere;
    });
  }

  /** Close-up branches: bark coloured, only near the camera. */
  #closeWoodMat() {
    return (this.closeWoodMat ||= addCloseSwitch(addSnowCover(addTwigs(addCloudShadows(new MeshLambertMaterial({ color: 0xaaaaaa, vertexColors: true }))), SNOW_WOOD), true));
  }

  /** The distant trees' material: pictures of the leafy crowns, drawn once. */
  #impostorMat() {
    if (this.impMat) return this.impMat;
    // Each shape drawn at its trees' typical height for their width (their
    // leaf tufts round), so the pictures match the leafy trees.
    const ob = this.obstacles;
    const avg = (list, f, dflt) => (list.length ? list.reduce((a, x) => a + f(x), 0) / list.length : dflt);
    const broad = ob.trees.filter((t) => !t.conifer);
    const treeR = (sd) => avg(broad.filter((t) => CROWN_SEEDS[t.variant] === sd), (t) => crownOf(t).sy / crownOf(t).sx, 1.8);
    const bushR = avg(ob.bushes, (b) => (b.h * 0.55) / b.w, 1);
    const coniferR = (sp) => avg(ob.trees.filter((t) => t.conifer && speciesOf(t).name === sp), (t) => crownOf(t).ch / crownOf(t).r, (1 - CONIFER[sp].base) / CONIFER[sp].crownW);
    // Columns: the broadleaf crowns, the bushes, then the conifers.
    // Only the shapes this site has are drawn (no conifer pictures at a
    // site without conifers): the rest are left empty.
    const has = new Set(ob.trees.filter((t) => t.conifer).map((t) => speciesOf(t).name));
    const anyBroad = broad.length > 0;
    const anyBush = ob.bushes.length > 0;
    const shapes = [
      // (Drawn from the same cards as the leafy ones at this quality.)
      ...CROWN_SEEDS.map((sd) => (anyBroad ? { leafy: fluffyCrown(sd, this.quality.leafy.detail), twigs: crownWood(sd), stretch: treeR(sd) } : null)),
      ...(anyBush ? leafyBushShapes(this.quality.bushNear).map((g, k) => ({ leafy: g, twigs: bushTwigShapes()[k], leafRow: LEAF_ROWS.indexOf('hawthorn'), stretch: bushR, bold: 1.8, gain: this.quality.bushNear === 'blob' ? [1.65, 1.5, 1.62] : [1.4, 1.28, 1.37], round: 0.45 })) : [null, null]),
      ...CONIFER_SHAPES.map(({ sp, c, seed }) => (has.has(sp) ? { leafy: fluffyConifer(c, seed, c.fronds ? 2 : this.quality.leafy.detail), twigs: coniferWood(c, seed), leafRow: LEAF_ROWS.indexOf(leafName(sp)), stretch: coniferR(sp), frame: CONIFER_FRAME } : null)),
    ];
    const atlas = this.impAtlas = bakeImpostors(this.renderer, shapes, this.quality.leafy.tile);
    const picture = () => makeImpostor(addSnowCover(addLeafShading(addCloudShadows(new MeshLambertMaterial())), LOCATION.data?.ski ? ALPINE_FAR_TREES : SNOW_FAR_TREES), atlas);
    this.impMat = addLodFade(picture(), 'picture');
    // ... and while a tree changes to leafy or back, blended over it.
    this.changing = new ChangingPictures(impostorGeometry(0), addLodFade(picture(), 'blend'));
    return this.impMat;
  }

  /**
   * Leafy crowns follow the camera (src/world/lod.js): call every frame,
   * after updateShadows and updateTrees. `clip`: leave out those out of view;
   * `subject`: the plane you're watching (its position), where detail matters most.
   */
  updateLod(camPos, camera, clip = true, subject = null) {
    // Focal length relative to a 45° vertical field of view.
    const zoom = camera?.isPerspectiveCamera ? camera.projectionMatrix.elements[5] * Math.tan(Math.PI / 8) : 1;
    if (!this.googleMode) this.#nearby(camPos, camera, zoom);
    this.lodAt = { x: camPos.x, z: camPos.z, y: camPos.y, zoom };
    // Only the detailed trees in view: but all of them on a frame that also
    // redraws the shadow map (now and then), for the shadows of those behind you.
    const view = clip && camera ? (this.viewCone ??= new ViewCone()).set(camera, subject) : null;
    const all = !view || !!this.shadows?.light.shadow.needsUpdate;
    for (const lod of this.lods ?? []) if (lod.update(camPos.x, camPos.z, false, camPos.y, zoom, view, all)) this.#syncTwigs(lod);
    this.ski?.move(this.liftTime, this.lodAt, view);
    this.river?.boulders.userData.near(camPos);
    if (camera?.isPerspectiveCamera) this.lights?.update(camera, this.pixelsHigh, leafUniforms.uLeafTime.value);
    // Distant trunks, below their crowns' pictures: not once even the
    // thickest there is only a third of a pixel wide.
    const wide = ((camera?.isPerspectiveCamera ? camera.projectionMatrix.elements[5] : 2.4) * this.pixelsHigh) / 2;
    for (const { mesh, thick } of (!this.googleMode && this.farTrunks) || []) {
      const { center, radius } = mesh.boundingSphere;
      mesh.visible = thick * wide > 0.33 * (center.distanceTo(camPos) - radius);
    }
    // (Low and medium have the ground simpler: about 1.5 and 0.8 of a pixel out at most.)
    const strict = this.quality === QUALITY.low ? 1 / 4 : this.quality === QUALITY.medium ? 1 / 2 : 1;
    if (!this.googleMode) this.terrainMesh?.userData.near(camPos, wide * strict);
    // (The nearest ground first: see layers.js.)
    for (const o of this.terrainMesh?.children ?? []) o.renderOrder = SOLID.ground + byDistance(o.geometry.boundingBox.distanceToPoint(camPos));
  }

  /**
   * Make the branches of trees you haven't been near yet, for up to `ms`
   * (at least one kind): while loading, or paused. False when all are made.
   */
  prepareWood(ms = 0) {
    const end = performance.now() + ms;
    let more = true;
    do more = (this.lods ?? []).some((lod) => lod.prepare());
    while (more && performance.now() < end);
    return more;
  }

  /**
   * What's only near the camera: plants, building details, thick roof snow.
   * Each is laid out afresh every few metres, which takes a while, so only
   * one is done a frame, in turn (all of them after a jump elsewhere).
   */
  #nearby(camPos, camera, zoom) {
    const jobs = [
      ['undergrowth', () => this.woodland.update(camPos)],
      ['grass', () => this.meadow?.update(camPos, camera)],
      ['boulders and bushes', () => this.alpine?.update(camPos)],
      ['building details', () => this.buildingDetails?.update(camPos, zoom)],
      ['roof snow', () => this.roofSnow?.update(camPos, zoom)],
      ['hut snow', () => this.hutSnow?.update(camPos, zoom)],
    ];
    const MEADOW = 1;
    this.laidOut = null; // (for the Debug tab: what was done this frame)
    const jump = !this.nearbyAt || this.nearbyAt.distanceToSquared(camPos) > 15 * 15;
    (this.nearbyAt ??= new Vector3()).copy(camPos);
    let planted = false;
    if (jump) {
      for (const [, job] of jobs) job();
      planted = true;
      this.laidOut = 'everything near the camera';
    } else {
      const from = this.nearbyTurn ?? 0;
      for (let k = 0; k < jobs.length; k++) {
        const i = (from + k) % jobs.length;
        planted ||= i === MEADOW;
        if (!jobs[i][1]()) continue;
        this.laidOut = jobs[i][0];
        this.nearbyTurn = (i + 1) % jobs.length;
        break;
      }
    }
    // (Its blades are picked out for the view every frame, whoever's turn it is.)
    if (!planted) this.meadow?.update(camPos, camera, false);
  }

  #props() {
    // Windsock
    const ws = new Group();
    const pole = new Mesh(new CylinderGeometry(0.04, 0.05, 5, 8), new MeshStandardMaterial({ color: '#dddddd' }));
    pole.position.y = 2.5;
    pole.castShadow = true;
    ws.add(pole);
    const sock = new Group();
    sock.position.y = 4.85;
    // Wide mouth at the pole, tapering to the narrow downwind end. Rotating
    // +90° about z sends the cylinder's top (first radius) to -x, the far end.
    const coneGeo = new CylinderGeometry(0.12, 0.28, 1.6, 12, 4, true);
    coneGeo.rotateZ(Math.PI / 2);
    coneGeo.translate(-0.8, 0, 0);
    // Five crisp bands (orange at the mouth) from a stripe texture along the
    // sock's length (the cylinder's v texture coordinate).
    const bands = document.createElement('canvas');
    bands.width = 4;
    bands.height = 80;
    const bctx = bands.getContext('2d');
    for (let i = 0; i < 5; i++) {
      bctx.fillStyle = i % 2 ? '#f2f2f2' : '#ff5a1f';
      bctx.fillRect(0, i * 16, 4, 16);
    }
    const bandTex = new CanvasTexture(bands);
    bandTex.colorSpace = SRGBColorSpace;
    const sockMesh = new Mesh(coneGeo, new MeshStandardMaterial({ map: bandTex, side: DoubleSide, roughness: 0.9 }));
    sockMesh.castShadow = true;
    sock.add(sockMesh);
    ws.add(sock);
    // (Still worked out where a site has none: it's just not shown.)
    this.windsockGroup = ws;
    this.placeWindsock();
    this.scene.add(ws);
    this.windsock = sock;
    this.sockMesh = sockMesh;
    this.sockState = { yaw: 0, yawRate: 0, droop: 1.5, flutter: 0 };

    // Club scenery (placement and collisions from src/sim/obstacles.js).
    const ob = this.obstacles;
    const shadowy = (o) => o.traverse((m) => {
      if (!m.isMesh) return;
      m.castShadow = true;
      m.receiveShadow = true;
      if (m.material && !m.material.userData.clouds) {
        addSnowCover(addCloudShadows(m.material));
        m.material.userData.clouds = true;
      }
    });
    // Pits and club buildings in the club frame; cars and site fences in the world.
    const clubThings = ob.gazebo ? [gazebo(ob.gazebo)] : [];
    if (ob.hut) clubThings.push(ob.hut.cabin ? fieldCabin(ob.hut) : clubhouse(ob.hut));
    if (ob.pits) clubThings.push(assemblyArea(ob.pits));
    if (ob.container) clubThings.push(shippingContainer(ob.container));
    for (const o of clubThings) {
      shadowy(o);
      this.club.add(o);
    }
    const huts = new RoofPlanes();
    for (const o of clubThings) huts.object(o);
    this.hutSnow = huts.slopes.length ? new RoofSnow(huts, this.quality) : null;
    if (this.hutSnow) this.scene.add(this.hutSnow.group);
    for (const o of ob.tents.map(t => t.marquee ? fieldMarquee(t) : pyramidTent(t))) {
      shadowy(o);
      o.userData.kind = 'tent';
      this.scene.add(o);
      this.builtScenery.push(o);
    }
    for (const o of ob.cars.map(car)) {
      shadowy(o);
      o.userData.kind = 'car';
      this.scene.add(o);
      this.builtScenery.push(o);
    }

    // Flight-line table
    if (!ob.table) return;
    const tx = ob.table.x;
    const tz = ob.table.z;
    const table = new Mesh(new BoxGeometry(2, 0.06, 0.8), new MeshStandardMaterial({ color: '#c8c8c8' }));
    table.position.set(tx, 0.75, tz);
    table.castShadow = true;
    shadowy(table);
    this.club.add(table);
    for (const dx of [-0.9, 0.9]) {
      for (const dz of [-0.3, 0.3]) {
        const leg = new Mesh(new CylinderGeometry(0.02, 0.02, 0.75), table.material);
        leg.position.set(tx + dx, 0.375, tz + dz);
        this.club.add(leg);
      }
    }
  }

  /**
   * Swing the windsock with the wind (world velocity vector). It has some
   * weight: it turns towards the wind faster the stronger it blows (in calm
   * air it stays where it was), fills out from about 1 m/s, is straight out
   * by about 7 m/s, and hangs limp down the pole when there's no wind.
   */
  updateWindsock(wind, dt, t = 0) {
    const st = this.sockState;
    dt = Math.min(dt, 0.05);
    const speed = Math.hypot(wind.x, wind.z);
    // Sock tail points downwind (sock geometry extends along -x).
    const target = Math.atan2(wind.z, -wind.x);
    let diff = target - st.yaw;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    // Aerodynamic pull grows with speed²; damping keeps it from spinning.
    const fill = Math.min(1, Math.max(0, (speed - 0.5) / 6.5)); // 0 limp .. 1 full
    st.yawRate += (diff * speed * speed * 0.6 * fill - st.yawRate * (1.5 + 2 * speed)) * dt;
    st.yaw += st.yawRate * dt;
    // Droop: hanging straight down when limp, horizontal when full.
    const droopTarget = 1.5 * (1 - fill) ** 1.4;
    // Falls under gravity quickly, lifts as fast as the wind fills it.
    const k = droopTarget > st.droop ? 1.6 : 0.8 + speed * 0.4;
    st.droop += (droopTarget - st.droop) * Math.min(1, k * dt);
    // A little flapping of the fabric in a breeze.
    const flap = fill * (1 - fill * 0.6) * 0.06 * Math.sin(t * (4 + speed)) ;
    this.windsock.rotation.set(0, st.yaw, 0);
    this.windsock.rotateZ(st.droop + flap);
    // Limp fabric folds up thinner.
    const r = 0.55 + 0.45 * Math.min(1, fill * 1.6);
    this.sockMesh.scale.set(1, r, r);
  }
}
