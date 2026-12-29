import { expect, it, vi } from 'vitest';
import { BoxGeometry, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry, Vector3 } from 'three';
import { ChangingPictures, CrownLod, FADE_TIME, ViewCone, focusRange } from '../src/world/lod.js';

function plants(items) {
  const material = new MeshBasicMaterial();
  return new CrownLod(items, {
    matrix: ([x, y, r], m) => m.makeScale(r, r, r).setPosition(x, y, 0),
    color: (_, out) => out,
    shape: () => 0,
    leafy: [new BoxGeometry()],
    solid: [new PlaneGeometry()],
    leafyMat: material, solidMat: material,
    radius: 140, onDraw() {},
  });
}

it('keeps small bushes detailed nearby and spends zoom detail within the quality range', () => {
  const lod = plants([[35, 1, 1], [100, 1, 2], [100, 1, 5], [160, 1, 5]]);
  lod.update(0, 0, true, 1, 1);
  expect(lod.isLeafy).toEqual([true, false, true, false]);
  expect(lod.update(0, 0, false, 1, 1.02)).toBe(false);
  lod.update(0, 0, false, 1, 2);
  expect(lod.isLeafy).toEqual([true, true, true, false]);
  // Retain the outgoing image for the crossfade.
  expect(lod.solid[0].count).toBe(2);
  expect(lod.leafy[0].count).toBe(3);
});

it('uses altitude relative to the crown and retains hysteresis at the threshold', () => {
  const lod = plants([[0, 500, 4]]);
  lod.update(0, 0, true, 500);
  expect(lod.isClose[0]).toBe(true);
  lod.update(0, 0, false, 640);
  expect(lod.isClose[0]).toBe(false);
  expect(lod.isLeafy[0]).toBe(true);
  lod.update(0, 0, false, 650);
  expect(lod.isLeafy[0]).toBe(false);
  lod.update(0, 0, false, 640);
  expect(lod.isLeafy[0]).toBe(false);
  lod.update(0, 0, false, 630);
  expect(lod.isLeafy[0]).toBe(true);
});

/** A camera at the origin, 2 m up, turned `deg` to the left of north. */
function looking(deg) {
  const camera = new PerspectiveCamera(50, 1.6, 0.1, 5000);
  camera.position.set(0, 2, 0);
  camera.rotation.y = (deg * Math.PI) / 180;
  camera.updateMatrixWorld();
  return camera;
}

/** Trees in a ring, 60 m away, every 10 degrees; and one picture far off each way. */
function ring() {
  const at = (deg, d) => [-Math.sin((deg * Math.PI) / 180) * d, -Math.cos((deg * Math.PI) / 180) * d];
  const items = [...Array.from({ length: 36 }, (_, i) => at(i * 10, 60)), at(0, 400), at(180, 400)];
  const material = new MeshBasicMaterial();
  return new CrownLod(items, {
    matrix: ([x, z], m) => m.makeScale(4, 4, 4).setPosition(x, 5, z),
    color: (_, out) => out, shape: () => 0,
    leafy: [new BoxGeometry()], solid: [new PlaneGeometry()],
    leafyMat: material, solidMat: material, radius: 140, onDraw() {},
  });
}

it('leaves the leafy trees behind you out, and has every one in view as you turn', () => {
  const lod = ring();
  const cone = new ViewCone();
  lod.update(0, 0, true, 2, 1);
  expect(lod.leafy[0].count).toBe(36); // (all, without a view)
  for (let deg = 0; deg <= 360; deg += 1.7) {
    const view = cone.set(looking(deg));
    expect(lod.update(0, 0, false, 2, 1, view)).toBe(false); // (no tree changes level)
    expect(lod.leafy[0].count).toBeLessThan(18);
    expect(lod.solid[0].count).toBe(2);
    lod.pos.forEach(([x, z, y], i) => {
      if (lod.isLeafy[i] && view.sees(x, y, z, 5.6)) expect(lod.shown[i]).toBe(1);
    });
  }
  // The shadow map and the editor get them all back.
  lod.update(0, 0, false, 2, 1, null);
  expect(lod.leafy[0].count).toBe(36);
});

it('sends the GPU only the instances in use', () => {
  const lod = ring();
  lod.update(0, 0, true, 2, 1);
  lod.update(0, 0, false, 2, 1, new ViewCone().set(looking(0)));
  const { count, instanceMatrix } = lod.leafy[0];
  expect(instanceMatrix.updateRanges).toEqual([{ start: 0, count: count * 16 }]);
});

