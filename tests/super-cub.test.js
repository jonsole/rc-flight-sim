// The FMS Super Cub: its published size, and its flaps.
import { describe, it, expect } from 'vitest';
import { Box3, Vector3 } from 'three';
import { Aircraft } from '../src/sim/aircraft.js';
import { getAircraft, AIRCRAFT } from '../src/aircraft/index.js';
import { createFileModel } from '../src/aircraft/fileModel.js';
import { encodeState } from '../src/net/multiplayer.js';
import { ground } from '../src/sim/terrain.js';

const entry = getAircraft('fms-super-cub-1300');
const { def } = entry;
const deg = Math.PI / 180;

function flying(flaps, throttle = 0.4, speed = 11) {
  const ac = new Aircraft(def, { ground });
  ac.flaps = flaps;
  ac.resetInAir(new Vector3(0, 150, 0), 0, speed);
  ac.assistMode = 'off';
  ac.controls = { roll: 0, pitch: 0, yaw: 0, throttle };
  return ac;
}

/** Lift and drag held at an angle of attack. */
function forces(alpha, flaps) {
  const ac = flying(flaps, 0);
  for (let i = 0; i < 80; i++) {
    ac.position.set(0, 150, 0);
    ac.orientation.setFromAxisAngle(new Vector3(0, 0, 1), alpha * deg);
    ac.velocity.set(11, 0, 0);
    ac.omega.set(0, 0, 0);
    ac.step(0.004);
  }
  return { lift: ac.lastForces.aero.y, drag: -ac.lastForces.aero.x };
}

describe('FMS Super Cub', () => {
  it('has the published span, weight, length and wing area', () => {
    expect(entry.id).toBe('fms-super-cub-1300');
    expect(def.wingSpan).toBeCloseTo(1.3, 3);
    expect(def.mass).toBeCloseTo(1.45, 2);
    expect(def.wingArea).toBeGreaterThan(0.28); // 30 dm² published
    expect(def.wingArea).toBeLessThan(0.31);
    const g = entry.geometry;
    const nose = g.prop.x + 0.04;
    const tail = Math.min(...g.rudder.map((p) => p[0]));
    expect(nose - tail).toBeCloseTo(0.986, 1);
  });

  it('flaps step up, half, full and up again, and move slowly', () => {
    const ac = flying(0);
    ac.cycleFlaps();
    expect(ac.flaps).toBe(0.5);
    ac.cycleFlaps();
    expect(ac.flaps).toBe(1);
    ac.update(0.4);
    const flap = () => ac.surfaces.find((s) => s.flap).deflection / deg;
    expect(flap()).toBeGreaterThan(5);
    expect(flap()).toBeLessThan(15);
    ac.update(2);
    expect(flap()).toBeCloseTo(40, 0);
    ac.cycleFlaps();
    expect(ac.flaps).toBe(0);
    ac.update(2);
    expect(flap()).toBeCloseTo(0, 5);
  });

  it('flaps add lift and a lot of drag, and lower the stall speed', () => {
    const up = forces(4, 0);
    const down = forces(4, 1);
    expect(down.lift).toBeGreaterThan(up.lift * 1.25);
    expect(down.drag).toBeGreaterThan(up.drag * 1.5);
    const most = (f) => Math.max(...[9, 11, 12, 13, 14, 15, 16, 17].map((a) => forces(a, f).lift));
    expect(most(1)).toBeGreaterThan(most(0) * 1.05);
  });

  it('flaps shorten the take-off, and it stays easy to handle with them down', () => {
    const run = (flaps) => {
      const ac = new Aircraft(def, { ground });
      ac.flaps = flaps;
      ac.resetOnGround(0, 0, 0);
      ac.controls = { roll: 0, pitch: 0.55, yaw: 0, throttle: 1 };
      const y = ac.position.y;
      for (let i = 0; i < 800; i++) {
        ac.update(0.01);
        if (ac.position.y > y + 0.25) return Math.hypot(ac.position.x, ac.position.z);
      }
      return Infinity;
    };
    expect(run(1)).toBeLessThan(run(0) - 1);
    // Lowered in level flight, hands off: no zoom, no dive.
    const ac = flying(0, 0.62);
    ac.update(3);
    ac.flaps = 1;
    for (let i = 0; i < 200; i++) {
      ac.update(0.02);
      expect(Math.abs(ac.attitude().pitch)).toBeLessThan(20 * deg);
    }
  });

  it('the switch keeps its place over a reset, and other aircraft have none', () => {
    const ac = flying(1);
    ac.resetOnGround(0, 0, 0);
    expect(ac.flaps).toBe(1);
    expect(ac.servo.flap).toBe(1);
    const other = new Aircraft(getAircraft('buschtrottel-shockcub').def, { ground });
    other.cycleFlaps();
    expect(other.flaps).toBe(0);
    for (const a of AIRCRAFT) if (a.id !== entry.id) expect(a.def.flaps).toBeUndefined();
  });

  it('the model has hinged flaps that go down, and other players see them', () => {
    const model = createFileModel(entry.fileScene);
    const ac = flying(1);
    ac.update(2);
    for (const name of ['flap_R', 'flap_L', 'aileron_R', 'aileron_L', 'elevator', 'rudder']) {
      expect(model.root.getObjectByName(name), name).toBeTruthy();
    }
    const node = model.root.getObjectByName('flap_R');
    const rest = node.quaternion.clone();
    const low = () => new Box3().setFromObject(node, true).min.y;
    const up = low();
    model.update(ac, 0.02);
    expect(node.quaternion.angleTo(rest)).toBeCloseTo(40 * deg, 1);
    expect(low()).toBeLessThan(up - 0.015); // trailing edge down
    const left = ac.surfaces.filter((s) => s.controls.length).findIndex((s) => s.flap);
    expect(encodeState(ac).d[left]).toBeCloseTo(40 * deg, 1);
  });
});
