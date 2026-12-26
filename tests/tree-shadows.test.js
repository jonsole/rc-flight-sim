// What trees cast into the shadow map: leaves while there are any, then
// their branches (src/world/shadows.js, impostor.js, twigs.js).
import { describe, it, expect } from 'vitest';
import { ShaderLib } from 'three';
import { crownDepthMaterial, DITHER } from '../src/world/shadows.js';
import { bareShadowMaterial } from '../src/world/impostor.js';
import { twigDepthMaterial, twigUniforms } from '../src/world/twigs.js';

const compiled = (mat) => {
  const shader = { uniforms: {}, vertexShader: ShaderLib.depth.vertexShader, fragmentShader: ShaderLib.depth.fragmentShader };
  mat.onBeforeCompile(shader);
  return shader;
};

describe('tree shadows', () => {
  it('a distant crown casts less as its leaves fall, and none once bare', () => {
    const { vertexShader, fragmentShader } = compiled(crownDepthMaterial());
    expect(vertexShader).toContain('if (aBare > 0.95) transformed = vec3(0.0)');
    expect(fragmentShader).toContain('1.0 - vBare < shadowDither()');
  });

  it('bare branches cast by how much of the light they stop', () => {
    const atlas = { bark: {}, columns: 3, column: [0, 1, 2] };
    const card = compiled(bareShadowMaterial(atlas));
    expect(card.uniforms.uImpBark.value).toBe(atlas.bark);
    expect(card.vertexShader).toContain('aBare < 0.02 ? vec3(0.0)');
    expect(card.fragmentShader).toContain('shadowDither()) discard');
    twigUniforms.uTwigMap.value ||= {}; // (its picture is drawn in the browser)
    expect(compiled(twigDepthMaterial()).fragmentShader).toContain('fract(shadowDither()');
  });

  it('the pattern has each of its nine steps once, so the shade is even', () => {
    const steps = DITHER.match(/int\[9\]\(([^)]*)\)/)[1].split(',').map(Number);
    expect(steps.sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
  });
});
