// Landmarks (src/sim/landmarks.js), drawn: the windmill, the water tower and
// the sewage works' tanks.
import { Group, Mesh, MeshLambertMaterial } from 'three';
import { Solids } from './solids.js';
import { addCloudShadows } from './clouds.js';
import { addSnowCover } from './snow.js';
import { MILL, TANK, TOWER, towerBraces } from '../sim/landmarks.js';

const ring = (n, r, y, turn = Math.PI / n) => Array.from({ length: n }, (_, i) => {
  const a = turn + (i * 2 * Math.PI) / n;
  return [Math.cos(a) * r, y, Math.sin(a) * r];
});

function windmill(s) {
  const { brick, smock, cap, r0, r1, r2, hub, sail } = MILL;
  const tar = '#26241f';
  const white = '#e9e7df';
  const pane = '#1d2328';
  const flat = (list, colour) => {
    // Eight flat faces between two rings.
    for (let i = 1; i < list.length; i++) s.prism(list[i - 1], list[i], colour);
  };
  flat([ring(8, r0, -0.6), ring(8, r1 + 0.12, brick)], tar);
  flat([ring(8, r1 + 0.42, brick - 0.05), ring(8, r1 + 0.42, brick + 0.12), ring(8, r1, brick + 0.14)], white);
  // The smock's boards: a shade darker under each lap.
  for (let y = brick + 0.12, k = 0; y < smock - 0.01; y += 0.24, k++) {
    const r = (h) => r1 + ((r2 - r1) * (h - brick)) / (smock - brick);
    const y1 = Math.min(smock, y + 0.24);
    flat([ring(8, r(y) + 0.035, y), ring(8, r(y1), y1)], k % 2 ? white : '#dedcd3');
  }
  // Windows and doors, on alternate faces.
  for (const [h, w, t, faces, colour] of [[1.1, 1.1, 2.1, [0, 4], '#6e6a5e'], [4.4, 0.7, 0.95, [0, 2, 4, 6], pane], [6.2, 0.6, 0.8, [1, 5], pane], [9.0, 0.6, 0.8, [0, 2, 4, 6], pane], [11.0, 0.5, 0.6, [1, 5], pane]]) {
    const r = (h < brick ? r0 + ((r1 - r0) * h) / brick : r1 + ((r2 - r1) * (h - brick)) / (smock - brick)) * Math.cos(Math.PI / 8);
    for (const f of faces) {
      const a = (f * Math.PI) / 4;
      s.box(Math.cos(a) * (r + 0.04), h, Math.sin(a) * (r + 0.04), 0.12, t + 0.16, w + 0.16, white, [0, -a, 0]);
      s.box(Math.cos(a) * (r + 0.07), h, Math.sin(a) * (r + 0.07), 0.12, t, w, colour, [0, -a, 0]);
    }
  }
  // The ogee cap: out, over, and up to a point with a ball.
  const og = [[0, 2.32], [0.25, 2.3], [0.7, 2.12], [1.2, 1.62], [1.6, 0.98], [1.95, 0.5], [2.3, 0.22], [cap - smock - 0.35, 0.08]];
  for (let i = 1; i < og.length; i++) s.prism(ring(16, og[i - 1][1], smock + og[i - 1][0]), ring(16, og[i][1], smock + og[i][0]), white);
  s.ball(0, cap - 0.2, 0, 0.2, white);
  // Sails, facing south-west (into the usual wind), standing at a cross.
  const face = -0.75 * Math.PI;
  const [fx, fz] = [Math.cos(face), -Math.sin(face)];
  const [ux, uz] = [-fz, fx]; // across the sails
  const P = (o, a, b, back = 0) => [fx * (2.95 - back) + ux * (o * Math.cos(a) - b * Math.sin(a)), hub + o * Math.sin(a) + b * Math.cos(a), fz * (2.95 - back) + uz * (o * Math.cos(a) - b * Math.sin(a))];
  s.bar([0, hub, 0], [fx * 3.15, hub, fz * 3.15], 0.2, '#3b3a36', 10);
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + (k * Math.PI) / 2;
    s.bar(P(0, a, 0), P(sail, a, 0), 0.15, white, 4, 0.08);
    for (const b of [0.75, 1.5, -0.45]) s.bar(P(1.6, a, b), P(sail - 0.1, a, b), 0.035, white, 4);
    for (let o = 1.6; o <= sail; o += 0.5) s.bar(P(o, a, -0.45), P(o, a, 1.5), 0.03, white, 4);
  }
  // The fantail behind, on its stage.
  const B = (o, h, w) => [-fx * o + ux * w, hub + h, -fz * o + uz * w];
  for (const w of [-0.8, 0.8]) s.bar(B(1.6, -0.6, w), B(4.1, -0.4, w), 0.07, white, 4).bar(B(4, -0.4, w), B(4, 1.5, w * 0.3), 0.06, white, 4);
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    const tip = B(4 + 1.15 * Math.cos(a), 1.5 + 1.15 * Math.sin(a), 0);
    s.bar(B(4, 1.5, 0), tip, 0.05, white, 4, 0.16);
  }
}

