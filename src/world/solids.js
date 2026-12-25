// Building shapes out of simple solids, all in one vertex-coloured mesh.
import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, Euler, Float32BufferAttribute, Matrix4, Quaternion, SphereGeometry, Vector3 } from 'three';

const Y = new Vector3(0, 1, 0);
const _c = new Color();
const _m = new Matrix4();
const _q = new Quaternion();
const _e = new Euler();
const _s = new Vector3();
const _p = new Vector3();

export class Solids {
  constructor() {
    this.pos = [];
    this.nor = [];
    this.col = [];
    this.at = new Matrix4(); // everything added is placed by this
  }

  /** Any geometry, placed by `m`, in one colour. */
  add(geo, m, colour) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (geo.index) geo.dispose();
    g.applyMatrix4(m).applyMatrix4(this.at);
    _c.set(colour);
    const p = g.attributes.position.array;
    const n = g.attributes.normal.array;
    for (let i = 0; i < p.length; i += 3) {
      this.pos.push(p[i], p[i + 1], p[i + 2]);
      this.nor.push(n[i], n[i + 1], n[i + 2]);
      this.col.push(_c.r, _c.g, _c.b);
    }
    g.dispose();
    return this;
  }

  /** A box round (x, y, z), turned by [rx, ry, rz]. */
  box(x, y, z, w, h, d, colour, turn = [0, 0, 0]) {
    _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(...turn)), _s.set(1, 1, 1));
    return this.add(new BoxGeometry(w, h, d), _m, colour);
  }

  /** A round bar between two points (r1 at the far end). */
  bar(a, b, r, colour, sides = 6, r1 = r) {
    const from = new Vector3(...a);
    const to = new Vector3(...b);
    const len = from.distanceTo(to);
    _q.setFromUnitVectors(Y, to.clone().sub(from).normalize());
    _m.compose(from.lerp(to, 0.5), _q, _s.set(1, 1, 1));
    return this.add(new CylinderGeometry(r1, r, len, sides), _m, colour);
  }

  /** A bent bar through a list of points. */
  pipe(points, r, colour, sides = 6) {
    for (let i = 1; i < points.length; i++) this.bar(points[i - 1], points[i], r, colour, sides);
    return this;
  }

  /** Flat faces between two rings of points (the lower first, going round x to z), each its own shade. */
  prism(low, high, colour) {
    const n = low.length;
    const v = [];
    for (let i = 0; i < n; i++) {
      const [a, b, c, d] = [low[i], low[(i + 1) % n], high[(i + 1) % n], high[i]];
      v.push(...a, ...d, ...b, ...d, ...c, ...b);
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(v, 3));
    g.computeVertexNormals();
    return this.add(g, _m.identity(), colour);
  }

  ball(x, y, z, r, colour, scale = [1, 1, 1], detail = 8) {
    _m.compose(_p.set(x, y, z), _q.identity(), _s.set(...scale));
    return this.add(new SphereGeometry(r, detail, Math.max(4, detail - 2)), _m, colour);
  }

  /**
   * A smooth skin through a stack of rings: `rings` [{ points: [[x, y, z]..],
   * colour(j) }], each of the same number of points; closed round and capped.
   */
  skin(rings, { closed = true, cap = true } = {}) {
    const n = rings[0].points.length;
    const v = rings.map((r) => r.points.map((q) => new Vector3(...q)));
    const N = v.map((ring, i) => ring.map((_, j) => {
      const up = v[Math.min(v.length - 1, i + 1)][j].clone().sub(v[Math.max(0, i - 1)][j]);
      const jl = closed ? (j + n - 1) % n : Math.max(0, j - 1);
      const jr = closed ? (j + 1) % n : Math.min(n - 1, j + 1);
      return ring[jr].clone().sub(ring[jl]).cross(up).normalize().negate();
    }));
    const put = (i, j, colour, normal = N[i][j]) => {
      const q = v[i][j].clone().applyMatrix4(this.at);
      const m = normal.clone().transformDirection(this.at);
      _c.set(colour);
      this.pos.push(q.x, q.y, q.z);
      this.nor.push(m.x, m.y, m.z);
      this.col.push(_c.r, _c.g, _c.b);
    };
    for (let i = 1; i < v.length; i++) {
      for (let j = 0; j < (closed ? n : n - 1); j++) {
        const k = (j + 1) % n;
        const c = rings[i - 1].colour(j);
        put(i - 1, j, c); put(i, j, c); put(i, k, c);
        put(i - 1, j, c); put(i, k, c); put(i - 1, k, c);
      }
    }
    if (cap) {
      for (const [i, up] of [[0, -1], [v.length - 1, 1]]) {
        const normal = new Vector3(0, up, 0);
        const c = rings[i].colour(-1);
        for (let j = 1; j < n - 1; j++) {
          const [a, b] = up > 0 ? [j + 1, j] : [j, j + 1];
          put(i, 0, c, normal); put(i, a, c, normal); put(i, b, c, normal);
        }
      }
    }
    return this;
  }

  geometry() {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new Float32BufferAttribute(this.col, 3));
    return g;
  }
}
