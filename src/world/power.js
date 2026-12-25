// Pylons, wooden poles and their wires (src/sim/power.js), drawn.
import { BufferGeometry, Float32BufferAttribute, Group, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshLambertMaterial } from 'three';
import { Solids } from './solids.js';
import { addCloudShadows } from './clouds.js';
import { addSnowCover } from './snow.js';
import { POLE, PYLON } from '../sim/power.js';

const STEEL = '#8b9290';

/** A lattice pylon, its arms along x: four legs drawn in, braced, three pairs of arms. */
function pylon() {
  const s = new Solids();
  const H = PYLON.height;
  // Half its width at each height: splayed feet, a waist, a slim body, a peak.
  const half = (y) => (y < 14 ? 2.6 - (1.75 * y) / 14 : y < 25 ? 0.85 - (0.35 * (y - 14)) / 11 : 0.5 * Math.max(0.06, (H - y) / (H - 25)));
  const levels = [0, 4.2, 7.8, 10.9, 13.6, 15.8, 17.5, 19.2, 20.8, 22.5, 24.1, 25.4, H];
  const C = [[1, 1], [1, -1], [-1, -1], [-1, 1]];
  for (let i = 1; i < levels.length; i++) {
    const [y0, y1] = [levels[i - 1], levels[i]];
    const [a, b] = [half(y0), half(y1)];
    C.forEach(([x, z], k) => {
      const [x2, z2] = C[(k + 1) % 4];
      s.bar([x * a, y0, z * a], [x * b, y1, z * b], 0.085, STEEL, 4);
      s.bar([x * a, y0, z * a], [x2 * b, y1, z2 * b], 0.045, STEEL, 3).bar([x2 * a, y0, z2 * a], [x * b, y1, z * b], 0.045, STEEL, 3);
      s.bar([x * b, y1, z * b], [x2 * b, y1, z2 * b], 0.04, STEEL, 3);
    });
  }
  for (const [y, w] of PYLON.arms) {
    // (The insulators hang from the arm's end down to the wire.)
    const top = y + 1.5;
    for (const side of [-1, 1]) {
      const b = half(top);
      for (const z of [-b, b]) {
        s.bar([side * b, top, z], [side * w, top, 0], 0.06, STEEL, 4).bar([side * half(top + 1.3), top + 1.3, z], [side * w, top, 0], 0.05, STEEL, 4);
        s.bar([side * (b + w) * 0.5, top, z * 0.5], [side * (b + w) * 0.5, top + 0.62, z * 0.4], 0.035, STEEL, 3);
      }
      s.bar([side * w, top, 0], [side * w, y, 0], 0.07, '#5d6f6c', 6);
    }
  }
  for (const [x, z] of C) s.box(x * 2.6, 0.1, z * 2.6, 0.7, 0.6, 0.7, '#a19d94');
  return s.geometry();
}

/** A creosoted pole with a steel cross-arm and pin insulators. */
function pole() {
  const s = new Solids();
  const [h, w] = POLE.arms[0];
  s.bar([0, -0.5, 0], [0, POLE.height - 0.12, 0], 0.15, '#51443a', 8, 0.105);
  s.box(0, h - 0.24, 0.12, 2 * w + 0.2, 0.1, 0.08, '#777a78');
  for (const x of [-w, w]) s.bar([x, h - 0.2, 0.12], [x, h, 0.05], 0.05, '#7a5b46', 6);
  s.bar([0, POLE.height - 0.15, 0], [0, POLE.height, 0], 0.05, '#7a5b46', 6);
  return s.geometry();
}

export function drawPower(lines) {
  const root = new Group();
  const mat = addSnowCover(addCloudShadows(new MeshLambertMaterial({ vertexColors: true })), { flatness: 0.8 });
  for (const [kind, build] of [['pylon', pylon], ['pole', pole]]) {
    const posts = lines.filter((l) => l.kind === kind).flatMap((l) => l.posts);
    if (!posts.length) continue;
    // (The same post in two lines that meet: once.)
    const seen = new Map(posts.map((p) => [`${Math.round(p.x)},${Math.round(p.z)}`, p]));
    const mesh = new InstancedMesh(build(), mat, seen.size);
    const m = new Matrix4();
    [...seen.values()].forEach((p, i) => mesh.setMatrixAt(i, m.set(p.ax, 0, -p.az, p.x, 0, 1, 0, p.y, p.az, 0, p.ax, p.z, 0, 0, 0, 1)));
    mesh.castShadow = true;
    mesh.computeBoundingSphere();
    root.add(mesh);
  }
  // The wires: lines a pixel wide, fainter than a solid one (they're much
  // thinner than a pixel from where you usually see them).
  const pos = [];
  for (const { wires } of lines) {
    for (const w of wires) for (let i = 1; i < w.length; i++) pos.push(w[i - 1].x, w[i - 1].y, w[i - 1].z, w[i].x, w[i].y, w[i].z);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  root.add(new LineSegments(g, new LineBasicMaterial({ color: '#2f3436', transparent: true, opacity: 0.45, depthWrite: false })));
  return root;
}

/** Football goals: white posts and a net, at [x, z, heading of the pitch]. */
export function drawGoals(goals, heightAt) {
  const s = new Solids();
  for (const [x, z, a] of goals) {
    // Across the pitch, and out behind the line: away from the other goal.
    const [bx, bz] = [-Math.sin(a), Math.cos(a)];
    const near = goals.reduce((q, g) => (g[0] === x && g[1] === z ? q : Math.hypot(g[0] - x, g[1] - z) < Math.hypot(q[0] - x, q[1] - z) ? g : q), [1e6, 1e6]);
    const l = Math.hypot(x - near[0], z - near[1]) || 1;
    const [ox, oz] = [(x - near[0]) / l, (z - near[1]) / l];
    const y = heightAt(x, z);
    const P = (u, h, o) => [x + bx * u + ox * o, y + h, z + bz * u + oz * o];
    const [W, H] = [3.66, 2.44];
    s.pipe([P(-W, 0, 0), P(-W, H, 0), P(W, H, 0), P(W, 0, 0)], 0.055, '#f1f1ee', 8);
    for (const u of [-W, W]) s.pipe([P(u, H, 0), P(u, H, 0.8), P(u, 0, 1.9), P(u, 0, 0)], 0.025, '#d9d9d6', 5);
    s.bar(P(-W, 0.03, 1.9), P(W, 0.03, 1.9), 0.025, '#d9d9d6', 5);
    for (let k = 0; k <= 12; k++) s.pipe([P(-W + (2 * W * k) / 12, H, 0.8), P(-W + (2 * W * k) / 12, 0, 1.9)], 0.006, '#e8e8e6', 3);
    for (let k = 1; k <= 5; k++) s.bar(P(-W, H * (1 - k / 6), 0.8 + (1.1 * k) / 6), P(W, H * (1 - k / 6), 0.8 + (1.1 * k) / 6), 0.006, '#e8e8e6', 3);
  }
  const m = new Mesh(s.geometry(), addCloudShadows(new MeshLambertMaterial({ vertexColors: true })));
  m.castShadow = true;
  return m;
}
