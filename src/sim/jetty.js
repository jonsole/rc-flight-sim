// The club lake's wooden jetty: a plank deck on posts, out from the shore
// nearest the pilot. For the drawing (src/world/reeds.js) and collisions.
import { LAKE, lakeQ } from './lake.js';
import { heightAt } from './terrain.js';

export const JETTY = LAKE && (() => {
  const l = Math.hypot(LAKE.x, LAKE.z);
  const [dx, dz] = [LAKE.x / l, LAKE.z / l];
  let s = 0;
  while (s < l && lakeQ(dx * s, dz * s) > 1.1) s += 0.25;
  const y = LAKE.level + 0.5;
  return { x: dx * s, z: dz * s, dx, dz, length: 11, width: 1.5, y };
})();

/** A point on it: `along` from the shore, `across` from its middle. */
export const jettyAt = (along, across) => [JETTY.x + JETTY.dx * along - JETTY.dz * across, JETTY.z + JETTY.dz * along + JETTY.dx * across];

/** Its posts: { x, z, y0, y1 }. */
export function jettyPosts() {
  const out = [];
  for (let s = 0.4; s <= JETTY.length; s += 2.65) {
    for (const side of [-1, 1]) {
      const [x, z] = jettyAt(s, side * (JETTY.width / 2 - 0.05));
      out.push({ x, z, y0: heightAt(x, z) - 0.4, y1: JETTY.y + (s > JETTY.length - 3 || s < 1 ? 0.75 : 0.05) });
    }
  }
  return out;
}
