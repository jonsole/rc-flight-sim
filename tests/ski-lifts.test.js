import { beforeAll, expect, it } from 'vitest';
import { Box3, PerspectiveCamera, Vector3 } from 'three';
import { setLocation } from '../src/sim/location.js';
import data from '../src/locations/reiteralm.json';
import { ViewCone } from '../src/world/lod.js';

let lifts, lines, cablePoint;
beforeAll(async () => {
  setLocation('reiteralm', data);
  const { Obstacles } = await import('../src/sim/obstacles.js');
  lines = new Obstacles().lifts;
  ({ cablePoint } = await import('../src/sim/ski.js'));
  const { drawLifts } = await import('../src/world/lifts.js');
  lifts = drawLifts(lines);
});

const carriers = () => lifts.children.filter((m) => m.isInstancedMesh && m.visible).reduce((n, m) => n + m.count, 0);

it('draws the towers and ropes by area, so those out of view can be left out', () => {
  const still = lifts.children.filter((m) => m.isMesh && !m.isInstancedMesh);
  expect(still.length).toBeGreaterThan(20);
  for (const m of still) {
    expect(m.frustumCulled).toBe(true);
    expect(m.geometry.boundingSphere.radius).toBeLessThan(260);
  }
  // Nothing lost: every line is still there from end to end.
  const boxes = still.map((m) => new Box3().setFromObject(m).expandByScalar(0.5));
  const p = new Vector3();
  for (const line of lines) for (let s = 0; s <= line.length; s += 25) {
    cablePoint(p, line, s, 1);
    expect(boxes.some((b) => b.containsPoint(p))).toBe(true);
  }
});

it('leaves out the cabins and chairs out of view, and none in it', () => {
  const eye = new Vector3(0, 30, 0);
  const camera = new PerspectiveCamera(60, 2, 0.1, 5000);
  camera.position.copy(eye);
  const cone = new ViewCone();
  lifts.winter = true;
  lifts.move(100, eye, null);
  const all = carriers();
  expect(all).toBeGreaterThan(200);
  const at = [];
  const m = lifts.children.find((c) => c.isInstancedMesh && c.count > 5);
  const places = () => lifts.children.filter((c) => c.isInstancedMesh && c.visible).flatMap((c) => Array.from({ length: c.count }, (_, k) => [12, 13, 14].map((j) => c.instanceMatrix.array[k * 16 + j])));
  at.push(...places());
  expect(m).toBeTruthy();
  let most = 0;
  for (let deg = 0; deg < 360; deg += 30) {
    camera.rotation.y = (deg * Math.PI) / 180;
    camera.updateMatrixWorld();
    const view = cone.set(camera);
    lifts.move(100, eye, view);
    most = Math.max(most, carriers());
    const drawn = new Set(places().map(String));
    for (const q of at) if (view.sees(...q, 0)) expect(drawn.has(String(q))).toBe(true);
  }
  expect(most).toBeLessThan(all * 0.75);
});

it('lights the gondola cabins after dark, each by a point just outside it', async () => {
  const { lampsLit } = await import('../src/world/nightLights.js');
  const points = lifts.children.find((c) => c.isPoints);
  const eye = new Vector3(0, 60, 0);
  lifts.move(100, eye, null);
  expect(points.visible).toBe(false); // by day
  points.material.uniforms.uOn.value.x = 1;
  expect(lampsLit()).toBe(1);
  lifts.move(100, eye, null);
  const cabins = lines.filter((l) => l.kind === 'gondola').reduce((n, l) => n + l.count, 0);
  expect(cabins).toBeGreaterThan(20);
  expect(points.visible).toBe(true);
  expect(points.geometry.drawRange.count).toBe(cabins);
  // Hung from the rope, towards you.
  const hung = lifts.children.filter((c) => c.isInstancedMesh && c.geometry.attributes.pane && c.visible)
    .flatMap((c) => Array.from({ length: c.count }, (_, k) => new Vector3(...c.instanceMatrix.array.slice(k * 16 + 12, k * 16 + 15))));
  expect(hung.length).toBe(cabins);
  const p = new Vector3();
  for (let i = 0; i < cabins; i++) {
    p.fromBufferAttribute(points.geometry.attributes.position, i);
    expect(Math.min(...hung.map((h) => h.distanceTo(p)))).toBeLessThan(4.8);
  }
  // Their windows are marked, and little else is.
  for (const c of lifts.children.filter((o) => o.isInstancedMesh && o.geometry.attributes.pane)) {
    const pane = [...c.geometry.attributes.pane.array];
    const lit = pane.filter(Boolean).length / pane.length;
    expect(lit).toBeGreaterThan(0.01);
    expect(lit).toBeLessThan(0.5);
  }
  points.material.uniforms.uOn.value.x = 0;
});
