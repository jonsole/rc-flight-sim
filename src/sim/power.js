// Overhead lines at a real site (LOCATION.data.power, from OpenStreetMap):
// steel pylons carrying six wires and an earth wire, or wooden poles
// with three wires on a cross-arm. One description for the drawing
// (src/world/power.js) and the collisions (src/sim/obstacles.js).
import { LOCATION } from './location.js';
import { heightAt } from './terrain.js';

/** [across, up] of each wire: from the middle of the line, and from the ground. */
export const PYLON = { height: 27, arms: [[17.5, 3.4], [20.8, 4.4], [24.1, 3.4]], sag: 4 };
export const POLE = { height: 9.2, arms: [[9.05, 1.05]], sag: 0.9 };

/** Every line: { kind, spec, posts: [{ x, y, z, ax, az }], wires: [[{x,y,z}...]] } (ax, az: the way its arms point). */
export function powerLines() {
  const out = [];
  for (const { kind, at } of LOCATION.data?.power ?? []) {
    const spec = kind === 'pylon' ? PYLON : POLE;
    const p = [];
    for (let i = 0; i < at.length; i += 2) p.push([at[i], at[i + 1]]);
    const posts = p.map(([x, z], i) => {
      const [ax, az] = p[Math.max(0, i - 1)];
      const [bx, bz] = p[Math.min(p.length - 1, i + 1)];
      const l = Math.hypot(bx - ax, bz - az) || 1;
      return { x, y: heightAt(x, z), z, ax: (bz - az) / l, az: -(bx - ax) / l };
    });
    const ends = spec.arms.flatMap(([h, w]) => [[-w, h], [w, h]]);
    ends.push([0, spec.height]);
    const wires = [];
    for (let i = 1; i < posts.length; i++) {
      const [a, b] = [posts[i - 1], posts[i]];
      const span = Math.hypot(b.x - a.x, b.z - a.z);
      if (span < 3 || span > 450) continue;
      const n = Math.max(3, Math.min(10, Math.round(span / 25)));
      for (const [w, h] of ends) {
        const wire = [];
        for (let k = 0; k <= n; k++) {
          const t = k / n;
          const at1 = (key, arm) => a[key] + a[arm] * w + (b[key] + b[arm] * w - a[key] - a[arm] * w) * t;
          wire.push({ x: at1('x', 'ax'), y: a.y + (b.y - a.y) * t + h - spec.sag * Math.min(1.6, (span / (kind === 'pylon' ? 250 : 70)) ** 2) * 4 * t * (1 - t), z: at1('z', 'az') });
        }
        wires.push(wire);
      }
    }
    out.push({ kind, spec, posts, wires });
  }
  return out;
}
