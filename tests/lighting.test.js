import { describe, expect, it } from 'vitest';
import { hazeStrength } from '../src/world/volfog.js';
import { makeImpostor } from '../src/world/impostor.js';
import { addCloudShadows } from '../src/world/clouds.js';
import { leafLighting, addLeafShading } from '../src/world/trees.js';
import { DirectionalLight, MeshLambertMaterial, PerspectiveCamera, RepeatWrapping, ShaderLib, Vector3 } from 'three';
import { heightAt } from '../src/sim/terrain.js';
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

it('keeps distant bark and snow out of backlighting and reuses the baked leaf sample', () => {
  const material = addSnowCover(addLeafShading(addCloudShadows(new MeshLambertMaterial())), { foliage: true });
  const shader = { ...ShaderLib.lambert, uniforms: {} };
  makeImpostor(material, { columns: 1, column: [0] }).onBeforeCompile(shader);
  const src = shader.fragmentShader;
  expect(src.match(/impPick\(uImpAlbedo/g)).toHaveLength(1);
  expect(src).toContain('float leafExposure');
  expect(src).toContain('float snowMask = 0.0');
  expect(src).toContain('snowMask = s;');
  // Only the leaf's own colour lets light through, however thin the snow on it.
  expect(src).toContain('BRDF_Lambert(bareColour)');
  expect(src.indexOf('vec3 bareColour')).toBeLessThan(src.indexOf('snowMask = s;'));
  expect(src).toMatch(/#ifdef IMPOSTOR\s+if \(leaf\)\s+#endif\s+\{\s+float facing/);
  expect(src.indexOf('scatter * (1.0 - snowMask)')).toBeGreaterThan(src.indexOf('snowMask = s;'));
  expect(src.indexOf('float leafExposure')).toBeLessThan(src.indexOf('float through'));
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

it('fits the scenery shadow map to the ground as the sun sees it', () => {
  const light = new DirectionalLight();
  const shadows = new Shadows(light, { mapSize: 1024 });
  const at = (deg) => new Vector3(Math.cos(deg * Math.PI / 180), Math.sin(deg * Math.PI / 180), 0);
  shadows.setDirection(at(62));
  const { camera, mapSize } = light.shadow;
  expect([mapSize.x, mapSize.y]).toEqual([1024, 1024]);
  const texel = () => [(camera.right - camera.left) / mapSize.x, (camera.top - camera.bottom) / mapSize.y];
  const high = texel();
  shadows.setDirection(at(12));
  expect([mapSize.x, mapSize.y]).toEqual([2048, 512]); // as many pixels, half as wide
  const low = texel();
  expect(low[0]).toBeCloseTo(high[0] / 2);
  expect(low[1]).toBeLessThan(high[1]);
  // Everything on the field is still in it.
  light.shadow.updateMatrices(light);
  for (const [x, z] of [[600, 0], [-600, 0], [0, 600], [0, -700]]) {
    for (const y of [0, 25]) {
      const p = new Vector3(x, heightAt(x, z) + y, z).applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
      expect(Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z))).toBeLessThan(1);
    }
  }
});
