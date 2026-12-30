// The Ultra Stick's 3D model, made in code from the layout its flight model
// uses (stick.js), with the named hinges and breakable groups that
// fileModel.js moves. A plank wing on a box, and the petrol engine out in the
// open on its nose: finned cylinder out to the right, silencer to the left.
// The colours and markings are our own, not the maker's.
import { Group, Mesh, MeshStandardMaterial, Vector3, Quaternion, CylinderGeometry, BoxGeometry, LatheGeometry, Vector2, Shape, ExtrudeGeometry, Float32BufferAttribute } from 'three';
import { loft, naca } from './geom.js';
import { artwork } from './sportJetPaint.js';

const outline = (pts) => 'M' + pts.map(([x, y]) => `${x} ${y}`).join('L') + 'Z';

// Wing: millimetres out from the middle, and back from the leading edge.
const WING = { w: 1030, h: 450 };
function wingArt(c, top) {
  return artwork(WING.w, WING.h, ({ path, rect }) => {
    rect(c.white, 0, 0, WING.w, WING.h);
    if (top) {
      // Red out to the tips, in rays spreading from the middle of the leading edge.
      path(c.main, outline([[600, 0], [1030, 0], [1030, 450], [820, 450]]));
      path(c.dark, outline([[560, 0], [600, 0], [820, 450], [765, 450]]));
      for (const [a, b, p, q] of [[430, 515, 560, 690], [290, 370, 330, 450], [140, 215, 110, 215]]) path(c.main, outline([[a, 0], [b, 0], [q, 450], [p, 450]]));
      path(c.dark, 'M0 0H985V26H0Z');
    } else {
      // Broad dark bands: which way up it is, from the ground.
      for (let z = 190; z < WING.w; z += 330) path(c.dark, outline([[z, 0], [z + 165, 0], [z + 165, 450], [z, 450]]));
      rect(c.main, 975, 0, WING.w - 975, WING.h); // (the tips the same red all round)
    }
  }, 1);
}
const STAB = { w: 370, h: 280 };
function stabArt(c) {
  return artwork(STAB.w, STAB.h, ({ path, rect }) => {
    rect(c.white, 0, 0, STAB.w, STAB.h);
    path(c.main, outline([[215, 0], [370, 0], [370, 280], [275, 280]]));
    path(c.dark, outline([[195, 0], [215, 0], [275, 280], [250, 280]]));
  }, 1.5);
}
// Sides: millimetres back from the firewall and down from y = 60.
const SIDE = { w: 1460, h: 180 };
function sideArt(c, mirror) {
  return artwork(SIDE.w, SIDE.h, ({ path, rect, label }) => {
    rect(c.white, 0, 0, SIDE.w, SIDE.h);
    path(c.dark, 'M0 118C420 128 900 108 1460 40V180H0Z');
    path(c.main, 'M0 130C420 140 900 120 1460 54V180H0Z');
    label('G-30CC', 840, 52, 210, 44, c.dark, mirror);
  }, 1.5);
}
const FIN = { w: 540, h: 360 };
function finArt(c) {
  return artwork(FIN.w, FIN.h, ({ path, rect }) => {
    rect(c.white, 0, 0, FIN.w, FIN.h);
    path(c.main, 'M0 0H540V110L160 250H0Z');
    path(c.dark, 'M540 110V140L190 268L160 250Z');
  }, 1.5);
}

