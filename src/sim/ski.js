import { clubAngle } from './location.js';
import { heightAt } from './terrain.js';

// Mapped waypoints include terminal machinery and some long unsupported
// spans. Space the intermediate supports to follow the ground profile.
export function liftLines(ski) {
  return ski.lifts.map(({ kind, path }) => {
    const [x, z] = path[0], [endX, endZ] = path.at(-1);
    const length = Math.hypot(endX - x, endZ - z);
    const count = Math.ceil(length / (kind === 't-bar' ? 55 : 84));
    const height = kind === 't-bar' ? 5 : 13;
    const towers = Array.from({ length: count + 1 }, (_, i) => {
      const a = x + (endX - x) * i / count;
      const b = z + (endZ - z) * i / count;
      const base = heightAt(a, b);
      return { x: a, z: b, base, top: base + height };
    });
    return { kind, length, towers, dx: (endX - x) / length, dz: (endZ - z) / length };
  });
}

// A common cable path for the drawing and collision segments.
export function cablePoint(out, line, f, side) {
  const { towers, dx, dz, kind } = line;
  const spans = towers.length - 1;
  const i = Math.min(spans - 1, Math.floor(f * spans));
  const a = towers[i], b = towers[i + 1], k = f * spans - i;
  const drag = kind === 't-bar';
  const offset = side * (drag ? 1.1 : 3);
  return out.set(a.x + (b.x - a.x)*k + offset*dz,
    a.top + (b.top - a.top)*k - (drag ? 2 : 6)*k*(1-k), a.z + (b.z - a.z)*k - offset*dx);
}

// Wheeled models would slide or tip over before throttle-up. Place them
// already flying just off the slope, in separate multiplayer lanes.
export function skiStart(lane, high) {
  const distance = high ? 45 : 16;
  const h = -clubAngle();
  const x = distance * Math.cos(h) + lane * 4 * Math.sin(h);
  const z = -distance * Math.sin(h) + lane * 4 * Math.cos(h);
  return { x, z, y: heightAt(x, z) + (high ? 30 : 7), h };
}
