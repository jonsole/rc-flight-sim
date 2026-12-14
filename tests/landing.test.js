import { expect, it } from 'vitest';
import { Group, Mesh, MeshLambertMaterial, MeshStandardMaterial, Quaternion, ShaderLib, Vector3 } from 'three';
import { addLandingShadows, updateLandingShadows } from '../src/world/landing.js';
import { addCloudShadows } from '../src/world/clouds.js';
import { addSnowCover } from '../src/world/snow.js';
import { createFileModel } from '../src/aircraft/fileModel.js';

it('follows the wheels over uneven ground and fades out on lift-off or gear loss', () => {
  const mat = addLandingShadows(addSnowCover(addCloudShadows(new MeshLambertMaterial())));
  const shader = { ...ShaderLib.lambert, uniforms: {} };
  mat.onBeforeCompile(shader);
  expect(shader.fragmentShader).toContain('varying vec3 vCloudWorld');
  expect(shader.fragmentShader).toContain('outgoingLight *= 1.0 - shade');
  const [spot] = shader.uniforms.gearSpots.value;
  const ac = {
    position: new Vector3(3, 2.1, 4), orientation: new Quaternion(), broken: new Set(),
    contacts: [{ type: 'wheel', part: 'wheelL', pos: new Vector3(0.1, -0.1, 0) }],
  };
  const update = () => updateLandingShadows(ac, { heightAt: (x, z) => x + z - 5.1 });
  update();
  expect(spot.x).toBeCloseTo(3.1);
  expect(spot.w).toBeCloseTo(0.48);
  ac.position.y += 0.08;
  update();
  expect(spot.w).toBeCloseTo(0.12);
  ac.position.y += 0.1;
  update();
  expect(spot.w).toBe(0);
  ac.position.y = 2.1;
  ac.broken.add('wheelL');
  update();
  expect(spot.w).toBe(0);
});

it('shares the reflection shader across model clones and leaves decals alone', () => {
  const scene = new Group();
  const skin = new MeshStandardMaterial();
  const decal = new MeshStandardMaterial({ name: 'Decal.001' });
  scene.add(new Mesh(undefined, skin), new Mesh(undefined, decal));
  createFileModel(scene);
  createFileModel(scene);
  const shader = { ...ShaderLib.standard };
  skin.onBeforeCompile(shader);
  expect(shader.fragmentShader.match(/vec3 sheenF/g)).toHaveLength(1);
  expect(decal.customProgramCacheKey()).not.toContain('|airframe');
});
