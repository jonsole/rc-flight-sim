// Valley elevation and pool references: https://glocknerhof.at/hotel-glocknerhof/
// and https://glocknerhof.at/modellfliegen/flugplaetze/ . Dimensions estimated
// from the two baked footprints. Local +x runs along a wing, +z faces downhill.
import { surface as S } from './facades.js';

const cream = 0xfff6df, wood = 0x69351c, slate = 0x515562;

export function drawHotel(b, quad, tri) {
  const west = b.pts.length === 23;
  if (!west && b.pts.length !== 10) return false;
  const dx = b.x0 - (west ? -587.1 : -471.8);
  const dz = b.z0 - (west ? -599.2 : -620.8);
  function frame(x, z, angle) {
    const c = Math.cos(angle), s = Math.sin(angle);
    return (u, y, v) => [x + dx + u * c - v * s, y, z + dz + u * s + v * c];
  }

  function wing(p, w, depth, ridge, cross, bays, dormers = 0, terrace = false) {
    const eave = ridge - (cross ? 3.1 : 2.5);
    const base = eave - 9.3;
    const wall = (l, r, low, high, z, colour, layer, nx, ny) =>
      quad(p(l, low, z), p(r, low, z), p(r, high, z), p(l, high, z), colour, layer, nx, ny);
    const side = (x, back, front, low, high, colour, layer, nx, ny) =>
      quad(p(x, low, front), p(x, low, back), p(x, high, back), p(x, high, front), colour, layer, nx, ny);
    const deck = (y, reach, colour) =>
      quad(p(0, y, reach), p(w, y, reach), p(w, y, 0), p(0, y, 0), colour);

    wall(0, w, b.y0, base, 0, cream);
    wall(0, w, base, eave, 0, 0xffdb89, S.glazing, bays, 3);
    wall(0, w, b.y0, eave, -depth, cream, S.render, bays, 4);
    for (const x of [0, w]) {
      side(x, -depth, 0, b.y0, base, cream);
      side(x, -depth, 0, base, eave, cream, S.render, Math.round(depth / 4), 3);
    }
    if (terrace) {
      deck(base, 3.6, 0xd2bb96);
      wall(0, w, b.y0, base, 3.6, cream, S.arch, bays);
      for (const x of [0, w]) side(x, 0, 3.6, b.y0, base, cream, S.arch);
    }
    for (let i = 0; i < 3; i++) {
      const y = base + 3.1 * i;
      deck(y + .02, 1.55, wood);
      wall(0, w, y-.18, y+.05, 1.55, cream);
      wall(0, w, y+.05, y+1.08, 1.55, 0xffffff, S.rail, bays);
      for (const x of [0, w]) side(x, 0, 1.55, y-.18, y+1.08, wood);
    }
    for (let i = 0; i <= bays; i++) {
      const x = i * (w - .16) / bays;
      wall(x, x+.16, base, eave, 1.49, wood);
    }

    // A pair of roof planes, deep eaves and timber under each apex.
    function gable(left, right, front, back, low, high, transverse) {
      const point = transverse ? p : (x, y, z) => p(z, y, x);
      const mid = (left + right) / 2;
      for (const z of [front, back]) {
        tri(point(left, low, z), point(right, low, z), point(mid, high, z), 0xffffff, S.timber);
      }
      const f = front + (transverse ? .55 : 1), r = back - .9;
      for (const x of [left, right]) {
        quad(point(x, low, f), point(x, low, r), point(mid, high, r), point(mid, high, f),
          slate, S.seam, (f-r)/5, 1);
        quad(point(x, low-.27, f), point(x, low-.27, r), point(x, low, r), point(x, low, f), wood);
        for (const z of [f, r]) {
          quad(point(x, low-.27, z), point(mid, high-.27, z), point(mid, high, z), point(x, low, z), wood);
        }
      }
    }
    if (cross) {
      gable(-.9, w+.9, 1.6, -depth, eave, ridge, true);
      wall(w*.35, w*.65, eave+.12, eave+1.5, 1.61, cream, S.office);
    } else {
      gable(-depth-1, 2, w, 0, eave, ridge, false);
      const step = w / Math.max(1, dormers);
      for (let i = 0; i < dormers; i++) {
        const x = (i + .5) * step;
        const half = step * .43;
        gable(x-half, x+half, 2.1, -depth*.44, eave+.4, ridge+.24, true);
        wall(x-half, x+half, eave-.25, eave+.41, 2.1, wood);
        wall(x-half*.6, x+half*.6, eave+.06, eave+1.24, 2.13, cream, S.office);
      }
      if (dormers === 3) {
        const z = -depth*.4;
        for (const x of [w*.39, w*.6]) wall(x, x+.16, ridge-.7, ridge+.5, z, wood);
        // Use only the top fifth of the sign texture for square texels.
        const a = p(w*.35, ridge+.25, z+.02), b = p(w*.65, ridge+.25, z+.02);
        const c = p(w*.65, ridge+2.1, z+.02), d = p(w*.35, ridge+2.1, z+.02);
        tri(a, b, c, 0xffffff, S.hotel,[0, .2, 1, .2, 1, 0]);
        tri(a, c, d, 0xffffff, S.hotel,[0, .2, 1, 0, 0, 0]);
      }
    }
  }

  if (west) {
    wing(frame(-582, -555.5, -.29), 31, 19, b.ridge, false, 8, 0, true);
    wing(frame(-551.6, -562.2, -.29), 18, 24, b.ridge-.35, false, 5, 2, true);
    wing(frame(-541, -581.3, -.164), 32, 13, b.ridge-.1, false, 7, 3);
  } else {
    wing(frame(-465.3, -583.5, -.48), 12.7, 14, b.ridge, true, 4);
    wing(frame(-457.3, -593.2, -.48), 36.2, 12, b.ridge-.65, false, 8);
    pool(frame(-471, -567, -.38), b.y0-1.45, quad);
  }
  return true;
}

