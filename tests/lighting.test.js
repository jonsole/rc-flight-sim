import { describe, expect, it } from 'vitest';
import { hazeStrength } from '../src/world/volfog.js';
import { leafLighting } from '../src/world/trees.js';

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
