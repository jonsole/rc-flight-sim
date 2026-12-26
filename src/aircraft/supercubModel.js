// The Super Cub's 3D model, made in code from the layout its flight model
// uses (supercub.js), with the named hinges and breakable groups that
// fileModel.js moves. White foam, black leading edges, grey cowl and a
// mountain range down each side; the markings are our own, not the maker's.
import { Group, Mesh, MeshStandardMaterial, Vector3, CylinderGeometry, BoxGeometry, SphereGeometry, LatheGeometry, Vector2, Shape, SplineCurve, ExtrudeGeometry, Color, Float32BufferAttribute } from 'three';
import { loft, naca } from './geom.js';
import { artwork } from './sportJetPaint.js';

const mm = (pts) => 'M' + pts.map(([x, y]) => `${x} ${y}`).join('L') + 'Z';

// Side art: millimetres, from the nose (x = 280) back, and down from y = 100.
const ART = { nose: 280, top: 100, w: 890, h: 200 };
function sideArt(colors, mirror) {
  return artwork(ART.w, ART.h, ({ c, path, rect, label }) => {
    const poly = (color, pts) => path(color, mm(pts.map(([x, y]) => [ART.nose - x, ART.top - y])));
    rect(colors.main, 0, 0, ART.w, ART.h);
    poly(colors.grey, [[281, 101], [281, -101], [258, -101], [252, -30], [232, 2], [200, 15], [145, 25], [145, 101]]);
    // Windscreen, and the cabin windows between white frames.
    poly(colors.dark, [[147, 27], [103, 2], [50, 80], [60, 101], [147, 101]]);
    path(colors.dark, `M${280 - 91} 97 L${280 - 50} 34 L${280 + 72} 41 Q${280 + 112} 62 ${280 + 112} 80 Q${280 + 108} 98 ${280 + 84} 98Z`);
    for (const [x, w] of [[24, 7], [-20, 4], [-60, 4]]) rect(colors.main, 280 - x - w / 2, 30, w, 70);
    // A dark sweep under the windows, running into the mountains.
    poly(colors.dark, [[88, -12], [-70, -10], [-128, -17], [-72, -26], [-108, -37], [-44, -39], [-74, -52], [-8, -49], [-32, -62], [38, -54], [70, -36]]);
    const ridge = [[-60, -38], [-84, -22], [-98, -24], [-122, 4], [-136, -1], [-150, 9], [-168, 8], [-196, 27], [-214, 23], [-232, 6], [-248, -3], [-262, 1], [-286, -9], [-318, -16], [-352, -14], [-380, 1], [-398, -9], [-420, -27], [-484, -47]];
    poly(colors.pale, [...ridge, [-484, -101], [-10, -101], [-10, -66]]);
    for (const crag of [
      [[-122, 4], [-150, 9], [-196, 27], [-214, 23], [-232, 6], [-222, 2], [-214, 9], [-204, -4], [-192, 8], [-184, -9], [-168, -2], [-156, -12], [-146, -1]],
      [[-248, -3], [-262, 1], [-286, -9], [-280, -13], [-268, -11], [-262, -20], [-254, -10]],
      [[-352, -14], [-380, 1], [-398, -9], [-420, -27], [-402, -21], [-392, -28], [-382, -13], [-370, -21]],
      [[-60, -38], [-84, -22], [-98, -24], [-90, -31], [-106, -44], [-84, -38], [-70, -50]],
    ]) poly(colors.grey, crag);
    // Cheat line, broken by the registration.
    poly(colors.dark, [[-96, -15], [-238, -18], [-238, -27], [-96, -24]]);
    poly(colors.dark, [[-392, -21], [-596, -19], [-596, -25], [-392, -30]]);
    c.lineJoin = 'round';
    label('N1300C', 280 + 315, 100 + 25, 146, 40, colors.main, mirror);
    label('N1300C', 280 + 315, 100 + 25, 138, 34, colors.dark, mirror);
  }, 2);
}

