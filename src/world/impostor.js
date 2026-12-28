// Distant leafy crowns and bushes as "impostors": each leafy shape
// (src/world/fluffy.js) is drawn once, at start-up, into a texture (an
// atlas) as seen from a few heights: level, from 35° up and from 70° up. A
// distant tree is then one card showing that picture, turned to face the
// camera, the two nearest heights blended. Its leaves are lit with the
// directions (normals) drawn alongside, so the sun and the time of day work
// as for the leafy ones; and its bare branches are drawn too, so it goes
// through the seasons with them.
//
// Atlases (one column per shape, one row per height):
//   albedo  leaf colour, alpha = leaf there
//   normal  leaf normal (as seen by the drawing camera), alpha = the
//           season's leaf fall (uBare) by which that leaf has gone
//   bark    branch colour, alpha = branch there
import {
  WebGLRenderTarget, OrthographicCamera, Scene, Mesh, ShaderMaterial, BufferGeometry,
  Float32BufferAttribute, MeshDepthMaterial, RGBADepthPacking, LinearFilter, LinearMipmapLinearFilter, DoubleSide, Color, SRGBColorSpace, NoBlending, PlaneGeometry, Vector2,
} from 'three';
import { bendGLSL, boughGLSL, boughSnowGLSL, leafTexture, LEAF_ROWS, LEAF_BRIGHT, LEAF_EXPOSURE } from './fluffy.js';
import { SPECIES, BARK } from './species.js';
import { COVER_STEP, twigGLSL, twigTexture } from './twigs.js';
import { leafLighting, leafUniforms } from './trees.js';
import { DITHER } from './shadows.js';
import { TREE_SUN_VERTEX, treeSunLight } from './treeSun.js';

/** Viewing heights drawn (degrees above level). */
export const ROWS = [0, 35, 70];
/** Sides drawn (azimuths, a quarter turn apart), so a tree turned any way shows the side you see. */
export const AZ = 4;
/** The species drawn as whole boughs (species.js CONIFER fronds). */
const BOUGH_ROWS = ['spruce'];
/** Pictures are this many times as tall as wide (trees are)... */
const TALL = 2;
/** ... and drawn this many times finer first. */
const FINE = 4;
/** The card's half-size, in unit crowns (the leaf cards reach ~1.35). */
export const FRAME = 1.45;
/** ... and up and down for a conifer, which is one unit high, not two. */
export const CONIFER_FRAME = 0.6;

const BAKE_VERT = /* glsl */ `
  ${boughGLSL}
  varying float vBough;
  attribute vec2 aCorner;
  attribute vec3 aCard;
  attribute vec3 aFlat;
  attribute vec2 aTwig;
  varying vec2 vTwig;
  varying vec2 vUv;
  varying vec3 vCol;
  varying vec3 vN;
  varying float vWhen;
  varying float vUp;
  uniform float uLeafy;
  uniform float uStretch;
  void main() {
    vUp = 0.5;
    vTwig = aTwig;
    vBough = -1.0;
    // The crown stretched to its typical height (its leaf tufts kept round,
    // as the leafy trees draw them).
    vec3 transformed = position * vec3(1.0, uStretch, 1.0);
    if (uLeafy > 0.5) {
      float an = aCard.z * 6.2831853;
      vec2 cr = mat2(cos(an), sin(an), -sin(an), cos(an)) * aCorner * aCard.x;
      vec3 camR = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
      vec3 camU = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
      vec3 off = camR * cr.x + camU * cr.y;
      if (dot(aFlat, aFlat) > 1e-6) {
        // (Flat sprays along their boughs, as on the leafy conifers.)
        vec3 across;
        vec3 along = boughAlong(aFlat, uStretch, across);
        vec2 cf = aCorner * aCard.x;
        off = along * cf.y * 1.2 + across * cf.x * 0.85;
        if (length(aFlat) > 1.5) {
          vec3 over = cross(along, across);
          over *= sign(over.y + 1e-5);
          vBough = smoothstep(-0.45, 0.22, dot(vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]), over));
        }
      }
      transformed += off;
      vUp = clamp((transformed.y / uStretch + 0.6) / 1.3, 0.0, 1.0); // (as the leafy cards: up the crown)
      vWhen = aCard.y;
    } else vWhen = 1.0;
    vUv = uv;
    vCol = color;
    vN = normalize(normalMatrix * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(transformed, 1.0);
  }`;
