import { PerspectiveCamera, Scene, ShaderLib } from 'three';
import { beforeAll, expect, it } from 'vitest';
import { inField, setLocation } from '../src/sim/location.js';
import { QUALITY } from '../src/world/quality.js';
import { seasonFor } from '../src/world/seasons.js';
import data from '../src/locations/waterbeach.json';

let Meadow, terrain;
beforeAll(async () => {
  setLocation('waterbeach', data);
  terrain = await import('../src/sim/terrain.js');
  ({ Meadow } = await import('../src/world/meadow.js'));
});

const edge = { x: 24, z: -36 };
function roots(mesh) {
  const a = mesh.instanceMatrix.array;
  return Array.from({ length: mesh.count }, (_, i) => [a[16 * i + 12], a[16 * i + 14]]);
}

it('keeps short grass on turf and flowers and long grass in the rough', () => {
  const meadow = new Meadow(QUALITY.medium);
  for (const view of [edge, { x: 20, z: -6 }]) {
    meadow.update(view);
    for (const m of meadow.meshes) {
      if (view === edge) expect(m.count).toBeGreaterThan(0);
      const surface = m === meadow.cut ? terrain.SURFACES.grass : terrain.SURFACES.rough;
      expect(roots(m).every(([x, z]) => inField(x, z) && terrain.bareSurfaceAt(x, z) === surface)).toBe(true);
    }
  }
});

it('keeps the same patches after a flyby at every graphics setting', () => {
  for (const q of Object.values(QUALITY)) {
    const meadow = new Meadow(q);
    meadow.update(edge);
    const first = meadow.meshes.map(roots);
    meadow.update({ x: 240, z: -150 });
    expect(meadow.meshes.every(m => !m.count)).toBe(true);
    meadow.update(edge);
    meadow.meshes.forEach((m, i) => {
      expect(m.count).toBeLessThanOrEqual(m.instanceMatrix.count);
      expect(roots(m)).toEqual(first[i]);
    });
  }
});

it('keeps summer flowers out of winter scenes', () => {
  const meadow = new Meadow(QUALITY.low);
  meadow.season(172, seasonFor(172));
  expect(meadow.flowers.material.visible).toBe(true);
  meadow.season(10, seasonFor(10));
  expect(meadow.flowers.material.visible).toBe(false);
});

it('restores patches after a vertical descent into the same grid cell', () => {
  const meadow = new Meadow(QUALITY.medium);
  meadow.update({ ...edge, y: 100 });
  expect(meadow.meshes.every(m => !m.count)).toBe(true);
  meadow.update({ ...edge, y: 30 });
  expect(meadow.cut.count).toBe(0);
  expect(meadow.rough.count).toBeGreaterThan(0);
  meadow.update({ ...edge, y: 1 });
  expect(meadow.cut.count).toBeGreaterThan(0);
});

it('filters patches on turns and zooms without changing positions or colours', () => {
  const meadow = new Meadow(QUALITY.medium);
  const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 2000);
  camera.position.set(edge.x, 1, edge.z);
  const frame = (angle, zoom = 1) => {
    camera.rotation.y = angle;
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    meadow.update(camera.position, camera);
  };
  meadow.update(camera.position);
  const all = meadow.rough.count;
  frame(0);
  const north = roots(meadow.rough);
  const colors = meadow.rough.instanceColor.array.slice(0, north.length * 3);
  expect(north.length).toBeGreaterThan(0);
  expect(north.length).toBeLessThan(all);
  expect(north.every(([x, z]) => Math.hypot(x - edge.x, 1, z - edge.z) <= meadow.radius)).toBe(true);
  const version = meadow.rough.instanceMatrix.version;
  frame(0);
  expect(meadow.rough.instanceMatrix.version).toBe(version);
  frame(0, 3);
  expect(meadow.rough.count).toBeLessThan(north.length);
  frame(Math.PI);
  expect(roots(meadow.rough)).not.toEqual(north);
  frame(0);
  expect(roots(meadow.rough)).toEqual(north);
  expect(meadow.rough.instanceColor.array.slice(0, north.length * 3)).toEqual(colors);
  meadow.update(camera.position);
  expect(meadow.rough.count).toBe(all);
});

