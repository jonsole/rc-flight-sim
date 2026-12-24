// Glocknerhof pits. Reference photographs and amenities list:
// https://glocknerhof.at/modellfliegen/flugplaetze/
// Each of the three structures is a single static batch, including furniture.
import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Mesh, MeshLambertMaterial } from 'three';
import { addFacades, surface as S } from './facades.js';
import { heightAt } from '../sim/terrain.js';

const tau = Math.PI * 2;
const steel = 0xaab4ba, dark = 0x313b44, ivory = 0xfffbee;

function batch(textured = false) {
  const bay = [], rise = [];
  const positions = [], colours = [];
  const tint = new Color();
  function tri(a, b, c, colour, layer = S.plain, uv = [0, 1, 1, 1, .5, 0]) {
    if (textured) {
      rise.push(a[1], b[1], c[1]);
      // Both triangles start on the same course. Stagger knots by course.
      const shift = layer === S.log ? (a[1] * 3.71) % 1 : 0;
      for (let i = 0; i < 3; i++) bay.push(uv[2*i] + shift, uv[2*i+1], layer);
    }
    positions.push(...a, ...b, ...c);
    tint.set(colour);
    for (let i = 0; i < 3; i++) colours.push(tint.r, tint.g, tint.b);
  }
  function quad(a, b, c, d, colour, layer, u = 1, v = 1) {
    tri(a, b, c, colour, layer, [0, v, u, v, u, 0]);
    tri(a, c, d, colour, layer, [0, v, u, 0, 0, 0]);
  }
  // Centred solid, for posts, framing and furniture.
  function box(x, y, z, w, h, d, colour, layer) {
    const ring = y => [[x-w/2,y,z-d/2], [x+w/2,y,z-d/2], [x+w/2,y,z+d/2], [x-w/2,y,z+d/2]];
    const lo = ring(y - h/2), hi = ring(y + h/2);
    quad(...lo, colour);
    quad(...hi, colour);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const length = i % 2 ? d : w;
      quad(lo[i], lo[j], hi[j], hi[i], colour, layer, layer === S.log ? length / 2.7 : 1);
    }
  }
  function mesh(x = 0, y = 0, z = 0) {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(positions, 3));
    g.setAttribute('color', new Float32BufferAttribute(colours, 3));
    g.computeVertexNormals();
    const m = new Mesh(g, new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }));
    if (textured) {
      g.setAttribute('bay', new Float32BufferAttribute(bay, 3));
      g.setAttribute('rise', new Float32BufferAttribute(rise, 1));
      addFacades(m.material);
    }
    m.position.set(x, y, z);
    return m;
  }
  return { tri, quad, box, mesh };
}