/** A wood of `n` trees, each with its own spot, and what the pictures' buffers say is drawn. */
function wood(n) {
  const items = Array.from({ length: n }, (_, i) => [((i * 37) % 101) * 6 - 300, ((i * 61) % 97) * 6 - 290, i]);
  const material = new MeshBasicMaterial();
  const where = new Map();
  const lod = new CrownLod(items, {
    matrix: ([x, z], m) => m.makeScale(4, 4, 4).setPosition(x, 5, z),
    color: (_, out) => out, shape: ([, , i]) => i % 2,
    leafy: [new BoxGeometry(), new BoxGeometry()], solid: [new PlaneGeometry(), new PlaneGeometry()],
    leafyMat: material, solidMat: material, radius: 140, onDraw: (item, mesh, slot) => where.set(item, [mesh, slot]),
  });
  const at = (mesh, k) => `${mesh.instanceMatrix.array[k * 16 + 12]},${mesh.instanceMatrix.array[k * 16 + 14]}`;
  const pictures = () => lod.solid.flatMap((m, s) => Array.from({ length: m.count }, (_, k) => `${s}:${at(m, k)}`)).sort();
  return { lod, items, where, at, pictures };
}

it('keeps the pictures right as trees come and go, sending only those that changed', () => {
  const { lod, items, where, at, pictures } = wood(1500);
  lod.update(0, 0, true, 2, 1);
  let sent = 0;
  let passes = 0;
  for (let x = 0; x <= 200; x += 4) {
    for (const m of lod.solid) m.instanceMatrix.clearUpdateRanges();
    if (!lod.update(x, x / 3, false, 2, 1)) continue;
    passes++;
    for (const m of lod.solid) for (const r of m.instanceMatrix.updateRanges) {
      expect(r.start + r.count).toBeLessThanOrEqual(m.count * 16);
      sent += r.count / 16;
    }
    // Every tree further off has one picture, in its own place; and any that has just turned leafy still does.
    const got = pictures();
    expect(new Set(got).size).toBe(got.length);
    items.forEach((it, i) => {
      if (lod.isLeafy[i]) return;
      expect(got).toContain(`${i % 2}:${it[0]},${it[1]}`);
      const [mesh, slot] = where.get(it);
      expect(at(mesh, slot)).toBe(`${it[0]},${it[1]}`);
    });
  }
  expect(passes).toBeGreaterThan(10);
  expect(sent / passes).toBeLessThan(250); // (of 1500)
});

it('never sends a buffer with nothing in it (WebGL takes a length of 0 as all of it)', () => {
  const lod = plants([[35, 1, 1]]);
  lod.update(0, 0, true, 1, 1);
  lod.update(2000, 0, true, 1, 1);
  expect(lod.leafy[0].count).toBe(0);
  for (const m of [...lod.leafy, ...lod.solid]) for (const r of m.instanceMatrix.updateRanges) expect(r.count).toBeGreaterThan(0);
});

it('draws trees in detail furthest out round the plane you are watching', () => {
  expect(focusRange(1)).toBeGreaterThan(1);
  expect(focusRange(Math.cos((22 * Math.PI) / 180))).toBeCloseTo(1);
  expect(focusRange(-1)).toBeLessThan(1);
  const at = (deg, d) => [-Math.sin((deg * Math.PI) / 180) * d, -Math.cos((deg * Math.PI) / 180) * d];
  const material = new MeshBasicMaterial();
  const lod = new CrownLod([at(0, 150), at(20, 150), at(40, 110)], {
    matrix: ([x, z], m) => m.makeScale(6, 6, 6).setPosition(x, 5, z),
    color: (_, out) => out, shape: () => 0,
    leafy: [new BoxGeometry()], solid: [new PlaneGeometry()],
    leafyMat: material, solidMat: material, radius: 140, onDraw() {},
  });
  const cone = new ViewCone();
  lod.update(0, 0, true, 2, 1, cone.set(looking(0)));
  expect(lod.isLeafy).toEqual([true, false, false]);
  // The camera stays put; the plane is off to the left of the picture.
  const [x, z] = at(20, 80);
  lod.update(0, 0, false, 2, 1, cone.set(looking(0), new Vector3(x, 10, z)));
  expect(lod.isLeafy).toEqual([false, true, true]);
  // Looking round a little doesn't set them off again.
  const [x2, z2] = at(22, 80);
  expect(lod.update(0, 0, false, 2, 1, cone.set(looking(0), new Vector3(x2, 10, z2)))).toBe(false);
});

it('makes every kind of wood ahead, nearest first, so none is made in flight', () => {
  const made = [];
  const geo = (name) => () => { made.push(name); return new BoxGeometry(); };
  const material = new MeshBasicMaterial();
  const lod = new CrownLod([[500, 0, 0], [900, 0, 1], [300, 0, 2]], {
    matrix: ([x, z], m) => m.makeScale(4, 4, 4).setPosition(x, 5, z),
    color: (_, out) => out, shape: ([, , k]) => k,
    leafy: [0, 1, 2].map(() => new BoxGeometry()), solid: [0, 1, 2].map(() => new PlaneGeometry()),
    leafyMat: material, solidMat: material, radius: 140, onDraw() {},
    wood: { closeRadius: 20, plain: (k) => geo(k)(), close: (k) => geo(k)(), plainMat: material, closeMat: material },
  });
  lod.update(0, 0, true, 2, 1);
  expect(made).toEqual([]);
  let n = 0;
  while (lod.prepare()) n++;
  expect(n).toBe(6);
  expect(made).toEqual([2, 2, 0, 0, 1, 1]);
  lod.update(900, 0, false, 2, 1);
  expect(made).toHaveLength(6);
});

