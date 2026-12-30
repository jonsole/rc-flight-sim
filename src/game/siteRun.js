// The race that belongs to one field (src/game/siteRuns.js): through its
// gates in order, out to the turn and back through them to where it started,
// or round and back to the start. A ski run at the Ski Resort, the old stone
// bridge at Lake Bohinj, the lake at the Country Flying Club...
import { CylinderGeometry, Group, Mesh, MeshStandardMaterial, PlaneGeometry, DoubleSide, TorusGeometry, Vector3 } from 'three';
import { LOCATION } from '../sim/location.js';
import { surfaceAt } from '../sim/water.js';
import { blocked } from './arena.js';
import { crossPlane, segmentTouches, toBody } from './geom.js';
import { formatTime } from './time.js';
import { SITE_RUNS, runGates } from './siteRuns.js';

/** s added for each pole knocked over. */
export const PENALTY = 2;
const POLE = 0.09; // m, its radius
const FLAG = [2.4, 1.5]; // m
const _a = new Vector3();
const _b = new Vector3();
const _c = new Vector3();
const _A = new Vector3();
const _B = new Vector3();
const UP = new Vector3(0, 1, 0);

/** Raise a ring a metre at a time until nothing is in it. */
function raise(env, c, r) {
  if (!env.obstacles) return c;
  const pts = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [0.7, -0.7], [-0.7, 0.7], [-0.7, -0.7]];
  for (let k = 0; k < 40; k++) {
    if (!pts.some(([u, v]) => blocked(env.obstacles, env.ground, c.x + u * r * c.side.x, c.y + v * r, c.z + u * r * c.side.z))) break;
    c.y += 1;
  }
  return c;
}

export class SiteRun {
  static id = 'run';
  static get title() {
    return SITE_RUNS[LOCATION.id]?.title ?? 'Field race';
  }
  static get about() {
    return SITE_RUNS[LOCATION.id]?.about ?? '';
  }

  constructor(env) {
    this.env = env;
    this.group = new Group();
    this.state = 'ready';
    this.at = 0; // how far through the order
    this.penalty = 0;
    const { gates, loop } = runGates(LOCATION.id, env.level);
    this.gates = gates.map((g, k) => this.#gate(g, k, gates.length));
    // Out to the turn and back the way it came, or round to the start.
    const n = this.gates.length;
    const out = this.gates.map((gate) => ({ gate, way: 1 }));
    this.order = loop ? [...out, { gate: this.gates[0], way: 1 }]
      : [...out, ...this.gates.slice(0, n - 1).reverse().map((gate) => ({ gate, way: -1 }))];
    this.turn = loop ? -1 : n - 1;
    // (For AI flyers: src/ml/challengeGuides.js.)
    this.hoops = this.order.map(({ gate, way }) => ({ c: gate.c, n: gate.n.clone().multiplyScalar(way), oneWay: true }));
    this.#paint();
  }

  /** One gate: its middle `c`, the way through it going out `n`, across it `side`. */
  #gate({ x, z, dx, dz, kind = 'ring', r = 4, wide = 10, top = 9, h = 8, floor = null, aim = 0 }, k, count) {
    const n = new Vector3(dx, 0, dz).normalize();
    const side = new Vector3(-n.z, 0, n.x);
    const base = floor ?? surfaceAt(this.env.ground, x, z);
    const g = { kind, n, side, base, down: [0, 0] };
    if (kind === 'ring') {
      g.r = r;
      g.c = raise(this.env, Object.assign(new Vector3(x, base + h, z), { side }), r);
    } else {
      g.wide = wide;
      g.top = top;
      g.c = new Vector3(x, base + top / 2, z);
    }
    // (Where to point: a bridge's arch, not the pier in the middle.)
    g.aim = g.c.clone().addScaledVector(side, aim);
    g.mats = [];
    const paint = (o = {}) => {
      const m = new MeshStandardMaterial({ roughness: 0.55, transparent: true, ...o });
      g.mats.push(m);
      return m;
    };
    if (kind === 'ring') {
      const ring = new Mesh(new TorusGeometry(r + 0.14, 0.14, 10, 56), paint());
      ring.position.copy(g.c);
      ring.quaternion.setFromUnitVectors(new Vector3(0, 0, 1), n);
      this.group.add(ring);
    } else if (kind === 'poles') {
      // As on a race piste: two poles, a flag at the top of each, and
      // a banner over the start and the turn.
      g.poles = [-1, 1].map((s) => {
        const px = x + (side.x * s * wide) / 2;
        const pz = z + (side.z * s * wide) / 2;
        const pole = new Group();
        pole.position.set(px, surfaceAt(this.env.ground, px, pz), pz);
        const stick = new Mesh(new CylinderGeometry(POLE, POLE, top, 8), paint());
        stick.position.y = top / 2;
        const flag = new Mesh(new PlaneGeometry(FLAG[0], FLAG[1]), paint({ side: DoubleSide }));
        flag.position.set((-s * side.x * FLAG[0]) / 2, top - FLAG[1] / 2, -s * side.z * FLAG[0] / 2);
        flag.rotation.y = Math.atan2(n.x, n.z);
        pole.add(stick, flag);
        this.group.add(pole);
        return { foot: pole.position.clone(), top: pole.position.clone().setY(pole.position.y + top), pole, s };
      });
      if (k === 0 || k === count - 1) {
        const banner = new Mesh(new PlaneGeometry(wide, 0.9), paint({ side: DoubleSide }));
        banner.position.set(x, Math.max(...g.poles.map((q) => q.top.y)) + 0.5, z);
        banner.rotation.y = Math.atan2(n.x, n.z);
        this.group.add(banner);
      }
    }
    return g;
  }

