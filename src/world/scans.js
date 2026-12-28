// Real walls, roofs, roads and bark, for close up: small scans from Poly Haven
// (CC0), baked by tools/bake_scans.py. One array texture, a layer each.
//
// RGB is the colour relative to the scan's average (0.5 = the average), so
// it's multiplied into whatever colour a thing has, and fades to exactly that
// colour with distance. Alpha is the height, for the light to catch.
import { LOCATION } from '../sim/location.js';
import { DataArrayTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping } from 'three';

const FILES = {
  brick: new URL('./scans/brick.webp', import.meta.url).href,
  tile: new URL('./scans/tile.webp', import.meta.url).href,
  metal: new URL('./scans/metal.webp', import.meta.url).href,
  plaster: new URL('./scans/plaster.webp', import.meta.url).href,
  asphalt: new URL('./scans/asphalt.webp', import.meta.url).href,
  gravel: new URL('./scans/gravel.webp', import.meta.url).href,
  bark: new URL('./scans/bark.webp', import.meta.url).href,
  planks: new URL('./scans/planks.webp', import.meta.url).href,
  sward: new URL('./scans/sward.webp', import.meta.url).href, // short alpine turf, 2 m
  meadow: new URL('./scans/meadow.webp', import.meta.url).href, // a mountain meadow from the air, 15 m
  trail: new URL('./scans/trail.webp', import.meta.url).href, // a stony mountain track, 2 m
};
if (LOCATION.data?.river || LOCATION.layout.alpine) Object.assign(FILES, {
  rock: new URL('./scans/rock.webp', import.meta.url).href, // a boulder's face, 2 m
});
if (LOCATION.layout.bohinj) Object.assign(FILES, {
  pebbles: new URL('./bohinjScans/pebbles.webp', import.meta.url).href,
});
const names = Object.keys(FILES);
/** Each scan's layer in the texture. */
export const SCAN = Object.fromEntries(names.map((name, i) => [name, i]));

const uniform = { value: null };
let size = 512;
let anisotropy = 4;

/** Set before the scenery is made: pixels along a scan's side (256 or 512). */
export function setScanDetail(pixels, sharp = 4) {
  if (uniform.value) return;
  size = pixels;
  anisotropy = sharp;
}

/** The uniform holding the scans (all plain until their pictures have loaded). */
export function scanUniform() {
  if (uniform.value) return uniform;
  return loadArray(uniform, FILES, size);
}

// Only the landmark mesh needs full-resolution stone and slate.
const village = { value: null };
export function villageUniform() {
  if (village.value) return village;
  return loadArray(village, {
    limestone: new URL('./bohinjScans/limestone.webp', import.meta.url).href,
    slates: new URL('./bohinjScans/slates.webp', import.meta.url).href,
    plaster: FILES.plaster, asphalt: FILES.asphalt,
  }, size * 2);
}

function loadArray(uniform, files, n) {
  const names = Object.keys(files);
  const layer = n * n * 4;
  const data = new Uint8Array(names.length * layer).fill(128);
  const texture = new DataArrayTexture(data, n, n, names.length);
  texture.colorSpace = NoColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  uniform.value = texture;
  if (typeof Image === 'undefined') return uniform; // (tests)
  let left = names.length;
  names.forEach((name, i) => {
    const img = new Image();
    // (Sent to the graphics card once, when all have come or failed.)
    const done = () => { if (!--left) texture.needsUpdate = true; };
    img.onerror = done;
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = 2 * n;
      c.height = n;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, 2 * n, n);
      joinScan(g.getImageData(0, 0, 2 * n, n).data, n, data.subarray(i * layer, (i + 1) * layer));
      done();
    };
    img.src = files[name];
  });
  return uniform;
}

/** The colours (left) and heights (right) of a baked picture as one RGBA square, bottom row first. */
export function joinScan(pixels, n, out = new Uint8Array(n * n * 4)) {
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const from = ((n - 1 - y) * 2 * n + x) * 4;
      const to = (y * n + x) * 4;
      out[to] = pixels[from];
      out[to + 1] = pixels[from + 1];
      out[to + 2] = pixels[from + 2];
      out[to + 3] = pixels[from + n * 4];
    }
  }
  return out;
}

/**
 * For a fragment shader's top. scanAt: a scan's colour (x the average) and
 * height at `uv` (in pictures, v upwards), and in `slope` how steeply the
 * height rises along each side (height range a picture). scanTilt: a normal
 * tilted by that, for a scan `deep` as high as it is wide.
 */
export const SCAN_GLSL = /* glsl */ `
  uniform highp sampler2DArray scans;
  vec4 scanAt(vec2 uv, float layer, vec2 ux, vec2 uy, out vec2 slope) {
    const float e = ${(1 / 256).toFixed(6)};
    vec4 c = textureGrad(scans, vec3(uv, layer), ux, uy);
    slope = vec2(textureGrad(scans, vec3(uv + vec2(e, 0.0), layer), ux, uy).a - c.a,
                 textureGrad(scans, vec3(uv + vec2(0.0, e), layer), ux, uy).a - c.a) / e;
    return vec4(c.rgb * 2.0, c.a);
  }
  vec3 scanTilt(vec3 n, vec3 along, vec3 up, vec2 slope, float deep) {
    vec2 g = clamp(slope * deep, -1.2, 1.2);
    return normalize(n - along * g.x - up * g.y);
  }`;