// The fin and rudder: a peak across the hinge. x -430 to -680, y 200 to -40.
const FIN = { nose: -430, top: 200, w: 250, h: 240 };
function finArt(colors) {
  return artwork(FIN.w, FIN.h, ({ path, rect }) => {
    const poly = (color, pts) => path(color, mm(pts.map(([x, y]) => [FIN.nose - x, FIN.top - y])));
    rect(colors.main, 0, 0, FIN.w, FIN.h);
    poly(colors.pale, [[-528, 62], [-560, 94], [-572, 88], [-598, 128], [-616, 104], [-626, 110], [-655, 62]]);
    poly(colors.dark, [[-560, 94], [-572, 88], [-598, 128], [-616, 104], [-608, 92], [-600, 100], [-592, 80], [-582, 92]]);
    poly(colors.dark, [[-430, 48], [-680, 48], [-680, 55], [-430, 55]]);
  }, 2);
}

export function superCubModel(g) {
  const root = new Group();
  const { colors } = g;
  const main = new Color(colors.main), black = new Color(colors.dark), grey = new Color(colors.grey);
  const std = (o) => new MeshStandardMaterial({ roughness: 0.55, ...o });
  const paint = std({ vertexColors: true });
  const white = std({ color: main });
  const dark = std({ color: black, roughness: 0.45 });
  const rubber = std({ color: '#1b1b1e', roughness: 0.92 });
  const steel = std({ color: '#aeb4bb', metalness: 0.6, roughness: 0.35 });
  const sides = [std({ map: sideArt(colors, false) }), std({ map: sideArt(colors, true) })];
  const fin = std({ map: finArt(colors) });
  const fins = [fin, fin];

  function group(parent, name, x = 0, y = 0, z = 0, axis = 'x') {
    const node = new Group();
    node.name = name;
    node.position.set(x, y, z);
    if (axis === 'z') node.rotation.y = -Math.PI / 2;
    if (axis === 'y') node.rotation.z = Math.PI / 2;
    parent.add(node);
    return node;
  }
  /** Add a shape given in body axes to a (possibly hinged) group. */
  function add(parent, geometry, material) {
    if (parent !== root) {
      geometry.translate(-parent.position.x, -parent.position.y, -parent.position.z);
      geometry.applyQuaternion(parent.quaternion.clone().invert());
    }
    const m = new Mesh(geometry, material);
    parent.add(m);
    return m;
  }
  function rod(parent, a, b, r, material) {
    const d = b.clone().sub(a);
    const geo = new CylinderGeometry(r, r, d.length(), 8);
    const m = new Mesh(geo, material);
    m.position.lerpVectors(a, b, 0.5).sub(parent.position);
    m.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), d.normalize());
    parent.add(m);
  }
  /** Lay side artwork on a shape: one picture for each side of the model. */
  function lay(geometry, A) {
    if (!geometry.index) geometry.setIndex([...geometry.attributes.position.array.keys()].slice(0, geometry.attributes.position.count));
    const pos = geometry.attributes.position;
    const uv = [];
    for (let i = 0; i < pos.count; i++) uv.push((A.nose - pos.getX(i) * 1000) / A.w, 1 - (A.top - pos.getY(i) * 1000) / A.h);
    geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
    const idx = geometry.index.array;
    const half = [[], []];
    for (let i = 0; i < idx.length; i += 3) {
      const [a, b, c] = [idx[i], idx[i + 1], idx[i + 2]];
      half[pos.getZ(a) + pos.getZ(b) + pos.getZ(c) > 0 ? 1 : 0].push(a, b, c);
    }
    geometry.setIndex([...half[0], ...half[1]]);
    geometry.clearGroups();
    geometry.addGroup(0, half[0].length, 0);
    geometry.addGroup(half[0].length, half[1].length, 1);
    return geometry;
  }
  /** A rounded box section across the body at x. */
  function section(x, hw, bottom, top, r, z = 0) {
    const ring = [];
    const R = Math.min(r, hw, (top - bottom) / 2);
    for (const [cz, cy, a0] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) {
      for (let i = 0; i < 6; i++) {
        const a = (a0 + i / 5) * Math.PI / 2;
        ring.push(new Vector3(x, (cy > 0 ? top - R : bottom + R) + R * Math.sin(a), z + cz * (hw - R) + R * Math.cos(a)));
      }
    }
    return ring;
  }

  // --- Fuselage, cowl, spinner ---
  add(root, lay(loft(g.fuselage.map((s) => section(...s))), ART), sides);
  for (const side of [-1, 1]) {
    // The dummy cylinders' housings either side of the cowl, and their slot.
    add(root, loft([[0.243, 0.006, -0.05, -0.012], [0.234, 0.012, -0.058, 0.001], [0.17, 0.013, -0.064, 0.008], [0.152, 0.009, -0.06, 0.004]]
      .map(([x, hw, b, t]) => section(x, hw, b, t, 0.008, side * 0.045))), white);
    add(root, new BoxGeometry(0.05, 0.008, 0.002).translate(0.205, -0.004, side * 0.0578), dark);
    add(root, new SphereGeometry(1, 16, 10).scale(0.006, 0.011, 0.012).translate(0.268, -0.006, side * 0.0265), dark);
  }
  const prop = group(root, 'prop', g.prop.x, g.prop.y);
  const spin = new LatheGeometry([[0, 0.04], [0.004, 0.037], [0.011, 0.025], [0.017, 0.011], [0.0205, -0.003], [0.021, -0.011], [0, -0.011]].map(([r, y]) => new Vector2(r, y)), 28);
  spin.rotateZ(-Math.PI / 2);
  prop.add(new Mesh(spin, std({ color: black, roughness: 0.22, side: 2 })));

  // --- Wing ---
  const base = g.wingY + 0.0105;
  const upper = (b, end) => [[end, 0], [0.75, 0], [0.6, 0], [0.45, 0], [0.34, 0], [b + 0.044, 0], [b + 0.042, 2], [b + 0.027, 2], [b + 0.025, 0], [b + 0.002, 0], [b, 1], [b * 0.55, 1], [b * 0.27, 1], [b * 0.1, 1], [b * 0.03, 1], [0, 1]];
  const lower = (end) => [[0.004, 1], [0.014, 1], [0.03, 1], [0.033, 0], [0.09, 0], [0.22, 0], [0.42, 0], [0.62, 0], [end, 0]];
  const shades = [main, black, grey];
  function wingSkin(parent, zs, side, end) {
    const keys = [];
    const rings = zs.map((z) => {
      const le = g.leAt(z);
      const chord = Math.max(0.004, le - g.teAt(z));
      const b = Math.min(0.28, 0.036 / chord);
      const top = upper(b, end);
      const bottom = lower(end);
      keys.push([...top, ...bottom].map((p) => p[1]));
      return [...top.map(([f]) => [f, naca(f, g.thickness, 0.035).upper]), ...bottom.map(([f]) => [f, naca(f, g.thickness, 0.035).lower])]
        .map(([f, y]) => new Vector3(le - f * chord, base + y * chord, side * z));
    });
    add(parent, loft(rings, { color: (_, i, j) => shades[keys[i][j]] }), paint);
  }
  const hingeX = g.leAt(0) - g.hinge * g.chord;
  function flapPanel(parent, name, side, [z0, z1]) {
    const node = group(parent, name, hingeX, base + 0.002, 0, 'z');
    const rings = [z0 + 0.0015, 0.5 * (z0 + z1), Math.min(z1, 0.5), z1 - 0.0015].sort((a, b) => a - b).map((z) => {
      const te = g.teAt(z);
      const at = (f) => naca(f, g.thickness, 0.035);
      const x = (f) => hingeX - 0.0012 - ((f - g.hinge) / (1 - g.hinge)) * (hingeX - te - 0.0012);
      const fs = [g.hinge, 0.88, 0.94, 1];
      return [...fs.map((f) => [x(f), at(f).upper]), ...fs.slice().reverse().map((f) => [x(f), at(f).lower - (f === 1 ? 0.004 : 0)])]
        .map(([px, y]) => new Vector3(px, base + y * g.chord, side * z));
    });
    add(node, loft(rings), white);
  }
  for (const side of [-1, 1]) {
    const S = side > 0 ? 'R' : 'L';
    const wing = group(root, `wing_${S}`);
    wingSkin(wing, [0.0, 0.25, 0.5, 0.55, 0.566], side, g.hinge);
    wingSkin(wing, [0.5662, 0.58, 0.595, 0.61, 0.623, 0.634, 0.642, 0.647, 0.6497], side, 1);
    // Behind the hinge over the cabin, where there's no flap.
    const at = (f, k) => naca(f, g.thickness, 0.035)[k];
    add(wing, loft([0, g.flap[0]].map((z) => [[g.hinge, 'upper'], [1, 'upper'], [1, 'lower'], [g.hinge, 'lower']]
      .map(([f, k]) => new Vector3(g.leAt(0) - f * g.chord, base + at(f, k) * g.chord, side * z)))), white);
    flapPanel(wing, `flap_${S}`, side, g.flap);
    flapPanel(wing, `aileron_${S}`, side, g.aileron);
    // V struts, with the little jury struts up to the wing.
    const foot = new Vector3(g.strut.front[0], g.strut.front[1], side * 0.046);
    for (const x of g.strut.top) {
      const head = new Vector3(x, g.wingY + 0.003, side * g.strut.z);
      rod(wing, foot, head, 0.0036, white);
      const mid = foot.clone().lerp(head, 0.62);
      rod(wing, mid, new Vector3(mid.x, g.wingY + 0.004, mid.z), 0.0018, white);
    }
    // Servo horns under the flap and aileron.
    for (const z of [0.17, 0.4]) rod(wing, new Vector3(-0.07, g.wingY - 0.002, side * z), new Vector3(hingeX - 0.004, g.wingY - 0.006, side * z), 0.0011, steel);
  }

  // --- Tail ---
  const tail = group(root, 'tail');
  /** A flat foam part from its outline, in the side view (or, laid flat, from above). */
  function plate(parent, pts, thick, material, { flat = false, y = 0, art = null } = {}) {
    const bevel = thick * 0.32;
    const geo = new ExtrudeGeometry(new Shape(pts.map(([a, b]) => new Vector2(a, b))), { depth: thick - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: 0.0012, bevelOffset: -0.0012, bevelSegments: 2 });
    geo.translate(0, 0, -(thick / 2 - bevel));
    if (flat) geo.rotateX(Math.PI / 2).translate(0, y, 0);
    add(parent, art ? lay(geo, art) : geo, material);
  }
  // (Smooth curves through the measured points.)
  const curve = (pts) => new SplineCurve(pts.map(([x, y]) => new Vector2(x, y))).getPoints(pts.length * 4).map((p) => [p.x, p.y]);
  plate(tail, [...curve(g.fin), [g.rudderX + 0.001, -0.025], [-0.44, -0.02]], 0.009, fins, { art: FIN });
  const rudder = group(tail, 'rudder', g.rudderX, 0, 0, 'y');
  plate(rudder, curve(g.rudder), 0.008, fins, { art: FIN });
  const T = g.tail;
  const steps = Array.from({ length: 15 }, (_, i) => i / 14);
  const le = steps.map((t) => [T.hingeX + (T.leX - T.hingeX) * Math.cos(t * Math.PI / 2) ** 0.75, T.half * Math.sin(t * Math.PI / 2)]);
  const te = steps.map((t) => 0.036 + (T.half - 0.036) * Math.sin(t * Math.PI / 2)).map((z) => [T.hingeX + (T.teX - T.hingeX) * (1 - (z / T.half) ** 3) ** 0.55, z]);
  const elevator = group(tail, 'elevator', T.hingeX, T.y, 0, 'z');
  for (const side of [-1, 1]) {
    const m = ([x, z]) => [x, side * z];
    plate(tail, [[T.leX, 0], ...le, [T.hingeX, T.half], [T.hingeX, 0]].map(m), 0.009, white, { flat: true, y: T.y });
    plate(elevator, [[T.hingeX - 0.001, 0.01], [T.hingeX - 0.001, T.half - 0.002], ...te.slice(0, -1).reverse(), [T.hingeX - 0.045, 0.024], [T.hingeX - 0.025, 0.014]].map(m), 0.0075, white, { flat: true, y: T.y });
  }

  // --- Undercarriage: sprung wire tripods and balloon tyres ---
  const W = g.wheel;
  const tyre = [[0.027, 0.4], [0.036, 0.47], [0.046, 0.49], [0.054, 0.42], [0.0585, 0.27], [0.06, 0.1], [0.06, -0.1], [0.0585, -0.27], [0.054, -0.42], [0.046, -0.49], [0.036, -0.47], [0.027, -0.4]];
  for (const side of [-1, 1]) {
    const S = side > 0 ? 'R' : 'L';
    const gear = group(root, `gear_${S}`);
    const axle = new Vector3(W.x, W.y, side * (W.z - W.width * 0.55));
    for (const x of [0.083, 0.014]) rod(gear, new Vector3(x, -0.08, side * 0.043), axle, 0.0024, steel);
    const knot = new Vector3(0.055, -0.108, 0);
    rod(gear, knot, axle, 0.0018, steel);
    rod(gear, knot, knot.clone().lerp(axle, 0.3), 0.0048, steel); // the spring
    rod(gear, knot, new Vector3(0.055, -0.08, side * 0.02), 0.0018, steel);
    rod(gear, axle, new Vector3(W.x, W.y, side * (W.z + W.width * 0.3)), 0.003, steel);
    const wheel = group(gear, `wheel_${S}`, W.x, W.y, side * W.z, 'z');
    const tread = new LatheGeometry(tyre.map(([r, w]) => new Vector2(r * (W.radius / 0.06), w * W.width)), 32);
    tread.rotateZ(Math.PI / 2);
    wheel.add(new Mesh(tread, std({ color: '#1b1b1e', roughness: 0.92, side: 2 })));
    const hub = new Mesh(new CylinderGeometry(0.0275, 0.0275, W.width * 0.72, 24), white);
    hub.rotation.z = Math.PI / 2;
    wheel.add(hub);
    const cap = new Mesh(new CylinderGeometry(0.008, 0.008, W.width * 0.9, 12), steel);
    cap.rotation.z = Math.PI / 2;
    wheel.add(cap);
  }
  const TW = g.tailWheel;
  const px = -0.606;
  const steer = group(tail, 'tailwheel', px, -0.03, 0, 'y');
  // (In this group's own axes x is up and y is aft.)
  const spot = new Vector3(TW.y + 0.03, -(TW.x - px), 0);
  const leg = new Vector3(spot.x, spot.y, 0);
  const wire = new Mesh(new CylinderGeometry(0.0015, 0.0015, leg.length(), 8), steel);
  wire.position.copy(leg).multiplyScalar(0.5);
  wire.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), leg.clone().normalize());
  steer.add(wire);
  for (const [r, w, mat] of [[TW.radius, 0.01, rubber], [0.007, 0.0115, white]]) {
    const m = new Mesh(new CylinderGeometry(r, r, w, 20), mat);
    m.rotation.x = Math.PI / 2;
    m.position.copy(spot);
    steer.add(m);
  }
  return root;
}