/** Steel: an open girder frame holding up a tank of bolted, pressed panels with a flat roof. */
function waterTower(s) {
  const { w, d, height, tank, legs: [U, V] } = TOWER;
  const steel = '#6f7a78';
  const paint = '#8f9a96';
  const dark = '#5d6765';
  // Columns (I-beams: two flanges and a web) on concrete feet.
  for (const x of U) {
    for (const z of V) {
      s.box(x, 0.1, z, 1, 0.7, 1, '#a19d94').box(x, 0.48, z, 0.6, 0.06, 0.6, dark);
      for (const o of [-0.14, 0.14]) s.box(x, tank / 2 + 0.2, z + o, 0.3, tank - 0.4, 0.035, steel);
      s.box(x, tank / 2 + 0.2, z, 0.03, tank - 0.4, 0.28, steel);
    }
  }
  // Girders: deep level ones, thin crosses with a plate where they meet.
  for (const [a, b] of towerBraces()) {
    if (a[1] === b[1]) {
      const along = a[0] === b[0];
      const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
      const at = [(a[0] + b[0]) / 2, a[1], (a[2] + b[2]) / 2];
      const part = (y, wide, deep) => s.box(at[0], at[1] + y, at[2], along ? wide : len, deep, along ? len : wide, steel);
      part(0.16, 0.2, 0.035);
      part(-0.16, 0.2, 0.035);
      part(0, 0.025, 0.32);
    } else {
      s.bar(a, b, 0.055, steel, 4);
      s.box((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, a[0] === b[0] ? 0.05 : 0.4, 0.4, a[0] === b[0] ? 0.4 : 0.05, dark);
    }
  }
  // Joists under the tank's floor.
  for (let z = -d / 2 + 0.6; z <= d / 2; z += 1.22) s.box(0, tank - 0.13, z, w, 0.26, 0.14, dark);
  // The tank: panels about 1.22 m square, each pressed out in the middle,
  // bolted along their flanges.
  const top = height - 0.35;
  s.box(0, (tank + top) / 2, 0, w - 0.12, top - tank, d - 0.12, paint);
  const rows = Math.round((top - tank) / 1.22);
  const ph = (top - tank) / rows;
  for (const [len, off, turn] of [[w, d / 2, 0], [w, d / 2, Math.PI], [d, w / 2, Math.PI / 2], [d, w / 2, -Math.PI / 2]]) {
    const n = Math.round(len / 1.22);
    const pw = len / n;
    const [c, q] = [Math.cos(turn), Math.sin(turn)];
    const at = (u, y, o, wide, high, deep, colour) => s.box(u * c + (off + o) * q, y, -u * q + (off + o) * c, wide, high, deep, colour, [0, turn, 0]);
    for (let i = 0; i <= n; i++) at(-len / 2 + i * pw, (tank + top) / 2, 0.01, 0.05, top - tank, 0.12, dark);
    for (let j = 0; j <= rows; j++) at(0, tank + j * ph, 0.01, len, 0.05, 0.12, dark);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < rows; j++) {
        // (A little weathered: no two quite the same.)
        const shade = ['#8f9a96', '#89948f', '#95a09b', '#8b9490'][(i * 7 + j * 3 + Math.round(off)) % 4];
        at(-len / 2 + (i + 0.5) * pw, tank + (j + 0.5) * ph, 0.0, pw * 0.62, ph * 0.62, 0.1, shade);
      }
    }
  }
  // Its flat roof, with a handrail, a hatch and a vent.
  s.box(0, height - 0.27, 0, w + 0.3, 0.16, d + 0.3, '#7d8784');
  const [rx, rz] = [w / 2 - 0.1, d / 2 - 0.1];
  for (const h of [0.45, 0.95]) s.pipe([[-rx, height - 0.2 + h, -rz], [rx, height - 0.2 + h, -rz], [rx, height - 0.2 + h, rz], [-rx, height - 0.2 + h, rz], [-rx, height - 0.2 + h, -rz]], 0.022, steel, 4);
  for (let x = -rx; x <= rx + 0.01; x += rx / 4) for (const z of [-rz, rz]) s.bar([x, height - 0.2, z], [x, height + 0.77, z], 0.022, steel, 4);
  for (let z = -rz; z <= rz + 0.01; z += rz / 4) for (const x of [-rx, rx]) s.bar([x, height - 0.2, z], [x, height + 0.77, z], 0.022, steel, 4);
  s.box(-3, height - 0.08, 3, 1.1, 0.25, 1.1, dark).bar([3.5, height - 0.2, -3], [3.5, height + 0.5, -3], 0.16, steel, 8);
  // The big pipes down the middle, and a caged ladder up the south side.
  s.bar([0.4, 0, 0], [0.4, tank, 0], 0.2, '#58615f', 10).bar([-0.5, 0, 0.3], [-0.5, tank, 0.3], 0.13, '#58615f', 8);
  const lz = d / 2 + 0.35;
  for (const x of [-0.25, 0.25]) s.bar([x + 3, 0.2, lz], [x + 3, height + 0.6, lz], 0.03, steel, 4);
  for (let y = 0.5; y < height; y += 0.6) s.bar([2.75, y, lz], [3.25, y, lz], 0.018, steel, 3);
  for (let y = 2.6; y < height + 0.5; y += 1.2) s.pipe([[2.68, y, lz], [2.72, y, lz + 0.55], [3, y, lz + 0.75], [3.28, y, lz + 0.55], [3.32, y, lz]], 0.018, steel, 3);
}

