// Graphics quality and scenery distance (Menu → View → Graphics).
//
// Most of the cost is trees: a full-detail crown is ~2200 triangles, and a
// real site has thousands. So crowns are full detail only near the pilot
// (where you fly), simple further out, and not drawn at all beyond the
// scenery distance. Collisions and wind still use every tree.
//
//   pixelRatio   cap on the screen resolution (device pixels per CSS pixel)
//   shadowMap    scenery shadow map size
//   snowMarks    marks in the snow (src/world/snowTracks.js): metres a texel, how many tiles kept
//   bentShallows the bed of Lake Bohinj's shallows bent by the ripples, with the sun's
//                light dancing on it (src/world/shallows.js)
//   scanPx       pixels along a scanned wall, roof, road or bark picture (src/world/scans.js)
//   nearRadius   trees within this of the pilot get full-detail crowns (m)
//   nearDetail   crown detail for them (2 full, 1 medium, 0 low)
//   farDetail    crown detail for the rest ('blob': one ~80-triangle lump)
//   bushDetail   crown detail for bushes and hedges further out (or 'blob')
//   bushNear     ...and near the pilot (within nearRadius, at most 250 m)
//   bushDistance bushes further than this aren't drawn (m; they still catch you)
//   leafy        leafy trees and bushes (src/world/fluffy.js): within `radius`
//                of the pilot (solid ones beyond), with `detail` leaf cards
//                (2 most, 'blob' fewest); `smooth` soft-edged leaves
//                (anti-aliased cut-outs: a little more work for the GPU);
//                beyond, pre-drawn pictures (src/world/impostor.js) of `tile` pixels;
//                `leafPx` pixels per leaf picture (src/world/fluffy.js leafTexture);
//                detailed trunks and branches within `close` m of the camera;
//                `softDepth` leaf cards as soft domes in depth (no popping as
//                the view turns; a little more work for the GPU)

export const QUALITY = {
  low: { name: 'Low (phones)', pixelRatio: 1, shadowMap: 1536, snowMarks: { texel: 0.016, tiles: 256 }, scanPx: 256, nearRadius: 150, nearDetail: 1, farDetail: 'blob', bushDetail: 'blob', bushNear: 'blob', bushDistance: 300, leafy: { radius: 80, detail: 'blob', smooth: false, tile: 64, leafPx: 112, close: 20, softDepth: false } },
  medium: { name: 'Medium', volumetricClouds: true, bentShallows: true, pixelRatio: 1.5, shadowMap: 2048, snowMarks: { texel: 0.0125, tiles: 512 }, scanPx: 512, nearRadius: 250, nearDetail: 2, farDetail: 'blob', bushDetail: 'blob', bushNear: 0, bushDistance: 600, leafy: { radius: 140, detail: 1, smooth: true, tile: 96, leafPx: 160, close: 35, softDepth: false } },
  high: { name: 'High', volumetricClouds: true, bentShallows: true, pixelRatio: 2, shadowMap: 4096, snowMarks: { texel: 0.01, tiles: 512 }, scanPx: 512, nearRadius: 500, nearDetail: 2, farDetail: 0, bushDetail: 'blob', bushNear: 1, bushDistance: 1000, leafy: { radius: 260, detail: 2, smooth: true, tile: 128, leafPx: 208, close: 50, softDepth: false } },
};

/** Scenery distance choices (m); 0 = as far as there is scenery. */
export const DISTANCES = { 500: '500 m', 1000: '1 km', 2000: '2 km', 0: 'Unlimited' };

/** The preset for the settings (an unknown name falls back to medium). */
export function qualityPreset(settings) {
  return QUALITY[settings.graphics] ?? QUALITY.medium;
}

/** How far scenery is drawn (m) for the settings. */
export function viewDistance(settings) {
  const d = Number(settings.viewDistance);
  return d > 0 ? d : Infinity;
}

// Maximum 3D grass distances in metres. Short blades become sub-pixel
// sooner than the taller grass and flowers at the edge of the field.
export const GRASS_RANGES = {
  off: { name: 'Off', cut: 0, rough: 0 },
  short: { name: 'Short', cut: 7, rough: 18 },
  medium: { name: 'Medium', cut: 11, rough: 34 },
  long: { name: 'Long', cut: 15, rough: 43 },
};

export function grassRange(quality, setting) {
  if (Object.hasOwn(GRASS_RANGES, setting)) return GRASS_RANGES[setting];
  return quality === QUALITY.low ? GRASS_RANGES.short : quality === QUALITY.high ? GRASS_RANGES.long : GRASS_RANGES.medium;
}
