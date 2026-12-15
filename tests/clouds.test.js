import { DEFAULT_SETTINGS, cloudSettingKey } from '../src/ui/settings.js';
import { describe, expect, it } from 'vitest';
import { PerspectiveCamera } from 'three';
import { CloudLayer, cloudUniforms } from '../src/world/clouds.js';
import { VolumetricClouds } from '../src/world/volclouds.js';

describe('cloud layers', () => {
  it('drifts cumulus without pivoting the field as wind direction changes', () => {
    const layer = new CloudLayer();
    const roll = cloudUniforms.cloudRoll.value;
    const start = cloudUniforms.cloudOffset.value.clone();
    layer.update(1, { directionDeg: 160, speed: 4 });
    expect(cloudUniforms.cloudOffset.value.distanceTo(start)).toBeCloseTo(10);
    expect([roll.y, roll.z]).toEqual([1, 0]);
    layer.setType('strato');
    layer.update(1, { directionDeg: 70, speed: 4 });
    expect(roll.y).toBeCloseTo(-1);
    layer.setType('fair');
    expect([roll.y, roll.z]).toEqual([1, 0]);
  });

  it('keeps cirrus when switching between sheet and volume, then hides clear skies', () => {
    const layer = new CloudLayer();
    layer.setType('mixed');
    layer.setVolumetric(true);
    expect(layer.mesh.material.visible).toBe(false);
    expect(layer.cirrus.visible).toBe(true);
    layer.setVolumetric(false);
    expect(layer.mesh.material.visible).toBe(true);
    layer.setCover(0);
    expect(layer.cirrus.visible).toBe(true);
    layer.setType('fair');
    expect(layer.mesh.visible).toBe(false);
  });

  it('caps Medium resolution and refreshes the cached map immediately on type changes', () => {
    const layer = new CloudLayer();
    layer.setCover(0.6);
    const volume = new VolumetricClouds(layer, true);
    const camera = new PerspectiveCamera();
    let maps = 0;
    const renderer = {
      getRenderTarget: () => null, setRenderTarget: () => {},
      getClearColor: c => c, getClearAlpha: () => 1, setClearColor: () => {},
      clear: () => {}, getSize: size => size.set(1920, 1080),
      render: mesh => { if (mesh.material === volume.mapPass.material) maps++; },
    };
    volume.render(renderer, camera);
    expect([volume.rt.width, volume.rt.height]).toEqual([480, 270]);
    expect(volume.mesh.material.uniforms.distances.value).toBe(volume.rt.textures[1]);
    layer.update(0.1, { directionDeg: 160, speed: 4 });
    volume.render(renderer, camera);
    expect(maps).toBe(1);
    expect(volume.bakedOffset.distanceTo(cloudUniforms.cloudOffset.value)).toBeCloseTo(1);
    layer.setType('towering');
    volume.render(renderer, camera);
    expect(maps).toBe(2);
    expect(volume.bakedOffset.equals(cloudUniforms.cloudOffset.value)).toBe(true);
    layer.setCover(0);
    volume.render(renderer, camera);
    expect(volume.mesh.visible).toBe(false);
  });
});

it('keeps Medium opt-in separate from the legacy High graphics preference', () => {
  const saved = { ...DEFAULT_SETTINGS, graphics: 'medium', clouds3d: true };
  expect(saved[cloudSettingKey(saved.graphics)]).toBe(false);
  expect(saved[cloudSettingKey('high')]).toBe(true);
  saved[cloudSettingKey('medium')] = true;
  saved[cloudSettingKey('high')] = false;
  expect(saved[cloudSettingKey('medium')]).toBe(true);
  expect(cloudSettingKey('low')).toBeNull();
});

it('caps High cloud targets and skips the sunbeam pass above the base', () => {
  const layer = new CloudLayer();
  layer.setCover(0.5);
  const volume = new VolumetricClouds(layer);
  const camera = new PerspectiveCamera();
  let rays = 0;
  const renderer = {
    getRenderTarget: () => null, setRenderTarget: () => {},
    getClearColor: c => c, getClearAlpha: () => 1, setClearColor: () => {},
    clear: () => {}, getSize: size => size.set(3840, 2160),
    render: mesh => { if (mesh.material === volume.raysPass.material) rays++; },
  };
  volume.render(renderer, camera);
  expect([volume.rt.width, volume.rt.height]).toEqual([768, 432]);
  expect([volume.raysRt.width, volume.raysRt.height]).toEqual([384, 216]);
  expect(rays).toBe(1);
  camera.position.y = 800;
  camera.updateMatrixWorld();
  volume.render(renderer, camera);
  expect(rays).toBe(1);
  expect(volume.raysMesh.visible).toBe(false);
});
