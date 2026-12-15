import { Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { expect, it } from 'vitest';
import { Wind } from '../src/sim/wind.js';
import { WindArrows } from '../src/view/windArrows.js';

const flat = { heightAt: () => 0 };
const camera = new PerspectiveCamera(60, 1.5, 0.1, 500);
camera.position.set(0, 10, 40);
camera.updateMatrixWorld();
const focus = new Vector3(0, 10, 0);

it('points and moves downwind, freezes when paused and disappears in calm air', () => {
  const wind = new Wind();
  wind.speed = 6;
  const arrows = new WindArrows();
  const { mesh } = arrows;
  const matrix = new Matrix4();
  const update = dt => {
    arrows.update(dt, wind, flat, focus, camera);
    mesh.getMatrixAt(0, matrix);
    return new Vector3().setFromMatrixPosition(matrix);
  };
  const start = update(0);
  expect(mesh.count).toBeGreaterThan(0);
  expect(arrows.local.speed).toBeCloseTo(6);
  expect(new Vector3(0, 1, 0).transformDirection(matrix).x).toBeCloseTo(1);
  update(0.05);
  const moved = update(0);
  expect(moved.x - start.x).toBeCloseTo(wind.at(start, 0, new Vector3(), start.y).x * 0.05);
  expect(update(0)).toEqual(moved);
  wind.speed = 0;
  update(0);
  expect(mesh.visible).toBe(false);
  expect(mesh.count).toBe(0);
});

it('shows an updraft without labelling the thermal as a gust', () => {
  const wind = new Wind();
  wind.speed = 0;
  wind.thermalStrength = 5;
  const arrows = new WindArrows();
  arrows.update(0, wind, flat, focus, camera);
  expect(arrows.mesh.visible).toBe(true);
  expect(arrows.local.speed).toBeGreaterThan(0);
  expect(arrows.local.disturbance).toBe(0);
});

it('distinguishes fast steady flow from a strong gust at the same wind speed', () => {
  const wind = new Wind();
  const arrows = new WindArrows();
  const level = { heightAt: () => -100 };
  wind.speed = 6;
  arrows.update(0, wind, level, focus, camera);
  const blue = arrows.mesh.instanceColor.array.slice(0, 3);
  expect(blue[2]).toBeGreaterThan(blue[0]);
  const speed = arrows.local.speed;
  wind.speed = 0;
  wind.gust.set(speed, 0, 0);
  arrows.update(0, wind, level, focus, camera);
  const red = arrows.mesh.instanceColor.array.slice(0, 3);
  expect(arrows.local.speed).toBeCloseTo(speed);
  expect(red[0]).toBeGreaterThan(red[2]);
});

it('refills each range and changes the arrow budget without changing local air', () => {
  const wind = new Wind();
  const arrows = new WindArrows();
  const mesh = arrows.mesh;
  const far = new PerspectiveCamera(60, 1.5, 0.1, 500);
  far.position.set(0, 10, 130);
  far.updateMatrixWorld();
  for (const [windArrowRange, windArrowDensity, range, limit] of [
    ['close', 'sparse', 18, 120], ['field', 'dense', 120, 720], ['local', 'normal', 36, 360],
  ]) {
    arrows.update(0, wind, flat, focus, far, { windArrowRange, windArrowDensity });
    expect(arrows.mesh).toBe(mesh);
    expect(mesh.count).toBeLessThanOrEqual(limit);
    expect(mesh.count).toBeGreaterThan(limit * 0.5);
    const p = new Vector3(), m = new Matrix4();
    let extent = 0;
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      p.setFromMatrixPosition(m);
      extent = Math.max(extent, Math.abs(p.x), Math.abs(p.z));
    }
    expect(extent).toBeLessThanOrEqual(range);
    expect(extent).toBeGreaterThan(range * 0.9);
    expect(arrows.local.speed).toBeCloseTo(wind.speed);
  }
});
