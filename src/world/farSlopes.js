// Which way the mountains round a site lean, for the light on them.
//
// They're drawn in cells of 32 to 128 m. Lit at their corners, those show as
// large squares, plainest under snow, where there's no colour to hide them.
// So the ground's shader takes its slope from a picture instead: baked from
// a finer height model where the site has one (data.farSlopes, tools/
// bake_bohinj.py), else made from the heights the terrain is drawn from,
// rounded off between them.
//
// The picture: a normal's x and z (R, G; 0.5 level).
import { CanvasTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RGBAFormat, Vector2 } from 'three';
import { LOCATION } from '../sim/location.js';
import { farHeights } from '../sim/terrain.js';

/** Twice as fine along rows of `w`, rounded (a cubic B-spline's subdivision). */
export function finer(v, w, h) {
  const W = 2 * w - 1;
  const out = new Float32Array(W * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const at = (k) => v[j * w + Math.min(w - 1, Math.max(0, k))];
    out[j * W + 2 * i] = (at(i - 1) + 6 * at(i) + at(i + 1)) / 8;
    if (i < w - 1) out[j * W + 2 * i + 1] = (at(i) + at(i + 1)) / 2;
  }
  return out;
}

const turned = (v, w, h) => {
  const out = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) out[i * h + j] = v[j * w + i];
  return out;
};

/** The picture's pixels, from an n x n grid of heights (dm) `cell` m apart. */
export function slopesFromHeights(dm, n, cell) {
  const at = (i, j) => dm[Math.min(n - 1, Math.max(0, j)) * n + Math.min(n - 1, Math.max(0, i))] / 10;
  let sx = new Float32Array(n * n);
  let sz = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    sx[j * n + i] = (at(i + 1, j) - at(i - 1, j)) / (2 * cell);
    sz[j * n + i] = (at(i, j + 1) - at(i, j - 1)) / (2 * cell);
  }
  const N = 2 * n - 1;
  [sx, sz] = [sx, sz].map((v) => turned(finer(turned(finer(v, n, n), N, n), n, N), n * 2 - 1, N));
  const data = new Uint8Array(N * N * 4);
  for (let k = 0; k < N * N; k++) {
    const l = Math.hypot(1, sx[k], sz[k]);
    data[4 * k] = Math.round(127.5 - (127.5 * sx[k]) / l);
    data[4 * k + 1] = Math.round(127.5 - (127.5 * sz[k]) / l);
    data[4 * k + 2] = 127;
    data[4 * k + 3] = 255;
  }
  return { data, n: N };
}

/** { tex, origin, size } for the ground's shader (ground.js). */
export function farSlopes() {
  const d = LOCATION.data;
  let tex;
  let origin;
  let size;
  if (d.farSlopesImage) {
    tex = new CanvasTexture(d.farSlopesImage);
    tex.flipY = false;
    origin = new Vector2(d.farSlopes.x0, d.farSlopes.z0);
    size = d.farSlopes.size;
  } else {
    const t = farHeights();
    const { data, n } = slopesFromHeights(t.dm, t.n, t.cell);
    tex = new DataTexture(data, n, n, RGBAFormat);
    tex.needsUpdate = true;
    // (The heights are at its pixels' middles.)
    origin = new Vector2(t.x0 - t.cell / 4, t.z0 - t.cell / 4);
    size = (n * t.cell) / 2;
  }
  tex.colorSpace = NoColorSpace;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  return { tex, origin, size };
}