function pool(p, y, quad) {
  const slab = (w, d, h, colour) =>
    quad(p(-w, h, d), p(w, h, d), p(w, h, -d), p(-w, h, -d), colour);
  slab(9, 5, y, 0xf6e4c9);
  slab(7.6, 3.9, y+.06, 0x40cadd);
  quad(p(-9, y-4, 5), p(9, y-4, 5), p(9, y, 5), p(-9, y, 5), 0xe8ddcd);
  for (const x of [-9, 9]) quad(p(x, y-4, 5), p(x, y-4, -5), p(x, y, -5), p(x, y, 5), cream);
  quad(p(-9, y-4, -5), p(9, y-4, -5), p(9, y, -5), p(-9, y, -5), cream);
  // Curved yellow flume from the upper bank to the pool.
  let prev;
  for (let i = 0; i <= 24; i++) {
    const t = i / 24, a = t * Math.PI * 1.5;
    const edge = (r, h) => p(-4 + r*Math.cos(a), y+.3+3.6*t+h, -6+r*Math.sin(a));
    const next = [edge(3.6, .6), edge(3.6, 0), edge(2.1, 0), edge(2.1, .6)];
    if (prev) for (let j = 0; j < 3; j++) quad(prev[j], prev[j+1], next[j+1], next[j], 0xffcb10);
    if (i && i % 6 === 0) {
      const leg = (r, h) => p(-4 + r*Math.cos(a), h, -6+r*Math.sin(a));
      const top = y+.3+3.6*t;
      quad(leg(2.72, y-2), leg(2.98, y-2), leg(2.98, top), leg(2.72, top), slate);
      const brace = (x, h) => p(-4+2.85*Math.cos(a)+x*Math.sin(a), h, -6+2.85*Math.sin(a)-x*Math.cos(a));
      quad(brace(-.13, y-2), brace(.13, y-2), brace(.13, top), brace(-.13, top), slate);
    }
    prev = next;
  }
}
