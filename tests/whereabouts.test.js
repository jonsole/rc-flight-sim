import { describe, expect, it } from 'vitest';
import { PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { lookedAt, whereabouts } from '../src/view/whereabouts.js';

describe('the position to report by', () => {
  it('gives the plane, the camera and the spot looked at', () => {
    const camera = new PerspectiveCamera();
    camera.position.set(0, 10, 0);
    camera.lookAt(10, 0, 0); // east, and 45° down
    camera.updateMatrixWorld();
    const plane = { position: new Vector3(12.34, 7, -5), orientation: new Quaternion() };
    expect(whereabouts({ field: 'bohinj', plane, camera, view: 'Chase', heightAt: () => 0 })).toEqual([
      'Field bohinj',
      'Plane x 12.3, z -5.0, 7.0 m up, heading 90°',
      'Camera (Chase) x 0.0, z 0.0, 10.0 m up, facing 90°, 45° down',
      'Middle of the view x 10.0, z 0.0, 14 m away',
    ]);
  });
  it('says nothing of the sky', () => {
    expect(lookedAt(new Vector3(0, 2, 0), new Vector3(0, 0.6, 0.8), () => 0)).toBe(null);
  });
});
