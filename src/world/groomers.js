// Piste groomers, out after dark on runs that are closed by then: up one side
// and down the other, with their headlights lighting the snow in front
// (LAMP_DECLS in nightLights.js), work lights behind and an orange beacon.
import { InstancedMesh, DynamicDrawUsage, Matrix4, MeshPhongMaterial, Vector3 } from 'three';
import { EVENING_RUNS } from '../sim/lamps.js';
import { heightAt } from '../sim/terrain.js';
import { addCloudShadows } from './clouds.js';
import { BEAMS, MovingLights, lampUniforms, lampsLit } from './nightLights.js';
import { Solids } from './solids.js';

// Which runs, and how many machines on each.
const WORK = [{ ref: '3', machines: 2 }, { ref: '2a', machines: 1 }];
const SPEED = 3.4; // m/s
const REACH = 620; // m of a run each looks after
const LANE = 6; // m from the middle of the run
const SEEN = 1600; // m

/** A closed loop ([x, z] every few metres, with the distance to each) up and down `path` ([x, z, half width]). */
export function groomerLoop(path, clear = () => true) {
  // (From the end nearer the field.)
  if (Math.hypot(...path.at(-1).slice(0, 2)) < Math.hypot(...path[0].slice(0, 2))) path = path.slice().reverse();
  // The longest stretch wide enough and out of everyone's way, no longer than REACH.
  let best = [];
  let run = [];
  let l = 0;
  const flush = () => {
    if (run.length > best.length) best = run;
    run = [];
    l = 0;
  };
  for (const [i, q] of path.entries()) {
    if (q[2] < LANE + 5 || !clear(q[0], q[1])) {
      flush();
      continue;
    }
    if (run.length) l += Math.hypot(q[0] - path[i - 1][0], q[1] - path[i - 1][1]);
    if (l > REACH) flush();
    run.push(q);
  }
  flush();
  if (best.length < 6) return null;
  // Smoothed, so it steers gently.
  let mid = best.map(([x, z]) => [x, z]);
  for (let k = 0; k < 6; k++) mid = mid.map((p, i) => (i && i < mid.length - 1 ? [0, 1].map((c) => (mid[i - 1][c] + 2 * p[c] + mid[i + 1][c]) / 4) : p));
  const side = (i) => {
    const [a, b] = [mid[Math.max(0, i - 1)], mid[Math.min(mid.length - 1, i + 1)]];
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [-(b[1] - a[1]) / d, (b[0] - a[0]) / d];
  };
  const pts = [];
  const lane = (i, s) => pts.push([mid[i][0] + side(i)[0] * LANE * s, mid[i][1] + side(i)[1] * LANE * s]);
  // Round the end, in a half circle.
  const turn = (i, s) => {
    const [nx, nz] = side(i);
    const [tx, tz] = [nz * s, -nx * s]; // (on, past the end)
    for (let k = 1; k < 8; k++) {
      const a = (k / 8) * Math.PI;
      pts.push([mid[i][0] + LANE * (nx * s * Math.cos(a) + tx * Math.sin(a)), mid[i][1] + LANE * (nz * s * Math.cos(a) + tz * Math.sin(a))]);
    }
  };
  for (let i = 0; i < mid.length; i++) lane(i, 1);
  turn(mid.length - 1, 1);
  for (let i = mid.length - 1; i >= 0; i--) lane(i, -1);
  turn(0, -1);
  pts.push([...pts[0]]);
  const s = [0];
  for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  return { pts, s, length: s.at(-1) };
}

/** Where on its loop, `d` m round: [x, z]. */
export function loopAt({ pts, s, length }, d) {
  d = ((d % length) + length) % length;
  let [a, b] = [0, s.length - 1];
  while (b - a > 1) {
    const m = (a + b) >> 1;
    if (s[m] <= d) a = m;
    else b = m;
  }
  const f = (d - s[a]) / (s[b] - s[a] || 1);
  return [pts[a][0] + (pts[b][0] - pts[a][0]) * f, pts[a][1] + (pts[b][1] - pts[a][1]) * f];
}

