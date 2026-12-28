// Reed beds round the lakes and ponds (the made-up club lake and a real
// site's), and the club's jetty.
import { BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Group, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, Quaternion, Vector3 } from 'three';
import { LOCATION } from '../sim/location.js';
import { LAKE, lakeQ } from '../sim/lake.js';
import { heightAt } from '../sim/terrain.js';
import { JETTY, jettyAt, jettyPosts } from '../sim/jetty.js';
import { Solids } from './solids.js';
import { addCloudShadows } from './clouds.js';
import { addSnowCover } from './snow.js';

function random(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

/** One clump, 1 m tall: bent blades, and a few stems with brown heads. */
function clump() {
  const rnd = random(11);
  const pos = [];
  const col = [];
  const nor = [];
  const tri = (pts, shades) => {
    pts.forEach((p, i) => {
      pos.push(...p);
      col.push(...shades[i]);
      nor.push(0.2 * (rnd() - 0.5), 1, 0.2 * (rnd() - 0.5));
    });
  };
  for (let i = 0; i < 13; i++) {
    const a = rnd() * 6.2832;
    const r = Math.sqrt(rnd()) * 0.5;
    const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
    const h = 0.6 + 0.4 * rnd();
    const b = rnd() * 6.2832;
    const [ux, uz] = [Math.cos(b) * 0.022, Math.sin(b) * 0.022];
    const lean = 0.06 + 0.16 * rnd();
    const [lx, lz] = [Math.cos(a) * lean, Math.sin(a) * lean];
    const [low, mid, top] = [[0.3, 0.34, 0.16], [0.62, 0.72, 0.3], [0.95, 0.92, 0.55]];
    const m = [x + lx * 0.35, h * 0.62, z + lz * 0.35];
    tri([[x - ux, -0.3, z - uz], [x + ux, -0.3, z + uz], m], [low, low, mid]);
    tri([[m[0] - ux, m[1] - 0.25, m[2] - uz], [m[0] + ux, m[1] - 0.25, m[2] + uz], [x + lx, h, z + lz]], [mid, mid, top]);
    if (i % 4 === 0) {
      // A bulrush: its head on a thin stem.
      const t = h * 1.05;
      const brown = [0.3, 0.16, 0.08];
      for (const [vx, vz] of [[0.02, 0], [0, 0.02]]) {
        tri([[x - vx, t - 0.13, z - vz], [x + vx, t - 0.13, z + vz], [x + vx, t, z + vz]], [brown, brown, brown]);
        tri([[x - vx, t - 0.13, z - vz], [x + vx, t, z + vz], [x - vx, t, z - vz]], [brown, brown, brown]);
        tri([[x - 0.007, 0, z], [x + 0.007, 0, z], [x, t - 0.1, z]], [mid, mid, mid]);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new Float32BufferAttribute(col, 3));
  return g;
}

/** Where reeds grow, one list for each shore: { x, y, z, h }. In beds with gaps between, from the edge to knee-deep water. */
export function reedSpots() {
  const out = [];
  const walk = (ring, level, seed) => {
    const rnd = random(seed);
    const spots = [];
    let [bed, left] = [true, 8];
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i];
      const [bx, bz] = ring[(i + 1) % ring.length];
      const l = Math.hypot(bx - ax, bz - az);
      for (let s = rnd(); s < l; s += 0.75) {
        left -= 0.75;
        if (left < 0) {
          bed = !bed;
          left = bed ? 8 + rnd() * 30 : 4 + rnd() * 22;
        }
        if (!bed) continue;
        const [x, z] = [ax + ((bx - ax) * s) / l + (rnd() - 0.5) * 2.6, az + ((bz - az) * s) / l + (rnd() - 0.5) * 2.6];
        const y = heightAt(x, z);
        if (y > level + 0.35 || y < level - 1.1) continue;
        if (JETTY && Math.hypot(x - JETTY.x - JETTY.dx * 3, z - JETTY.z - JETTY.dz * 3) < 6) continue;
        spots.push({ x, y: Math.max(y, level - 0.5), z, h: 1.1 + rnd() * 0.9 + Math.max(0, level - y) * 0.6 });
      }
    }
    if (spots.length) out.push(spots);
  };
  if (LAKE?.bohinj) {
    // (Bohinj's shore is stones: reeds only in the sheltered bay by the bridge.)
    const s = LOCATION.data.shore;
    const bay = [];
    for (let i = 0; i < s.length; i += 2) if (s[i] > -170 && s[i] < -8 && s[i + 1] < -40 && s[i + 1] > -160) bay.push([s[i], s[i + 1]]);
    if (bay.length > 2) walk(bay, LAKE.level, 8);
  } else if (LAKE) {
    const ring = [];
    for (let i = 0; i < 180; i++) {
      const a = (i * Math.PI) / 90;
      let r = 0;
      while (r < Math.max(LAKE.rx, LAKE.rz) * 1.32 && lakeQ(LAKE.x + Math.cos(a) * r, LAKE.z + Math.sin(a) * r) < 0.99) r += 0.25;
      ring.push([LAKE.x + Math.cos(a) * r, LAKE.z + Math.sin(a) * r]);
    }
    walk(ring, LAKE.level, 5);
  }
  (LOCATION.data?.lakes ?? []).forEach(({ level, pts }, k) => {
    walk(Array.from({ length: pts.length / 2 }, (_, i) => [pts[2 * i], pts[2 * i + 1]]), level, 101 + k * 7);
  });
  return out;
}

export function makeReeds() {
  const lists = reedSpots();
  if (!lists.length) return null;
  const root = new Group();
  const g = clump();
  const mat = addSnowCover(addCloudShadows(new MeshLambertMaterial({ vertexColors: true, side: DoubleSide })), { flatness: 0.8 });
  const rnd = random(77);
  const [m, q, up, c] = [new Matrix4(), new Quaternion(), new Vector3(0, 1, 0), new Color()];
  for (const spots of lists) {
    const mesh = new InstancedMesh(g, mat, spots.length);
    spots.forEach(({ x, y, z, h }, i) => {
      const w = 0.8 + rnd() * 0.7;
      m.compose(new Vector3(x, y, z), q.setFromAxisAngle(up, rnd() * 6.2832), new Vector3(w, h, w));
      mesh.setMatrixAt(i, m);
      // Greener and strawier ones.
      mesh.setColorAt(i, c.setRGB(0.42, 0.52, 0.26).lerp(new Color(0.62, 0.54, 0.32), rnd() * 0.8).multiplyScalar(0.55 + rnd() * 0.25));
    });
    mesh.computeBoundingSphere();
    mesh.receiveShadow = true;
    root.add(mesh);
  }
  if (JETTY) root.add(jetty());
  return root;
}

function jetty() {
  const s = new Solids();
  const { length, width, y, dx, dz } = JETTY;
  const turn = -Math.atan2(dz, dx);
  const rnd = random(3);
  // Planks across it, a finger's gap between, no two weathered the same.
  for (let a = 0.07; a < length; a += 0.155) {
    const [x, z] = jettyAt(a, (rnd() - 0.5) * 0.04);
    s.box(x, y - 0.02, z, 0.14, 0.04, width + 0.1, ['#8d8474', '#7f7667', '#978d7b', '#857b69'][Math.floor(rnd() * 4)], [0, turn, 0]);
  }
  for (const o of [-width / 2 + 0.12, width / 2 - 0.12]) {
    const [x, z] = jettyAt(length / 2, o);
    s.box(x, y - 0.12, z, length, 0.15, 0.07, '#5e5446', [0, turn, 0]);
  }
  for (const p of jettyPosts()) s.bar([p.x, p.y0, p.z], [p.x, p.y1, p.z], 0.08, '#6a5f4f', 8);
  const mesh = new Mesh(s.geometry(), addSnowCover(addCloudShadows(new MeshLambertMaterial({ vertexColors: true })), { flatness: 0.6 }));
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
