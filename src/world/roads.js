// A real site's roads, tracks and railway (LOCATION.data.roads and .rail,
// baked by tools/bake_routes.py), drawn as surfaces of their own: asphalt
// with its wheel tracks, repairs and paint, gravel with grass down the
// middle, ruts across meadows, ballast with sleepers and rails.
//
// Each is a ribbon along its middle, cut along the lines of the terrain's
// triangles, so it lies exactly on the ground drawn (and rolled on) at any
// distance. All in one mesh, the lesser roads first, so that a main road
// runs unbroken across the ones that join it.
import { BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshLambertMaterial, Vector3 } from 'three';
import { decks } from '../sim/bohinj.js';
import { LOCATION } from '../sim/location.js';
import { TERRAIN_SEGMENTS, gridCoordinate, gridIndex, heightAt } from '../sim/terrain.js';
import { addCloudShadows } from './clouds.js';
import { addSnowCover, FIELD_SNOW } from './snow.js';
import { addLandingShadows } from './landing.js';
import { SCAN, SCAN_GLSL, scanUniform } from './scans.js';
import { Solids } from './solids.js';
import { LAYER } from './layers.js';
import { inBlocks } from './blocks.js';

const KIND = { path: 0, ruts: 1, gravel: 2, worn: 3, asphalt: 4, rail: 5, paving: 6, guideway: 7, drain: 8, line: 9, court: 10 };
// m drawn beyond the road's edge: its ragged shoulder
const VERGE = { line: 0.05, court: 0.05, drain: 1.6 };

/** Cut a convex polygon of [x, z, u, s] by a·x + b·z <= c. */
function cut(poly, a, b, c) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const dp = a * p[0] + b * p[1] - c;
    const dq = a * q[0] + b * q[1] - c;
    if (dp <= 0) out.push(p);
    if ((dp < 0 && dq > 0) || (dp > 0 && dq < 0)) {
      const t = dp / (dp - dq);
      out.push(p.map((v, k) => v + (q[k] - v) * t));
    }
  }
  return out;
}

/** A polygon cut into pieces that each lie on one triangle of the terrain. */
export function onTerrain(poly, emit) {
  let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, z] of poly) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x);
    z0 = Math.min(z0, z); z1 = Math.max(z1, z);
  }
  const [i0, i1, j0, j1] = [x0, x1, z0, z1].map((v) => Math.min(TERRAIN_SEGMENTS - 1, Math.max(0, Math.floor(gridIndex(v)))));
  for (let i = i0; i <= i1; i++) {
    const [xa, xb] = [gridCoordinate(i), gridCoordinate(i + 1)];
    let column = poly;
    if (i > i0) column = cut(column, -1, 0, -xa);
    if (i < i1) column = cut(column, 1, 0, xb);
    if (column.length < 3) continue;
    for (let j = j0; j <= j1; j++) {
      const [za, zb] = [gridCoordinate(j), gridCoordinate(j + 1)];
      let cell = column;
      if (j > j0) cell = cut(cell, 0, -1, -za);
      if (j < j1) cell = cut(cell, 0, 1, zb);
      if (cell.length < 3) continue;
      // The cell's diagonal: from (xa, zb) to (xb, za).
      const [a, b] = [1 / (xb - xa), 1 / (zb - za)];
      const c = xa * a + za * b + 1;
      for (const half of [cut(cell, a, b, c), cut(cell, -a, -b, -c)]) if (half.length >= 3) emit(half);
    }
  }
}

/** A piece of road, less what a bridge's deck carries (it'd run down the bank under it). */
export function offDecks(poly, bridges) {
  let left = [poly];
  for (const { a, b, w } of bridges) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [ux, uz] = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    const [from, to] = [ux * a[0] + uz * a[1] + 0.3, ux * b[0] + uz * b[1] - 0.3];
    left = left.flatMap((q) => {
      // (Only a road running along it: its middle within the deck.)
      const across = q.reduce((t, [x, z]) => t + (x - a[0]) * uz - (z - a[1]) * ux, 0) / q.length;
      return Math.abs(across) > w / 2 ? [q] : [cut(q, ux, uz, from), cut(q, -ux, -uz, -to)].filter((r) => r.length >= 3);
    });
  }
  return left;
}

