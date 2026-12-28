import { afterEach, describe, expect, it } from 'vitest';
import { PerspectiveCamera, Scene, Vector3 } from 'three';
import { setLocation } from '../src/sim/location.js';
import { heightAt } from '../src/sim/terrain.js';
import { surfaceAt, waterAt } from '../src/sim/water.js';
import { LAKE } from '../src/sim/lake.js';
import { PlaneShadow } from '../src/view/planeShadow.js';
import { SunGlare } from '../src/view/glare.js';

const ground = { heightAt };
const sun = new Vector3(0.5, 0.7, 0.2).normalize();

describe('shadows on water', () => {
  afterEach(() => setLocation('home'));

  it('land on the lake, not its bed', () => {
    setLocation('home');
    const level = waterAt(LAKE.x, LAKE.z, {}).level;
    expect(heightAt(LAKE.x, LAKE.z)).toBeLessThan(level - 0.5);
    expect(surfaceAt(ground, LAKE.x, LAKE.z)).toBe(level);
    const s = new PlaneShadow(new Scene(), ground);
    const from = new Vector3(LAKE.x, level + 5, LAKE.z);
    const { land, height, wet } = s.landing(from, sun);
    expect(wet).toBe(true);
    expect(land.y).toBeCloseTo(level, 5);
    expect(height).toBeCloseTo(5, 5);
    // ... down the sun's ray.
    expect(from.clone().sub(land).normalize().dot(sun)).toBeCloseTo(1, 6);
  });

  it('land on the ground elsewhere', () => {
    setLocation('home');
    const s = new PlaneShadow(new Scene(), ground);
    const { land, wet } = s.landing(new Vector3(0, heightAt(0, 0) + 3, 0), sun);
    expect(wet).toBe(false);
    expect(Math.abs(land.y - heightAt(land.x, land.z))).toBeLessThan(0.3);
  });
});

describe('looking into the sun', () => {
  const look = (dir, { elevation = 30, seen = 1, lens = false } = {}) => {
    const glare = new SunGlare();
    const camera = new PerspectiveCamera(50, 1.6, 0.1, 5000);
    const e = (elevation * Math.PI) / 180;
    const sunDir = new Vector3(Math.cos(e), Math.sin(e), 0);
    camera.position.set(0, 200, 0); // (above everything)
    camera.lookAt(camera.position.clone().add(dir ?? sunDir));
    camera.updateMatrixWorld();
    const none = { near: (x, z, r, out) => ((out.length = 0), out) };
    for (let i = 0; i < 120; i++) glare.update(camera, { sunDir, sunElevation: elevation, fogNow: 1 - seen }, none, 1 / 60, true, lens);
    return glare;
  };

  it('glows, and closes your eyes down a little', () => {
    const g = look();
    expect(g.level).toBeGreaterThan(0.8);
    expect(g.dim).toBeGreaterThan(0.05);
    expect(g.dim).toBeLessThan(0.35);
    // (The sun's drawn where it is: the middle of the screen.)
    expect(g.quad.material.uniforms.sunAt.value.length()).toBeLessThan(0.01);
  });

  it('dazzles you near the sun, less the further off you look', () => {
    const at = (deg) => look(new Vector3(Math.cos((deg * Math.PI) / 180), Math.sin((deg * Math.PI) / 180), 0)).dazzle;
    expect(at(30)).toBeGreaterThan(0.9);
    expect(at(18)).toBeGreaterThan(0.4);
    expect(at(18)).toBeLessThan(at(24));
    expect(at(0)).toBeLessThan(0.05);
  });

  it('does nothing looking away, in mist, or after sunset', () => {
    expect(look(new Vector3(-1, 0, 0)).idle).toBe(true);
    expect(look(null, { seen: 0 }).idle).toBe(true);
    expect(look(null, { elevation: -3 }).idle).toBe(true);
  });
});
