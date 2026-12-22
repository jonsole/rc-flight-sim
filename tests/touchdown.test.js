import { Vector3 } from 'three';
import { expect, it } from 'vitest';
import { getAircraft } from '../src/aircraft/index.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { SURFACES } from '../src/sim/terrain.js';

const dt = 1 / 600;

// A smooth, level strip isolates the gear from random bumps and slopes.
function approach({ surface = 'runway', height = 0.03, sink = 1.8, drift = 0, pitch = 0 } = {}) {
  const ground = {
    heightAt: () => 0, normalAt: (x, z, out) => out.set(0, 1, 0),
    surfaceAt: () => SURFACES[surface],
  };
  const ac = new Aircraft(getAircraft('hobbyzone-aeroscout').def, { ground });
  const main = ac.contacts.find(c => c.name === 'wheel-L');
  ac.resetInAir(new Vector3(0, height - main.pos.y, 0), 0, 8);
  ac.assistMode = 'off';
  ac.throttleActual = 0;
  ac.controls = { pitch, roll: 0, yaw: 0, throttle: 0 };
  ac.velocity.set(8, -sink, drift);
  while (!ac.onGround && ac.time < 3) ac.step(dt);
  expect(ac.onGround).toBe(true);
  expect(ac.crashed).toBe(false);
  ac.controls.pitch = 0;
  return { ac, main };
}

it('spins a wheel up under load, coasts through a bounce and clears contact on reset', () => {
  const { ac, main } = approach();
  expect(main.rimSpeed).toBeGreaterThan(0);
  expect(main.rimSpeed).toBeLessThan(ac.velocity.x);
  ac.update(0.04);
  expect(main.rimSpeed).toBeCloseTo(ac.velocity.x, 0);
  while (main.onGround && ac.time < 0.5) ac.step(dt);
  expect(main.onGround).toBe(false);
  const speed = main.rimSpeed;
  ac.update(0.02);
  expect(main.rimSpeed).toBeLessThan(speed);
  expect(main.rimSpeed).toBeGreaterThan(0.95 * speed);
  ac.resetOnGround(0, 0);
  expect(main.rimSpeed).toBe(0);
  expect(main.depth).toBe(0);
  expect(ac.onGround).toBe(false);
});

it('shares grip between wheel spin-up and lateral scrub on a drifting touchdown', () => {
  const straight = approach();
  const sideways = approach({ drift: 2 });
  const spinPerLoad = ({ main }) => main.rimSpeed / main.load;
  expect(spinPerLoad(sideways)).toBeLessThan(spinPerLoad(straight) * 0.9);
  sideways.ac.update(0.05);
  expect(sideways.ac.velocity.z).toBeLessThan(1.8);
});

it('loses more speed in rough grass and still rebounds on a firm runway landing', () => {
  const runway = approach().ac;
  const rough = approach({ surface: 'rough' }).ac;
  runway.update(0.05);
  rough.update(0.05);
  expect(rough.velocity.x).toBeLessThan(runway.velocity.x - 0.2);
  let peak = 0;
  for (let i = 0; i < 120; i++) {
    runway.step(dt);
    peak = Math.max(peak, runway.velocity.y);
  }
  expect(peak).toBeGreaterThan(0.2);
  expect(peak).toBeLessThan(0.8);
});

it('floats farther and sinks more slowly when the pilot flares', () => {
  const glide = approach({ height: 0.8, sink: 0.8 }).ac;
  const flare = approach({ height: 0.8, sink: 0.8, pitch: 0.18 }).ac;
  expect(flare.position.x).toBeGreaterThan(glide.position.x + 0.3);
  expect(flare.velocity.y).toBeGreaterThan(glide.velocity.y + 0.15);
});