const BAKE_FRAG = /* glsl */ `
  ${boughSnowGLSL}
  varying float vBough;
  #define LEAF_GRID vec2(4.0, ${LEAF_ROWS.length}.0)
  uniform sampler2D uLeaf;
  uniform float uMode; // 0 colour, 1 normal and when
  varying vec2 vTwig;
  ${twigGLSL}
  uniform float uLeafRow;
  uniform float uBoughs;
  uniform float uLeafy;
  varying vec2 vUv;
  varying vec3 vCol;
  varying vec3 vN;
  varying float vWhen;
  varying float vUp;
  void main() {
    vec3 c = vCol;
    float fallAt = 1.0;
    if (uLeafy > 0.5) {
      // The leaf picture (src/world/fluffy.js leafTexture): brightness, and
      // the leaf's fall time, here turned into the season's leaf fall
      // (uBare) at which it has gone (fluffy.js LEAF_FALL, solved for it).
      vec4 t = texture2D(uLeaf, (vUv + vec2(1.0, uLeafRow)) / LEAF_GRID); // (its leaves, the second size: typical crowns, far off)
      if (t.a < 0.5) discard;
      float kk = pow(t.r / t.a / ${LEAF_BRIGHT.toFixed(3)}, 2.2);
      c *= vec3(kk, kk, kk * 0.83);
      c *= mix(0.86, 1.06, vUp);
      float tint = t.b / t.a - 0.5; // each leaf's own tint (as on the leafy cards)
      c *= vec3(1.0 + tint * 0.36, 1.0 + tint * 0.07, 1.0 - tint * 0.45) * (1.0 + tint * 0.06);
      fallAt = clamp((t.g / t.a) / 1.02 / (1.0 + 0.8 * (1.0 - vWhen)), 0.0, 1.0);
      // (An evergreen's never fall: that's where its boughs' snow is kept.)
      if (uBoughs > 0.5) fallAt = 0.5 + 0.5 * max(0.0, boughSnowAt(vBough, vUv));
    }
    // Bark: its brightness (halved: it goes over 1), whether it's a limb (not
    // fine twigs, which a crown in leaf hides), and how much there is.
    if (uLeafy < 0.5) {
      float cover = twigCover(vTwig);
      if (cover < 0.3) discard;
      gl_FragColor = vec4(c.g * 0.463, vTwig.y > 0.5 ? 0.0 : 1.0, 0.0, 1.0);
    } else if (uMode < 0.5) gl_FragColor = vec4(c, 1.0);
    else gl_FragColor = vec4(normalize(vN) * 0.5 + 0.5, fallAt);
  }`;

/**
 * Draw the atlases.
 * @param {import('three').WebGLRenderer} renderer
 * @param {{ leafy: BufferGeometry, twigs: BufferGeometry, frame?: number }[]} shapes
 *   unit crowns, and how far up and down their pictures reach
 * @param {number} size  pixels across a picture (more where there are only a
 *   few shapes, as in a spruce wood: it's no bigger an atlas)
 */