/** The machine, facing +z, its tracks on y = 0. */
function groomer() {
  const s = new Solids();
  const [red, black, grey, glass, white] = ['#c2281d', '#17191b', '#6d757a', '#22313c', '#e9ecec'];
  for (const side of [-1, 1]) {
    // The wide tracks, sloping up at both ends, on their wheels.
    const x = side * 1.45;
    s.box(x, 0.1, 0, 1.25, 0.14, 3.9, black).box(x, 0.86, 0.1, 1.25, 0.1, 4.3, black);
    s.box(x, 0.46, 2.28, 1.25, 0.12, 1.0, black, [0.95, 0, 0]).box(x, 0.46, -2.2, 1.25, 0.12, 1.0, black, [-0.95, 0, 0]);
    for (let k = -2; k <= 2; k++) s.bar([x - 0.3, 0.48, k * 0.84], [x + 0.3, 0.48, k * 0.84], 0.33, grey, 12);
    for (let k = -4; k <= 4; k++) s.box(x, 0.94, k * 0.48, 1.3, 0.07, 0.07, grey);
    s.box(x, 1.08, 0.1, 1.3, 0.07, 3.6, red); // mudguard
  }
  s.box(0, 0.85, 0, 1.7, 0.75, 4.3, black);
  // The cab, forward, and the engine behind it.
  s.box(0, 1.42, 0.95, 2.3, 0.62, 2.0, red);
  s.box(0, 2.1, 0.9, 2.05, 0.8, 1.75, glass);
  s.box(0, 2.56, 0.85, 2.2, 0.14, 1.95, red);
  for (const x of [-1, 1]) for (const z of [0.02, 1.78]) s.box(x * 1.0, 2.1, z, 0.09, 0.86, 0.09, red);
  s.box(0, 1.6, -1.15, 2.0, 0.9, 1.9, red).box(0, 2.07, -1.15, 1.7, 0.06, 1.6, black);
  s.bar([0.75, 2.0, -0.45], [0.75, 2.75, -0.45], 0.08, grey, 8);
  // Lamps along the cab's roof, front and back, and low on the front.
  for (const x of [-0.8, -0.3, 0.3, 0.8]) s.box(x, 2.7, 1.75, 0.3, 0.17, 0.12, white);
  for (const x of [-0.6, 0.6]) s.box(x, 2.7, -0.1, 0.26, 0.16, 0.12, white).box(x, 1.45, 1.98, 0.3, 0.18, 0.06, white);
  s.bar([-0.75, 2.62, 0.4], [-0.75, 2.86, 0.4], 0.09, '#ff8a1e', 8); // the beacon
  // The blade on its arms, its ends angled in.
  for (const x of [-0.6, 0.6]) s.bar([x, 0.6, 2.0], [x, 0.5, 3.1], 0.09, grey, 6);
  s.box(0, 0.55, 3.25, 3.5, 0.95, 0.12, red, [-0.18, 0, 0]);
  for (const side of [-1, 1]) s.box(side * 2.1, 0.55, 3.5, 0.95, 0.95, 0.12, red, [-0.18, side * -0.55, 0]);
  s.box(0, 0.08, 3.32, 3.6, 0.1, 0.1, grey);
  // The tiller behind, under its hood, and the comb that leaves the corduroy.
  for (const x of [-0.5, 0.5]) s.bar([x, 0.75, -2.1], [x, 0.5, -3.1], 0.08, grey, 6);
  s.box(0, 0.42, -3.3, 4.5, 0.42, 0.75, black).box(0, 0.66, -3.25, 4.4, 0.08, 0.7, red);
  s.box(0, 0.12, -3.95, 4.6, 0.05, 0.75, '#2c3033', [-0.16, 0, 0]);
  return s.geometry();
}

