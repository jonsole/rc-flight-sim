import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The ground's shader is put together from the field's own lake, river and
// roads: it has to go together at fields without them, too.
describe('the ground shader', () => {
  afterEach(() => { vi.resetModules(); vi.unstubAllGlobals(); });
  it.each(['home', 'waterbeach', 'impington', 'glocknerhof', 'reiteralm', 'bohinj'])('goes together at %s', async (field) => {
    vi.resetModules();
    const drawing = new Proxy({}, { get: (_, k) => (k === 'getImageData' || k === 'createImageData' ? (a, b, w, h) => ({ data: new Uint8ClampedArray((w ?? a) * (h ?? b) * 4) }) : () => ({ addColorStop() {} })), set: () => true });
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => drawing }), createElementNS: () => ({ addEventListener() {}, removeEventListener() {} }) });
    const { setLocation } = await import('../src/sim/location.js');
    if (field !== 'home') setLocation(field, JSON.parse(readFileSync(`src/locations/${field}.json`)));
    const { MeshLambertMaterial, ShaderLib } = await import('three');
    const { addGroundDetail } = await import('../src/world/ground.js');
    const mat = addGroundDetail(new MeshLambertMaterial({ vertexColors: true }));
    const shader = { uniforms: {}, vertexShader: ShaderLib.lambert.vertexShader, fragmentShader: ShaderLib.lambert.fragmentShader };
    mat.onBeforeCompile(shader);
    expect(shader.vertexShader).toContain('vGroundWorld');
    expect(shader.vertexShader + shader.fragmentShader).not.toMatch(/undefined|NaN|\[object/);
    // Only Bohinj's bed is set back under its water.
    expect(shader.vertexShader.includes('float under =')).toBe(field === 'bohinj');
  }, 30000);
});
