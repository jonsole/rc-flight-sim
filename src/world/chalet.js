// Alpine huts and lift buildings (Reiteralm): a rendered or stone ground
// floor, weathered timber above, shuttered windows, a balcony along the
// front under a low roof that reaches well out over the walls. On the baked
// footprint and heights (src/sim/buildings.js), with the ridge along it.
import { surface as S } from './facades.js';

// (Tints on the timber's own brown: weathered silver-grey to honey.)
const TIMBER = [0xd8d2c4, 0xbfa88c, 0xe6cfae, 0x9d8b78];
const RENDER = [0xfaf3e4, 0xf0e6d2, 0xe9e4da];
const ROOF = [0x5b4a3f, 0x4a4643, 0x6a5342];

export function drawChalet(b, quad, tri, rnd) {
  const g = b.gable;
  if (!g) return false;
  const p = (u, y, v) => [g.cx + g.ax * u - g.az * v, y, g.cz + g.az * u + g.ax * v];
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const L = g.halfL;
  const W = g.halfW;
  const works = b.kind === 'station';
  const timber = works ? 0xb9bfc2 : pick(TIMBER);
  const render = works ? 0xe3e6e7 : pick(RENDER);
  const board = works ? S.metal : S.timber;
  const floor = Math.min(b.eave - 0.4, b.y0 + 3.1); // top of the ground floor
  const slope = (b.ridge - b.eave) / W;

  // A wall between two corners, in render below and timber above.
  const wall = (u0, v0, u1, v1) => {
    const len = Math.hypot(u1 - u0, v1 - v0);
    const face = (y0, y1, colour, layer, nx, ny, out = 0, s0 = 0, s1 = 1) => {
      // (`out`: that far off the wall, s0..s1: along it.)
      const nu = (v1 - v0) / len * out;
      const nv = -(u1 - u0) / len * out;
      const at = (s, y) => p(u0 + (u1 - u0) * s + nu, y, v0 + (v1 - v0) * s + nv);
      quad(at(s0, y0), at(s1, y0), at(s1, y1), at(s0, y1), colour, layer, nx, ny);
    };
    face(b.y0, floor, render, works ? S.render : S.plain, Math.max(1, Math.round(len / 3.4)), 1);
    face(floor, b.eave, timber, board, Math.max(1, Math.round(len / 2.2)), Math.max(1, Math.round((b.eave - floor) / 2.4)));
    if (works) return;
    // Windows with open shutters, a row to each floor.
    const n = Math.max(1, Math.floor(len / 2.9));
    for (let y = b.y0 + 1.25; y + 1.3 < b.eave; y += 2.75) {
      for (let i = 0; i < n; i++) {
        const mid = (i + 0.5) / n;
        const w = 0.52 / len;
        face(y, y + 1.25, 0xffffff, S.glazing, 1, 1, 0.06, mid - w, mid + w);
        for (const side of [-1, 1]) {
          const a = mid + side * (w + 0.29 / len);
          face(y, y + 1.25, y < floor ? 0x3f6b46 : 0x7a2f24, S.shutter, 1, 1, 0.05, a - 0.25 / len, a + 0.25 / len);
        }
      }
    }
  };
  wall(-L, -W, L, -W);
  wall(L, -W, L, W);
  wall(L, W, -L, W);
  wall(-L, W, -L, -W);
  // Gables.
  for (const u of [-L, L]) {
    tri(p(u, b.eave, -W), p(u, b.eave, W), p(u, b.ridge, 0), timber, board, [0, 0, W, 0, W / 2, -(b.ridge - b.eave) / 2.4]);
    if (!works && b.ridge - b.eave > 1.7) {
      const o = Math.sign(u) * 0.06;
      quad(p(u + o, b.eave - 0.15, -0.5), p(u + o, b.eave - 0.15, 0.5), p(u + o, b.eave + 0.95, 0.5), p(u + o, b.eave + 0.95, -0.5), 0xffffff, S.glazing);
    }
  }
  // Balconies across both gable ends' upper floor.
  if (!works && b.eave - floor > 1.6) {
    for (const e of [-1, 1]) {
      const u = e * L;
      const o = e * (L + 1.15);
      const y = floor + 0.05;
      quad(p(u, y, -W), p(u, y, W), p(o, y, W), p(o, y, -W), 0x6b4528);
      quad(p(u, y - 0.16, -W), p(u, y - 0.16, W), p(o, y - 0.16, W), p(o, y - 0.16, -W), 0x4d311d);
      quad(p(o, y - 0.16, -W), p(o, y - 0.16, W), p(o, y + 0.95, W), p(o, y + 0.95, -W), 0xd9c3a2, S.timber, Math.round(W * 1.6), 1);
      for (const v of [-W, W]) quad(p(u, y - 0.16, v), p(o, y - 0.16, v), p(o, y + 0.95, v), p(u, y + 0.95, v), 0xd9c3a2, S.timber, 1, 1);
    }
  }
  // The roof: two thick slabs, out over the walls.
  const out = works ? 0.5 : 1.25;
  const end = works ? 0.6 : 1.6;
  const roof = works ? 0x8d989e : pick(ROOF);
  const thick = 0.24;
  const eaveY = b.eave - slope * out;
  for (const side of [-1, 1]) {
    const v = side * (W + out);
    const low = (u) => p(u, eaveY + thick, v);
    const high = (u) => p(u, b.ridge + thick, 0);
    quad(low(-L - end), low(L + end), high(L + end), high(-L - end), roof, works ? S.seam : S.tile, L, W / 2);
    // Underside, eaves board and bargeboards.
    quad(p(-L - end, eaveY, v), p(L + end, eaveY, v), p(L + end, b.ridge, 0), p(-L - end, b.ridge, 0), works ? 0x9aa3a8 : 0xa08a72, works ? S.plain : S.timber, L, W);
    quad(p(-L - end, eaveY, v), p(L + end, eaveY, v), low(L + end), low(-L - end), works ? 0xb9c1c5 : 0x4c301c);
    for (const e of [-L - end, L + end]) quad(p(e, eaveY - 0.05, v), p(e, b.ridge - 0.05, 0), p(e, b.ridge + thick, 0), p(e, eaveY + thick, v), works ? 0xb9c1c5 : 0x4c301c);
  }
  // A chimney.
  if (!works) {
    const u = L * 0.35;
    const v = W * 0.3;
    const y0 = b.ridge - slope * v;
    const y1 = b.ridge + 1;
    const box = [[u - 0.4, v - 0.35], [u + 0.4, v - 0.35], [u + 0.4, v + 0.35], [u - 0.4, v + 0.35]];
    box.forEach(([a, c], i) => {
      const [d, e] = box[(i + 1) % 4];
      quad(p(a, y0, c), p(d, y0, e), p(d, y1, e), p(a, y1, c), 0xe6ddcd);
    });
    quad(...box.map(([a, c]) => p(a + Math.sign(a - u) * 0.1, y1, c + Math.sign(c - v) * 0.1)), 0x3c3a38);
  }
  return true;
}

