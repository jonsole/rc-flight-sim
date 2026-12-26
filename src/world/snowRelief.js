// Real snow's lumps and hollows, for the light to catch: a scanned patch of
// trodden snow ("Snow 03" from Poly Haven, CC0), its heights only (the
// broad ones taken out, so no lump stands out where the patch repeats).
//
// The texture: slopes along the picture's two sides (R, G; 0.5 level) and the
// height (B; about 0.43 on average). Slopes rather than a normal, so patches
// of different sizes and strengths just add up.
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, RGBAFormat } from 'three';

export const RELIEF_MEAN = 0.43;
const STEEP = 4; // slope (height range per texel) stored at full scale: 1 / STEEP

let texture = null;

/** Heights (0-255, a square picture that tiles) to slopes and height, RGBA. */
export function reliefFromHeights(h, n, out = new Uint8Array(n * n * 4)) {
  for (let y = 0; y < n; y++) {
    const up = ((y + n - 1) % n) * n;
    const down = ((y + 1) % n) * n;
    for (let x = 0; x < n; x++) {
      const k = y * n + x;
      const dx = (h[y * n + ((x + 1) % n)] - h[y * n + ((x + n - 1) % n)]) / 2;
      const dy = (h[down + x] - h[up + x]) / 2;
      out[k * 4] = Math.max(0, Math.min(255, 128 + dx * STEEP));
      out[k * 4 + 1] = Math.max(0, Math.min(255, 128 + dy * STEEP));
      out[k * 4 + 2] = h[k];
      out[k * 4 + 3] = 255;
    }
  }
  return out;
}

/** The texture (level until its picture has loaded), `sharp` its anisotropy. */
export function snowRelief(sharp) {
  // (Set by the slopes; the fields' snow takes it as it is.)
  if (texture && sharp) texture.anisotropy = sharp;
  if (texture) return texture;
  const n = 512;
  const data = new Uint8Array(n * n * 4);
  for (let i = 0; i < data.length; i += 4) data.set([128, 128, 110, 255], i);
  texture = new DataTexture(data, n, n, RGBAFormat);
  texture.colorSpace = NoColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = sharp ?? 4;
  texture.needsUpdate = true;
  if (typeof Image === 'undefined') return texture; // (tests)
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = c.height = n;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, n, n);
    const p = g.getImageData(0, 0, n, n).data;
    const h = new Uint8Array(n * n);
    for (let i = 0; i < h.length; i++) h[i] = p[i * 4];
    reliefFromHeights(h, n, data);
    texture.needsUpdate = true;
  };
  img.src = new URL('./snowHeight.webp', import.meta.url).href;
  return texture;
}
