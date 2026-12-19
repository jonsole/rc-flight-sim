import { Group, Mesh, MeshStandardMaterial, Vector3, CylinderGeometry, Shape, ShapeGeometry, DoubleSide } from 'three';
import { loft } from './geom.js';

// The Albatros has a long tandem cockpit, high side intakes and tip tanks.
// Rings share endpoints so the paint transitions follow the fuselage.
function albatrosBody({ plane, canopy, body, base, stripe, accent, glass }) {
  const stations = [
    [.46, -.004, .001], [.423, -.003, .013], [.345, 0, .029], [.306, 0, .036],
    [.242, 0, .043, .047], [.13, 0, .05, .056], [.045, 0, .052, .06],
    [-.075, 0, .055, .063], [-.20, 0, .047, .053], [-.265, 0, .043, .048],
    [-.38, 0, .039, .041], [-.50, 0, .035],
  ];
  const paints = [base, base, accent, stripe, base, accent, stripe, base, accent, stripe, base];
  paints.forEach((paint, i) => body(plane, paint, stations.slice(i, i + 2)));
  body(canopy, glass, [[.296, .031, .013, .008], [.256, .046, .032, .032], [.208, .052, .038, .04],
    [.167, .055, .039, .042], [.113, .058, .039, .043], [.065, .062, .035, .038], [.018, .057, .028, .025]]);
  body(canopy, stripe, [[.17, .055, .04, .043], [.164, .055, .04, .044]]);
  body(canopy, accent, [[.065, .062, .036, .039], [.025, .058, .033, .034], [-.025, .055, .025, .023]]);
  body(plane, stripe, [[-.024, .055, .026, .023], [-.16, .048, .016, .012], [-.3, .041, .01, .005]]);
}

