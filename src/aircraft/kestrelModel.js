// Kestrel 3D. Metres in body axes. Use the same named hinges and breakable
// groups as the imported aircraft. All paint is part of the mesh.
import { Group, Mesh, MeshStandardMaterial, Vector3, SphereGeometry, CylinderGeometry, Color } from 'three';
import { loft } from './geom.js';

export function kestrelModel(g) {
  const root = new Group();
  const red = new Color('#ff3725'), gold = new Color('#ffb322');
  const white = new Color('#fffaf0'), ink = new Color('#10213d');
  const paint = new MeshStandardMaterial({ vertexColors: true, roughness: 0.36 });
  const dark = new MeshStandardMaterial({ color: ink, roughness: 0.4 });
  const silver = new MeshStandardMaterial({ color: '#c4d4e0', metalness: 0.48, roughness: 0.32 });
  const rubber = new MeshStandardMaterial({ color: '#1a1a20', roughness: 0.93 });
  const coral = new MeshStandardMaterial({ color: red, roughness: 0.32 });
  const foil = new MeshStandardMaterial({ color: white, roughness: 0.4 });

  function group(parent, name, x = 0, y = 0, z = 0, axis = 'x') {
    const node = new Group();
    node.name = name;
    node.position.set(x, y, z);
    if (axis === 'z') node.rotation.y = -Math.PI / 2;
    if (axis === 'y') node.rotation.z = Math.PI / 2;
    parent.add(node);
    return node;
  }
  function mesh(parent, geo, material, x = 0, y = 0, z = 0) {
    const m = new Mesh(geo, material);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  }
  function oval(parent, mat, xyz, scale) {
    const m = mesh(parent, new SphereGeometry(1, 24, 16), mat, ...xyz);
    m.scale.set(...scale);
    return m;
  }
  function rod(parent, a, b, r, mat) {
    const dir = b.clone().sub(a);
    const m = mesh(parent, new CylinderGeometry(r, r, dir.length(), 10), mat);
    m.position.lerpVectors(a, b, 0.5);
    m.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), dir.normalize());
  }

  // Round cowl, deep knife-edge fuselage and a pinched rear deck.
  const stations = [
    [0.223, 0.032, 0.032], [0.217, 0.044, 0.045], [0.18, 0.051, 0.055],
    [0.105, 0.053, 0.063], [0.045, 0.052, 0.068], [-0.08, 0.049, 0.067],
    [-0.18, 0.041, 0.057], [-0.345, 0.021, 0.035], [-0.45, 0.007, 0.021],
  ];
  const rings = stations.map(([x, w, h]) => Array.from({ length: 48 }, (_, j) => {
    const a = j * Math.PI / 24;
    return new Vector3(x, h * Math.sin(a), w * Math.cos(a));
  }));
  mesh(root, loft(rings, { color: (p, i, j) => {
    const side = Math.sin(j * Math.PI / 24);
    if (i === 0) return ink;
    if (i === 1) return gold;
    return side > 0.36 ? red : side > 0.14 ? white : side > -0.44 ? ink : white;
  } }), paint);
  group(root, 'prop', g.nose);
  rod(root, new Vector3(0.22, 0, 0), new Vector3(g.nose, 0, 0), 0.012, silver);
  for (const side of [-1, 1]) {
    oval(root, dark, [0.218, -0.006, side * 0.025], [0.007, 0.012, 0.014]);
  }
  const canopy = group(root, 'canopy');
  oval(canopy, dark, [-0.085, 0.055, 0], [0.132, 0.04, 0.045]);
  const glass = new MeshStandardMaterial({ color: '#18476a', roughness: 0.14, metalness: 0.35 });
  oval(canopy, glass, [-0.085, 0.057, 0], [0.124, 0.066, 0.043]);

  // Spanwise sections. The paired stations either side of each colour
  // boundary keep the racing stripes sharp without extra decal meshes.
  function panel(parent, side, tail, moving) {
    const span = tail ? 0.2 : 0.45;
    const hinge = tail ? -0.421 : -0.09;
    const y = tail ? g.tailY : g.wingY;
    const key = tail ? 'elevator' : side > 0 ? 'aileron_R' : 'aileron_L';
    const node = moving ? group(parent, key, hinge, y, 0, 'z') : parent;
    const sections = [0.08, 0.29, 0.293, 0.46, 0.463, 0.65, 0.653, 0.74, 0.743, 0.8, 0.803, 0.9, 0.903, 0.98, 1];
    const strips = sections.map((t) => {
      const le = tail ? -0.324 - 0.065 * t : 0.08 - 0.035 * t;
      const te = tail ? -0.515 + 0.036 * t : -0.18 + 0.045 * t;
      const front = moving ? hinge - 0.001 : le;
      const rear = moving ? te : hinge;
      const h = (tail ? 0.006 : 0.015) * (1 - 0.32 * t);
      const profile = moving
        ? [[0, 0.52], [0.94, 0.12], [1, 0.05], [1, -0.05], [0.94, -0.12], [0, -0.52]]
        : [[0, 0], [0.025, 0.45], [0.14, 0.84], [0.36, 1], [0.68, 0.85], [1, 0.53],
           [1, -0.53], [0.68, -0.85], [0.36, -1], [0.14, -0.84], [0.025, -0.45]];
      return profile.map(([u, v]) => {
        const x = front + (rear - front) * u;
        const z = side * t * span;
        // Hinge groups turn local X onto the aircraft's Z axis.
        return moving ? new Vector3(z, h * v, hinge - x) : new Vector3(x, y + h * v, z);
      });
    });
    mesh(node, loft(strips, { color: (_, i, j) => {
      const top = j < (moving ? 3 : 6);
      if (!top) return [0, 1, 4, 5, 8, 9, 12, 13, 14].includes(i) ? ink : white;
      if (i >= 12) return gold;
      if (i >= 10) return ink;
      if (i >= 8) return white;
      if (i >= 6) return ink;
      if (moving) return i < 4 ? ink : white;
      if (j === 0 || j === 1) return ink;
      return j >= 4 && i < 4 ? white : red;
    } }), paint);
  }
  const tail = group(root, 'tail');
  for (const side of [-1, 1]) {
    const wing = group(root, side > 0 ? 'wing_R' : 'wing_L');
    for (const moving of [false, true]) {
      panel(wing, side, false, moving);
      panel(tail, side, true, moving);
    }
  }
  const rudder = group(tail, 'rudder', -0.45, 0, 0, 'y');
  for (const moving of [false, true]) {
    const fin = [[0.012, -0.33, -0.531], [0.1, -0.383, -0.525], [0.104, -0.385, -0.524],
      [0.122, -0.396, -0.52], [0.125, -0.398, -0.519], [0.16, -0.426, -0.504], [0.165, -0.435, -0.495]];
    const rows = fin.map(([y, le, te]) => {
      const a = moving ? -0.452 : le, b = moving ? te : -0.45;
      return [[a, 0.005], [b, 0.003], [b, -0.003], [a, -0.005]].map(([x, z]) =>
        moving ? new Vector3(y, -0.45 - x, z) : new Vector3(x, y, z));
    });
    mesh(moving ? rudder : tail, loft(rows, { color: (_, i) => i < 2 ? red : i < 4 ? ink : gold }), paint);
  }

  for (const side of [-1, 1]) {
    const suffix = side > 0 ? 'R' : 'L';
    const gear = group(root, 'gear_' + suffix);
    const hub = new Vector3(0.12, -0.144, side * 0.09);
    rod(gear, new Vector3(0.077, -0.046, side * 0.025), hub, 0.005, dark);
    const wheel = group(gear, 'wheel_' + suffix, ...hub.toArray(), 'z');
    for (const [r, w, mat] of [[g.wheelRadius, 0.017, rubber], [0.016, 0.018, silver], [0.007, 0.019, coral]]) {
      mesh(wheel, new CylinderGeometry(r, r, w, 24), mat).rotation.z = Math.PI / 2;
    }
    oval(gear, coral, [0.12, -0.133, side * 0.09], [0.054, 0.023, 0.015]);
  }
  const rear = group(tail, 'tailwheel', -0.43, -0.03, 0, 'y');
  rod(rear, new Vector3(), new Vector3(0.02, 0, 0), 0.002, foil);
  mesh(rear, new CylinderGeometry(0.01, 0.01, 0.007, 16), rubber).rotation.x = Math.PI / 2;
  return root;
}
