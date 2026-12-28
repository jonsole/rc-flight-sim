// The view moved by hand (src/view/freeView.js).
import { describe, expect, it } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { FreeView } from '../src/view/freeView.js';

const start = (floor = 0) => {
  const camera = new PerspectiveCamera(60, 16 / 9, 0.1, 1000);
  camera.position.set(10, 5, 20);
  camera.rotation.set(0, 0, 0.7); // (rolled, as from the cockpit) looking north
  const view = new FreeView(camera, () => floor);
  view.open();
  return { camera, view };
};
const run = (view, keys, seconds) => {
  for (let t = 0; t < seconds; t += 0.02) view.update(0.02, new Set(keys));
};

describe('moving the view by hand', () => {
  it('starts from where the camera was, levelled', () => {
    const { camera, view } = start();
    view.update(0.02);
    expect(camera.position.toArray()).toEqual([10, 5, 20]);
    expect(new Vector3(1, 0, 0).applyQuaternion(camera.quaternion).y).toBeCloseTo(0, 6);
    expect(camera.getWorldDirection(new Vector3()).z).toBeCloseTo(-1, 3);
  });

  it('goes the way you look, slowly at first and faster as you hold on', () => {
    const { camera, view } = start();
    run(view, ['KeyW'], 0.2);
    const nudge = 20 - camera.position.z;
    expect(nudge).toBeGreaterThan(0.1);
    expect(nudge).toBeLessThan(0.8);
    run(view, ['KeyW'], 5);
    expect(20 - camera.position.z).toBeGreaterThan(50);
    expect(camera.position.x).toBeCloseTo(10, 6);
  });

  it('turns to the right and up, never over the top', () => {
    const { camera, view } = start();
    view.look(Math.PI / 2, 0);
    view.update(0.02);
    expect(camera.getWorldDirection(new Vector3()).x).toBeCloseTo(1, 3); // east
    view.look(0, 9);
    view.update(0.02);
    expect(camera.getWorldDirection(new Vector3()).y).toBeGreaterThan(0.99);
    expect(new Vector3(0, 1, 0).applyQuaternion(camera.quaternion).y).toBeGreaterThan(0);
  });

  it('stays above the ground', () => {
    const { camera, view } = start(4);
    run(view, ['KeyQ'], 3);
    expect(camera.position.y).toBeCloseTo(4.15, 6);
  });

  it('says when it is done, once', () => {
    let done = 0;
    const view = new FreeView(new PerspectiveCamera(), () => 0, () => done++);
    view.open();
    view.close();
    view.close();
    expect(done).toBe(1);
  });
});