export function stickModel(g) {
  const root = new Group();
  const { colors } = g;
  const std = (o) => new MeshStandardMaterial({ roughness: 0.38, ...o });
  const red = std({ color: colors.main });
  const white = std({ color: colors.white });
  const dark = std({ color: '#1a1b1e', roughness: 0.6 });
  const rubber = std({ color: '#1b1b1e', roughness: 0.92 });
  const alloy = std({ color: '#b9bec4', metalness: 0.75, roughness: 0.38 });
  const steel = std({ color: '#8d939a', metalness: 0.7, roughness: 0.35 });
  const blue = std({ color: colors.blue, metalness: 0.6, roughness: 0.3 });
  const brass = std({ color: '#c9a24a', metalness: 0.7, roughness: 0.35 });
  const wingPaint = [std({ map: wingArt(colors, true) }), std({ map: wingArt(colors, false) })];
  const stabPaint = std({ map: stabArt(colors) });
  const sides = [std({ map: sideArt(colors, false) }), std({ map: sideArt(colors, true) })];
  const finPaint = std({ map: finArt(colors) });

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
  /** A round bar from a to b (metres, body axes), r1 to r2 thick. */
  function bar(parent, a, b, r1, material, r2 = r1, sides = 16) {
    const [p, q] = [new Vector3(...a), new Vector3(...b)];
    const d = q.clone().sub(p);
    const geo = new CylinderGeometry(r2, r1, d.length(), sides);
    geo.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), d.normalize()));
    geo.translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2);
    return add(parent, geo, material);
  }
  const box = (parent, w, h, d, x, y, z, material) => add(parent, new BoxGeometry(w, h, d).translate(x, y, z), material);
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
  const under = (a, b, c) => b.clone().sub(a).cross(c.clone().sub(a)).y < 0;
  const wingUv = (x, y, z) => [Math.abs(z) / WING.w, 1 - (g.le * 1000 - x) / WING.h];
  const T = g.tail;
  const stabUv = (x, y, z) => [Math.abs(z) / STAB.w, 1 - (T.le * 1000 - x) / STAB.h];

  // --- Body: a box, its corners just rounded ---
  const ring = ([x, hw, bottom, top]) => {
    const r = Math.min(0.006, hw * 0.4);
    return [[hw, bottom + r], [hw, top - r], [hw - r, top], [-hw + r, top], [-hw, top - r], [-hw, bottom + r], [-hw + r, bottom], [hw - r, bottom]].map(([z, y]) => new Vector3(x, y, z));
  };
  add(root, lay(loft(g.fuselage.map(ring)), (x, y) => [(g.firewall * 1000 - x) / SIDE.w, 1 - (60 - y) / SIDE.h], (a, b, c) => a.z + b.z + c.z > 0), sides);
  // The tank's hatch, with its thumbscrew, and the fuel filler.
  const F = g.firewall;
  box(root, 0.17, 0.003, 0.108, F - 0.1, 0.0485, 0, white);
  add(root, new CylinderGeometry(0.005, 0.005, 0.004, 14).translate(F - 0.165, 0.052, 0), alloy);
  bar(root, [F - 0.04, -0.03, -0.06], [F - 0.04, -0.03, -0.069], 0.006, brass);

  // --- The engine, its shaft along x at the prop's height ---
  const { x: px, y: py } = g.prop;
  const back = F + 0.04; // behind the crankcase
  for (const [y, z] of [[0.028, 0.028], [0.028, -0.028], [-0.028, 0.028], [-0.028, -0.028]]) bar(root, [F, y, z], [back, y, z], 0.006, blue); // stand-offs
  box(root, 0.05, 0.062, 0.062, back + 0.025, py, 0, alloy);
  bar(root, [back + 0.05, py, 0], [px - 0.012, py, 0], 0.026, alloy, 0.015);
  bar(root, [px - 0.014, py, 0], [px - 0.002, py, 0], 0.021, steel); // prop drive
  // The carburettor between it and the firewall, and its fuel line.
  box(root, 0.03, 0.028, 0.03, back - 0.012, -0.036, 0, steel);
  bar(root, [back - 0.012, -0.045, 0.012], [F, -0.05, 0.03], 0.0032, std({ color: '#d8c04a', transparent: true, opacity: 0.8 }));
  // Cylinder: fins, a blue head, the plug and its lead.
  const cx = back + 0.028;
  bar(root, [cx, py, 0.028], [cx, py, 0.09], 0.019, alloy);
  for (let i = 0; i < 9; i++) {
    const z = 0.036 + i * 0.0064;
    box(root, 0.052, 0.054, 0.0022, cx, py, z, i > 6 ? blue : alloy);
  }
  bar(root, [cx, py, 0.09], [cx, py, 0.097], 0.022, blue, 0.018);
  bar(root, [cx, py, 0.097], [cx, py, 0.112], 0.0045, white);
  bar(root, [cx, py, 0.108], [cx, py, 0.121], 0.0075, dark);
  const lead = [[cx, py, 0.116], [cx - 0.02, py - 0.035, 0.108], [cx - 0.04, py - 0.055, 0.075], [F, -0.055, 0.045]];
  for (let i = 1; i < lead.length; i++) bar(root, lead[i - 1], lead[i], 0.0032, dark, 0.0032, 8);
  // Silencer: a box slung under it, two pipes down.
  box(root, 0.018, 0.03, 0.026, cx, py - 0.035, 0.05, steel);
  box(root, 0.075, 0.034, 0.062, cx + 0.002, py - 0.064, 0.045, steel);
  for (const s of [-1, 1]) bar(root, [cx + s * 0.02, py - 0.078, 0.045], [cx + s * 0.026, py - 0.108, 0.045], 0.0055, dark);
  // Ignition pick-up on the case's nose.
  box(root, 0.012, 0.01, 0.014, px - 0.03, py + 0.021, 0, dark);

  const prop = group(root, 'prop', px, py);
  const spin = new LatheGeometry([[0, 0.088], [0.004, 0.084], [0.012, 0.066], [0.021, 0.04], [0.028, 0.016], [0.031, 0], [0.031, -0.004], [0, -0.004]].map(([r, y]) => new Vector2(r, y)), 32);
  spin.rotateZ(-Math.PI / 2);
  prop.add(new Mesh(spin, std({ color: '#d4d8dc', metalness: 0.85, roughness: 0.18, side: 2 })));

  // --- Wing: a plank, its tips slanted, flaps and ailerons with bevelled fronts ---
  const thick = (f) => Math.max(0.0035 / g.chord, naca(f, g.thickness).upper);
  const hingeF = (g.le - g.hingeX) / g.chord;
  const front = [0, 0.006, 0.02, 0.05, 0.1, 0.18, 0.28, 0.4, 0.55, 0.7, 0.81];
  const P3 = (s, z, f, y) => new Vector3(g.le - f * g.chord, g.wingY + y * g.chord, s * z);
  const slant = (f) => g.tipLe + (g.half - g.tipLe) * f; // how far out the tip is, that far back
  function skin(parent, s, z0, z1, end) {
    const fs = [...front.filter((f) => f < end - 0.01), end];
    const at = (z, k = 1) => [...fs.slice().reverse().map((f) => P3(s, z(f), f, f ? thick(f) * k : 0)), ...fs.slice(1).map((f) => P3(s, z(f), f, -thick(f) * k))];
    const rings = z1 === 'tip' ? [at(() => z0), ...[[0.022, 1], [0.014, 0.93], [0.007, 0.75], [0.002, 0.45], [0, 0.04]].map(([d, k]) => at((f) => slant(f) - d, k))] : [at(() => z0), at(() => z1)];
    add(parent, lay(loft(rings), wingUv, under), wingPaint);
  }
  for (const s of [-1, 1]) {
    const S = s > 0 ? 'R' : 'L';
    const wing = group(root, `wing_${S}`);
    skin(wing, s, 0, g.flap[0], 1);
    skin(wing, s, g.flap[0], g.aileron[1], hingeF);
    skin(wing, s, g.aileron[1], 'tip', 1);
    for (const [name, [z0, z1]] of [['flap', g.flap], ['aileron', g.aileron]]) {
      const surface = group(wing, `${name}_${S}`, g.hingeX, g.wingY, 0, [0, 0, 1]);
      const cut = name === 'flap' ? 0.055 : 0; // (the flap's inner end is cut away)
      const across = (z, inner) => {
        const fs = [hingeF + 0.006, hingeF + 0.03, 1];
        const zz = (f) => z + inner * cut * ((f - hingeF) / (1 - hingeF));
        return [P3(s, zz(hingeF), hingeF + 0.002, thick(hingeF) * 0.25), ...fs.map((f) => P3(s, zz(f), f, thick(f))), ...fs.slice().reverse().map((f) => P3(s, zz(f), f, -thick(f))), P3(s, zz(hingeF), hingeF + 0.002, -thick(hingeF) * 0.25)];
      };
      add(surface, lay(loft([across(z0 + 0.0015, 1), across(z1 - 0.0015, 0)]), wingUv, under), wingPaint);
      // Its servo, horn and pushrod underneath.
      const z = s * (name === 'flap' ? 0.36 : 0.69);
      const y = g.wingY - thick(0.6) * g.chord;
      box(wing, 0.044, 0.004, 0.022, g.hingeX + 0.1, y - 0.004, z, white);
      bar(wing, [g.hingeX + 0.09, y - 0.016, z], [g.hingeX - 0.004, g.wingY - 0.037, z], 0.0017, steel, 0.0017, 8);
      box(surface, 0.012, 0.026, 0.003, g.hingeX - 0.006, g.wingY - 0.028, z, dark);
    }
  }
  // The two nylon bolts that hold it on.
  for (const z of [-0.028, 0.028]) add(root, new CylinderGeometry(0.007, 0.007, 0.004, 12).translate(g.te + 0.03, g.wingY + thick(0.93) * g.chord + 0.001, z), white);

  // --- Tail ---
  const tail = group(root, 'tail');
  const elevator = group(tail, 'elevator', T.hingeX, T.y, 0, [0, 0, 1]);
  const half = 0.0075;
  const tipAt = (x) => T.leHalf + (T.half - T.leHalf) * ((T.le - x) / (T.le - T.te));
  for (const s of [-1, 1]) {
    const pt = (x, y, z) => new Vector3(x, T.y + y * half, s * z);
    const fixed = (inset, k) => {
      const xs = [T.le, T.le - 0.008, T.hingeX + 0.001];
      const z = (x) => (inset < 0 ? 0.008 : tipAt(x) - inset);
      return [pt(xs[0], 0, z(xs[0])), pt(xs[1], k, z(xs[1])), pt(xs[2], k, z(xs[2])), pt(xs[2], -k, z(xs[2])), pt(xs[1], -k, z(xs[1]))];
    };
    add(tail, lay(loft([fixed(-1, 1), fixed(0.004, 1), fixed(0, 0.6)]), stabUv), stabPaint);
    const [[nz], [wz]] = T.notch;
    const moving = (inset, k) => {
      const [a, b] = [T.hingeX - 0.002, T.te];
      const z = (x) => (inset < 0 ? nz + (wz - nz) * ((a - x) / (a - b)) : tipAt(x) - inset);
      return [pt(a, 0.3 * k, z(a)), pt(a - 0.007, k, z(a - 0.007)), pt(b, 0.3 * k, z(b)), pt(b, -0.3 * k, z(b)), pt(a - 0.007, -k, z(a - 0.007)), pt(a, -0.3 * k, z(a))];
    };
    add(elevator, lay(loft([moving(-1, 1), moving(0.004, 1), moving(0, 0.6)]), stabUv), stabPaint);
  }
  bar(elevator, [T.hingeX - 0.004, T.y, -0.05], [T.hingeX - 0.004, T.y, 0.05], 0.003, steel); // joins the halves
  function plate(parent, pts, depth) {
    const bevel = depth * 0.35;
    const geo = new ExtrudeGeometry(new Shape(pts.map(([a, b]) => new Vector2(a, b))), { depth: depth - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: 0.003, bevelOffset: -0.003, bevelSegments: 2 });
    geo.translate(0, 0, -(depth / 2 - bevel));
    add(parent, lay(geo, (x, y) => [(g.fin[0][0] * 1000 - x) / FIN.w, 1 - (310 - y) / FIN.h]), finPaint);
  }
  plate(tail, g.fin, 0.014);
  const rudder = group(tail, 'rudder', g.rudderX, 0, 0, [0, 1, 0]);
  plate(rudder, g.rudder, 0.013);

  // --- Undercarriage: bent alloy legs, white pants, tail wheel ---
  const W = g.wheel;
  const legs = [[W.x + 0.004, -0.1, 0.035, 0.032], [W.x + 0.004, -0.108, 0.075, 0.031], [W.x + 0.002, -0.16, 0.15, 0.027], [W.x, W.y + 0.01, W.z - 0.022, 0.02], [W.x, W.y - 0.012, W.z - 0.02, 0.015]];
  for (const s of [-1, 1]) {
    const S = s > 0 ? 'R' : 'L';
    const gear = group(root, `gear_${S}`);
    add(gear, loft(legs.map(([x, y, z, chord], i) => {
      const a = legs[Math.max(0, i - 1)];
      const b = legs[Math.min(legs.length - 1, i + 1)];
      const run = Math.atan2(b[1] - a[1], b[2] - a[2]);
      return Array.from({ length: 12 }, (_, j) => {
        const q = (j / 12) * 2 * Math.PI;
        const t = 0.0028 * Math.sin(q);
        return new Vector3(x + chord * Math.cos(q), y + t * Math.cos(run), s * (z - t * Math.sin(run)));
      });
    })), alloy);
    const pant = [[0.105, 0.004, 0.0, 0.01], [0.095, 0.014, -0.016, 0.024], [0.065, 0.026, -0.028, W.radius * 0.8 + 0.014], [0.03, 0.031, -0.032, W.radius + 0.012], [-0.03, 0.03, -0.03, W.radius + 0.011], [-0.085, 0.019, -0.02, 0.044], [-0.135, 0.005, -0.004, 0.018]];
    add(gear, loft(pant.map(([x, hw, b, t]) => Array.from({ length: 24 }, (_, i) => {
      const a = ((i + 0.5) / 24) * 2 * Math.PI;
      const round = (v) => Math.sign(v) * Math.abs(v) ** 0.85;
      return new Vector3(W.x + x, W.y + (t + b) / 2 + ((t - b) / 2) * round(Math.sin(a)), s * W.z + hw * round(Math.cos(a)));
    }))), red);
    bar(gear, [W.x, W.y, s * (W.z - 0.032)], [W.x, W.y, s * (W.z + 0.033)], 0.005, steel);
    const wheel = group(gear, `wheel_${S}`, W.x, W.y, s * W.z, [0, 0, 1]);
    for (const [r, w, mat] of [[W.radius, W.width * 0.55, rubber], [W.radius * 0.93, W.width, rubber], [W.radius * 0.5, W.width * 1.06, white]]) {
      const m = new Mesh(new CylinderGeometry(r, r, w, 28), mat);
      m.rotation.z = Math.PI / 2;
      wheel.add(m);
    }
  }
  const TW = g.tailWheel;
  const steer = group(tail, 'tailwheel', g.rudderX, -0.02, 0, [0, 1, 0]);
  bar(tail, [g.rudderX + 0.09, -0.028, 0], [g.rudderX, -0.034, 0], 0.004, steel);
  bar(steer, [g.rudderX, -0.02, 0], [TW.x, TW.y, 0.012], 0.0028, steel);
  for (const [r, w, mat] of [[TW.radius, 0.013, rubber], [TW.radius * 0.5, 0.0145, white]]) add(steer, new CylinderGeometry(r, r, w, 22).rotateX(Math.PI / 2).translate(TW.x, TW.y, 0), mat);
  return root;
}
