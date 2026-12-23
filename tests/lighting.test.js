import { describe, expect, it } from 'vitest';
import { hazeStrength } from '../src/world/volfog.js';
import { leafLighting } from '../src/world/trees.js';
import { DirectionalLight, MeshLambertMaterial, PerspectiveCamera, RepeatWrapping, ShaderLib } from 'three';
import { Shadows, useShadowLayers } from '../src/world/shadows.js';
import { turfMap } from '../src/world/relief.js';
import { addSnowCover } from '../src/world/snow.js';

describe('directional haze', () => {
  it('fades through twilight as the sun drops below the horizon', () => {
    expect(hazeStrength(30, 0, 0, 0, 0)).toBe(1);
    expect(hazeStrength(0, 0, 0, 0, 0)).toBe(1);
    expect(hazeStrength(-3, 0, 0, 0, 0)).toBeCloseTo(0.5);
    expect(hazeStrength(-6, 0, 0, 0, 0)).toBe(0);
  });

  it('loses the glow inside clouds, in dense mist and in heavy snow', () => {
    expect(hazeStrength(2, 1, 0, 0, 0)).toBe(0);
    expect(hazeStrength(2, 0, 1, 0, 0)).toBe(0);
    expect(hazeStrength(2, 0, 0, 1, 0)).toBe(0);
    expect(hazeStrength(2, 0, 0, 0, 1)).toBeLessThan(0.2);
  });
});

it('applies leaf transmission once after directional shadows in Three.js', () => {
  const shader = leafLighting(0.45);
  expect(shader.match(/float through/g)).toHaveLength(1);
  expect(shader).toContain('directionalLightShadow.shadowIntensity * 0.45');
  expect(shader.indexOf('float through')).toBeGreaterThan(shader.indexOf('directionalLightShadow.shadowIntensity'));
});

it('includes distant crown casters only in the cached scenery shadow pass', () => {
  const light = new DirectionalLight();
  light.shadow.camera.layers.enable(1);
  const shadows = new Shadows(light);
  const view = new PerspectiveCamera();
  const renderer = { shadowMap: { render: (_, __, camera) => camera.layers.mask } };
  useShadowLayers(renderer, light);
  shadows.update();
  expect(renderer.shadowMap.render([light], {}, view)).toBe(3);
  expect(view.layers.mask).toBe(1);
  expect(renderer.shadowMap.render([], {}, view)).toBe(1);
  light.shadow.needsUpdate = false;
  shadows.update();
  expect(light.shadow.needsUpdate).toBe(false);
  expect(renderer.shadowMap.render([light], {}, view)).toBe(1);
});

it('uses a repeating, mip-filtered turf map with balanced slopes', () => {
  const map = turfMap(64);
  expect(map.wrapS).toBe(RepeatWrapping);
  expect(map.wrapT).toBe(RepeatWrapping);
  expect(map.generateMipmaps).toBe(true);
  for (let i = 0; i < 3; i++) {
    const values = map.image.data.filter((_, k) => k % 4 === i);
    expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(80);
    if (i < 2) expect(Math.abs(values.reduce((a,b) => a+b, 0) / values.length - 128)).toBeLessThan(2);
  }
});

it('gates snow on leaves and terrain by local cover below the alpine snow line', () => {
  for (const foliage of [true, false]) {
    const shader = { ...ShaderLib.lambert, uniforms: {} };
    addSnowCover(new MeshLambertMaterial(), { foliage }).onBeforeCompile(shader);
    const mask = shader.fragmentShader.indexOf('s *= smoothstep(0.0, 0.08, snowHere)');
    expect(mask).toBeGreaterThan(shader.fragmentShader.indexOf('float snowHere'));
    expect(mask).toBeLessThan(shader.fragmentShader.indexOf('diffuseColor.rgb = mix(diffuseColor.rgb, snowCol, s)'));
  }
});