/**
 * A kozolec, the Slovene hayrack: rows of oak posts with bars between them for
 * the hay to dry on, open all round, under a shingled roof.
 */
export function drawHayrack(b, quad) {
  const g = b.gable;
  if (!g) return false;
  const p = (u, y, v) => [g.cx + g.ax * u - g.az * v, y, g.cz + g.az * u + g.ax * v];
  const box = (u0, u1, y0, y1, v0, v1, colour) => {
    const ring = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    ring.forEach(([a, c], i) => {
      const [d, e] = ring[(i + 1) % 4];
      quad(p(a, y0, c), p(d, y0, e), p(d, y1, e), p(a, y1, c), colour);
    });
    quad(...ring.map(([a, c]) => p(a, y1, c)), colour);
  };
  const L = g.halfL;
  const W = g.halfW;
  const n = Math.max(2, Math.round((2 * L) / 3.6));
  for (const v of [-W + 0.2, W - 0.2]) {
    for (let i = 0; i <= n; i++) {
      const u = -L + 0.2 + ((2 * L - 0.4) * i) / n;
      box(u - 0.13, u + 0.13, b.y0, b.eave, v - 0.13, v + 0.13, 0x6f5c48);
    }
    for (let y = b.y0 + 0.9; y < b.eave - 0.2; y += 0.55) box(-L + 0.2, L - 0.2, y, y + 0.09, v - 0.05, v + 0.05, 0x8a7760);
    box(-L, L, b.eave - 0.2, b.eave, v - 0.1, v + 0.1, 0x5b4835);
  }
  const slope = (b.ridge - b.eave) / W;
  const [out, end, thick] = [0.7, 0.6, 0.18];
  const low = b.eave - slope * out;
  for (const side of [-1, 1]) {
    const v = side * (W + out);
    quad(p(-L - end, low + thick, v), p(L + end, low + thick, v), p(L + end, b.ridge + thick, 0), p(-L - end, b.ridge + thick, 0), 0x5b4a3f, S.tile, L, W / 2);
    quad(p(-L - end, low, v), p(L + end, low, v), p(L + end, b.ridge, 0), p(-L - end, b.ridge, 0), 0x6b5642, S.timber, L, W);
    quad(p(-L - end, low, v), p(L + end, low, v), p(L + end, low + thick, v), p(-L - end, low + thick, v), 0x4c3826);
    for (const u of [-L - end, L + end]) quad(p(u, low, v), p(u, b.ridge, 0), p(u, b.ridge + thick, 0), p(u, low + thick, v), 0x4c3826);
    // Boarded gables, down to the eaves.
    for (const u of [-L, L]) quad(p(u, b.eave, side * W), p(u, b.eave, 0), p(u, b.ridge, 0), p(u, b.eave, side * W), 0x8a7258, S.timber, W, 1);
  }
  return true;
}