/** A round concrete settling tank: its walls, the water in it and the scraper's bridge. */
function tank(s, r, i) {
  const wall = '#a7a397';
  s.prism(ring(28, r, -0.8), ring(28, r, TANK), wall);
  s.prism(ring(28, r, TANK), ring(28, r - 0.35, TANK), '#bdb9ad');
  s.prism(ring(28, r - 0.35, TANK), ring(28, r - 0.35, TANK - 0.7), wall);
  s.prism(ring(28, r - 0.35, TANK - 0.6), ring(28, 0.02, TANK - 0.6), i % 2 ? '#2f3a2c' : '#3a3a2c');
  const a = i * 1.3;
  s.bar([0, TANK - 0.6, 0], [0, TANK + 0.9, 0], 0.25, '#8f9694', 8);
  s.box(Math.cos(a) * r * 0.5, TANK + 0.25, Math.sin(a) * r * 0.5, r, 0.12, 0.9, '#8f9694', [0, -a, 0]);
  for (const o of [-0.45, 0.45]) s.bar([-Math.sin(a) * o, TANK + 1.25, Math.cos(a) * o], [Math.cos(a) * r - Math.sin(a) * o, TANK + 1.25, Math.sin(a) * r + Math.cos(a) * o], 0.03, '#b9bfbd', 4);
}

export function drawLandmarks(list) {
  const root = new Group();
  const mat = addSnowCover(addCloudShadows(new MeshLambertMaterial({ vertexColors: true })), { flatness: 0.6 });
  list.forEach((m, i) => {
    const s = new Solids();
    if (m.kind === 'windmill') windmill(s);
    else if (m.kind === 'water_tower') waterTower(s);
    else tank(s, m.r, i);
    const mesh = new Mesh(s.geometry(), mat);
    mesh.position.set(m.x, m.y, m.z);
    if (m.kind === 'water_tower') mesh.rotation.y = TOWER.turn;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.updateMatrixWorld();
    root.add(mesh);
  });
  return root;
}
