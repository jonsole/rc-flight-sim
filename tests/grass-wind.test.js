import { beforeEach, expect, it } from 'vitest';
import { MeshLambertMaterial, ShaderLib, Vector3 } from 'three';
import { grassWindUniforms, updateGrassWind } from '../src/world/grassWind.js';
import { addTurfRelief } from '../src/world/relief.js';
import { addSnowCover } from '../src/world/snow.js';

const { grassAxis, grassLean, grassTravel, grassTurbulence } = grassWindUniforms;
const breeze = { speed: 4, directionDeg: 270, turbulence: .4, gust: new Vector3() };

beforeEach(() => { grassTravel.value = 0; });

it('carries the grass pattern downwind independently of frame rate', () => {
  updateGrassWind(breeze, 1);
  const travel = grassTravel.value;
  expect(travel).toBeGreaterThan(0);
  expect(grassAxis.value.x).toBeCloseTo(1);
  expect(grassLean.value.y).toBeCloseTo(0);
  grassTravel.value = 0;
  for (let i = 0; i < 60; i++) updateGrassWind(breeze, 1 / 60);
  expect(grassTravel.value).toBeCloseTo(travel);
  updateGrassWind({ ...breeze, speed: 8 }, 0);
  expect(grassTravel.value).toBeCloseTo(travel);
});

it('takes horizontal gusts and turbulence from the wind model and stops in calm air', () => {
  const gusty = { ...breeze, directionDeg: 0, gust: new Vector3(-2, 20, 1) };
  updateGrassWind(gusty, .1);
  expect(grassLean.value.x).toBeLessThan(0);
  expect(grassLean.value.y).toBeGreaterThan(0);
  expect(grassTurbulence.value).toBe(gusty.turbulence);
  updateGrassWind({ ...gusty, speed: 40 }, .1);
  expect(grassLean.value.length()).toBeLessThan(1);
  const travel = grassTravel.value;
  updateGrassWind({ ...gusty, speed: 0 }, 1);
  expect(grassLean.value.length()).toBe(0);
  expect(grassTravel.value).toBe(travel);
});

it('shares the wind on the strip and terrain and masks moving normals in snow', () => {
  for (const strip of [false, true]) {
    const shader = { ...ShaderLib.lambert, uniforms: {} };
    addSnowCover(addTurfRelief(new MeshLambertMaterial(), strip)).onBeforeCompile(shader);
    expect(shader.uniforms.grassTravel).toBe(grassTravel);
    expect(shader.fragmentShader).toContain('max(uSnow,');
    expect(shader.fragmentShader).toContain('moving = amount * exposed');
    expect(shader.fragmentShader).toContain('textureGrad(turfRelief');
  }
});