/** Trees in a row going away from you, that can be watched changing by a clock we set. */
function changing(items) {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(1e5);
  const material = new MeshBasicMaterial();
  const fades = new ChangingPictures(new PlaneGeometry(), material);
  const lods = [0, 1].map((kind) => new CrownLod(items.filter((it) => it[1] === kind), {
    matrix: ([z], m) => m.makeScale(4, 4, 4).setPosition(0, 5, -z),
    color: (_, out) => out, shape: () => 0,
    leafy: [new BoxGeometry()], solid: [new PlaneGeometry()],
    leafyMat: material, solidMat: material, fades, radius: 140, onDraw() {},
  }));
  const at = (z, force = false) => lods.map((l) => l.update(0, -z, force, 5, 1));
  const shown = () => Array.from({ length: fades.mesh.count }, (_, k) => -fades.mesh.instanceMatrix.array[k * 16 + 14]);
  return { clock, fades, lods, at, shown };
}

it('blends the changing trees\' pictures furthest first, whatever their kind, and only while they change', () => {
  const { clock, lods, at, shown } = changing([[148, 0], [150, 1], [152, 0], [154, 1], [600, 0]]);
  at(0, true);
  expect(shown()).toEqual([]);
  at(20);
  expect(shown()).toEqual([154, 152, 150, 148]);
  clock.mockReturnValue(1e5 + FADE_TIME * 1000 + 100);
  at(20);
  expect(shown()).toEqual([]);
  expect(lods[0].solid[0].count).toBe(1); // (the one far off)
  clock.mockRestore();
});

it('changes back from where it had got to, and not at all on a jump', () => {
  const { clock, lods, at, shown } = changing([[150, 0], [3000, 0]]);
  at(0, true);
  at(20);
  clock.mockReturnValue(1e5 + 300);
  at(0);
  expect(lods[0].isLeafy[0]).toBe(false);
  expect(100 + 0.3 - lods[0].since[0]).toBeCloseTo(FADE_TIME - 0.3);
  at(3000);
  expect(lods[0].isLeafy).toEqual([false, true]);
  expect(shown()).toEqual([]);
  clock.mockRestore();
});

it('draws the nearest trees first, and the kind with the nearest before the others', () => {
  const material = new MeshBasicMaterial();
  // [x, kind]: a mix of distances, two kinds.
  const items = [[90, 0], [30, 1], [60, 0], [15, 0], [110, 1], [70, 1]];
  const lod = new CrownLod(items, {
    matrix: ([x], m) => m.makeScale(4, 4, 4).setPosition(x, 5, 0),
    color: (_, out) => out, shape: ([, kind]) => kind,
    leafy: [new BoxGeometry(), new BoxGeometry()], solid: [new PlaneGeometry(), new PlaneGeometry()],
    leafyMat: material, solidMat: material, radius: 140, onDraw() {},
  });
  const xs = (m) => Array.from({ length: m.count }, (_, i) => m.instanceMatrix.array[i * 16 + 12]);
  lod.update(0, 0, true, 2, 1);
  expect(lod.leafy.map(xs)).toEqual([[15, 60, 90], [30, 70, 110]]);
  expect(lod.leafy[0].renderOrder).toBeLessThan(lod.leafy[1].renderOrder);
  expect(lod.leafy[1].renderOrder).toBeLessThan(0);
  lod.update(125, 0, true, 2, 1); // from the other end
  expect(lod.leafy.map(xs)).toEqual([[90, 60, 15], [110, 70, 30]]);
  expect(lod.leafy[1].renderOrder).toBeLessThan(lod.leafy[0].renderOrder);
});

it('a changing tree\'s picture is hidden by the slope it stands on, as it was at rest', () => {
  const material = new MeshBasicMaterial();
  const fades = new ChangingPictures(new PlaneGeometry(), material);
  // A 45 degree slope, up to the east: the height above it is (y - x) / sqrt 2.
  const k = Math.SQRT1_2;
  const asked = [];
  const lod = new CrownLod([[60, 60], [200, 200]], {
    matrix: ([x, y], m) => m.makeScale(4, 4, 4).setPosition(x, y, 0),
    color: (_, out) => out, shape: () => 0,
    leafy: [new BoxGeometry()], solid: [new PlaneGeometry()],
    leafyMat: material, solidMat: material, fades, radius: 100, onDraw() {},
    ground: (x, z) => { asked.push([x, z]); return [-k, k, 0, 0]; },
  });
  lod.update(-50, 0, true, 60, 1);
  lod.update(-30, 0, false, 60, 1); // comes within reach
  expect(fades.mesh.count).toBe(1);
  expect(asked).toEqual([[60, 0]]); // (only those that change, and once)
  const plane = [...fades.mesh.geometry.attributes.aGround.array.slice(0, 4)];
  plane.forEach((v, i) => expect(v).toBeCloseTo([-k, k, 0, 0][i], 6));
});