export function bakeImpostors(renderer, shapes, size = 128) {
  // (Only the shapes this site has get a column.)
  const column = [];
  let columns = 0;
  for (const s of shapes) column.push(s ? columns++ : 0);
  columns = Math.max(1, columns);
  const tile = Math.max(size, Math.floor((4 * Math.min(160, size * 2)) / Math.max(4, columns)));
  const tileH = tile * TALL;
  const W = columns * tile;
  const H = ROWS.length * AZ * tileH;
  const target = () => {
    // Mipmaps for the distance: the pictures' edges are clear (and the
    // colours are divided by coverage when read), so they don't bleed.
    const t = new WebGLRenderTarget(W, H, { depthBuffer: true, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter });
    return t;
  };
  const albedo = target();
  const normal = target();
  const bark = target();
  const mat = new ShaderMaterial({
    vertexShader: BAKE_VERT,
    fragmentShader: BAKE_FRAG,
    uniforms: { uLeaf: { value: leafTexture() }, uMode: { value: 0 }, uLeafy: { value: 1 }, uLeafRow: { value: LEAF_ROWS.indexOf('beech') }, uStretch: { value: 1 }, uBoughs: { value: 0 }, uTwigMap: { value: twigTexture() } },
    vertexColors: true,
    side: DoubleSide,
  });
  const scene = new Scene();
  // Each picture is drawn big, then shrunk: soft edges, thin twigs kept.
  const big = new WebGLRenderTarget(tile * FINE, tileH * FINE, { depthBuffer: true, generateMipmaps: false, minFilter: LinearFilter, magFilter: LinearFilter });
  const shrink = new ShaderMaterial({
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform sampler2D uBig;
      uniform float uBold;
      varying vec2 vUv;
      void main() {
        vec2 px = 1.0 / vec2(textureSize(uBig, 0));
        vec4 c = 0.25 * (texture2D(uBig, vUv + px * vec2(1.0, 1.0)) + texture2D(uBig, vUv + px * vec2(-1.0, 1.0))
                             + texture2D(uBig, vUv + px * vec2(1.0, -1.0)) + texture2D(uBig, vUv + px * vec2(-1.0, -1.0)));
        gl_FragColor = c * min(uBold, 1.0 / max(c.a, 0.001));
        // (Its crowded stems shade each other, and hold little snow.)
        if (uBold > 1.0) gl_FragColor.rg *= vec2(0.7, 0.3);
      }`,
    uniforms: { uBig: { value: big.texture }, uBold: { value: 1 } },
    depthTest: false,
    depthWrite: false,
    blending: NoBlending,
  });
  const quad = new Mesh(new PlaneGeometry(2, 2), shrink);
  quad.frustumCulled = false;
  const flat = new Scene();
  flat.add(quad);
  const cam = new OrthographicCamera(-FRAME, FRAME, FRAME, -FRAME, 0.1, 20);
  const prev = { target: renderer.getRenderTarget(), color: renderer.getClearColor(new Color()), alpha: renderer.getClearAlpha(), auto: renderer.autoClear, xr: renderer.xr.enabled, shadow: renderer.shadowMap.autoUpdate };
  renderer.xr.enabled = false;
  renderer.autoClear = false;
  renderer.setClearColor(0x000000, 0);
  for (const [rt, mode, leafy] of [[albedo, 0, 1], [normal, 1, 1], [bark, 0, 0]]) {
    renderer.setRenderTarget(rt);
    renderer.clear(true, true, true);
    mat.uniforms.uMode.value = mode;
    mat.uniforms.uLeafy.value = leafy;
    shapes.forEach((s, index) => {
      const col = column[index];
      if (!s) return; // (a shape this site doesn't have: left empty)
      // (Its own leaves: a row of the leaf atlas; broadleaf crowns, beech.)
      mat.uniforms.uLeafRow.value = s.leafRow ?? LEAF_ROWS.indexOf('beech');
      mat.uniforms.uBoughs.value = BOUGH_ROWS.includes(LEAF_ROWS[s.leafRow]) ? 1 : 0;
      // (A bush's stems are thinner than the picture's pixels: drawn bolder,
      // or it isn't there at all until it's near enough for real branches.)
      shrink.uniforms.uBold.value = leafy ? 1 : s.bold ?? 1;
      const R = s.stretch ?? 1; // its height for its width, typically
      mat.uniforms.uStretch.value = R;
      const mesh = new Mesh(leafy ? s.leafy : s.twigs, mat);
      mesh.frustumCulled = false;
      scene.add(mesh);
      ROWS.forEach((deg, row) => {
        for (let az = 0; az < AZ; az++) {
          const e = (deg * Math.PI) / 180;
          const th = (az / AZ) * Math.PI * 2;
          const D = 10 * Math.max(1, R);
          cam.position.set(Math.cos(e) * Math.cos(th) * D, Math.sin(e) * D, Math.cos(e) * Math.sin(th) * D);
          cam.up.set(0, 1, 0);
          cam.lookAt(0, 0, 0);
          // Framed as the card is drawn (makeImpostor: tall = sy cos + sx sin).
          const tall = (s.frame ?? FRAME) * R * Math.cos(e) + FRAME * Math.sin(e);
          cam.top = tall;
          cam.bottom = -tall;
          cam.far = 20 * Math.max(1, R);
          cam.updateProjectionMatrix();
          cam.updateMatrixWorld();
          renderer.setRenderTarget(big);
          renderer.clear(true, true, false);
          renderer.render(scene, cam);
          const y = (row * AZ + az) * tileH;
          rt.viewport.set(col * tile, y, tile, tileH);
          rt.scissor.set(col * tile, y, tile, tileH);
          rt.scissorTest = true;
          renderer.setRenderTarget(rt);
          renderer.render(flat, cam);
        }
      });
      scene.remove(mesh);
    });
    rt.scissorTest = false;
    rt.viewport.set(0, 0, W, H);
  }
  renderer.setRenderTarget(prev.target);
  renderer.setClearColor(prev.color, prev.alpha);
  renderer.autoClear = prev.auto;
  renderer.xr.enabled = prev.xr;
  mat.dispose();
  shrink.dispose();
  quad.geometry.dispose();
  big.dispose();
  return { albedo: albedo.texture, normal: normal.texture, bark: bark.texture, columns, column, frame: shapes.map((s) => s?.frame ?? FRAME),
    // How much brighter to draw it (a bush's leaves shade each other less than
    // a crown's), and the shape it was drawn at and how far to keep to that.
    gain: shapes.map((s) => new Color(...(s?.gain ?? [1, 1, 1]))),
    round: shapes.map((s) => new Vector2(s?.stretch ?? 1, s?.round ?? 0)) };
}

/** The impostor card for shape `index` (a quad, -1..1, that knows its shape). */
export function impostorGeometry(index) {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setAttribute('normal', new Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  g.setAttribute('uv', new Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setAttribute('aShape', new Float32BufferAttribute([index, index, index, index], 1));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.computeBoundingSphere();
  g.boundingSphere.radius = FRAME * 1.5;
  return g;
}

/**
 * For the shadow map: a distant bare tree's branches and twigs, from their
 * picture as the sun sees them (on the same card, turned to face the sun).
 */
export function bareShadowMaterial(atlas) {
  const mat = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, side: DoubleSide });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uImpBark: { value: atlas.bark }, uImpCols: { value: atlas.columns }, uImpColumn: { value: atlas.column }, uImpFrame: { value: atlas.frame } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aShape;
        attribute float aBare;
        uniform float uImpColumn[${atlas.column.length}];
        uniform float uImpFrame[${atlas.column.length}];
        uniform float uImpCols;
        varying vec2 vImpUv;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
        {
          mat3 im = mat3(instanceMatrix);
          vec3 is2 = vec3(dot(im[0], im[0]), dot(im[1], im[1]), dot(im[2], im[2]));
          // (The light's rays are parallel: the same way to the sun for every tree.)
          vec3 toSun = vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
          vec3 right = cross(vec3(0.0, 1.0, 0.0), toSun);
          right = length(right) < 1e-3 ? vec3(1.0, 0.0, 0.0) : normalize(right);
          vec3 up = cross(toSun, right);
          float el = max(0.0, asin(clamp(toSun.y, -1.0, 1.0)));
          // The nearest picture: height, and side in the tree's own frame.
          float row = min(floor(degrees(el) / 35.0 + 0.5), ${ROWS.length - 1}.0);
          vec3 lc = (transpose(im) * toSun) / is2;
          float az = mod(floor(atan(lc.z, lc.x) / 6.2831853 * ${AZ}.0 + 0.5) + ${AZ}.0, ${AZ}.0);
          float sx = sqrt((is2.x + is2.z) * 0.5);
          float tall = uImpFrame[int(aShape + 0.5)] * sqrt(is2.y) * cos(el) + ${FRAME.toFixed(2)} * sx * sin(el);
          vec3 off = right * position.x * ${FRAME.toFixed(2)} * sx + up * position.y * tall;
          transformed = aBare < 0.02 ? vec3(0.0) : (transpose(im) * off) / is2; // (in full leaf, the crown's own shadow will do)
          vec2 at = position.xy * 0.5 + 0.5;
          vImpUv = vec2((uImpColumn[int(aShape + 0.5)] + at.x) / uImpCols, (row * ${AZ}.0 + az + clamp(at.y, 0.01, 0.99)) / ${ROWS.length * AZ}.0);
        }
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D uImpBark;\nvarying vec2 vImpUv;\n${DITHER}`)
      .replace('#include <map_fragment>', 'if (texture2D(uImpBark, vImpUv).a < shadowDither()) discard;');
  };
  mat.customProgramCacheKey = () => 'bareShadow';
  return mat;
}