  get next() {
    return this.order[this.at] ?? null;
  }

  #paint() {
    const next = this.next?.gate;
    this.gates.forEach((g, k) => {
      const lit = g === next;
      const left = this.order.slice(this.at).some((o) => o.gate === g);
      for (const m of g.mats) {
        m.color.set(lit ? '#ffd020' : !left ? '#40c040' : k % 2 ? '#2050c8' : '#d02828');
        m.emissive.set(lit ? '#806000' : '#000000');
        m.opacity = left ? 1 : 0.35;
      }
    });
  }

  /** Did prev -> p go through this gate: 1 the way out, -1 the way back, 0 not? `miss` says how it was missed. */
  #through(g, prev, p) {
    const x = crossPlane(prev, p, g.c, g.n, _c);
    if (!x) return { way: 0 };
    const way = x.side;
    const across = _b.copy(x.point).sub(g.c).dot(g.side);
    const up = x.point.y - g.c.y;
    if (g.kind === 'ring') {
      const d = Math.hypot(across, up);
      return d <= g.r ? { way } : { way: 0, miss: d < g.r * 3 ? 'Missed the ring: go round again' : '' };
    }
    const aside = Math.abs(across) > g.wide / 2;
    if (!aside && up <= g.top / 2) return { way };
    const near = Math.abs(across) < g.wide * 1.5;
    return { way: 0, miss: !near ? '' : aside ? 'Outside the gate: go round again' : g.kind === 'under' ? 'Under it, not over!' : 'Too high: between the poles' };
  }

  update(ctx) {
    this.#fall(ctx.dt);
    if (this.state === 'done' || ctx.ac.crashed) return;
    const { gate, way } = this.next;
    const pulse = 0.6 + 0.4 * Math.sin(ctx.time * 6);
    for (const m of gate.mats) m.emissiveIntensity = pulse;
    // A pole flown into goes over, and costs time.
    for (const g of this.gates) {
      if (!g.poles || g.c.distanceTo(ctx.pose.p) > g.wide + g.top + ctx.span) continue;
      for (const q of g.poles) {
        if (q.hit) continue;
        toBody(ctx.pose, q.foot, _A);
        toBody(ctx.pose, q.top, _B);
        if (segmentTouches(ctx.shape, _A, _B, ctx.sweep) < 0) continue;
        q.hit = { angle: 0, v: 1.5, axis: new Vector3().crossVectors(UP, _a.copy(ctx.ac.velocity).setY(0).normalize()) };
        if (this.state === 'running') this.penalty += PENALTY;
        ctx.say(this.state === 'running' ? `Hit a pole: ${PENALTY} s` : 'Hit a pole');
        ctx.sfx('bump');
      }
    }
    const t = this.#through(gate, ctx.prev, ctx.pose.p);
    if (!t.way) {
      if (t.miss) ctx.say(t.miss);
      return;
    }
    if (t.way !== way) {
      ctx.say(this.at ? 'The other way through' : 'Start the other way: the arrow shows where to');
      return;
    }
    if (this.state === 'ready') this.state = 'running';
    this.at++;
    if (this.at >= this.order.length) {
      this.state = 'done';
      ctx.sfx('finish');
    } else {
      ctx.say(this.at === 1 ? 'Go!' : this.at - 1 === this.turn ? 'Turn round: back the way you came' : `Gate ${this.at} of ${this.order.length}`);
      ctx.sfx('ding');
    }
    this.#paint();
  }

  #fall(dt) {
    for (const g of this.gates) {
      for (const q of g.poles ?? []) {
        if (!q.hit || q.hit.angle >= 1.5) continue;
        q.hit.v += 6 * dt;
        q.hit.angle = Math.min(1.5, q.hit.angle + q.hit.v * dt);
        q.pole.quaternion.setFromAxisAngle(q.hit.axis, q.hit.angle);
        this.shadowDirty = true;
      }
    }
  }

  status() {
    const extra = this.penalty ? ` · +${this.penalty} s` : '';
    if (this.state === 'done') return { line: `Finished${extra}` };
    if (!this.at) return { line: 'Through the start gate to begin' };
    const left = this.turn >= 0 ? (this.at <= this.turn ? `turn at ${this.turn + 1}` : 'on the way back') : '';
    return { line: `Gate ${this.at + 1} of ${this.order.length}${left ? ` · ${left}` : ''}${extra}` };
  }

  target() {
    return this.next?.gate.aim ?? null;
  }

  score(time) {
    const t = time + this.penalty;
    return { value: t, text: formatTime(t) };
  }
}