// Original approximations. Body stations are fractions of overall length.
export function edfModel(g) {
  const { length: l, span, root, tip, sweepBack, le, y, tailY } = g;
  const l39 = g.id === 'arrows-l39-50';
  const futura = g.id === 'fms-futura-64';
  const plane = new Group();
  const paint = (color, roughness = 0.44) => new MeshStandardMaterial({ color, roughness });
  const [base, accent, stripe] = g.colors.map(c => paint(c));
  const dark = paint('#121720'), metal = paint('#9aa3ac'), glass = paint('#253955', 0.15);
  const point = (x, y, z) => new Vector3(x * l, y * l, z * l);
  function group(parent, name) {
    const node = new Group();
    node.name = name;
    parent.add(node);
    return node;
  }
  // Express panels in body coordinates and rotate them into the hinge frame.
  function hinge(parent, name, a, b) {
    const node = group(parent, name);
    node.position.copy(a);
    node.quaternion.setFromUnitVectors(new Vector3(1, 0, 0), b.clone().sub(a).normalize());
    return node;
  }
  function skin(parent, rings, material) {
    const geometry = loft(rings);
    geometry.translate(...parent.position.clone().negate().toArray());
    geometry.applyQuaternion(parent.quaternion.clone().invert());
    parent.add(new Mesh(geometry, material));
  }
  function body(parent, material, stations, z = 0) {
    skin(parent, stations.map(([x, h, w, r = w]) => Array.from({ length: 32 }, (_, i) => {
      const angle = Math.PI * i / 16;
      return point(x, h + r * Math.cos(angle), z + w * Math.sin(angle));
    })), material);
  }
  const tail = group(plane, 'tail');
  const canopy = group(plane, 'canopy');
  if (l39) {
    albatrosBody({ plane, canopy, body, base, stripe, accent, glass });
  } else {
    body(plane, base, [[0.46, 0, .001], [.414, 0, .021], [.34, .002, .036], [.21, 0, .05, .055],
      [.04, 0, .058, .066], [-.13, 0, .056, .06], [-.32, 0, .045, .047], [-.50, 0, .035]]);
    body(plane, accent, [[.46, 0, .0012], [.414, -.004, .021, .018], [.34, -.009, .036, .029],
      [.21, -.016, .05, .041], [.045, -.027, .054, .041], [-.25, -.033, .035, .022], [-.48, -.029, .009, .007]]);
    const front = futura ? .387 : .333;
    body(canopy, glass, [[front, .025, .008, .006], [.28, .049, .034, .032],
      [.2, .061, .042, .045], [.135, .064, .04, .043], [.045, .059, .031, .022], [-.04, .051, .015, .009]]);
    body(canopy, base, [[.055, .059, .033, .026], [.015, .058, .031, .02], [-.22, .044, .01, .009]]);
  }
  body(plane, metal, [[-.498, 0, .0355], [-.538, 0, .032]]);
  body(plane, dark, [[-.538, 0, .029], [-.54, 0, .029]]);
  for (const side of [-1, 1]) {
    const tag = side > 0 ? 'R' : 'L';
    const wing = group(plane, 'wing_' + tag);
    if (l39) {
      body(plane, accent, [[.068, .026, .021, .034], [.035, .024, .025, .039], [-.016, .019, .025, .038]], side * .055);
      body(plane, dark, [[.069, .026, .018, .029], [.071, .026, .018, .029]], side * .055);
      body(plane, stripe, [[-.016, .019, .025, .038], [-.08, .013, .022, .034]], side * .055);
      body(plane, base, [[-.08, .013, .022, .034], [-.19, .007, .002, .015]], side * .055);
      const tankZ = side * (span / (2 * l) - .016);
      const tankY = y / l + Math.abs(tankZ) * Math.tan(g.dihedral);
      body(wing, accent, [[.066, tankY, .001], [.052, tankY, .009], [.029, tankY, .015],
        [-.055, tankY, .016], [-.09, tankY, .014]], tankZ);
      body(wing, base, [[-.09, tankY, .014], [-.125, tankY, .011], [-.155, tankY, .001]], tankZ);
    } else {
      body(plane, futura ? stripe : accent, [[.104, -.004, .026, .036], [.055, -.003, .031, .043],
        [-.06, 0, .028, .04], [-.245, 0, .003, .009]], side * .049);
      body(plane, dark, [[.105, -.004, .022, .031], [.108, -.004, .022, .031]], side * .049);
    }

    // Closed sections with a rounded leading edge and a narrow hinge gap.
    const section = (p, q, thickness, vertical = false) => {
      const normal = new Vector3(0, vertical ? 0 : thickness, vertical ? thickness : 0);
      return [[0, 0], [.04, .63], [.27, 1], [.7, .7], [1, .26], [1, -.26], [.7, -.7], [.27, -1], [.04, -.63]]
        .map(([t, h]) => p.clone().lerp(q, t).addScaledVector(normal, h));
    };
    const at = (t, f) => new Vector3(le - t * sweepBack - f * (root + (tip - root) * t),
      y + t * span / 2 * Math.tan(g.dihedral), side * t * span / 2);
    const ail = hinge(wing, 'aileron_' + tag, at(.5, .72), at(1, .72));
    const bands = l39 ? [[.39, stripe], [.5, base], [.79, base], [.963, accent]]
      : futura ? [[.5, base], [.62, stripe], [.72, accent], [.77, stripe], [.92, base], [1, accent]]
      : [[.5, base], [.6, stripe], [.67, base], [.9, accent], [.94, stripe], [1, accent]];
    let start = 0;
    for (const [end, color] of bands) {
      const band = [start, end];
      skin(wing, band.map(t => section(at(t, 0), at(t, .715), at(t, 0).distanceTo(at(t, 1)) * .049)), color);
      skin(start < .5 ? wing : ail, band.map(t => section(at(t, .725), at(t, 1), at(t, 0).distanceTo(at(t, 1)) * .016)), start < .5 && !l39 ? stripe : color);
      start = end;
    }
    if (l39) {
      // Outline and fill on the wing upper surface.
      const shape = new Shape();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? .42 : 1;
        const a = i * Math.PI / 5;
        shape[i ? 'lineTo' : 'moveTo'](r * Math.cos(a), r * Math.sin(a));
      }
      const star = new ShapeGeometry(shape);
      for (const [scale, color, h] of [[.029, 0xffffff, .006], [.024, 0xd63439, .0064]]) {
        const decal = new Mesh(star, new MeshStandardMaterial({ color, side: DoubleSide }));
        decal.scale.setScalar(scale * l);
        decal.position.copy(at(.668, .29)).y += h;
        decal.rotation.x = -Math.PI / 2 - side * g.dihedral;
        wing.add(decal);
      }
    }
    if (futura) {
      skin(wing, [0, .038].map(h => section(at(1, .05 + 1.6 * h).add(point(0, h, -side * .002)),
        at(1, .7).add(point(0, h, -side * .002)), .002 * l, true)), accent);
    }
    const stab = (x, t) => new Vector3(x * l, tailY, side * .19 * l * t);
    const elevator = hinge(tail, 'elevator', stab(-.443, 0), stab(-.49, 1));
    for (const [a, b, color] of [[0, .78, base], [.78, 1, accent]]) {
      skin(tail, [a, b].map(t => section(stab(-.355 - .107 * t, t), stab(-.442 - .047 * t, t), .005 * l)), color);
      skin(elevator, [a, b].map(t => section(stab(-.444 - .047 * t, t), stab(-.501 - .022 * t, t), .0025 * l)), stripe);
    }
  }
  const fin = (x, t) => point(x, .032 + .173 * t, 0);
  const rudder = g.rudder === false ? tail : hinge(tail, 'rudder', fin(-.462, 0), fin(-.51, 1));
  const finPaint = l39 ? [[0, .29, stripe], [.29, .42, accent], [.42, .89, base], [.89, 1, paint('#ffcf42')]]
    : [[0, .29, base], [.29, .37, stripe], [.37, .71, accent], [.71, .85, base], [.85, .92, stripe], [.92, 1, accent]];
  for (const [a, b, color] of finPaint) {
    const ring = (t, p, q, w) => [point(p, .032 + .173 * t, 0), fin((p + q) / 2, t).add(point(0, 0, w)),
      fin(q, t), fin((p + q) / 2, t).add(point(0, 0, -w))];
    skin(tail, [a, b].map(t => ring(t, -.316 - .132 * t, -.461 - .048 * t, .007)), color);
    skin(rudder, [a, b].map(t => ring(t, -.463 - .048 * t, -.53 - .008 * t, .003)), l39 ? color : base);
  }
  for (const { pos: [x, bottom, z] } of g.wheels) {
    const tag = z > 0 ? 'R' : 'L';
    const gear = z ? group(plane, 'gear_' + tag) : plane;
    const r = (z ? .026 : .021) * l;
    const axle = new Vector3(x, bottom + r, z);
    const wheel = hinge(gear, z ? 'wheel_' + tag : 'tailwheel', axle, axle.clone().add(z ? point(0, 0, 1) : point(0, 1, 0)));
    const leg = new Mesh(new CylinderGeometry(.003 * l, .004 * l, -axle.y + y, 8), metal);
    leg.position.set(x, (axle.y + y) / 2, z);
    gear.add(leg);
    for (const [radius, width, color] of [[r, .014, dark], [.53 * r, .015, metal], [.2 * r, .016, dark]]) {
      const disc = new Mesh(new CylinderGeometry(radius, radius, width * l, 20), color);
      if (z) disc.rotation.z = Math.PI / 2;
      else disc.rotation.x = Math.PI / 2;
      wheel.add(disc);
    }
  }
  return plane;
}
