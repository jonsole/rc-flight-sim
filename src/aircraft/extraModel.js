// The Extra 300's 3D model, made in code from the layout its flight model
// uses (extra.js), with the named hinges and breakable groups that
// fileModel.js moves. Yellow nose sweeping back into white, grey wings with
// white and black bars, and a striped underside to tell which way up it is.
// The markings are our own, not the maker's.
import { Group, Mesh, MeshStandardMaterial, Vector3, Quaternion, CylinderGeometry, BoxGeometry, SphereGeometry, LatheGeometry, Vector2, Shape, ExtrudeGeometry, Float32BufferAttribute } from 'three';
import { loft, naca } from './geom.js';
import { artwork } from './sportJetPaint.js';

const outline = (pts) => 'M' + pts.map(([x, y]) => `${x} ${y}`).join('L') + 'Z';

// Side art: millimetres back from x = 300 and down from y = 130.
const SIDE = { nose: 300, top: 130, w: 1100, h: 240 };
function sideArt(colors, mirror) {
  return artwork(SIDE.w, SIDE.h, ({ path, rect, label }) => {
    rect(colors.white, 0, 0, SIDE.w, SIDE.h);
    // Black under the tail, with a grey edge.
    path(colors.grey, 'M330 168C520 128 760 128 1100 118V240H330Z');
    path(colors.dark, 'M360 176C540 141 780 141 1100 132V240H360Z');
    // The yellow nose sweeps back under the cockpit to a point, edged in black.
    path(colors.dark, 'M0 0H372C330 60 330 96 452 108C560 118 640 150 700 196C560 182 420 200 330 240H0Z');
    path(colors.main, 'M0 0H352C312 60 312 104 440 118C530 128 590 150 632 178C520 176 410 190 318 240H0Z');
    // A thin white flash along the cowl.
    path(colors.white, 'M0 96C120 84 220 88 330 116C220 100 110 100 0 108Z');
    label('N308XT', 770, 100, 190, 42, colors.dark, mirror);
  }, 2);
}

// Fin and rudder: millimetres back from x = -600 and down from y = 260.
const FIN = { nose: -600, top: 260, w: 330, h: 320 };
function finArt(colors) {
  return artwork(FIN.w, FIN.h, ({ path, rect }) => {
    rect(colors.grey, 0, 0, FIN.w, FIN.h);
    path(colors.dark, 'M0 200L120 0H176L70 220V320H0Z');
    path(colors.white, 'M60 320L330 96V152L150 320Z');
    path(colors.main, 'M160 320L330 166V214L222 320Z');
    path(colors.dark, 'M232 320L330 224V320Z');
  }, 2);
}

// Wings from above and below: millimetres out from the middle, and back from x = 110.
const WING = { front: 110, w: 660, h: 370 };
const BARS = [[330, 58], [430, 34], [500, 16]]; // white bars across the outer wing
function wingArt(colors, top) {
  return artwork(WING.w, WING.h, ({ path, rect }) => {
    if (top) {
      rect(colors.grey, 0, 0, WING.w, WING.h);
      // White over the rear half, running out to the tip, between black lines.
      path(colors.dark, 'M0 150C160 150 300 120 660 120V370H0Z');
      path(colors.white, 'M0 164C170 164 310 134 660 134V370H0Z');
      for (const [z, w] of BARS) path(colors.dark, outline([[z, 134], [z + w, 134], [z + w - 70, 370], [z - 70, 370]]));
      path(colors.main, outline([[590, 0], [660, 0], [660, 370], [520, 370]]));
      path(colors.dark, outline([[578, 0], [590, 0], [520, 370], [508, 370]]));
      path(colors.dark, 'M0 0H78V370H0Z');
      path(colors.main, 'M0 0H70V370H0Z');
    } else {
      // Broad black and yellow bands: which way up it is, from the ground.
      rect(colors.main, 0, 0, WING.w, WING.h);
      for (let z = 150; z < WING.w; z += 220) path(colors.dark, outline([[z, 0], [z + 110, 0], [z + 70, 370], [z - 40, 370]]));
    }
  }, 2);
}