/** A small timber barn or shed: weathered boards on a low stone footing, a plank door and a tiled roof. */
export function drawBarn(b, quad, tri, rnd) {
  const g = b.gable;
  if (!g) return false;
  const p = (u, y, v) => [g.cx + g.ax * u - g.az * v, y, g.cz + g.az * u + g.ax * v];
  const L = g.halfL;
  const W = g.halfW;
  const timber = TIMBER[Math.floor(rnd() * TIMBER.length)];
  const roof = ROOF[Math.floor(rnd() * ROOF.length)];
  const foot = Math.min(b.eave - 0.8, b.y0 + 0.8);
  const ring = [[-L, -W], [L, -W], [L, W], [-L, W]];
  ring.forEach(([a, c], i) => {
    const [d, e] = ring[(i + 1) % 4];
    const len = Math.hypot(d - a, e - c);
    quad(p(a, b.y0, c), p(d, b.y0, e), p(d, foot, e), p(a, foot, c), 0xb3aa9b);
    quad(p(a, foot, c), p(d, foot, e), p(d, b.eave, e), p(a, b.eave, c), timber, S.timber, Math.max(1, Math.round(len / 2.2)), 1);
  });
  for (const u of [-L, L]) tri(p(u, b.eave, -W), p(u, b.eave, W), p(u, b.ridge, 0), timber, S.timber, [0, 0, W, 0, W / 2, -(b.ridge - b.eave) / 2.4]);
  const door = Math.min(0.8, W * 0.5);
  const top = Math.min(b.y0 + 2.4, b.eave - 0.1);
  quad(p(L + 0.05, b.y0, -door), p(L + 0.05, b.y0, door), p(L + 0.05, top, door), p(L + 0.05, top, -door), 0x7d6245, S.timber, 1, 1);
  const slope = (b.ridge - b.eave) / W;
  const [out, end, thick] = [0.45, 0.5, 0.14];
  const low = b.eave - slope * out;
  for (const side of [-1, 1]) {
    const v = side * (W + out);
    quad(p(-L - end, low + thick, v), p(L + end, low + thick, v), p(L + end, b.ridge + thick, 0), p(-L - end, b.ridge + thick, 0), roof, S.tile, L, W / 2);
    quad(p(-L - end, low, v), p(L + end, low, v), p(L + end, b.ridge, 0), p(-L - end, b.ridge, 0), 0x8a735c, S.timber, L, W);
    quad(p(-L - end, low, v), p(L + end, low, v), p(L + end, low + thick, v), p(-L - end, low + thick, v), 0x4c301c);
    for (const u of [-L - end, L + end]) quad(p(u, low, v), p(u, b.ridge, 0), p(u, b.ridge + thick, 0), p(u, low + thick, v), 0x4c301c);
  }
  return true;
}
