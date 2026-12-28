// The club lake's wooden jetty: a plank deck on posts, out from the shore
// nearest the pilot. For the drawing (src/world/reeds.js) and collisions.
import { LAKE, lakeQ } from './lake.js';
import { heightAt } from './terrain.js';

export const JETTY = LAKE && (() => {
  // (The pier on the promenade, as mapped: float planes start off its end.)
  if (LAKE.bohinj) return { x: -72.2, z: 54.8, dx: -0.464, dz: -0.886, length: 23, width: 2.4, y: -4.3 };
  if (LAKE.alpine) {
    const z = -264;
    let x = 145;
    while (x > 0 && lakeQ(x, z) > 1.13) x -= .25;
    return { x, z, dx: -1, dz: 0, length: 20, width: 1.8, y: LAKE.level + .5 };
  }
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