// Tailplane from above: out from the middle, back from x = -620.
const STAB = { front: -620, w: 260, h: 260 };
function stabArt(colors) {
  return artwork(STAB.w, STAB.h, ({ path, rect }) => {
    rect(colors.white, 0, 0, STAB.w, STAB.h);
    path(colors.grey, 'M0 0H260V96H0Z');
    path(colors.dark, 'M0 96H260V106H0Z');
    path(colors.dark, outline([[196, 0], [204, 0], [184, 260], [176, 260]]));
    path(colors.main, outline([[204, 0], [260, 0], [260, 260], [184, 260]]));
  }, 2);
}

export function extraModel(g) {
  const root = new Group();
  const { colors } = g;
  const std = (o) => new MeshStandardMaterial({ roughness: 0.45, ...o });
  const yellow = std({ color: colors.main });
  const dark = std({ color: colors.dark });
  const rubber = std({ color: '#1b1b1e', roughness: 0.92 });
  const steel = std({ color: '#aeb4bb', metalness: 0.6, roughness: 0.35 });
  const sides = [std({ map: sideArt(colors, false) }), std({ map: sideArt(colors, true) })];
  const finPaint = std({ map: finArt(colors) });
  const wingPaint = [std({ map: wingArt(colors, true) }), std({ map: wingArt(colors, false) })];
  const stabPaint = std({ map: stabArt(colors) });

  function group(parent, name, x = 0, y = 0, z = 0, turn = null) {
    const node = new Group();
    node.name = name;
    node.position.set(x, y, z);
    if (turn) node.quaternion.setFromUnitVectors(new Vector3(1, 0, 0), new Vector3(...turn).normalize());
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
    geo.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), d.clone().normalize()));
    geo.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
    add(parent, geo, material);
  }
  /** Lay artwork on a shape: `uv(x, y, z)` in mm on the picture, `second(...)` picks the other picture. */
  function lay(geometry, uv, second = null) {
    if (!geometry.index) geometry.setIndex([...Array(geometry.attributes.position.count).keys()]);
    const pos = geometry.attributes.position;
    const out = [];
    for (let i = 0; i < pos.count; i++) out.push(...uv(pos.getX(i) * 1000, pos.getY(i) * 1000, pos.getZ(i) * 1000));
    geometry.setAttribute('uv', new Float32BufferAttribute(out, 2));
    geometry.clearGroups();
    if (!second) return geometry;
    const idx = geometry.index.array;
    const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
    const half = [[], []];
    for (let i = 0; i < idx.length; i += 3) {
      a.fromBufferAttribute(pos, idx[i]); b.fromBufferAttribute(pos, idx[i + 1]); c.fromBufferAttribute(pos, idx[i + 2]);
      half[second(a, b, c) ? 1 : 0].push(idx[i], idx[i + 1], idx[i + 2]);
    }
    geometry.setIndex([...half[0], ...half[1]]);
    geometry.addGroup(0, half[0].length, 0);
    geometry.addGroup(half[0].length, half[1].length, 1);
    return geometry;
  }
  const side = (A) => (x, y) => [(A.nose - x) / A.w, 1 - (A.top - y) / A.h];
  const plan = (A) => (x, y, z) => [Math.abs(z) / A.w, 1 - (A.front - x) / A.h];
  const right = (a, b, c) => a.z + b.z + c.z > 0;
  const under = (a, b, c) => b.clone().sub(a).cross(c.clone().sub(a)).y < 0;

  /** Across the body at x: a rounded box between an ellipse and a square. */
  function section([x, hw, bottom, top], n = 2.5, z = 0, count = 40) {
    const mid = (top + bottom) / 2;
    const h = (top - bottom) / 2;
    const round = (v) => Math.sign(v) * Math.abs(v) ** (2 / n);
    return Array.from({ length: count }, (_, i) => {
      const a = ((i + 0.5) / count) * 2 * Math.PI;
      return new Vector3(x, mid + h * round(Math.sin(a)), z + hw * round(Math.cos(a)));
    });
  }

  // --- Body, cowl, spinner ---
  add(root, lay(loft(g.fuselage.map((s) => section(s))), side(SIDE), right), sides);
  const { x: px, y: py } = g.prop;
  const dx = g.dx;
  for (const s of [-1, 1]) {
    // Cooling inlets either side of the spinner, and the louvres behind the cowl.
    add(root, new SphereGeometry(1, 20, 12).scale(0.005, 0.0145, 0.0165).translate(px - 0.0105, py + 0.002, s * 0.0395), dark);
    for (let i = 0; i < 6; i++) add(root, new BoxGeometry(0.0035, 0.016, 0.002).translate(0.196 - i * 0.0085 + dx, -0.046, s * 0.0815), dark);
  }
  add(root, new BoxGeometry(0.03, 0.02, 0.05).translate(0.205 + dx, -0.074, 0), dark); // the air scoop's mouth
  const prop = group(root, 'prop', px, py);
  const spin = new LatheGeometry([[0, 0.048], [0.004, 0.0465], [0.011, 0.038], [0.018, 0.025], [0.0235, 0.01], [0.0262, -0.004], [0.0265, -0.011], [0, -0.011]].map(([r, y]) => new Vector2(r, y)), 32);
  spin.rotateZ(-Math.PI / 2);
  prop.add(new Mesh(spin, std({ color: colors.main, roughness: 0.25, side: 2 })));

  // --- Cockpit: pilot, instrument panel, smoked canopy ---
  const C = g.canopy;
  // (The floor keeps inside the glass all round.)
  add(root, loft(C.slice(1, -1).map(([x, , hw]) => section([x, Math.max(0.008, hw - 0.008), 0.052, 0.0565], 5, 0, 16))), dark);
  add(root, new BoxGeometry(0.018, 0.02, 0.05).translate(-0.122 + dx, 0.065, 0), dark);
  const pilot = group(root, 'pilot');
  const at = (x, y, z = 0) => [x + dx, y, z];
  add(pilot, new SphereGeometry(1, 18, 12).scale(0.017, 0.015, 0.027).translate(...at(-0.213, 0.064)), std({ color: '#2c5aa0' }));
  add(pilot, new SphereGeometry(0.0145, 20, 14).translate(...at(-0.206, 0.09)), std({ color: '#d9a07c' }));
  add(pilot, new SphereGeometry(0.0168, 22, 14, 0, 2 * Math.PI, 0, 1.9).rotateZ(0.5).translate(...at(-0.2085, 0.0915)), std({ color: colors.white, roughness: 0.25 }));
  add(pilot, new BoxGeometry(0.004, 0.0065, 0.021).translate(...at(-0.1925, 0.0915)), dark); // goggles
  const canopy = group(root, 'canopy');
  const smoke = std({ color: '#20262c', transparent: true, opacity: 0.42, roughness: 0.08, metalness: 0.1, depthWrite: false });
  const dome = C.map(([x, top, hw, sill]) => Array.from({ length: 24 }, (_, i) => {
    const a = (i / 23) * Math.PI;
    return new Vector3(x, sill + (top - sill) * Math.sin(a) ** 0.85, hw * Math.cos(a));
  }));
  add(canopy, loft(dome, { caps: false }), smoke);

  // --- Wings and ailerons ---
  const thick = (f) => Math.max(0.006, naca(f, g.thickness).upper);
  const [aIn, aOut] = g.aileron;
  function skin(parent, zs, s, end) {
    const front = [0, 0.006, 0.02, 0.05, 0.1, 0.18, 0.3, 0.45, 0.6, 1];
    const rings = zs.map((z) => {
      const le = g.leAt(z);
      const chord = le - g.teAt(z);
      const stop = end(z);
      const fs = [...front.filter((f) => f < stop), stop];
      while (fs.length < front.length + 1) fs.push(stop);
      const pts = [...fs.map((f) => [f, f ? thick(f) : 0]).reverse(), ...fs.slice(1).map((f) => [f, -thick(f)])];
      return pts.map(([f, y]) => new Vector3(le - f * chord, g.wingY + y * chord, s * z));
    });
    add(parent, lay(loft(rings), plan(WING), under), wingPaint);
  }
  const hingeF = (z) => (g.leAt(z) - g.hingeAt(z)) / (g.leAt(z) - g.teAt(z));
  for (const s of [-1, 1]) {
    const S = s > 0 ? 'R' : 'L';
    const wing = group(root, `wing_${S}`);
    skin(wing, [0.05, aIn - 0.0015], s, () => 1);
    skin(wing, [aIn - 0.0015, 0.36, aOut + 0.001], s, hingeF);
    skin(wing, [aOut + 0.001, g.half - 0.003, g.half], s, () => 1);
    // The hinge line is swept forward.
    const slope = (g.hingeAt(aOut) - g.hingeAt(aIn)) / (aOut - aIn);
    const aileron = group(wing, `aileron_${S}`, g.hingeAt(0), g.wingY, 0, [slope * s, 0, 1]);
    const rings = [aIn, 0.36, aOut].map((z) => {
      const chord = g.leAt(z) - g.teAt(z);
      const h = hingeF(z);
      const pt = (f, y) => new Vector3(g.leAt(z) - f * chord, g.wingY + y * chord, s * z);
      const fs = [h + 0.012, h + 0.05, (h + 1) / 2, 1];
      // A bevelled front, so it can swing.
      return [pt(h + 0.002, thick(h) * 0.3), ...fs.map((f) => pt(f, thick(f))), ...fs.slice().reverse().map((f) => pt(f, -thick(f))), pt(h + 0.002, -thick(h) * 0.3)];
    });
    add(aileron, lay(loft(rings), plan(WING), under), wingPaint);
    // Servo pushrod under the wing.
    const z = 0.3;
    rod(wing, new Vector3(g.hingeAt(z) + 0.075, g.wingY - 0.022, s * z), new Vector3(g.hingeAt(z) + 0.004, g.wingY - 0.021, s * z), 0.0011, steel);
    add(wing, new BoxGeometry(0.026, 0.004, 0.013).translate(g.hingeAt(z) + 0.082, g.wingY - 0.019, s * z), dark);
  }

  // --- Tail ---
  const tail = group(root, 'tail');
  const T = g.tail;
  const elevator = group(tail, 'elevator', T.hingeX, T.y, 0, [0, 0, 1]);
  for (const s of [-1, 1]) {
    const le = (z) => T.le[0] + (T.le[1] - T.le[0]) * (z / T.half);
    const half = 0.0075;
    const fixed = [0.01, 0.13, T.half - 0.002, T.half].map((z, i) => {
      const k = i === 3 ? 0.7 : 1;
      const [a, b] = [le(z), T.hingeX + 0.0008];
      const pt = (f, y) => new Vector3(a + (b - a) * f, T.y + y * half * k, s * z);
      return [pt(0, 0), pt(0.06, 0.55), pt(0.25, 0.95), pt(1, 1), pt(1, -1), pt(0.25, -0.95), pt(0.06, -0.55)];
    });
    add(tail, lay(loft(fixed), plan(STAB)), stabPaint);
    const [[nx, nz], [wx, wz]] = T.notch;
    const moving = [[0.02, nx], [nz, nx], [wz, wx], [T.half - 0.002, T.te[1]], [T.half, T.te[1]]].map(([z, te], i) => {
      const k = i === 4 ? 0.7 : 1;
      const [a, b] = [T.hingeX - 0.0008, te];
      const pt = (f, y) => new Vector3(a + (b - a) * f, T.y + y * half * k, s * z);
      const end = 1 - 0.8 * ((a - b) / 0.118);
      return [pt(0, 0.3), pt(0.06, 0.98), pt(1, end), pt(1, -end), pt(0.06, -0.98), pt(0, -0.3)];
    });
    add(elevator, lay(loft(moving), plan(STAB)), stabPaint);
  }
  /** A flat foam part from its outline in the side view. */
  function plate(parent, pts, depth) {
    const bevel = depth * 0.35;
    const geo = new ExtrudeGeometry(new Shape(pts.map(([a, b]) => new Vector2(a, b))), { depth: depth - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: 0.0028, bevelOffset: -0.0028, bevelSegments: 3 });
    geo.translate(0, 0, -(depth / 2 - bevel));
    add(parent, lay(geo, side(FIN)), finPaint);
  }
  plate(tail, g.fin, 0.0145);
  const rudder = group(tail, 'rudder', g.rudderX, 0, 0, [0, 1, 0]);
  plate(rudder, g.rudder, 0.0135);

  // --- Undercarriage: one-piece legs, wheel pants, tail wheel ---
  const W = g.wheel;
  const pant = [[0.07, 0.003, 0.007, 0.013], [0.067, 0.008, 0.002, 0.0175], [0.055, 0.0155, -0.005, 0.0245], [0.03, 0.0215, -0.0125, 0.0325], [0, 0.0235, -0.0135, 0.036], [-0.03, 0.021, -0.013, 0.034], [-0.062, 0.014, -0.008, 0.0265], [-0.092, 0.006, -0.0025, 0.0165], [-0.099, 0.002, 0.001, 0.0125]];
  const leg = [[0.122 + dx, -0.078, 0.04, 0.026], [0.123 + dx, -0.096, 0.071, 0.024], [0.124 + dx, -0.12, 0.099, 0.0215], [0.126 + dx, -0.147, 0.122, 0.0185], [0.127 + dx, -0.18, W.z, 0.0165]];
  for (const s of [-1, 1]) {
    const S = s > 0 ? 'R' : 'L';
    const gear = group(root, `gear_${S}`);
    // Across the leg at each point: a flat blade, square to its run.
    add(gear, loft(leg.map(([x, y, z, chord], i) => {
      const a = leg[Math.max(0, i - 1)];
      const b = leg[Math.min(leg.length - 1, i + 1)];
      const run = Math.atan2(b[1] - a[1], b[2] - a[2]);
      return Array.from({ length: 14 }, (_, j) => {
        const q = (j / 14) * 2 * Math.PI;
        const t = 0.0034 * Math.sin(q);
        return new Vector3(x + chord * Math.cos(q), y + t * Math.cos(run), s * (z - t * Math.sin(run)));
      });
    })), yellow);
    add(gear, loft(pant.map(([x, hw, b, t]) => section([W.x + x, hw, W.y + b, W.y + t], 2.2, s * W.z, 24))), yellow);
    rod(gear, new Vector3(W.x, W.y, s * (W.z - 0.02)), new Vector3(W.x, W.y, s * (W.z + 0.026)), 0.003, steel);
    const wheel = group(gear, `wheel_${S}`, W.x, W.y, s * W.z, [0, 0, 1]);
    for (const [r, w, mat] of [[W.radius, W.width * 0.55, rubber], [W.radius * 0.94, W.width, rubber], [W.radius * 0.5, W.width * 1.05, yellow]]) {
      const m = new Mesh(new CylinderGeometry(r, r, w, 28), mat);
      m.rotation.z = Math.PI / 2;
      wheel.add(m);
    }
  }
  const TW = g.tailWheel;
  const pivot = [-0.792 + dx, -0.05];
  const steer = group(tail, 'tailwheel', pivot[0], pivot[1], 0, [0, 1, 0]);
  rod(steer, new Vector3(pivot[0], pivot[1] + 0.01, 0), new Vector3(TW.x, TW.y, 0.006), 0.0016, steel);
  for (const [r, w, mat] of [[TW.radius, 0.008, rubber], [TW.radius * 0.5, 0.009, yellow]]) add(steer, new CylinderGeometry(r, r, w, 22).rotateX(Math.PI / 2).translate(TW.x, TW.y, 0), mat);
  return root;
}