/**
 * Turn a leaf material (after addCloudShadows and addLeafShading, with the
 * FLUFFY define) into the impostor one.
 */
export function makeImpostor(material, atlas) {
  // Soft, anti-aliased edges (alpha to coverage: no sorting needed).
  material.alphaTest = 0.02;
  material.alphaToCoverage = true;
  material.side = DoubleSide;
  material.defines = { ...(material.defines || {}), FLUFFY: '', IMPOSTOR: '', SPECIES: '', CLOUD_PER_VERTEX: '' };
  const uniforms = {
    uImpAlbedo: { value: atlas.albedo },
    uImpNormal: { value: atlas.normal },
    uImpBark: { value: atlas.bark },
    uImpCols: { value: atlas.columns },
    uImpColumn: { value: atlas.column },
    uImpFrame: { value: atlas.frame },
    uImpGain: { value: atlas.gain },
    uImpRound: { value: atlas.round },
    uImpBarkCol: { value: LEAF_ROWS.map((n) => new Color().setHSL(...(SPECIES[n]?.bark ?? BARK), SRGBColorSpace)) },
  };
  const prev = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    prev?.(shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.uniforms.uBare = leafUniforms.uBare;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        ${bendGLSL}
        // Tile selection is constant across a crown. Interpolation error
        // near integer azimuths would switch tiles between adjacent pixels,
        // corrupting the automatic mip level and leaving horizontal gaps.
        flat out float vBend;
        attribute float aShape;
        uniform float uImpColumn[${atlas.column.length}];
        uniform float uImpFrame[${atlas.column.length}];
        uniform vec3 uImpGain[${atlas.column.length}];
        uniform vec2 uImpRound[${atlas.column.length}];
        flat out vec3 vImpGain;
        varying float vSunUp;
        flat out vec4 vTreeSun;
        flat out float vTreeSunTop;
        attribute float aBare;
        attribute float aSpecies;
        flat out float vBare;
        flat out float vSpecies;
        varying vec2 vImpUv;
        flat out float vImpShape;
        flat out float vImpRow;
        flat out float vImpAz;
        flat out float vImpBelow;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          // Face the camera, kept upright (as the pictures were drawn).
          mat3 im = mat3(instanceMatrix);
          vec3 is2 = vec3(dot(im[0], im[0]), dot(im[1], im[1]), dot(im[2], im[2]));
          vec3 org = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
          vec3 toCam = normalize(cameraPosition - org);
          vec3 right = cross(vec3(0.0, 1.0, 0.0), toCam);
          right = length(right) < 1e-3 ? vec3(1.0, 0.0, 0.0) : normalize(right);
          vec3 up = cross(toCam, right);
          float el = asin(clamp(toCam.y, -1.0, 1.0));
          // (Seen from below, up a hillside, there's less snow to see.)
          vImpBelow = smoothstep(0.0, 0.45, -el);
          // Which pictures (heights) to blend.
          vImpRow = clamp(degrees(el) / 35.0, 0.0, ${ROWS.length - 1}.0 - 0.001);
          // ... and sides: the camera's direction in the tree's own (turned) frame.
          vec3 lc = (transpose(im) * toCam) / is2;
          vImpAz = mod(atan(lc.z, lc.x) / 6.2831853 * ${AZ}.0 + ${AZ}.0, ${AZ}.0);
          float sx = sqrt((is2.x + is2.z) * 0.5);
          float sy = sqrt(is2.y);
          // A squashed or stretched crown: the picture squashed to match.
          float frame = uImpFrame[int(aShape + 0.5)];
          vImpGain = uImpGain[int(aShape + 0.5)];
          // (Leaves aren't squashed with their bush: a low one is taller than
          // its shape alone, by what sticks out above and below.)
          vec2 rounded = uImpRound[int(aShape + 0.5)];
          float drawn = mix(sy, rounded.x * sx, rounded.y * (1.0 - aBare));
          float tall = frame * drawn * cos(max(el, 0.0)) + ${FRAME.toFixed(2)} * sx * sin(max(el, 0.0));
          vec3 off = right * position.x * ${FRAME.toFixed(2)} * sx + up * position.y * tall;
          transformed = (transpose(im) * off) / is2;
          // Project the droop into the picture, fading it from overhead.
          vBend = crownBend(aSpecies) * cos(el) / (2.0 * ${FRAME.toFixed(2)});
          vImpUv = position.xy * 0.5 + 0.5;
          vImpShape = uImpColumn[int(aShape + 0.5)];
          vBare = aBare;
          vSpecies = aSpecies;
          // What its neighbours, and all else, leave it of the sun: at five
          // heights up the crown.
          vTreeSun = vec4(1.0);
          vTreeSunTop = 1.0;
          float half1 = (frame < 1.0 ? 0.5 : 0.9) * sy;
          vSunUp = 0.5 + 0.5 * position.y * frame * sy / half1;
          #ifdef TREE_SUN
            vec3 step1 = vec3(0.0, half1 * 0.5, 0.0);
            vTreeSun = vec4(treeSunAt(org - 1.8 * step1, sx), treeSunAt(org - step1, sx), treeSunAt(org, sx), treeSunAt(org + step1, sx));
            vTreeSunTop = treeSunAt(org + 2.0 * step1, sx);
          #endif
        }`)
      .replace('#include <shadowmap_pars_vertex>', `#include <shadowmap_pars_vertex>\n${TREE_SUN_VERTEX}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <lights_fragment_begin>', `
        {
          float at = clamp(vSunUp, 0.0, 1.0) * 4.0;
          float sun = mix(vTreeSun.x, vTreeSun.y, min(at, 1.0));
          sun = mix(sun, vTreeSun.z, clamp(at - 1.0, 0.0, 1.0));
          sun = mix(sun, vTreeSun.w, clamp(at - 2.0, 0.0, 1.0));
          sun = mix(sun, vTreeSunTop, clamp(at - 3.0, 0.0, 1.0));
          ${treeSunLight('sun')}
        }
        ${leafLighting(0)}`)
      .replace('#include <common>', `#include <common>
        flat in float vBend;
        flat in vec3 vImpGain;
        uniform sampler2D uImpAlbedo;
        uniform sampler2D uImpNormal;
        uniform sampler2D uImpBark;
        uniform float uImpCols;
        varying vec2 vImpUv;
        varying float vSunUp;
        flat in vec4 vTreeSun;
        flat in float vTreeSunTop;
        flat in float vImpShape;
        flat in float vImpRow;
        flat in float vImpAz;
        flat in float vImpBelow;
        flat in float vBare;
        flat in float vSpecies;
        uniform vec3 uImpBarkCol[${LEAF_ROWS.length}];
        vec2 impAt(float row, float az) {
          float x = (vImpUv.x - 0.5) * (2.0 * ${FRAME.toFixed(2)});
          float y = clamp(vImpUv.y - vBend * min(1.0, x * x), 0.01, 0.99);
          return vec2((vImpShape + vImpUv.x) / uImpCols, (row * ${AZ}.0 + az + y) / ${ROWS.length * AZ}.0);
        }
        ${COVER_STEP}
        // A picture, blended between the two nearest heights and sides.
        vec4 impPick(sampler2D tex, float r0, float rt, float a0, float a1, float at) {
          vec4 lo = mix(texture2D(tex, impAt(r0, a0)), texture2D(tex, impAt(r0, a1)), at);
          vec4 hi = mix(texture2D(tex, impAt(r0 + 1.0, a0)), texture2D(tex, impAt(r0 + 1.0, a1)), at);
          return mix(lo, hi, rt);
        }`)
      // (Keep the soft alpha: three.js's alpha-to-coverage test would sharpen
      // it to a one-pixel edge.)
      .replace('#include <alphatest_fragment>', 'diffuseColor.a = coverStep(diffuseColor.a);\nif ( diffuseColor.a < 0.2 ) discard;')
      .replace('#include <map_fragment>', `
        float r0 = floor(vImpRow);
        float rt = vImpRow - r0;
        float a0 = floor(vImpAz);
        float at = vImpAz - a0;
        float a1 = mod(a0 + 1.0, ${AZ}.0);
        vec4 alb = impPick(uImpAlbedo, r0, rt, a0, a1, at);
        vec4 nrm = impPick(uImpNormal, r0, rt, a0, a1, at);
        vec4 brk = impPick(uImpBark, r0, rt, a0, a1, at);
        // Leaves still on at this time of year (as on the leafy cards).
        float fallAt = nrm.a / max(alb.a, 0.01);
        bool ofBoughs = ${BOUGH_ROWS.map((n) => `abs(vSpecies - ${LEAF_ROWS.indexOf(n)}.0) < 0.5`).join(' || ')};
        float boughSnow = ofBoughs ? clamp(fallAt * 2.0 - 1.0 - 0.12 * vImpBelow, 0.0, 1.0) : -1.0;
        float boughLit = clamp(alb.g / max(alb.a, 0.01) * 1.1, 0.0, 1.0);
        // Soft edges: how much of this pixel is leaf (or twig), from the
        // picture's coverage, drawn with the screen's anti-aliasing
        // (alpha to coverage) rather than a hard cut-out.
        float leafA = smoothstep(0.1, 0.55, alb.a) * step(vBare, fallAt - 0.005);
        // (Fine twigs only once the leaves are going.)
        float limbs = min(brk.g, brk.a);
        float wood = limbs + (brk.a - limbs) * 0.75 * smoothstep(0.02, 0.4, vBare);
        float barkA = smoothstep(0.05, 0.85, wood);
        // Snow lies along limbs; twigs hold little.
        float woodSnow = mix(0.05, 0.45, limbs / max(brk.a, 0.01));
        bool leaf = leafA > 0.0 && leafA >= barkA * 0.8;
        if (leaf) woodSnow = 1.0;
        diffuseColor.a *= max(leafA, barkA);
        vec3 impN = vec3(0.0, 0.0, 1.0);
        if (leaf) {
          // (x0.8: the shade the leafy crowns' own leaves cast inside them,
          // which the picture, taking no shadows, lacks.)
          diffuseColor.rgb *= alb.rgb / max(alb.a, 0.01) * 0.8 * vImpGain;
          impN = normalize(nrm.rgb / max(alb.a, 0.01) * 2.0 - 1.0);
        } else if (barkA > 0.0) { // (twigs are thin: keep them joined up)
          // Bark: grey-brown, like the leafy trees' branches seen from afar
          // (and not the leaves' tint).
          // (Its species' bark, half way to the grey-brown of fine twigs.)
          // (A birch's twigs are dark, not white like its bark.)
          vec3 barkCol = uImpBarkCol[int(vSpecies + 0.5)];
          diffuseColor.rgb *= brk.r / max(brk.a, 0.01) * vec3(1.0, 1.08, 1.18) * mix(mix(min(barkCol, vec3(0.16)), barkCol, limbs / max(brk.a, 0.01)), vec3(0.1, 0.085, 0.075), 0.5);
          impN = normalize(vec3(0.0, 0.6, 0.8)); // twigs: lit mostly from above
          #if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
            diffuseColor.rgb /= max(vColor, vec3(0.004));
          #endif
        } else discard;
        ${LEAF_EXPOSURE}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = impN;`);
  };
  const prevKey = material.customProgramCacheKey?.bind(material);
  material.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}|impostor`;
  material.needsUpdate = true;
  return material;
}
