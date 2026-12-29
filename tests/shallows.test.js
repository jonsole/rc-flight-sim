import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllGlobals());

/** Lake Bohinj's bed, its shader as it would be compiled. */
async function bed(bent) {
  vi.resetModules();
  const drawing = new Proxy({}, { get: (_, k) => (k === 'getImageData' || k === 'createImageData' ? (a, b, w, h) => ({ data: new Uint8ClampedArray((w ?? a) * (h ?? b) * 4) }) : () => ({ addColorStop() {} })), set: () => true });
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => drawing }), createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) });
  const { setLocation } = await import('../src/sim/location.js');
  setLocation('bohinj', JSON.parse(readFileSync('src/locations/bohinj.json')));
  const { ShaderLib, Texture, UniformsUtils } = await import('three');
  const { makeLake } = await import('../src/world/water.js');
  const { bed: mesh } = makeLake(new Texture(), { bent });
  const shader = { uniforms: UniformsUtils.clone(ShaderLib.lambert.uniforms), vertexShader: ShaderLib.lambert.vertexShader, fragmentShader: ShaderLib.lambert.fragmentShader, defines: {} };
  mesh.material.onBeforeCompile(shader, {});
  return { shader, key: mesh.material.customProgramCacheKey() };
}

it("bends the shallows' bed on Medium and High only, with no more textures", async () => {
  const { QUALITY } = await import('../src/world/quality.js');
  expect(['low', 'medium', 'high'].map((q) => !!QUALITY[q].bentShallows)).toEqual([false, true, true]);
  const [still, moving] = [await bed(false), await bed(true)];
  expect(still.key).not.toBe(moving.key);
  const src = moving.shader.fragmentShader;
  expect(src).toContain('seenThrough(vGroundWorld');
  expect(src).toContain('reflectedLight.directDiffuse *= bedLight;');
  // The water's own time and wind, so it moves with the ripples above it.
  const { waterUniforms } = await import('../src/world/water.js');
  expect(moving.shader.uniforms.uWaterTime).toBe(waterUniforms.uWaterTime);
  expect(moving.shader.uniforms.uWaterWind).toBe(waterUniforms.uWaterWind);
  expect(still.shader.fragmentShader).not.toContain('uWaterTime');
  const textures = (s) => (s.fragmentShader.match(/uniform\s+(highp\s+)?sampler\w+/g) ?? []).length;
  expect(textures(moving.shader)).toBe(textures(still.shader));
  // The pebbles are shuffled either way.
  for (const { shader } of [still, moving]) expect(shader.fragmentShader).toContain('shingle(lie, lieX, lieY)');
});
