// People on the pistes and the chairs: a skier going down in linked turns,
// and one sitting. The jacket takes the instance's colour (white here); the
// rest is dark enough to stay dark.
import { DynamicDrawUsage, Color, InstancedMesh, MeshLambertMaterial, Object3D } from 'three';
import { EVENING_RUNS } from '../sim/lamps.js';
import { heightAt } from '../sim/terrain.js';
import { Solids } from './solids.js';

const jacket = '#ffffff';
const trousers = '#191d24';
const boots = '#2c2f33';
const skin = '#8a6048';

/** Skiing down, facing +z: knees and hips bent, arms out with the poles back. */
function skier() {
  const s = new Solids();
  for (const x of [-0.13, 0.13]) {
    s.box(x, 0.03, 0.08, 0.075, 0.025, 1.6, '#3b6ea8').box(x, 0.08, 0.93, 0.075, 0.025, 0.24, '#3b6ea8', [-0.45, 0, 0]);
    s.box(x, 0.14, 0, 0.11, 0.2, 0.28, boots);
    s.bar([x, 0.2, 0], [x, 0.52, 0.17], 0.075, trousers, 6);
    s.bar([x, 0.52, 0.17], [x * 0.9, 0.86, -0.1], 0.09, trousers, 6);
  }
  s.bar([0, 0.84, -0.1], [0, 1.34, 0.12], 0.16, jacket, 8, 0.19);
  s.ball(0, 1.36, 0.12, 0.19, jacket, [1.1, 0.7, 0.9], 8);
  s.ball(0, 1.58, 0.19, 0.12, skin, [1, 1.1, 1], 8).ball(0, 1.62, 0.17, 0.142, '#22262b', [1, 0.95, 1.05], 8);
  s.box(0, 1.59, 0.3, 0.2, 0.08, 0.04, '#d58a2a');
  for (const x of [-1, 1]) {
    s.bar([x * 0.2, 1.36, 0.12], [x * 0.33, 1.12, 0.2], 0.06, jacket, 6);
    s.bar([x * 0.33, 1.12, 0.2], [x * 0.32, 1.05, 0.46], 0.05, jacket, 6);
    s.ball(x * 0.32, 1.05, 0.5, 0.06, boots, [1, 1, 1], 6);
    s.bar([x * 0.33, 1.12, 0.5], [x * 0.46, 0.3, -0.42], 0.012, '#8d9499', 4);
  }
  return s.geometry();
}

/** Sitting on a chair, facing +z: hips at the origin, skis on the footrest. */
export function seatedSkier() {
  const s = new Solids();
  s.bar([0, 0.12, -0.02], [0, 0.62, -0.1], 0.17, jacket, 8, 0.18);
  s.ball(0, 0.62, -0.1, 0.18, jacket, [1.1, 0.6, 0.9], 8);
  s.ball(0, 0.84, -0.06, 0.12, skin, [1, 1.1, 1], 8).ball(0, 0.88, -0.08, 0.142, '#22262b', [1, 0.95, 1.05], 8);
  s.box(0, 0.85, 0.05, 0.2, 0.08, 0.04, '#d58a2a');
  for (const x of [-0.1, 0.1]) {
    s.bar([x, 0.1, 0], [x, 0.12, 0.46], 0.085, trousers, 6);
    s.bar([x, 0.12, 0.46], [x, -0.32, 0.54], 0.07, trousers, 6);
    s.box(x, -0.38, 0.56, 0.11, 0.2, 0.28, boots);
    s.box(x, -0.49, 0.66, 0.075, 0.03, 1.5, '#a83b3b', [0.12, 0, 0]);
    s.bar([x * 1.9, 0.56, -0.08], [x * 2.1, 0.3, 0.24], 0.055, jacket, 6);
  }
  return s.geometry();
}

/**
 * Skiers coming down the runs, in linked turns across each.
 * @param {{ path: number[][] }[]} runs  middles, top to bottom: [x, z, half width]
 */
export function skiersOn(runs) {
  const list = [];
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (const { path, ref } of runs) {
    const s = [0];
    for (let i = 1; i < path.length; i++) s.push(s[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
    const length = s.at(-1);
    if (length < 150) continue;
    for (let k = 0; k < Math.min(9, Math.round(length / 110)); k++) {
      list.push({ evening: EVENING_RUNS.includes(ref), path, s, length, phase: rnd() * length, speed: 6 + rnd() * 7, wave: 26 + rnd() * 26, swing: 0.25 + rnd() * 0.45, off: (rnd() - 0.5) * 0.5 });
    }
  }
  const mesh = new InstancedMesh(skier(), new MeshLambertMaterial({ vertexColors: true }), Math.max(1, list.length));
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  for (const q of list) q.colour = new Color().setHSL(rnd(), 0.65, 0.35 + rnd() * 0.3);
  mesh.setColorAt(0, new Color());
  const o = new Object3D();
  o.rotation.order = 'YXZ';
  // Where one is `d` m down its run.
  const place = (q, d) => {
    let i = 1;
    while (i < q.s.length - 1 && q.s[i] < d) i++;
    const f = Math.min(1, Math.max(0, (d - q.s[i - 1]) / (q.s[i] - q.s[i - 1])));
    const [x0, z0, w0] = q.path[i - 1];
    const [x1, z1, w1] = q.path[i];
    const l = q.s[i] - q.s[i - 1];
    const nx = -(z1 - z0) / l;
    const nz = (x1 - x0) / l;
    const across = (q.off + q.swing * Math.sin((d / q.wave) * 2 * Math.PI)) * Math.max(0, w0 + (w1 - w0) * f - 3);
    return [x0 + (x1 - x0) * f + nx * across, z0 + (z1 - z0) * f + nz * across];
  };
  /** `view`: what the camera sees (ViewCone): the others are left out. After dark (`night`) they're only on the lit runs. */
  mesh.move = (time, view = null, night = false) => {
    let n = 0;
    for (const q of list) {
      if (night && !q.evening) continue;
      const d = (q.phase + time * q.speed) % q.length;
      const [x, z] = place(q, d);
      const y = heightAt(x, z);
      if (view && !view.sees(x, y + 1, z, 2)) continue;
      const [x1, z1] = place(q, Math.min(q.length, d + 1.2));
      const [x2, z2] = place(q, Math.min(q.length, d + 2.4));
      const yaw = Math.atan2(x1 - x, z1 - z);
      o.position.set(x, y, z);
      // Leaning into the turn, and tipped with the slope.
      let turn = Math.atan2(x2 - x1, z2 - z1) - yaw;
      turn = Math.atan2(Math.sin(turn), Math.cos(turn));
      o.rotation.set(-Math.atan2(heightAt(x1, z1) - y, Math.max(0.2, Math.hypot(x1 - x, z1 - z))), yaw, -Math.max(-0.5, Math.min(0.5, turn * q.speed * 0.28)));
      // (Come and gone at the run's ends, not popping up.)
      o.scale.setScalar(Math.min(1, d / 6, (q.length - d) / 6) || 1e-3);
      o.updateMatrix();
      mesh.setColorAt(n, q.colour);
      mesh.setMatrixAt(n++, o.matrix);
    }
    mesh.count = n;
    mesh.visible = n > 0;
    if (!n) return;
    for (const a of [mesh.instanceMatrix, mesh.instanceColor]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * a.itemSize);
      a.needsUpdate = true;
    }
  };
  return mesh;
}