export function fieldCabin({ x, z, w, d, wall, ridge }) {
  const { tri, quad, box, mesh } = batch(true);
  const timber = 0xb66d32, trim = 0x633517, pane = 0x334f60;
  const front = -d / 2, end = w / 2;
  // Interlocking courses on a concrete plinth. The ground rises behind the hut.
  box(0, .18, 0, w+.12, .36, d+.12, 0x99968e);
  const step = (wall - .34) / 14;
  for (let i = 0; i < 14; i++) {
    const y = .34 + (i + .5) * step;
    const colour = [0xd6934d, 0xc07c3e, 0xc98544, 0xc47b36][i % 4];
    for (const s of [-1, 1]) {
      box(0, y, s*(d/2-.08), w+.36, step-.009, .16, colour, S.log);
      box(s*(end-.08), y, 0, .16, step-.009, i === 13 ? d : d+.36, colour, S.log);
    }
  }
  box(0, wall/2+.15, 0, w-.25, wall-.3, d-.25, trim);
  for (const s of [-1, 1]) {
    const edge = s * (d/2 + .52);
    const eave = wall - .52 * (ridge-wall) / (d/2);
    quad([-end-.48, ridge, 0], [end+.48, ridge, 0],
      [end+.48, eave, edge], [-end-.48, eave, edge], 0x74757a, S.tile, 3, 1.75);
    // Shadow lines between overlapping rows of slate.
    for (let j = 1; j < 14; j++) {
      const at = (x, t) => [x, ridge + (eave-ridge)*t + .012, edge*t];
      const t = j/14;
      quad(at(-end-.48,t), at(end+.48,t), at(end+.48,t+.011), at(-end-.48,t+.011), dark);
    }
    box(0, eave-.075, edge, w+.98, .16, .13, trim);
    tri([s*end,wall,front], [s*end,wall,-front], [s*end,ridge,0], timber, S.log, [0, 9, 2.5, 9, 1.25, 0]);
    for (const sign of [-1, 1]) {
      const u = sign*(end+.48);
      quad([u,ridge,0], [u,eave,edge], [u,eave-.16,edge], [u,ridge-.16,0], trim);
    }
  }
  box(0, ridge, 0, w+1, .1, .18, 0x747175);
  box(0, .21, front-.47, 3.2, .28, .93, 0xb8b4a6);
  for (const s of [-1, 1]) {
    const u = s * .65;
    box(u, 1.34, front-.035, 1.19, 2.06, .08, trim);
    box(u, 1.33, front-.09, 1, 1.94, .06, 0x835233);
    box(u, 1.79, front-.13, .7, .65, .035, pane, S.pane);
    box(u, 1.33, front-.155, .2, .2, .02, ivory);
    box(u-s*.38, 1.16, front-.17, .14, .045, .08, steel);
    // Shuttered windows on the front and gable ends.
    for (const side of [false, true]) {
      function detail(a, y, b, width, height, depth, colour, layer) {
        if (side) box(s*(end+b), y, a, depth, height, width, colour, layer);
        else box(s*2.32+a, y, front-b, width, height, depth, colour, layer);
      }
      detail(0, 1.6, .035, 1.1, 1.16, .08, ivory);
      detail(0, 1.6, .083, .96, 1, .03, pane, S.pane);
      detail(0, 1.6, .106, .05, 1, .03, ivory);
      detail(0, 1.65, .106, .96, .05, .03, ivory);
      for (const q of [-1, 1]) detail(q*.79, 1.6, .045, .43, 1.16, .085, 0x46775d, S.shutter);
      detail(0, .99, .16, 1.28, .2, .34, trim);
      for (let k = -3; k <= 3; k++) detail(k*.17, 1.12+.04*(k%2), .24, .18, .15, .2, k%2 ? 0xb72631 : 0x46692e);
    }
  }
  return mesh(x, 0, z);
}

// The marquee is one steep sweep of fabric to the ground. Green wedges
// taper out partway up each white panel. The arched entrance faces the pits.
export function fieldMarquee({ x, z, r, wall, h, sides, colors }) {
  const { tri, quad, box, mesh } = batch();
  const [white, green] = colors;
  const apex = [0,h,0];
  const rim = (a, radius = r, y = wall) => [Math.sin(a)*radius, y, Math.cos(a)*radius];
  const angle = tau / sides;
  const mix = (a, b, t) => a.map((v, i) => v + (b[i]-v)*t);
  for (let i = 1; i < sides - 1; i++) {
    const a = rim(i*angle), b = rim((i+1)*angle);
    const tip = mix(mix(a,b,.5), apex, .65);
    tri(a, b, tip, green);
    tri(a, tip, apex, white);
    tri(tip, b, apex, white);
    quad(a, b, rim((i+1)*angle,r,0), rim(i*angle,r,0), dark);
    const tie = rim(i*angle, r+.48, .04);
    tri(a, tie, mix(a,b,.036), steel);
    box(tie[0], .09, tie[2], .08, .18, .08, dark);
  }
  // A small tensioned hood and dark piping around its edge.
  const arch = (t, dy) => {
    const u = t * 2 - 1;
    return [r*.5*u, wall + 2.72*Math.sqrt(1-u*u) + dy, r*Math.cos(angle) + .8*(1-u*u)];
  };
  for (let i = 0; i < 16; i++) {
    const a = i/16, b = (i+1)/16;
    tri(apex, arch(a,0), arch(b,0), i < 3 || i > 12 ? green : white);
    quad(arch(a,0), arch(b,0), arch(b,-.09), arch(a,-.09), 0x236d46);
  }
  box(0, h/2, 0, .13, h, .13, steel);
  box(0, h+.02, 0, .39, .12, .39, dark);
  box(0, .04, 2.6, 6.5, .08, 7.6, 0xc7c2b5);
  box(0, .56, 1.55, 4, .96, .75, 0x774c2a);
  box(0, 1.07, 1.55, 4.16, .09, .86, ivory);
  // Drinks fridge and coffee machine behind the opening.
  box(-2.4, 1.07, 1.55, .8, 1.98, .78, 0x348649);
  box(-2.4, 1.11, 1.95, .68, 1.65, .02, 0x243e40);
  for (let i = 0; i < 4; i++) box(-2.4, .55+i*.34, 1.97, .65, .045, .02, steel);
  box(1.45, 1.43, 1.58, .68, .64, .52, dark);
  box(1.45, 1.34, 1.86, .48, .29, .05, steel);
  for (const s of [-1, 1]) {
    box(2*s, .78, 4, .85, .08, 2.35, ivory);
    for (const q of [-1, 1]) {
      box(2*s+.74*q, .48, 4, .35, .08, 2.35, 0x90562a);
      box(2*s, .42, 4+.86*q, .12, .7, .1, dark);
      box(2*s, .31, 4+.86*q, 1.66, .18, .1, dark);
    }
  }
  const m = mesh(x, heightAt(x,z), z);
  m.rotation.y = Math.PI * .75;
  return m;
}