// Each machine's lights: where on it, which way they shine (+1 ahead, -1
// back, 0 all round), how big and what colour.
const LIGHTS = [
  { at: [-0.55, 2.72, 1.95], way: 1, size: 1.7, rgb: [0.95, 1, 1.05] },
  { at: [0.55, 2.72, 1.95], way: 1, size: 1.7, rgb: [0.95, 1, 1.05] },
  { at: [0, 2.72, -0.3], way: -1, size: 1.4, rgb: [0.9, 0.92, 0.9] },
  { at: [-0.75, 2.95, 0.4], way: 0, size: 1.3, rgb: [1.3, 0.5, 0.08] },
];

/** The groomers. `move(time, eye, view)` drives them; `clear(x, z)`: may one work there? */
export function groomersOn(pistes, clear) {
  const machines = [];
  for (const { ref, machines: n } of WORK) {
    if (EVENING_RUNS.includes(ref)) continue;
    const loops = pistes.filter((p) => p.ref === ref).map((p) => groomerLoop(p.path, clear)).filter(Boolean);
    const loop = loops.sort((a, b) => b.length - a.length)[0];
    if (loop) for (let k = 0; k < n; k++) machines.push({ loop, from: (k / n + 0.12) * loop.length });
  }
  const most = Math.max(1, machines.length);
  const mesh = new InstancedMesh(groomer(), addCloudShadows(new MeshPhongMaterial({ vertexColors: true, shininess: 40, specular: '#333a3e' })), most);
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  const lights = new MovingLights(machines.flatMap(() => LIGHTS));
  mesh.add(lights.mesh);
  mesh.machines = machines;
  const [ahead, left, up, p] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  const at = new Matrix4();
  const { beamAt, beamTo } = lampUniforms;
  const off = () => {
    mesh.visible = false;
    for (const b of beamAt.value) b.w = 0;
  };
  mesh.move = (time, eye, view = null) => {
    const on = lampsLit();
    if (!on || !eye || !machines.length) return off();
    let n = 0;
    machines.forEach(({ loop, from }, k) => {
      const d = from + time * SPEED;
      const [x, z] = loopAt(loop, d);
      const [fx, fz] = loopAt(loop, d + 2);
      const [bx, bz] = loopAt(loop, d - 2);
      const [fy, by] = [heightAt(fx, fz), heightAt(bx, bz)];
      ahead.set(fx - bx, fy - by, fz - bz).normalize();
      const h = Math.hypot(ahead.x, ahead.z);
      const [lx, lz] = [(ahead.z / h) * 1.5, (-ahead.x / h) * 1.5];
      left.set(2 * lx, heightAt(x + lx, z + lz) - heightAt(x - lx, z - lz), 2 * lz).normalize();
      up.crossVectors(ahead, left).normalize();
      left.crossVectors(up, ahead);
      at.makeBasis(left, up, ahead).setPosition(x, Math.max((fy + by) / 2, heightAt(x, z)) + 0.02, z);
      const far = Math.hypot(eye.x - x, eye.z - z);
      if (far < SEEN && (!view || view.sees(x, fy + 1, z, 6))) mesh.setMatrixAt(n++, at);
      LIGHTS.forEach((l, i) => {
        p.set(...l.at).applyMatrix4(at);
        // (Lamps facing away don't show; the beacon flashes round.)
        const facing = l.way * ((eye.x - p.x) * ahead.x + (eye.y - p.y) * ahead.y + (eye.z - p.z) * ahead.z);
        const lit = l.way ? facing > 0 : (time * 1.4 + k * 0.37) % 1 < 0.4;
        if (lit) lights.at.setXYZ(k * LIGHTS.length + i, p.x, p.y, p.z);
        else lights.at.setXYZ(k * LIGHTS.length + i, x, -1e5, z);
      });
      if (k < BEAMS) {
        p.set(0, 2.9, 2).applyMatrix4(at);
        beamAt.value[k].set(p.x, p.y, p.z, on);
        // (Dipped a little.)
        beamTo.value[k].copy(ahead).addScaledVector(up, -0.13).normalize();
      }
    });
    mesh.visible = true; // (for its lights, though it be out of view)
    mesh.count = n;
    if (n) {
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, n * 16);
      mesh.instanceMatrix.needsUpdate = true;
    }
    lights.show(machines.length * LIGHTS.length);
  };
  off();
  return mesh;
}
