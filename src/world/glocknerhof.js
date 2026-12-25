// Valley elevation and pool references: https://glocknerhof.at/hotel-glocknerhof/
// and https://glocknerhof.at/modellfliegen/flugplaetze/ . Dimensions estimated
// from the two baked footprints. Local +x runs along a wing, +z faces downhill.
import { surface as S } from './facades.js';

const cream = 0xfff6df, wood = 0x69351c, slate = 0x515562;

export function drawHotel(b, quad, tri, details) {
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
    // Deep reveals between balcony doors, with the glazing set back.
    const span = w / bays;
    for (let i = 0; i <= bays; i++) {
      const x = span * i, l = Math.max(0, x-span*.155), r = Math.min(w, x+span*.155);
      wall(l, r, base, eave, .22, 0xffdb89);
      for (const edge of [l,r]) side(edge, 0, .22, base, eave, wood);
    }
    for (let i = 0; i < 3; i++) {
      const y = base + 3.1 * i;
      deck(y + .02, 1.55, wood);
      wall(0, w, y-.18, y+.05, 1.55, cream);
      wall(0, w, y+.05, y+.34, 1.55, 0xe6c39c, S.timber, bays);
      wall(0, w, y+.94, y+1.08, 1.6, wood);
      quad(p(0,y+1.08,1.6),p(w,y+1.08,1.6),p(w,y+1.08,1.39),p(0,y+1.08,1.39),0xbd8051);
      // Projecting flower boxes. Crop the planted part of the original
      // railing texture and wrap it round the front of each wooden trough.
      for (let j = 0; j < bays; j++) {
        const l = (j+.16)*span, r = (j+.84)*span;
        const low = y+.39, high = y+.96;
        const a = p(l,low,1.95), c = p(r,high,1.95);
        tri(a,p(r,low,1.95),c,0xffffff,S.rail,[.07,.75,.93,.75,.93,.19]);
        tri(a,c,p(l,high,1.95),0xffffff,S.rail,[.07,.75,.93,.19,.07,.19]);
        for (const edge of [l,r]) side(edge,1.5,1.95,low,high,wood);
        quad(a,p(r,low,1.95),p(r,low,1.5),p(l,low,1.5),wood);
        quad(p(l,high,1.95),c,p(r,high,1.6),p(l,high,1.6),0x54712c);
      }
      for (const x of [0, w]) side(x, 0, 1.55, y-.18, y+1.08, wood);
    }
    for (let i = 0; i <= bays; i++) {
      const x = i * (w - .16) / bays;
      wall(x, x+.16, base, eave, 1.49, wood);
    }

    // Fine timberwork and roof furniture only on the approach.
    details?.add(b, put => {
      const origin = p(0,0,0), right = p(1,0,0);
      const box = (x,y,z,width,height,d,col) => {
        const [xx,yy,zz] = p(x,y,z);
        put(xx,yy,zz,right[0]-origin[0],right[2]-origin[2],width,height,d,col);
      };
      for (let i = 0; i < 3; i++) {
        const y = base + i*3.1;
        box(w/2,y-.15,1.61,w,.09,.13,wood);
        for (let j = 0; j < bays; j++) {
          for (let k = 0; k < 10; k++) {
            box((j+(k+.5)/10)*span,y+.64,1.5,.12,.68,.12,0x92502c);
          }
          for (const side of [.19,.81]) {
            box((j+side)*span,y+.31,1.71,.085,.19,.39,wood);
          }
        }
      }
      // Window ledges on the end walls, in the same bays as the render.
      const ends = Math.round(depth / 4);
      for (const x of [-.09,w+.09]) {
        for (let j = 0; j < ends; j++) {
          for (let k = 0; k < 3; k++) {
            box(x,base+3.1*k+.95,-depth*(j+.5)/ends,.29,.14,depth/ends*.6,cream);
          }
        }
      }
      // Framed dormer windows and deep bargeboards above the balconies.
      for (let i = 0; i < dormers; i++) {
        const step = w/dormers, mid = step*(i+.5), half = step*.43;
        const rise = ridge+.24 - (eave+.4);
        const pitch = Math.atan2(rise, half);
        for (const s of [-1,1]) {
          const [x,y,z] = p(mid+s*half*.5, eave+.4+rise*.5, 2.67);
          put(x,y,z,right[0]-origin[0],right[2]-origin[2],Math.hypot(half,rise)+.15,.22,.16,wood,-s*pitch);
        }
        box(mid,eave+.02,2.22,half*1.3,.14,.34,cream);
        for (const t of [-.59,-.2,.2,.59]) box(mid+t*half,eave+.65,2.17,.11,1.2,.13,wood);
      }
      for (const x of [.15,w-.15]) {
        box(x,(base+eave)/2,1.65,.14,eave-base,.15,slate);
      }
      if (cross) {
        box(w/2,ridge+.05,-depth/2, .35,.2,depth+3.1,slate);
      } else {
        box(w/2,eave-.12,1.97,w+.48,.18,.19,slate);
        box(w/2,ridge+.05,-depth/2,w+1.8,.2,.35,slate);
      }
      if (terrace && dormers) {
        // Small entrance canopy over the last pair of arches.
        const centre = w - span;
        box(centre,base-.55,4.92,span*2.1,.24,2.9,slate);
        box(centre,base-.73,6.3,span*2.13,.22,.16,wood);
        for (const sign of [-1,1]) {
          box(centre+sign*span*.93,(b.y0+base-.65)/2,6.1,.29,base-b.y0-.65,.29,wood);
        }
      }
      const chimney = w*.23;
      box(chimney,ridge+.35,-depth*.58,1.04,2.15,.87,cream);
      box(chimney,ridge+1.47,-depth*.58,1.26,.16,1.1,slate);
    });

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
        wall(x-half*.6, x+half*.6, eave+.06, eave+1.24, 2.13, cream, S.pane);
      }
      if (dormers === 3) {
        const z = -depth*.18;
        for (const x of [w*.39, w*.6]) wall(x, x+.16, eave, ridge+1.2, z, wood);
        // Use only the top fifth of the sign texture for square texels.
        const a = p(w*.35, ridge+.85, z+.02), b = p(w*.65, ridge+.85, z+.02);
        const c = p(w*.65, ridge+2.7, z+.02), d = p(w*.35, ridge+2.7, z+.02);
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