it('follows graphics quality by default and allows independent grass distances', () => {
  for (const [quality, cut, rough] of [[QUALITY.low, 7, 18], [QUALITY.medium, 11, 34], [QUALITY.high, 15, 43]]) {
    expect(new Meadow(quality, 'auto')).toMatchObject({ near: cut, radius: rough });
  }
  expect(new Meadow(QUALITY.low, 'long')).toMatchObject({ near: 15, radius: 43 });
  const short = new Meadow(QUALITY.high, 'short');
  const camera = new PerspectiveCamera(60, 1, 0.1, 2000);
  camera.position.set(edge.x, 1, edge.z);
  camera.updateMatrixWorld();
  short.update(camera.position, camera);
  expect(short.rough.count).toBeGreaterThan(0);
  expect(short.near).toBe(7);
  expect(short.radius).toBe(18);
  expect(roots(short.rough).every(([x, z]) => Math.hypot(x - edge.x, z - edge.z) <= 18)).toBe(true);
});

it('switches grass off and back on without duplicating scenery or losing winter', async () => {
  const { World } = await import('../src/world/world.js');
  const { Woodland } = await import('../src/world/woodland.js');
  const world = Object.assign(Object.create(World.prototype), {
    scene: new Scene(), builtScenery: [], quality: QUALITY.medium,
    woodland: new Woodland(QUALITY.medium), seasonDay: 10,
  });
  world.setGrassDistance('short');
  const first = world.meadow;
  world.setGrassDistance('off');
  expect(world.meadow).toBeNull();
  expect(world.woodland.grass.material.visible).toBe(false);
  expect(first.meshes.every(mesh => !mesh.parent)).toBe(true);
  world.setGrassDistance('auto');
  const restored = world.meadow;
  world.setGrassDistance('medium');
  expect(world.meadow).toBe(restored);
  expect(world.builtScenery).toHaveLength(3);
  expect(world.scene.children).toHaveLength(3);
  expect(world.woodland.grass.material.visible).toBe(true);
  expect(restored.flowers.material.visible).toBe(false);
});

it('tapers blades and petals to their own stems without moving the plant', async () => {
  const { Woodland } = await import('../src/world/woodland.js');
  const meadow = new Meadow(QUALITY.medium);
  const woodland = new Woodland(QUALITY.medium);
  for (const mesh of [...meadow.meshes, woodland.grass]) {
    const shader = { ...ShaderLib.lambert, uniforms: {} };
    mesh.material.onBeforeCompile(shader);
    expect(mesh.material.transparent && mesh.material.forceSinglePass).toBe(true);
    expect(shader.fragmentShader).toContain('diffuseColor.a *= vPlantCoverage');
    expect(shader.vertexShader).toContain('mix(plantSpine.xyz, position');
    const { position, plantSpine } = mesh.geometry.attributes;
    expect(plantSpine.count).toBe(position.count);
    expect(plantSpine.array.every(Number.isFinite)).toBe(true);
    expect(new Set(Array.from({ length: position.count }, (_, i) => plantSpine.getW(i))).size).toBeGreaterThan(1);
    // At the far edge every triangle must have at least two coincident
    // points. No scraps of geometry may survive the CPU distance cutoff.
    const indices = mesh.geometry.index.array;
    const same = (a, b) => plantSpine.getX(a) === plantSpine.getX(b) &&
      plantSpine.getY(a) === plantSpine.getY(b) && plantSpine.getZ(a) === plantSpine.getZ(b);
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = indices.subarray(i, i + 3);
      expect(same(a, b) || same(b, c) || same(c, a)).toBe(true);
      expect(plantSpine.getW(a)).toBe(plantSpine.getW(b));
      expect(plantSpine.getW(b)).toBe(plantSpine.getW(c));
      for (const j of [a, b, c]) expect(Math.abs(plantSpine.getY(j) - position.getY(j))).toBeLessThan(.03);
    }
  }
});

it('keeps visible roots stable across a grid rebuild on a low approach', () => {
  const meadow = new Meadow(QUALITY.medium);
  const camera = new PerspectiveCamera(55, 16 / 9, .1, 1000);
  function frame(z) {
    camera.position.set(24, 1, z);
    camera.updateMatrixWorld();
    meadow.update(camera.position, camera);
    return meadow.meshes.map(mesh => roots(mesh).filter(([x, z]) =>
      Math.abs(x - 24) < 2 && z < -32 && z > -48));
  }
  const before = frame(-26.999);
  expect(before.every(list => list.length > 0)).toBe(true);
  expect(frame(-27.001)).toEqual(before);
});