/** The points of a line that it needs: straight stretches in one piece (up to 24 m). */
function straightened(pts) {
  const out = [[pts[0], pts[1]]];
  let from = 0;
  for (let i = 2; i < pts.length - 2; i += 2) {
    const [ax, az] = out[out.length - 1];
    const ahead = Math.atan2(pts[i + 3] - pts[i + 1], pts[i + 2] - pts[i]);
    const back = Math.atan2(pts[i + 1] - az, pts[i] - ax);
    const turn = Math.abs(Math.atan2(Math.sin(ahead - back), Math.cos(ahead - back)));
    if (turn < 0.012 && i - from < 12) continue; // (12: six points of about 4 m)
    out.push([pts[i], pts[i + 1]]);
    from = i;
  }
  out.push([pts[pts.length - 2], pts[pts.length - 1]]);
  return out;
}

function ribbons(lines) {
  const pos = [];
  const nor = [];
  const road = [];
  const normal = new Vector3();
  const bridges = LOCATION.layout.bohinj ? decks(heightAt).filter((d) => d.rail) : [];
  const put = ([x, z, u, s], w, kind) => {
    pos.push(x, heightAt(x, z), z);
    // (The broad slope, as the terrain's smoothed shading has it.)
    normal.set(heightAt(x - 6, z) - heightAt(x + 6, z), 12, heightAt(x, z - 6) - heightAt(x, z + 6)).normalize();
    nor.push(normal.x, normal.y, normal.z);
    road.push(u, s, w / 2, kind);
  };
  for (const { pts, w, kind, marks = 0 } of lines) {
    const p = straightened(pts);
    const half = w / 2 + (VERGE[kind] ?? 0.7);
    const sides = p.map(([x, z], i) => {
      const [ax, az] = p[Math.max(0, i - 1)];
      const [bx, bz] = p[Math.min(p.length - 1, i + 1)];
      const l = Math.hypot(bx - ax, bz - az) || 1;
      const [nx, nz] = [(bz - az) / l, -(bx - ax) / l];
      return [[x + nx * half, z + nz * half], [x - nx * half, z - nz * half]];
    });
    let s = 0;
    for (let i = 1; i < p.length; i++) {
      const l = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
      const quad = [[...sides[i - 1][0], half, s], [...sides[i - 1][1], -half, s], [...sides[i][1], -half, s + l], [...sides[i][0], half, s + l]];
      s += l;
      // (Paint in the kind's fraction: .25 a centre line, .5 edge lines too.)
      for (const part of offDecks(quad, bridges)) onTerrain(part, (poly) => {
        for (let k = 1; k < poly.length - 1; k++) {
          // Facing up, whichever way round it came.
          const [a, b, c] = [poly[0], poly[k], poly[k + 1]];
          const up = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) > 0;
          for (const v of up ? [a, b, c] : [a, c, b]) put(v, w, KIND[kind] + marks * 0.25);
        }
      });
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('road', new Float32BufferAttribute(road, 4));
  return g;
}

const SURFACE = /* glsl */ `
  {
    float u = vRoad.x;
    float s = vRoad.y;
    float hw = vRoad.z;
    float kind = floor(vRoad.w + 0.01);
    float paint = vRoad.w - kind; // (0.25: a centre line; 0.5: edge lines too)
    float a = abs(u);
    vec2 p = vRoadAt;
    float px = max(length(vec2(dFdx(u), dFdy(u))), 1e-4); // m a pixel, across
    float py = max(length(vec2(dFdx(s), dFdy(s))), 1e-4); // and along
    float close = 1.0 - smoothstep(0.02, 0.12, max(px, py));
    float n1 = rdNoise(p / 0.45), n2 = rdNoise(p / 2.7 + 7.0), n3 = rdNoise(p / 13.0 + 3.0);
    float grit = rdHash(floor(p * 90.0)) * close + 0.5 * (1.0 - close);
    float stones = rdNoise(p / 0.035) * close + 0.5 * (1.0 - close);
    // Scanned tarmac and gravel, their real size. (The gravel twice over, so
    // that where the picture repeats doesn't show on a long track.)
    vec2 gx = dFdx(p), gy = dFdy(p), tarSlope = vec2(0.0), chipSlope = vec2(0.0), turnedSlope;
    vec3 tar = vec3(1.0), chips = vec3(1.0);
    vec4 stony = vec4(1.0, 1.0, 1.0, 0.5);
    vec2 stonySlope = vec2(0.0);
    if ((kind > 2.5 && kind < 4.5) || (kind > 5.5 && kind < 6.5) || kind > 9.5) {
      tar = scanAt(p / 2.1, SCAN_ASPHALT, gx / 2.1, gy / 2.1, tarSlope).rgb;
    }
    if (kind < 7.5 && !(kind > 5.5 && kind < 6.5)) {
      const mat2 turn = mat2(0.545, 0.839, -0.839, 0.545);
      chips = scanAt(p / 1.7, SCAN_GRAVEL, gx / 1.7, gy / 1.7, chipSlope).rgb;
      vec3 turned = scanAt(turn * p / 2.3, SCAN_GRAVEL, turn * gx / 2.3, turn * gy / 2.3, turnedSlope).rgb;
      float which = smoothstep(0.4, 0.6, n2);
      chips = mix(chips, turned, which);
      chipSlope = mix(chipSlope, turnedSlope * turn, which);
      // Bigger stones, set in the fines: a track's middle and sides.
      if (kind < 2.5) stony = scanAt(turn * p / 1.9 + 0.4, SCAN_TRAIL, turn * gx / 1.9, turn * gy / 1.9, stonySlope);
      stonySlope = stonySlope * turn;
    }
    float coarse = 0.0; // how much of the bigger stones shows
    float loose = kind > 2.5 && !(kind > 4.5 && kind < 5.5) && !(kind > 6.5 && kind < 7.5) ? 0.0 : 1.0; // gravel here, not tarmac
    // Ragged edges, sharp close up and a pixel wide far off.
    float rag = 0.16 * (n1 - 0.5) + 0.12 * (n2 - 0.5);
    float soft = max(0.04, px);
    vec3 col;
    float alpha;
    vec3 gravel = vec3(0.345, 0.32, 0.275) * (0.84 + 0.18 * n2) * chips;
    vec3 earth = vec3(0.235, 0.18, 0.115) * (0.75 + 0.35 * n1 + 0.2 * stones) * mix(vec3(1.0), chips, 0.35);
    if (kind > 9.5) {
      // A hard court: worn, painted tarmac.
      col = mix(vec3(0.062, 0.1, 0.07), vec3(0.075, 0.115, 0.082), n2) * (0.95 + 0.12 * n3) * tar;
      alpha = 1.0 - smoothstep(hw - px, hw + px, a);
    } else if (kind > 8.5) {
      // Lines marked on a pitch: white, a bit worn.
      col = vec3(0.78, 0.79, 0.76);
      alpha = (1.0 - smoothstep(hw - 0.5 * px, hw + 0.5 * px, a + 0.02 * (n1 - 0.5))) * min(1.0, 2.0 * hw / px) * (0.62 + 0.3 * n1);
    } else if (kind > 7.5) {
      // A fen drain: reeds and rough grass down to dark, still water with
      // duckweed on it in places.
      float shore = a - hw * 0.62 + 0.9 * rag;
      vec3 reeds = mix(vec3(0.15, 0.165, 0.06), vec3(0.27, 0.25, 0.12), n2) * (0.55 + 0.7 * n1);
      vec3 still = mix(vec3(0.028, 0.036, 0.03), vec3(0.11, 0.165, 0.04), smoothstep(0.62, 0.8, n3 * 0.6 + n1 * 0.4));
      col = mix(still, reeds * mix(0.45, 1.0, smoothstep(0.0, 0.7, shore)), smoothstep(-0.1 - soft, 0.15 + soft, shore));
      alpha = 0.95 * (1.0 - smoothstep(hw * 0.62, hw + 1.5, a + 1.5 * rag));
    } else if (kind > 6.5) {
      // A guided busway's track: two smooth concrete runways with raised
      // kerbs outside them, gravel and grass between.
      float runway = 1.0 - smoothstep(0.36 - soft, 0.36 + soft, abs(a - 0.86));
      float kerb = 1.0 - smoothstep(0.1 - 0.5 * px, 0.1 + 0.5 * px, abs(a - 1.36));
      col = mix(gravel * 0.9, vec3(0.13, 0.17, 0.06) * (0.6 + 0.8 * n1), smoothstep(0.35, 0.65, n2));
      vec3 concrete = vec3(0.45, 0.435, 0.4) * (0.82 + 0.16 * n3 + 0.14 * grit) * (1.0 - 0.12 * n1);
      concrete *= 1.0 - 0.45 * (1.0 - smoothstep(0.012, 0.012 + py, abs(fract(s / 15.0) - 0.5) * 15.0)) * min(1.0, 0.03 / py);
      col = mix(col, concrete, max(runway, kerb));
      col *= 1.0 - 0.35 * (1.0 - smoothstep(0.0, 0.08 + px, abs(a - 1.23))) * close;
      alpha = 1.0 - smoothstep(hw - 0.1 - soft, hw + 0.15 + soft, a + 1.4 * rag);
    } else if (kind > 5.5) {
      // A tarmac footway with a concrete edging.
      col = vec3(0.2, 0.196, 0.188) * (0.8 + 0.18 * n3 + 0.14 * n1) * tar;
      col = mix(col, vec3(0.33, 0.32, 0.29), (1.0 - smoothstep(0.04, 0.04 + px, abs(a - hw + 0.05))) * min(1.0, 0.08 / px) * 0.8);
      alpha = 1.0 - smoothstep(hw - 0.5 * px, hw + 0.03 + px, a + 0.35 * rag);
    } else if (kind > 4.5) {
      // Railway: ballast, sleepers and two rails.
      col = vec3(0.23, 0.205, 0.185) * (0.87 + 0.25 * n2) * chips;
      float sl = 1.0 - smoothstep(0.12 - py, 0.12 + py, abs(fract(s / 0.6) - 0.5) * 0.6);
      sl = mix(0.4, sl, 1.0 - smoothstep(0.03, 0.16, py));
      col = mix(col, vec3(0.36, 0.35, 0.33) * (0.85 + 0.2 * n1), sl * (1.0 - smoothstep(1.28, 1.28 + soft, a)));
      float rail = abs(a - 0.7525);
      float e = max(px, 0.008);
      col = mix(col, vec3(0.13, 0.075, 0.05), (1.0 - smoothstep(0.075 - e, 0.075 + e, rail)) * min(1.0, 0.075 / e));
      col = mix(col, vec3(0.55, 0.56, 0.57), (1.0 - smoothstep(0.034 - e, 0.034 + e, rail)) * min(1.0, 0.034 / e));
      alpha = 1.0 - smoothstep(hw - 0.35 - soft, hw + 0.25 + soft, a + 2.0 * rag);
    } else if (kind > 2.5) {
      // Asphalt: polished where the wheels run, patched, cracked and stained.
      bool main = kind > 3.5;
      float lane = paint > 0.1 ? abs(a - hw * 0.5) : a; // (one lane: both ways down the middle)
      float wheel = 1.0 - smoothstep(0.18, 0.55, abs(lane - 0.78));
      col = main ? vec3(0.098, 0.098, 0.1) : vec3(0.225, 0.215, 0.195);
      col *= (0.82 + 0.16 * n3 + 0.12 * n2 + 0.1 * n1) * mix(vec3(1.0), tar, 1.5);
      col *= 1.0 - (main ? 0.13 : 0.08) * wheel;
      // Repairs: long darker strips, here and there.
      float patchy = step(0.8, rdHash(vec2(floor(s / 9.0), step(0.0, u)))) * step(0.3, fract(s / 9.0)) * step(a, hw - 0.4);
      col *= 1.0 - 0.24 * patchy;
      // Cracks: thin, wandering, tarred over.
      float crack = abs(rdNoise(vec2(u * 1.3, s / 2.6)) - 0.5) + 0.12 * abs(n1 - 0.5);
      col *= 1.0 - 0.4 * close * (1.0 - smoothstep(0.004, 0.018, crack)) * smoothstep(0.45, 0.7, n3);
      if (!main) col = mix(col, gravel, 0.55 * smoothstep(hw - 0.7, hw - 0.1, a + rag * 2.0));
      // Paint: a broken centre line; on the main road, edge lines too.
      if (paint > 0.1) {
        float w = 0.06;
        float dash = smoothstep(0.0, max(0.02, py), abs(fract(s / 9.0) - 0.5) * 9.0 - 2.7);
        dash = mix(dash, 0.4, smoothstep(2.0, 6.0, py));
        float line = (1.0 - smoothstep(w - px * 0.5, w + px * 0.5, a)) * min(1.0, 2.0 * w / px) * dash;
        if (paint > 0.4) line = max(line, (1.0 - smoothstep(w - px * 0.5, w + px * 0.5, abs(a - hw + 0.28))) * min(1.0, 2.0 * w / px));
        col = mix(col, vec3(0.62, 0.62, 0.6), line * (0.72 + 0.28 * n1));
      }
      // A gravel shoulder, thinning out into the grass.
      float edge = smoothstep(hw - soft, hw + soft, a + 0.35 * rag);
      col = mix(col, mix(gravel, earth, 0.45), edge);
      loose = edge;
      alpha = 1.0 - edge * smoothstep(0.05, 0.55, a - hw + 1.6 * rag + 0.1);
    } else if (kind > 1.5) {
      // A gravel track: two bare wheel tracks, grass between them.
      // The wheels wander a little, grind the stones fine and pale, and leave
      // potholes; coarse stones are thrown to the middle and the sides, and
      // rain washes the odd channel across.
      float sway = 0.22 * (rdNoise(vec2(s / 17.0, 5.0)) - 0.5);
      float at = abs(u + sway);
      float wheel = 1.0 - smoothstep(0.24, 0.6, abs(at - 0.78) + 0.7 * rag);
      float ragged = a + 1.5 * rag + 0.35 * (n3 - 0.5);
      coarse = clamp((1.0 - wheel) * (0.55 + 0.7 * n2) + 0.25 * n3 + 0.6 * smoothstep(hw - 0.6, hw, ragged), 0.0, 1.0);
      vec3 fines = vec3(0.385, 0.36, 0.312) * (0.84 + 0.2 * n2 + 0.1 * n3) * chips;
      vec3 rubble = vec3(0.30, 0.278, 0.24) * (0.8 + 0.3 * n1) * stony.rgb;
      col = mix(fines, rubble, coarse);
      col = mix(col, earth * 1.25, 0.42 * smoothstep(0.5, 0.75, n3 * 0.7 + n2 * 0.3) + 0.12);
      col *= 1.0 + 0.1 * wheel;
      // Potholes: shallow, darker, damp in the bottom.
      vec2 cell = vec2(floor(s / 3.1), step(0.0, u));
      vec2 hole = vec2(fract(s / 3.1) * 3.1 - 0.7 - 1.7 * rdHash(cell + 3.0), at - 0.78 + 0.2 * (rdHash(cell + 9.0) - 0.5));
      float pit = 1.0 - smoothstep(0.55, 1.0, length(hole / vec2(0.42, 0.26)) + 1.3 * (n1 - 0.5) + 0.7 * (n2 - 0.5));
      pit *= step(0.62, rdHash(cell));
      col *= 1.0 - 0.15 * pit;
      // Channels washed across it, every now and then.
      float wash = 1.0 - smoothstep(0.03, 0.2 + py, abs(fract(s / 23.0 + 0.03 * u + 0.012 * n1) - 0.5) * 23.0);
      col = mix(col, rubble * 0.72, 0.7 * wash * (1.0 - smoothstep(0.1, 0.6, py)));
      coarse = max(coarse, 0.8 * wash);
      // Grass down the middle, in tufts, and creeping in from the sides.
      float tuft = n2 * 0.45 + n3 * 0.35 + 0.3 * n1;
      float grown = (1.0 - smoothstep(0.12, 0.44, at + rag)) * smoothstep(0.42, 0.62, tuft);
      // (The stones at the edge stand out of the grass.)
      float edge = ragged - 0.45 * close * (stony.a - 0.5);
      alpha = (1.0 - smoothstep(hw - 0.35 - soft, hw + 0.05 + soft, edge)) * (1.0 - 0.9 * grown);
      // A thin scatter of gravel in the grass beyond.
      alpha = max(alpha, 0.55 * close * smoothstep(0.58, 0.75, stony.a) * (1.0 - smoothstep(hw - 0.2, hw + 0.62, ragged)));
    } else if (kind > 0.5) {
      // Ruts worn across a meadow.
      float wheel = 1.0 - smoothstep(0.16, 0.42 + soft, abs(a - 0.78) + 1.2 * rag);
      col = earth;
      alpha = wheel * (0.45 + 0.5 * smoothstep(0.3, 0.7, n2));
    } else {
      // A footpath: earth trodden hard, stones and roots standing out of it,
      // wider and narrower as it goes.
      float narrow = 0.3 * (rdNoise(vec2(s / 6.0, 2.0)) - 0.4);
      coarse = clamp(0.35 + 0.8 * (n2 - 0.35), 0.0, 1.0);
      col = mix(mix(earth, gravel, 0.35), vec3(0.265, 0.235, 0.19) * stony.rgb, coarse);
      col *= 0.88 + 0.24 * n3;
      alpha = (1.0 - smoothstep(hw - 0.3 - soft, hw + 0.05 + soft, a + 1.5 * rag + narrow - 0.3 * close * (stony.a - 0.5))) * (0.7 + 0.3 * n2);
    }
    diffuseColor.rgb = col;
    rdTilt = clamp(mix(tarSlope * 0.0025, mix(chipSlope * (kind > 0.5 && kind < 1.5 ? 0.004 : 0.011), stonySlope * 0.03, coarse), loose), -0.8, 0.8);
    diffuseColor.a = alpha;
  }`;

// Snow on them, as traffic leaves it. How worn away it is (wear: 0 as it
// fell, 1 down to the road) goes by the kind of road: wheel tracks down to
// wet tarmac on a main one, packed and rutted snow on a lane or a farm
// track, a trodden line down a path, clean rails. What's pushed aside lies
// in ridges between and along the edges.
const WORN_SNOW = /* glsl */ `
          {
            float u = vRoad.x, a = abs(u), hw = vRoad.z;
            float kind = floor(vRoad.w + 0.01), paint = vRoad.w - kind;
            float across = max(length(vec2(dFdx(u), dFdy(u))), 1e-4);
            // (Tracks wander a little, and their edges crumble.)
            float wander = 0.3 * (snNoise(vec2(vRoad.y / 19.0, 3.0)) - 0.5);
            float crumble = 0.6 * snNoise(sp / 0.34 + 13.0) + 0.4 * snNoise(sp / 0.11 + 3.0) - 0.5, patchy = snNoise(sp / 3.1 + 17.0) - 0.5;
            float wear = 0.0, dirt = 0.0, ridge = 0.0, rut = 0.0;
            float soft = 0.1 + across;
            #define SMOOTH_TRACK(at, wide) (1.0 - smoothstep((wide) - 0.12, (wide) + 0.12 + across, abs(at)))
            #define TRACK(at, wide) (1.0 - smoothstep((wide) - soft, (wide) + soft, abs(at) + 0.2 * crumble + 0.12 * patchy))
            if (kind > 9.5 || (kind > 7.5 && kind < 8.5)) {
              // (A drain's water stays open: dark between its white banks.)
              if (kind < 9.0) wear = 1.4 * (1.0 - smoothstep(hw * 0.5, hw * 0.62 + soft, a + 0.5 * crumble + 0.5 * patchy));
            } else if (kind > 8.5) {
              wear = 0.0;
            } else if (kind > 6.5) {
              wear = 0.62 * TRACK(a - 0.86 + 0.3 * wander, 0.2) + 0.25 * patchy;
              dirt = 0.3;
            } else if (kind > 5.5 || kind < 0.5) {
              // Trodden along the middle.
              wear = 0.55 * (1.0 - smoothstep(0.1, 0.75 * hw + soft, a + wander * 0.6)) + 0.2 * patchy + 0.5 * crumble * (1.0 - smoothstep(0.3, hw, a));
              dirt = 0.25;
            } else if (kind > 4.5) {
              wear = 1.4 * TRACK(a - 0.7525, 0.045) * min(1.0, 0.09 / across + 0.25);
              ridge = 0.5 * SMOOTH_TRACK(a - 0.7525, 0.16);
            } else {
              bool main = kind > 3.5;
              float lane = (paint > 0.1 || (main && hw > 2.3) ? a - hw * 0.5 : u) + wander;
              float wheels = TRACK(abs(lane) - 0.78, main ? 0.27 : 0.22);
              rut = SMOOTH_TRACK(abs(lane) - 0.78, 0.24);
              // Slush thrown out of the tracks, and tyres that strayed.
              float strayed = 1.0 - smoothstep(0.35, 1.0 + across, abs(abs(lane) - 0.78) + 0.5 * crumble);
              float between = 1.0 - smoothstep(hw - 0.55, hw - 0.1 + soft, a + 0.4 * crumble);
              if (main) {
                wear = max((1.0 + 0.45 * patchy) * wheels, (0.4 + 0.3 * strayed + 0.5 * patchy) * between);
                dirt = (0.55 + 0.6 * strayed) * between;
              } else if (kind > 2.5) {
                wear = max((0.72 + 0.75 * patchy) * wheels, 0.3 * between);
                dirt = 0.4 * between;
              } else {
                wear = (0.5 + 0.35 * patchy) * wheels;
                dirt = 0.3 * wheels;
              }
              ridge = SMOOTH_TRACK(a - hw + 0.05, 0.2) * (main ? 0.9 : 0.4);
            }
            // Bare where it's worn right through; dusted roads soon clear.
            float deep = smoothstep(0.35, 1.0, snowHere);
            float gone = smoothstep(mix(0.3, 0.6, deep), mix(0.6, 1.0, deep), wear + 0.35 * crumble);
            // Wet, dark road under the tracks, with a film of slush on it.
            diffuseColor.rgb *= mix(1.0, 0.68, s * gone);
            s *= 1.0 - (0.9 + 0.12 * patchy) * gone;
            snowMask = s;
            float packed = clamp(wear * 1.5, 0.0, 1.0);
            vec3 slush = vec3(0.4, 0.385, 0.365) * (0.75 + 0.6 * snNoise(sp / 0.17 + 5.0) * (1.0 - smoothstep(0.05, 0.25, across)));
            snowCol *= mix(vec3(1.0), vec3(0.86, 0.88, 0.91), packed);
            snowCol = mix(snowCol, slush, clamp(dirt * packed * (1.0 + 0.9 * patchy + 0.8 * crumble), 0.0, 0.92));
            rdDepth = 0.09 * ridge - 0.07 * rut;
          }`;
// The sides of the ruts and ridges, for the light to catch.
const RUTS = /* glsl */ `
          {
            vec2 rx = dFdx(sp), ry = dFdy(sp);
            float det = rx.x * ry.y - rx.y * ry.x;
            float fine = 1.0 - smoothstep(0.02, 0.07, max(length(rx), length(ry)));
            if (fine > 0.0 && abs(det) > 1e-9) {
              float hx = dFdx(rdDepth), hy = dFdy(rdDepth);
              vec2 g = clamp(vec2(hx * ry.y - hy * rx.y, hy * rx.x - hx * ry.x) / det, -0.4, 0.4);
              vec3 tip = mat3(viewMatrix) * vec3(-g.x, 0.0, -g.y) * fine * smoothstep(0.0, 0.5, snowHere);
              normal = normalize(normal + tip - normal * dot(tip, normal));
            }
          }`;

function roadMaterial() {
  const mat = new MeshLambertMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.scans = scanUniform();
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 road; varying vec4 vRoad; varying vec2 vRoadAt;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoad = road; vRoadAt = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying vec4 vRoad; varying vec2 vRoadAt;
        float rdHash(vec2 p) {
          vec3 q = fract(vec3(p.xyx) * 0.1031);
          q += dot(q, q.yzx + 33.33);
          return fract((q.x + q.y) * q.z);
        }
        float rdNoise(vec2 p) {
          vec2 i = floor(p), f = p - i;
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(rdHash(i), rdHash(i + vec2(1.0, 0.0)), f.x), mix(rdHash(i + vec2(0.0, 1.0)), rdHash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        #define SCAN_ASPHALT ${SCAN.asphalt}.0
        #define SCAN_GRAVEL ${SCAN.gravel}.0
        #define SCAN_TRAIL ${SCAN.trail}.0
        ${SCAN_GLSL}
        vec2 rdTilt = vec2(0.0);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal = scanTilt(normal, viewMatrix[0].xyz, viewMatrix[2].xyz, rdTilt, 1.0);`)
      .replace('#include <map_fragment>', SURFACE);
  };
  mat.customProgramCacheKey = () => (LOCATION.data?.ski ? 'roads|ski' : 'roads');
  const snowy = addSnowCover(addCloudShadows(mat), { sparkle: true });
  const lying = snowy.onBeforeCompile;
  snowy.onBeforeCompile = (shader, renderer) => {
    lying(shader, renderer);
    if (!shader.fragmentShader.includes(FIELD_SNOW)) throw new Error('roads: the snow shader has changed');
    shader.fragmentShader = shader.fragmentShader
      .replace(FIELD_SNOW, () => (LOCATION.data?.ski ? '' : `float rdDepth = 0.0;\n${WORN_SNOW}\n${FIELD_SNOW}\n${RUTS}`));
    // (On the ski slopes nobody drives in the winter: they lie under the snow
    // of the pistes, which is the ground's to draw.)
    if (LOCATION.data?.ski) {
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', 'diffuseColor.a *= 1.0 - snowMask;\n#include <opaque_fragment>');
    }
  };
  return addLandingShadows(snowy);
}

/** The railway's masts and its contact wire. */
function overhead(rails) {
  const s = new Solids();
  const grey = '#7d8488';
  for (const pts of rails) {
    let left = 25;
    let last = null;
    for (let i = 2; i < pts.length; i += 2) {
      const [ax, az, bx, bz] = pts.slice(i - 2, i + 2);
      const l = Math.hypot(bx - ax, bz - az);
      if (Math.max(Math.abs(ax), Math.abs(az)) > 1050) { last = null; continue; }
      for (; left < l; left += 58) {
        const x = ax + ((bx - ax) * left) / l;
        const z = az + ((bz - az) * left) / l;
        const [nx, nz] = [(bz - az) / l, -(bx - ax) / l];
        const y = heightAt(x, z);
        const at = (o, h) => [x + nx * o, y + h, z + nz * o];
        s.bar([at(3.1, 0)[0], heightAt(at(3.1, 0)[0], at(3.1, 0)[2]) - 0.3, at(3.1, 0)[2]], at(3.1, 7.4), 0.15, grey, 8, 0.1);
        s.bar(at(3.1, 7), at(0, 6.9), 0.035, grey, 5).bar(at(3.1, 5.7), at(0, 6.9), 0.03, grey, 5).bar(at(3.1, 5.8), at(-0.2, 5.55), 0.03, grey, 5);
        const next = [at(0, 6.9), at(0, 5.5)];
        // The carrying wire sags between masts; the contact wire doesn't.
        if (last) {
          s.bar(last[1], next[1], 0.012, '#3b3230', 3);
          for (let k = 1, a = last[0]; k <= 6; k++) {
            const f = k / 6;
            const b = last[0].map((v, j) => v + (next[0][j] - v) * f - (j === 1 ? 4 * 0.9 * f * (1 - f) : 0));
            s.bar(a, b, 0.012, '#3b3230', 3);
            a = b;
          }
        }
        last = next;
      }
      left -= l;
    }
  }
  const m = new Mesh(s.geometry(), addSnowCover(addCloudShadows(new MeshLambertMaterial({ vertexColors: true })), { flatness: 0.8 }));
  m.castShadow = true;
  return m;
}

/** Everything, from the site's data. */
export function drawRoads({ roads, rail = [], courts = [] }) {
  const root = new Group();
  // Hard courts are ribbons too: along their middles.
  const hard = courts.map(({ pts: [ax, az, bx, bz, cx, cz, dx, dz] }) => ({
    pts: [(ax + dx) / 2, (az + dz) / 2, (bx + cx) / 2, (bz + cz) / 2], w: Math.hypot(dx - ax, dz - az), kind: 'court',
  }));
  const lines = roads.filter((r) => r.kind === 'line');
  const others = roads.filter((r) => r.kind !== 'line');
  const mesh = new Mesh(ribbons([...others, ...rail.map((pts) => ({ pts, w: 5, kind: 'rail' })), ...hard, ...lines]), roadMaterial());
  mesh.receiveShadow = true;
  mesh.renderOrder = LAYER.road;
  mesh.userData.kind = 'roads';
  root.add(inBlocks(mesh, 400));
  if (rail.length) root.add(overhead(rail));
  return root;
}