export function assemblyArea({ stations, shade }) {
  const { tri, quad, box, mesh } = batch();
  for (const [index, { x, z }] of stations.entries()) {
    // Concrete paving, stainless workbench and lower shelf.
    box(x, .015, z+.34, 4.99, .06, 3.78, 0x827e74);
    for (let i = -2; i <= 2; i++) {
      for (let j = -1; j <= 1; j++) {
        box(x+i, .05, z+.34+j*1.26, .985, .018, 1.24, (i+j)%2 ? 0xd1cabb : 0xc8c2b3);
      }
    }
    box(x, .82, z, 2.2, .08, 1.1, 0xd4dbe1);
    box(x, .28, z, 2.06, .045, .92, steel);
    for (const s of [-1, 1]) {
      for (const q of [-1, 1]) box(x+s, .43, z+q*.46, .055, .75, .055, 0x687378);
    }
    box(x-.93, 1.03, z+.37, .14, .35, .21, dark);
    box(x-.93, 1.09, z+.25, .1, .1, .04, 0x3281c7);
    if (index % 3 !== 1) {
      box(x+.57, .95, z, .52, .18, .36, dark);
      box(x+.57, .99, z, .53, .025, .37, steel);
      box(x-.4, .42, z, .82, .23, .47, index % 2 ? 0x365772 : 0xc98c36);
    }
    const pole = z + .8;
    box(x, 1.3, pole, .067, 2.5, .067, steel);
    box(x, .11, pole, .54, .1, .54, dark);
    // A shallow, vented parasol with a scalloped skirt.
    const point = (i, radius, y) => [x + radius*Math.cos(i*tau/8), y, pole + radius*Math.sin(i*tau/8)];
    for (let i = 0; i < 8; i++) {
      const a = point(i,1.92,2.21), b = point(i+1,1.92,2.21);
      tri(a, b, [x,2.49,pole], index % 4 ? ivory : 0xf0e5c7);
      tri(point(i,.42,2.47), point(i+1,.42,2.47), [x,2.56,pole], ivory);
      tri(a, b, point(i+.5,1.77,2.13), 0xe7dabb);
    }
  }
  // The blue stretch canopy has four ground anchors and open arched sides.
  const { x, z, r, h } = shade;
  box(x, h/2, z, .09, h, .09, steel);
  const edge = t => {
    const a = t * tau / 4;
    const bend = Math.sqrt(Math.abs(Math.sin(2*a)));
    const radius = r * (1 - .42*bend);
    return [x + radius*Math.cos(a), 1.81*bend, z + radius*Math.sin(a)];
  };
  for (let i = 0; i < 48; i++) {
    tri(edge(i/12), edge((i+1)/12), [x,h,z], i % 12 < 6 ? 0x20b5dd : 0x1da8dc);
  }
  return mesh();
}
