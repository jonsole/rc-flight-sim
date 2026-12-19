import { albatrosModel } from './albatrosModel.js';
import { Group, Mesh, MeshStandardMaterial, Vector3, CylinderGeometry } from 'three';
import { loft } from './geom.js';

// Original approximations. Body stations are fractions of overall length.
export function edfModel(g) {
  const { length: l, span, root, tip, sweepBack, le, y, tailY } = g;
  if (g.id === 'arrows-l39-50') return albatrosModel(g);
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
  body(plane, base, [[0.46, 0, .001], [.414, 0, .021], [.34, .002, .036], [.21, 0, .05, .055],
    [.04, 0, .058, .066], [-.13, 0, .056, .06], [-.32, 0, .045, .047], [-.50, 0, .035]]);
  body(plane, accent, [[.46, 0, .0012], [.414, -.004, .021, .018], [.34, -.009, .036, .029],
    [.21, -.016, .05, .041], [.045, -.027, .054, .041], [-.25, -.033, .035, .022], [-.48, -.029, .009, .007]]);
  const front = futura ? .387 : .333;
  body(canopy, glass, [[front, .025, .008, .006], [.28, .049, .034, .032],
    [.2, .061, .042, .045], [.135, .064, .04, .043], [.045, .059, .031, .022], [-.04, .051, .015, .009]]);
  body(canopy, base, [[.055, .059, .033, .026], [.015, .058, .031, .02], [-.22, .044, .01, .009]]);
  body(plane, metal, [[-.498, 0, .0355], [-.538, 0, .032]]);
  body(plane, dark, [[-.538, 0, .029], [-.54, 0, .029]]);
  for (const side of [-1, 1]) {
    const tag = side > 0 ? 'R' : 'L';
    const wing = group(plane, 'wing_' + tag);
    body(plane, futura ? stripe : accent, [[.104, -.004, .026, .036], [.055, -.003, .031, .043],
      [-.06, 0, .028, .04], [-.245, 0, .003, .009]], side * .049);
    body(plane, dark, [[.105, -.004, .022, .031], [.108, -.004, .022, .031]], side * .049);

    // Closed sections with a rounded leading edge and a narrow hinge gap.
    const section = (p, q, thickness, vertical = false) => {
      const normal = new Vector3(0, vertical ? 0 : thickness, vertical ? thickness : 0);
      return [[0, 0], [.04, .63], [.27, 1], [.7, .7], [1, .26], [1, -.26], [.7, -.7], [.27, -1], [.04, -.63]]
        .map(([t, h]) => p.clone().lerp(q, t).addScaledVector(normal, h));
    };
    const at = (t, f) => new Vector3(le - t * sweepBack - f * (root + (tip - root) * t),
      y + t * span / 2 * Math.tan(g.dihedral), side * t * span / 2);
    const ail = hinge(wing, 'aileron_' + tag, at(.5, .72), at(1, .72));
    const bands = futura ? [[.5, base], [.62, stripe], [.72, accent], [.77, stripe], [.92, base], [1, accent]]
      : [[.5, base], [.6, stripe], [.67, base], [.9, accent], [.94, stripe], [1, accent]];
    let start = 0;
    for (const [end, color] of bands) {
      const band = [start, end];
      skin(wing, band.map(t => section(at(t, 0), at(t, .715), at(t, 0).distanceTo(at(t, 1)) * .049)), color);
      skin(start < .5 ? wing : ail, band.map(t => section(at(t, .725), at(t, 1), at(t, 0).distanceTo(at(t, 1)) * .016)), start < .5 ? stripe : color);
      start = end;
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
  const finPaint = [[0, .29, base], [.29, .37, stripe], [.37, .71, accent], [.71, .85, base], [.85, .92, stripe], [.92, 1, accent]];
  for (const [a, b, color] of finPaint) {
    const ring = (t, p, q, w) => [point(p, .032 + .173 * t, 0), fin((p + q) / 2, t).add(point(0, 0, w)),
      fin(q, t), fin((p + q) / 2, t).add(point(0, 0, -w))];
    skin(tail, [a, b].map(t => ring(t, -.316 - .132 * t, -.461 - .048 * t, .007)), color);
    skin(rudder, [a, b].map(t => ring(t, -.463 - .048 * t, -.53 - .008 * t, .003)), base);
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
