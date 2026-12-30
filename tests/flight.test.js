import { describe, it, expect, beforeEach } from 'vitest';
import { Vector3, Quaternion } from 'three';
import { Aircraft } from '../src/sim/aircraft.js';
import { AIRCRAFT, getAircraft } from '../src/aircraft/index.js';
import { buildBuschtrottel } from '../src/aircraft/buschtrottel.js';
import { ground } from '../src/sim/terrain.js';
import { Obstacles } from '../src/sim/obstacles.js';
import { crownOf } from '../src/sim/treeShapes.js';
import { coefficients, liftSlope } from '../src/sim/aero.js';
import { applyExpo } from '../src/input/input.js';
import { tunedDef, tunablesFor } from '../src/sim/tuning.js';

const deg = Math.PI / 180;

// Aircraft definition under test (set per registry entry below).
let def = AIRCRAFT[0].def;

function airborne(speed = 13, throttle = 0.5, assist = 'off') {
  const ac = new Aircraft(def, { ground });
  ac.resetInAir(new Vector3(0, 150, 0), 0, speed);
  ac.assistMode = assist;
  ac.controls = { roll: 0, pitch: 0, yaw: 0, throttle };
  return ac;
}

/** Slowest speed at which the aircraft can make lift equal to weight. */
function stallSpeed() {
  let maxLift = 0;
  for (let a = 0; a <= 20; a += 1) maxLift = Math.max(maxLift, pitchMomentAt(a, 10).lift);
  return 10 * Math.sqrt((def.mass * 9.81) / maxLift);
}

/** Aerodynamic pitching moment at a given body angle of attack (no thrust). */
function pitchMomentAt(alphaDeg, speed = 14) {
  const ac = airborne(speed, 0);
  ac.throttleActual = 0;
  ac.orientation.setFromAxisAngle(new Vector3(0, 0, 1), alphaDeg * deg);
  ac.velocity.set(speed, 0, 0);
  ac.step(1e-6);
  return { mz: ac.lastForces.moment.z, lift: ac.lastForces.aero.y };
}

describe('aerodynamic coefficients', () => {
  const foil = { cla: liftSlope(6), alpha0: 0, alphaStall: 13 * deg, cd0: 0.012, ar: 6, e: 0.8 };

  it('is linear below the stall', () => {
    const a = coefficients(4 * deg, foil);
    expect(a.cl).toBeCloseTo(foil.cla * 4 * deg, 2);
    expect(a.stalled).toBeLessThan(0.01);
  });

  it('loses lift past the stall', () => {
    const peak = Math.max(...[10, 12, 13, 14].map((d) => coefficients(d * deg, foil).cl));
    expect(coefficients(30 * deg, foil).cl).toBeLessThan(peak);
    expect(coefficients(30 * deg, foil).cd).toBeGreaterThan(0.3);
  });

  it('is finite at any angle', () => {
    for (let d = -360; d <= 360; d += 7) {
      const c = coefficients(d * deg, foil);
      expect(Number.isFinite(c.cl) && Number.isFinite(c.cd)).toBe(true);
      expect(c.cd).toBeGreaterThan(0);
    }
  });
});

for (const entry of AIRCRAFT) {
  // Hand-launched models have no landing gear, and some have no rudder.
  const handLaunch = !!entry.def.handLaunch;
  const hasRudder = entry.def.surfaces.some((s) => s.controls.some((c) => c.input === 'yaw'));
  // Ailerons or elevons: a roll control on anything but the rudder.
  const hasAilerons = entry.def.surfaces.some((s) => s.controls.some((c) => c.input === 'roll') && !s.controls.some((c) => c.input === 'yaw'));
  describe(entry.name, () => {
    beforeEach(() => {
      def = entry.def;
    });

    describe('flight model', () => {
      it('is statically stable in pitch', () => {
        const lo = pitchMomentAt(0).mz;
        const hi = pitchMomentAt(4).mz;
        expect(hi).toBeLessThan(lo); // nose-down moment grows with alpha
      });

      it('trims in pitch at a sensible cruise speed (wings held level)', () => {
        const vs = stallSpeed();
        const ac = airborne(vs * 1.6, entry.def.cruiseThrottle ?? 0.5);
        for (let t = 0; t < 20; t += 0.05) {
          ac.controls.roll = Math.max(-1, Math.min(1, -2 * ac.attitude().roll));
          ac.update(0.05);
        }
        const att = ac.attitude();
        expect(ac.airspeed).toBeGreaterThan(vs * 1.2);
        expect(ac.airspeed).toBeLessThan(vs * 2.5);
        expect(Math.abs(att.pitch)).toBeLessThan(15 * deg);
        expect(Math.abs(ac.omega.z)).toBeLessThan(0.15);
      });

      // Elevator centred, wings held level: more speed than it's trimmed for
      // lifts the nose a little, but never up into a stall.
      const handsOff = (speed, throttle, pitch, seconds) => {
        const ac = airborne(speed, throttle);
        ac.orientation.multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), pitch));
        ac.velocity.set(speed, 0, 0).applyQuaternion(ac.orientation);
        let [slowest, stalled, steepest] = [Infinity, 0, -90];
        for (let t = 0; t < seconds; t += 0.02) {
          ac.controls.roll = Math.max(-1, Math.min(1, -1.5 * ac.attitude().roll));
          ac.update(0.02);
          slowest = Math.min(slowest, ac.airspeed);
          stalled = Math.max(stalled, ac.wingStall);
          steepest = Math.max(steepest, ac.attitude().pitch / deg);
        }
        return { slowest, stalled, steepest };
      };

      it('settles into a climb at full throttle, elevator centred, without stalling', () => {
        const vs = stallSpeed();
        const r = handsOff(vs * 1.6, 1, 0, 14);
        expect(r.slowest).toBeGreaterThan(vs);
        expect(r.stalled).toBeLessThan(0.15);
        // (The F-22 has nearly three times its weight in thrust: it goes straight up.)
        if (entry.id !== 'ft-mini-f22') expect(r.steepest).toBeLessThan(62);
      });

      it('eases out of a power-off dive, elevator centred, without zooming into a stall', () => {
        const r = handsOff(stallSpeed() * 2, 0, -45 * deg, 14);
        expect(r.steepest).toBeLessThan(20);
        expect(r.stalled).toBeLessThan(0.4);
      });

      it('stays close to wings-level hands-off at gentle cruise power', () => {
        const ac = airborne(stallSpeed() * 1.6, 0.3);
        ac.update(20);
        expect(Math.abs(ac.attitude().roll)).toBeLessThan(25 * deg);
      });

      it('stalls at a plausible speed for its wing loading', () => {
        const vStall = stallSpeed();
        expect(vStall).toBeGreaterThan(4);
        expect(vStall).toBeLessThan(10);
      });

      it('responds to the sticks in the right sense', () => {
        // Strongest rate on each axis in the first 0.1 s: small models respond
        // (and stall, or overshoot and bounce back) very quickly.
        const rate = (ctl) => {
          const ac = airborne();
          Object.assign(ac.controls, ctl);
          const peak = new Vector3();
          for (let i = 0; i < 10; i++) {
            ac.update(0.01);
            for (const k of ['x', 'y', 'z']) if (Math.abs(ac.omega[k]) > Math.abs(peak[k])) peak[k] = ac.omega[k];
          }
          return peak;
        };
        if (hasAilerons) {
          expect(rate({ roll: 1 }).x).toBeGreaterThan(0.5); // right roll
          expect(rate({ roll: -1 }).x).toBeLessThan(-0.5);
        } else {
          // Rudder-only (roll stick mixed to rudder): yaws, then the dihedral banks it.
          expect(rate({ roll: 1 }).y).toBeLessThan(-0.2); // nose right
          for (const dir of [1, -1]) {
            const ac = airborne();
            ac.controls.roll = dir;
            ac.update(1);
            expect(dir * ac.attitude().roll).toBeGreaterThan(15 * deg);
          }
        }
        expect(rate({ pitch: 1 }).z).toBeGreaterThan(0.3); // nose up
        expect(rate({ pitch: -1 }).z).toBeLessThan(-0.3);
        if (hasRudder) expect(rate({ yaw: 1 }).y).toBeLessThan(-0.2); // nose right (−ω_y)
      });

      // Elevator commands below are after the default expo (0.3) and rate (1.0):
      // half stick ≈ 0.39, full stick = 1.
      function pullFromCruise(cmd, seconds = 2) {
        const ac = airborne(stallSpeed() * 1.7, 0.5);
        ac.update(1);
        let stalled = 0;
        let rollRate = 0;
        for (let t = 0; t < seconds; t += 0.02) {
          ac.controls.pitch = cmd;
          ac.update(0.02);
          const w = ac.surfaces.filter((s) => s.wing);
          stalled = Math.max(stalled, w.reduce((sum, s) => sum + s.stalled, 0) / w.length);
          rollRate = Math.max(rollRate, Math.abs(ac.omega.x));
        }
        return { stalled, rollRate };
      }

      it('does not stall in a moderate pull at cruise speed (half stick)', () => {
        // First second only: hold it longer and it loops, slowing over the top.
        expect(pullFromCruise(0.39, 1).stalled).toBeLessThan(0.2);
      });

      it('does not drop a wing when the stick is yanked fully back', () => {
        expect(pullFromCruise(1).rollRate).toBeLessThan(2.6); // rad/s, ~150°/s (a biplane may snap a little)
      });

      it.skipIf(handLaunch || entry.def.floats)(entry.def.tricycle ? 'sits level on its main wheels and nose wheel' : 'sits on its main wheels and tail skid / tail wheel', () => {
        const ac = new Aircraft(def, { ground });
        ac.resetOnGround(0, 0, 0);
        ac.update(3);
        expect(ac.crashed).toBe(false);
        const total = ac.contacts.reduce((s, c) => s + c.load, 0);
        expect(total).toBeCloseTo(def.mass * 9.81, 0);
        const gear = ac.contacts.filter((c) => c.type === 'wheel' || c.type === 'skid');
        if (def.tricycle) {
          // The nose wheel carries some of the weight, and it sits about level.
          const nose = gear.reduce((a, b) => (b.pos.x > a.pos.x ? b : a));
          expect(nose.load).toBeGreaterThan(0.08 * def.mass * 9.81);
          expect(nose.load).toBeLessThan(0.4 * def.mass * 9.81);
          expect(Math.abs(ac.attitude().pitch)).toBeLessThan(4 * deg);
        } else {
          const tail = gear.reduce((a, b) => (b.pos.x < a.pos.x ? b : a));
          expect(tail.load).toBeGreaterThan(0.1 * def.mass * 9.81);
          expect(ac.attitude().pitch).toBeGreaterThan(5 * deg); // tail-down
        }
      });

      it.skipIf(handLaunch)('takes off under full power with a touch of up elevator', () => {
        const ac = new Aircraft(def, { ground });
        ac.resetOnGround(0, 0, 0);
        ac.controls.throttle = 1;
        let liftoff = null;
        for (let t = 0; t < 10; t += 0.05) {
          // A simple pilot: hold the wings level, ease back after 2.5 s,
          // then relax the stick and throttle back once airborne.
          const att = ac.attitude();
          ac.controls.roll = Math.max(-1, Math.min(1, -2 * att.roll));
          ac.controls.pitch = liftoff ? Math.max(-0.3, Math.min(0.3, -1.5 * (att.pitch - 0.15))) : t > 2.5 ? 0.15 : 0;
          if (liftoff) ac.controls.throttle = 0.6;
          ac.update(0.05);
          if (!liftoff && ac.position.y > 1.5) liftoff = ac.position.x;
        }
        expect(ac.crashed).toBe(false);
        expect(liftoff).not.toBeNull();
        expect(liftoff).toBeLessThan(80);
      });

      it.runIf(handLaunch)('is thrown from the hand at full power and climbs away', () => {
        const ac = new Aircraft(def, { ground });
        ac.resetHandLaunch(0, 0, 0);
        ac.controls.throttle = 0.3;
        ac.update(1);
        expect(ac.held).toBeTruthy(); // stays in the hand below launch throttle
        expect(ac.velocity.length()).toBe(0);
        ac.controls.throttle = 1;
        let minY = Infinity;
        for (let t = 0; t < 4; t += 0.02) {
          // Wings level, a little up elevator once it is away.
          ac.controls.roll = Math.max(-1, Math.min(1, -2 * ac.attitude().roll));
          ac.controls.pitch = Math.max(-0.3, Math.min(0.3, -1.5 * (ac.attitude().pitch - 0.25)));
          ac.update(0.02);
          if (!ac.held) minY = Math.min(minY, ac.position.y);
        }
        expect(ac.held).toBeFalsy();
        expect(ac.crashed).toBe(false);
        expect(minY).toBeGreaterThan(1); // no sink to the ground after the throw
        expect(ac.position.y).toBeGreaterThan(7);
        expect(ac.position.x).toBeGreaterThan(15);
      });

      it('has a dihedral effect: sideslip rolls it away from the slip', () => {
        const ac = airborne(10, 0);
        ac.throttleActual = 0;
        const beta = 5 * deg;
        ac.velocity.set(10 * Math.cos(beta), 0, 10 * Math.sin(beta)); // slipping right
        ac.step(1e-6);
        const q = 0.5 * 1.225 * 100;
        const clBeta = ac.lastForces.moment.x / (q * def.wingArea * ac.wingSpan) / beta;
        // Rolls left, raising the right wing. Modest: the models are tuned
        // close to spirally neutral, so rudder doesn't roll them hard.
        // A model that holds a bank (def.holdsBank), or an aerobat with a flat
        // wing (def.flatWing), has just a little.
        expect(clBeta).toBeLessThan(def.holdsBank || def.flatWing ? -0.03 : -0.05);
      });

      it('rolls back towards level when a bank is released (hands off)', () => {
        const ac = airborne(stallSpeed() * 1.7, 0.45);
        ac.update(3);
        ac.orientation.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 30 * deg));
        ac.update(10);
        // Slowly: close to spirally neutral, but never spirally unstable. A
        // model that holds a bank (def.holdsBank) stays about where it was.
        expect(Math.abs(ac.attitude().roll)).toBeLessThan((def.holdsBank ? 38 : 25) * deg);
        if (def.holdsBank) expect(Math.abs(ac.attitude().roll)).toBeGreaterThan(22 * deg);
      });

      it('gets ground effect: more lift and less drag just above the ground', () => {
        const forcesAt = (heightInSpans) => {
          const ac = airborne(9, 0);
          ac.throttleActual = 0;
          ac.orientation.setFromAxisAngle(new Vector3(0, 0, 1), 5 * deg);
          ac.velocity.set(9, 0, 0);
          const lowestWing = Math.min(...ac.surfaces.filter((s) => s.wing).map((s) => s.pos.y));
          ac.position.set(0, heightInSpans * ac.wingSpan - lowestWing, 0);
          ac.step(1e-6);
          return { lift: ac.lastForces.aero.y, drag: -ac.lastForces.aero.x, ge: ac.groundEffect };
        };
        const near = forcesAt(0.1);
        const far = forcesAt(3);
        expect(near.lift).toBeGreaterThan(far.lift * 1.03);
        // Only the induced drag drops: less in all with more profile drag.
        expect(near.drag).toBeLessThan(far.drag * 0.92);
        expect(near.ge).toBeGreaterThan(0.1); // biplanes get less: the upper wing is higher
        expect(far.ge).toBeLessThan(0.01);
      });

      it.skipIf(handLaunch)('runs straight on a hands-off, full-power takeoff', () => {
        const ac = new Aircraft(def, { ground });
        ac.assistMode = 'off';
        ac.resetOnGround(0, 0, 0);
        ac.controls.throttle = 1;
        const h0 = ac.attitude().heading;
        let swing = 0;
        for (let t = 0; t < 5 && ac.position.y < 0.5; t += 0.02) {
          // Hold a little up elevator for the first part of the run (needed on
          // small-wheeled models to stop them nosing over), then neutral.
          ac.controls.pitch = t < 1.5 ? 0.3 : 0;
          ac.update(0.02);
          swing = Math.max(swing, Math.abs(ac.attitude().heading - h0));
        }
        expect(swing).toBeLessThan(3 * deg);
      });

      it.skipIf(handLaunch)('can be steered on the ground with rudder', () => {
        const ac = new Aircraft(def, { ground });
        ac.assistMode = 'off';
        ac.resetOnGround(0, 0, 0);
        // Full right rudder, up elevator to keep the tail down, taxi power.
        ac.controls = { roll: 0, pitch: 0.5, yaw: 1, throttle: 0.45 };
        const h0 = ac.attitude().heading;
        ac.update(1.5); // short enough that the heading can't wrap past 180°
        expect(ac.onGround).toBe(true);
        expect(ac.attitude().heading - h0).toBeGreaterThan(15 * deg); // turned right
      });

      it('detects a nose-in crash', () => {
        const ac = airborne(15, 0.5);
        ac.position.y = 3;
        ac.orientation.setFromAxisAngle(new Vector3(0, 0, 1), -60 * deg);
        ac.velocity.set(10, -10, 0);
        ac.update(1);
        expect(ac.crashed).toBe(true);
      });

      it('breaks the prop on a nose-in crash', () => {
        const ac = airborne(15, 0.5);
        ac.position.y = 3;
        ac.orientation.setFromAxisAngle(new Vector3(0, 0, 1), -60 * deg);
        ac.velocity.set(10, -10, 0);
        ac.update(1);
        expect(ac.broken.has('prop')).toBe(true);
        expect(ac.propBroken).toBe(true);
        expect(ac.breakEvents.some((e) => e.part === 'prop')).toBe(true);
      });

      it('loses lift from a wing that broke off', () => {
        const ac = airborne(stallSpeed() * 1.6, 0.5);
        ac.breakAt({ part: 'wingL' }, 5);
        ac.update(0.5);
        expect(ac.attitude().roll).toBeLessThan(-20 * deg); // rolls towards the missing wing
      });

      it('is put back together on reset', () => {
        const ac = airborne(15, 0.5);
        ac.breakAt({ part: 'wingR' }, 5);
        ac.resetOnGround(0, 0, 0);
        expect(ac.broken.size).toBe(0);
        expect(ac.breakEvents.length).toBe(0);
      });

      // (A petrol model's tank: tests/petrol.test.js.)
      it.skipIf(entry.def.engine)('drains the battery under power', () => {
        const ac = airborne(stallSpeed() * 1.6, 1);
        const v0 = ac.battery.voltage;
        ac.update(30);
        const fullPower = (def.battery.maxCurrent * 30 * 1000) / 3600; // mAh in 30 s
        // (A prop on its real thrust curve unloads at speed, and draws less.)
        expect(ac.battery.used).toBeGreaterThan((def.motor.advance ? 0.7 : 0.8) * fullPower);
        expect(ac.battery.voltage).toBeLessThan(v0);
      });
    });

    describe('flight assist', () => {
      function bankedRelease(mode) {
        const ac = airborne(13, 0.5, mode);
        ac.orientation.setFromAxisAngle(new Vector3(1, 0, 0), 40 * deg);
        ac.velocity.set(13, 0, 0);
        ac.update(4);
        return Math.abs(ac.attitude().roll);
      }

      it('SAFE levels the wings when the sticks are released', () => {
        // Some models self-level partly on their own; SAFE must do clearly better.
        const safe = bankedRelease('safe');
        expect(safe).toBeLessThan(5 * deg);
        expect(safe).toBeLessThan(bankedRelease('off') * 0.5);
      });

      it('SAFE limits the bank angle at full stick', () => {
        const ac = airborne(13, 0.6, 'safe');
        ac.controls.roll = 1;
        ac.update(4);
        expect(Math.abs(ac.attitude().roll)).toBeLessThan(55 * deg);
      });

      it('AS3X damps a pitch disturbance faster than manual', () => {
        const settle = (mode) => {
          const ac = airborne(13, 0.5, mode);
          ac.omega.set(0, 0, 1.5); // sudden nose-up gust
          let sum = 0;
          for (let i = 0; i < 40; i++) {
            ac.update(0.025);
            sum += Math.abs(ac.omega.z);
          }
          return sum;
        };
        expect(settle('as3x')).toBeLessThan(settle('off'));
      });
    });
  });
}

describe('E-flite S.E.5a 900mm specification', () => {
  beforeEach(() => {
    def = getAircraft('eflite-se5a-900').def;
  });

  it('matches the published size and weight', () => {
    const tips = ac => ac.contacts.filter((c) => c.name.startsWith('upper-tip'));
    const ac = new Aircraft(def, { ground });
    const [l, r] = tips(ac);
    expect(r.pos.z - l.pos.z).toBeCloseTo(0.899, 2);
    expect(def.mass).toBeCloseTo(1.303, 2);
    // CG 72 mm behind the top-wing leading edge (CG is the body origin).
    expect(getAircraft('eflite-se5a-900').geometry.upperLeX).toBeCloseTo(0.072, 3);
  });
});

describe('Buschtrottel leading-edge slats', () => {
  const style = {
    id: 'test', name: 'test', summary: '', mount: 'high', tips: 'round', tail: 'round',
    mass: 0.45, tailIncidence: 3 * deg, rollTrim: 0, colors: { main: '#fff', accent: '#000', wing: '#fff', tail: '#fff' },
  };

  it('lower the stall speed', () => {
    const vs = (slats) => {
      def = buildBuschtrottel({ ...style, slats }).def;
      return stallSpeed();
    };
    expect(vs(true)).toBeLessThan(vs(false) * 0.92);
  });

  // Classic stall: wings level, ease the elevator fully back over 7 s and hold.
  function stallTest(id, throttle) {
    def = getAircraft(id).def;
    const ac = airborne(10, throttle);
    ac.update(2);
    let maxRoll = 0;
    for (let t = 0; t < 10; t += 0.02) {
      ac.controls.pitch = Math.min(1, t / 7); // to full stick (default rate 100%)
      ac.update(0.02);
      maxRoll = Math.max(maxRoll, Math.abs(ac.attitude().roll));
    }
    return maxRoll;
  }

  for (const id of ['buschtrottel-shockcub', 'buschtrottel-highlander', 'buschtrottel-agro']) {
    it(`${id} drops a wing in a held stall, but doesn't snap`, () => {
      // Power off: one tip stalls first, so it falls off on a wing (the slats
      // keep it gentle: no snap roll onto its back).
      const roll = stallTest(id, 0);
      expect(roll).toBeGreaterThan(20 * deg);
      expect(roll).toBeLessThan(100 * deg);
    });
  }
});

describe('FT Mighty Mini F-22 specification', () => {
  const f22 = getAircraft('ft-mini-f22');

  it('matches the published size and weight', () => {
    expect(f22.id).toBe('ft-mini-f22');
    expect(f22.def.wingSpan).toBeCloseTo(0.508, 2);
    expect(f22.def.mass).toBeCloseTo(0.211, 3);
    // 14.2 dm² published; the prop slot is cut out here.
    expect(f22.def.wingArea).toBeGreaterThan(0.13);
    expect(f22.def.wingArea).toBeLessThan(0.145);
    // Pusher: the prop is behind the CG, in the slot.
    expect(f22.def.motor.position[0]).toBeLessThan(-0.03);
  });

  const air = (speed, throttle) => {
    const ac = new Aircraft(f22.def, { ground });
    ac.resetInAir(new Vector3(0, 150, 0), 0, speed);
    ac.assistMode = 'off';
    ac.controls.throttle = throttle;
    return ac;
  };
  /** Peak roll rate in 0.3 s of full aileron, after `pitch` held for 1.2 s. */
  const rollRate = (speed, pitch) => {
    const ac = air(speed, 0.3);
    ac.update(0.5);
    ac.controls.pitch = pitch;
    ac.update(1.2);
    ac.controls.roll = 1;
    let p = 0;
    for (let t = 0; t < 0.3; t += 0.01) {
      ac.update(0.01);
      p = Math.max(p, ac.omega.x);
    }
    return p;
  };

  it('loses most of its roll authority at the stall (elevons in the dead air)', () => {
    // About half, though at this speed it would still have ~80% without the
    // wake (roll rate goes with airspeed).
    expect(rollRate(8, 1)).toBeLessThan(rollRate(11, 0) * 0.55);
  });

  it('falls off on a wing in a held stall, and recovers when the stick is released', () => {
    const ac = air(9, 0.2);
    let bank = 0;
    for (let t = 0; t < 5; t += 0.02) {
      ac.controls.pitch = Math.min(1, t / 2);
      ac.update(0.02);
      bank = Math.max(bank, Math.abs(ac.attitude().roll));
    }
    expect(bank).toBeGreaterThan(40 * deg);
    ac.controls.pitch = 0;
    for (let t = 0; t < 3; t += 0.02) {
      ac.controls.roll = Math.max(-1, Math.min(1, -2 * ac.attitude().roll));
      ac.update(0.02);
    }
    expect(ac.wingStall).toBeLessThan(0.02);
    expect(Math.abs(ac.attitude().roll)).toBeLessThan(10 * deg);
    expect(ac.crashed).toBe(false);
  });
});

describe('HobbyZone AeroScout (club trainer)', () => {
  const entry = getAircraft('hobbyzone-aeroscout');
  const d = entry.def;
  const onGround = () => {
    const ac = new Aircraft(d, { ground });
    ac.assistMode = 'off';
    ac.resetOnGround(0, 0, 0);
    return ac;
  };

  it('matches the published size and CG', () => {
    expect(d.wingSpan).toBeCloseTo(1.095, 3);
    expect(entry.geometry.wingLeX).toBeCloseTo(0.075, 3); // CG 75 mm behind the root LE
    expect(d.mass).toBeGreaterThan(0.75);
    expect(d.mass).toBeLessThan(0.95);
  });

  it('has a square-tipped pusher prop (the noisy one), kept when the prop is tuned', () => {
    expect(d.motor.prop.tip).toBe('square');
    expect(d.motor.pusher).toBe(true);
    expect(tunedDef(d, { propPitch: 4.5 }).motor.prop.tip).toBe('square');
  });

  it('blade tips can be changed in the Tuning tab (look and sound only)', () => {
    const t = tunedDef(d, { propTips: 0 });
    expect(t.motor.prop.tip).toBe('tapered');
    expect(t.motor.staticThrust).toBe(d.motor.staticThrust);
    expect(tunedDef(d, { propTips: 0, propPitch: 4.5 }).motor.prop.tip).toBe('tapered');
    // Others default to tapered and can be given square tips.
    const shockcub = getAircraft('buschtrottel-shockcub').def;
    expect(tunablesFor(shockcub).find((x) => x.key === 'propTips').dflt).toBe(0);
    expect(tunedDef(shockcub, { propTips: 1 }).motor.prop.tip).toBe('square');
  });

  it('starts in SAFE for beginners', () => {
    expect(entry.defaultAssist).toBe('safe');
  });

  it('flies level at about half throttle and climbs at full', () => {
    const level = (throttle) => {
      const ac = new Aircraft(d, { ground });
      ac.assistMode = 'off';
      ac.resetInAir(new Vector3(0, 150, 0), 0, 11);
      ac.controls = { roll: 0, pitch: 0, yaw: 0, throttle };
      for (let t = 0; t < 20; t += 0.05) {
        ac.controls.roll = Math.max(-1, Math.min(1, -2 * ac.attitude().roll));
        ac.update(0.05);
      }
      return ac.velocity.y;
    };
    expect(Math.abs(level(0.55))).toBeLessThan(0.5);
    expect(level(1)).toBeGreaterThan(1.5);
  });

  it('takes off hands-off at full power without nosing over or striking the prop', () => {
    const ac = onGround();
    ac.controls.throttle = 1;
    for (let t = 0; t < 8; t += 0.02) {
      ac.controls.roll = Math.max(-1, Math.min(1, -2 * ac.attitude().roll));
      ac.update(0.02);
    }
    expect(ac.crashed).toBe(false);
    expect(ac.propBroken).toBe(false);
    expect(ac.position.y).toBeGreaterThan(3);
  });

  it('glides a little better than the draggy foamies (motor off, hands off)', () => {
    const ac = new Aircraft(d, { ground });
    ac.assistMode = 'off';
    ac.resetInAir(new Vector3(0, 400, 0), 0, 11);
    ac.controls = { roll: 0, pitch: 0, yaw: 0, throttle: 0 };
    ac.update(6);
    const p0 = ac.position.clone();
    ac.update(12);
    const dp = ac.position.clone().sub(p0);
    const glide = Math.hypot(dp.x, dp.z) / -dp.y;
    expect(glide).toBeGreaterThan(5);
    expect(glide).toBeLessThan(8);
  });

  for (const [mode, pull] of [['off', 0.75], ['off', 1], ['as3x', 1]]) {
    it(`loops from level flight at full power, ${pull === 1 ? 'full' : '3/4'} up, assist ${mode}, without rolling off`, () => {
      const ac = new Aircraft(d, { ground });
      ac.assistMode = mode;
      ac.resetInAir(new Vector3(0, 200, 0), 0, 12);
      ac.controls = { roll: 0, pitch: 0, yaw: 0, throttle: 1 };
      for (let t = 0; t < 4; t += 0.05) {
        ac.controls.roll = Math.max(-1, Math.min(1, -2 * ac.attitude().roll));
        ac.update(0.05);
      }
      ac.controls.roll = 0;
      ac.controls.pitch = pull;
      let worst = 0;
      let turned = 0;
      let prev = new Vector3(1, 0, 0).applyQuaternion(ac.orientation);
      for (let i = 0; i < 80 && turned < 2 * Math.PI; i++) {
        ac.update(0.05);
        const w = new Vector3(0, 0, 1).applyQuaternion(ac.orientation);
        worst = Math.max(worst, Math.acos(Math.min(1, Math.abs(w.z))));
        const f = new Vector3(1, 0, 0).applyQuaternion(ac.orientation);
        turned += Math.acos(Math.min(1, f.dot(prev)));
        prev = f;
      }
      expect(turned).toBeGreaterThan(2 * Math.PI); // all the way round
      expect(worst).toBeLessThan(20 * deg); // was 89° (stalled over the top, dropped a wing)
    });
  }

  it('stays stalled for a moment after the stick is let go (the nose has to drop first)', () => {
    const unstallTime = (hysteresis) => {
      const dd = { ...d, surfaces: d.surfaces.map((s) => (s.wing ? { ...s, foil: { ...s.foil, stallHysteresis: hysteresis } } : s)) };
      const ac = new Aircraft(dd, { ground });
      ac.assistMode = 'off';
      ac.resetInAir(new Vector3(0, 200, 0), 0, 12);
      ac.controls = { roll: 0, pitch: 0, yaw: 0, throttle: 0.3 };
      ac.update(2);
      ac.controls.pitch = 1;
      for (let t = 0; t < 6 && ac.wingStall < 0.6; t += 0.02) ac.update(0.02);
      ac.update(0.3);
      ac.controls.pitch = 0;
      for (let t = 0; t < 3; t += 0.02) {
        ac.update(0.02);
        if (ac.wingStall < 0.1) return t;
      }
      return 3;
    };
    const withHysteresis = unstallTime(d.surfaces.find((s) => s.wing).foil.stallHysteresis);
    expect(withHysteresis).toBeGreaterThan(0.35); // was 0.14 s: unstalled the moment the stick was let go
    expect(withHysteresis).toBeGreaterThan(2 * unstallTime(0));
    expect(withHysteresis).toBeLessThan(1.5); // but it does recover
  });

  it('rudder turns it mostly flat: it yaws more than it rolls', () => {
    const ac = new Aircraft(d, { ground });
    ac.assistMode = 'off';
    ac.resetInAir(new Vector3(0, 120, 0), 0, 13);
    ac.controls = { roll: 0, pitch: 0, yaw: 0, throttle: 0.45 };
    ac.update(3);
    const a0 = ac.attitude();
    ac.controls.yaw = 1;
    ac.update(1);
    const a1 = ac.attitude();
    const turned = a1.heading - a0.heading;
    const rolled = Math.abs(a1.roll - a0.roll);
    expect(turned).toBeGreaterThan(40 * deg); // was 29° on 22° of rudder
    expect(rolled).toBeLessThan(0.55 * turned); // was 51° of roll for 39° of turn
  });

  it('SAFE keeps a beginner out of trouble with full stick held', () => {
    const ac = new Aircraft(d, { ground });
    ac.assistMode = 'safe';
    ac.resetInAir(new Vector3(0, 150, 0), 0, 12);
    ac.controls = { roll: 1, pitch: 1, yaw: 0, throttle: 0.6 };
    let maxBank = 0;
    for (let t = 0; t < 6; t += 0.02) {
      ac.update(0.02);
      maxBank = Math.max(maxBank, Math.abs(ac.attitude().roll));
    }
    expect(maxBank).toBeLessThan(55 * deg);
    expect(ac.crashed).toBe(false);
  });
});

describe('aircraft registry', () => {
  it('has unique ids and complete entries', () => {
    const ids = AIRCRAFT.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const a of AIRCRAFT) {
      expect(a.name && a.summary && a.def && a.views && a.createModel).toBeTruthy();
      expect(['off', 'as3x', 'safe']).toContain(a.defaultAssist);
    }
  });

  it('falls back to the default aircraft for unknown ids', () => {
    expect(getAircraft('nope').id).toBe('eflite-se5a-900');
  });
});

describe('input shaping', () => {
  it('expo keeps end points and softens the centre', () => {
    expect(applyExpo(1, 0.5)).toBeCloseTo(1);
    expect(applyExpo(-1, 0.5)).toBeCloseTo(-1);
    expect(applyExpo(0.3, 0.5)).toBeLessThan(0.3);
  });
});

describe('impact sounds', () => {
  const def = getAircraft('buschtrottel-shockcub').def;
  const drop = (pitch, vy) => {
    const ac = new Aircraft(def, { ground });
    ac.assistMode = 'off';
    ac.resetInAir(new Vector3(0, ground.heightAt(0, 0) + 1.2, 0), 0, 6);
    ac.orientation.setFromAxisAngle(new Vector3(0, 0, 1), pitch);
    ac.velocity.set(6, vy, 0);
    ac.controls = { roll: 0, pitch: 0, yaw: 0, throttle: 0 };
    ac.update(1.5);
    return ac;
  };
  it('a gentle landing: a tyre bump, nothing breaks', () => {
    const ac = drop(0.08, -1.2);
    const k = ac.impacts.map((h) => h.kind);
    expect(k).toContain('wheel');
    expect(k).not.toContain('crunch');
  });
  it('nosing in hard: a thud and parts breaking', () => {
    const ac = drop(-0.7, -8);
    const k = ac.impacts.map((h) => h.kind);
    expect(ac.crashed).toBe(true);
    expect(k.some((x) => x === 'ground' || x === 'prop')).toBe(true);
    expect(k).toContain('crunch');
  });
});

describe('collisions with obstacles', () => {
  const obstacles = new Obstacles();
  const def = getAircraft('buschtrottel-shockcub').def;
  // A broadleaf tree reasonably close to the field.
  const tree = obstacles.trees.find((t) => !t.conifer && Math.hypot(t.x, t.z) < 300);

  /** Fly level along +x at `speed`, aimed so the nose reaches (x, y, z) after ~1 s. */
  function flyAt(target, speed, seconds = 3) {
    const ac = new Aircraft(def, { ground, obstacles });
    ac.assistMode = 'off';
    ac.resetInAir(new Vector3(target.x - speed * 1.2, target.y, target.z), 0, speed);
    ac.controls = { roll: 0, pitch: 0, yaw: 0, throttle: 0.6 };
    ac.update(seconds);
    return ac;
  }

  it('crashes into a tree trunk', () => {
    // A tall tree on the level field (so the run-in is level too), hit low
    // on the bare trunk, below its leaves (crownOf).
    const t = obstacles.trees.find((tr) => !tr.conifer && tr.h > 15 && Math.abs(tr.y) < 1e-6
      && Math.abs(ground.heightAt(tr.x - 12, tr.z)) < 1e-6);
    const ac = flyAt({ x: t.x, y: t.y + 0.6, z: t.z }, 9);
    expect(crownOf(t).base * t.h).toBeGreaterThan(1.4);
    expect(ac.crashed).toBe(true);
    expect(ac.crashReason).toMatch(/tree trunk/);
    expect(ac.position.x).toBeLessThan(t.x + 1); // stopped, not passed through
    expect(ac.impacts.map((h) => h.kind)).toContain('wood'); // (its sound)
  });

  it('crashes into the club hut', () => {
    const ac = flyAt({ x: -29, y: 1.5, z: 26 }, 10);
    expect(ac.crashed).toBe(true);
    expect(ac.crashReason).toMatch(/clubhouse/);
    expect(ac.impacts.map((h) => h.kind)).toContain('hard');
  });

  it('crashes into foliage at speed', () => {
    const ac = flyAt({ x: tree.x - tree.crownW, y: tree.y + tree.h * 0.62, z: tree.z }, 10);
    expect(ac.crashed).toBe(true);
    expect(ac.crashReason).toMatch(/tree/);    expect(ac.impacts.map((h) => h.kind)).toContain('twigs');
  });

  it('is caught by the branches when it drifts in slowly', () => {
    const ac = new Aircraft(def, { ground, obstacles });
    ac.assistMode = 'off';
    const cy = tree.y + tree.h * 0.62;
    ac.resetInAir(new Vector3(tree.x - tree.crownW - 0.3, cy, tree.z), 0, 2.5);
    ac.controls = { roll: 0, pitch: 0, yaw: 0, throttle: 0 };
    let caught = false;
    for (let t = 0; t < 2; t += 0.02) {
      ac.update(0.02);
      caught ||= ac.inFoliage;
    }
    expect(caught).toBe(true);
    expect(ac.crashed).toBe(false);
    expect(ac.velocity.length()).toBeLessThan(2); // held back by the foliage
  });

  it("doesn't blow up when started with its wheels in the ground beside a tree", () => {
    // (Used to fire it off at 1e30 m/s, which then hung the obstacle lookups.)
    const ac = flyAt({ x: tree.x, y: tree.y + 0.3, z: tree.z }, 9, 1);
    expect(Number.isFinite(ac.position.x)).toBe(true);
    expect(ac.velocity.length()).toBeLessThanOrEqual(120.001);
  });

  it('leaves the runway and the circuit clear', () => {
    const ac = new Aircraft(def, { ground, obstacles });
    ac.assistMode = 'off';
    ac.resetOnGround(40, -22, Math.PI);
    ac.controls = { roll: 0, pitch: 0, yaw: 0, throttle: 1 };
    for (let t = 0; t < 8; t += 0.05) {
      ac.controls.roll = Math.max(-1, Math.min(1, -2 * ac.attitude().roll));
      ac.controls.pitch = Math.max(-0.3, Math.min(0.3, -1.5 * (ac.attitude().pitch - 0.2)));
      ac.update(0.05);
    }
    expect(ac.crashed).toBe(false);
  });
});

describe('terrain', () => {
  it('physics ground height matches the rendered terrain triangles exactly', async () => {
    const { PlaneGeometry, Vector3: V } = await import('three');
    const { heightAt, gridHeight, TERRAIN_SIZE, TERRAIN_SEGMENTS } = await import('../src/sim/terrain.js');
    // Build the render mesh exactly as the world does.
    const geo = new PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, TERRAIN_SEGMENTS, TERRAIN_SEGMENTS);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) pos.setY(i, gridHeight(i % (TERRAIN_SEGMENTS + 1), Math.floor(i / (TERRAIN_SEGMENTS + 1))));
    const idx = geo.index.array;
    const cell = TERRAIN_SIZE / TERRAIN_SEGMENTS;
    const a = new V();
    const b = new V();
    const c = new V();
    let rnd = 7;
    const rand = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
    let worst = 0;
    let tested = 0;
    for (let k = 0; k < 400; k++) {
      // Points out in the hills (the flat field is trivially zero everywhere).
      const ang = rand() * Math.PI * 2;
      const r = 500 + rand() * 1500;
      const x = Math.cos(ang) * r;
      const z = Math.sin(ang) * r;
      const ix = Math.floor((x + TERRAIN_SIZE / 2) / cell);
      const iz = Math.floor((z + TERRAIN_SIZE / 2) / cell);
      const t0 = (iz * TERRAIN_SEGMENTS + ix) * 6; // two triangles per cell
      for (const t of [t0, t0 + 3]) {
        a.fromBufferAttribute(pos, idx[t]);
        b.fromBufferAttribute(pos, idx[t + 1]);
        c.fromBufferAttribute(pos, idx[t + 2]);
        // Barycentric coordinates in the xz plane.
        const d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
        const w1 = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / d;
        const w2 = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / d;
        const w3 = 1 - w1 - w2;
        if (w1 < -1e-6 || w2 < -1e-6 || w3 < -1e-6) continue;
        const meshY = w1 * a.y + w2 * b.y + w3 * c.y;
        worst = Math.max(worst, Math.abs(meshY - heightAt(x, z)));
        tested++;
      }
    }
    expect(tested).toBeGreaterThan(390);
    expect(worst).toBeLessThan(1e-3); // metres
  });
});

describe('ground surfaces', () => {
  it('long grass has more rolling resistance than the runway, and gear rides bumps', async () => {
    const { physicsGround, surfaceAt } = await import('../src/sim/terrain.js');
    expect(surfaceAt(0, -22).name).toMatch(/runway/);
    expect(surfaceAt(0, -60).name).toMatch(/grass/);
    for (const e of AIRCRAFT.filter((a) => !a.def.handLaunch)) {
      const rollout = (x, z) => {
        const ac = new Aircraft(e.def, { ground: physicsGround });
        ac.assistMode = 'off';
        ac.resetOnGround(x, z, Math.PI);
        ac.update(0.5);
        ac.velocity.set(-7, 0, 0);
        const x0 = ac.position.x;
        let bounce = 0;
        for (let t = 0; t < 10; t += 0.02) {
          ac.update(0.02);
          bounce = Math.max(bounce, Math.abs(ac.velocity.y));
        }
        return { dist: Math.abs(ac.position.x - x0), bounce };
      };
      const runway = rollout(0, -22);
      const grass = rollout(0, -60);
      expect(grass.dist).toBeLessThan(runway.dist * 0.85);
      expect(grass.bounce).toBeGreaterThan(0.02); // the bumps are felt
    }
  });

  it('has stiction: a parked model stays put and needs some throttle to roll', async () => {
    const { physicsGround } = await import('../src/sim/terrain.js');
    for (const e of AIRCRAFT.filter((a) => !a.def.handLaunch)) {
      const moved = (throttle) => {
        const ac = new Aircraft(e.def, { ground: physicsGround });
        ac.assistMode = 'off';
        ac.resetOnGround(0, -60, Math.PI);
        ac.update(1);
        const p0 = ac.position.clone();
        ac.controls.throttle = throttle;
        ac.controls.pitch = 0.5; // up elevator, as when taxiing on grass
        ac.update(2);
        return ac.position.distanceTo(p0);
      };
      expect(moved(0.15)).toBeLessThan(0.1);
      expect(moved(0.8)).toBeGreaterThan(1);
    }
  });
});

describe('E-flite S.E.5a on grass (like the real model)', () => {
  // Takes off from three spots on the field grass; returns how many nosed over.
  async function noseOvers(upElevator) {
    const { physicsGround } = await import('../src/sim/terrain.js');
    let n = 0;
    for (const x of [0, -7, -14]) {
      const ac = new Aircraft(getAircraft('eflite-se5a-900').def, { ground: physicsGround });
      ac.resetOnGround(x, -60, Math.PI);
      ac.update(1);
      ac.controls = { roll: 0, pitch: upElevator, yaw: 0, throttle: 1 };
      for (let t = 0; t < 5; t += 0.02) {
        ac.update(0.02);
        if (ac.crashed || ac.attitude().pitch < -35 * deg) {
          n++;
          break;
        }
        if (ac.position.y - physicsGround.heightAt(ac.position.x, ac.position.z) > 1.5) break;
      }
    }
    return n;
  }

  it('noses over on a full-power takeoff without up elevator', async () => {
    expect(await noseOvers(0)).toBeGreaterThanOrEqual(2);
  });

  it('takes off safely when up elevator is held', async () => {
    expect(await noseOvers(0.35)).toBe(0);
  });
});

describe('rudder and aileron coupling', () => {
  const trimmed = (id) => {
    const ac = new Aircraft(getAircraft(id).def, { ground });
    ac.assistMode = 'off';
    ac.resetInAir(new Vector3(0, 120, 0), 0, 13);
    ac.controls = { roll: 0, pitch: 0, yaw: 0, throttle: 0.45 };
    ac.update(3);
    return ac;
  };
  for (const id of ['buschtrottel-shockcub', 'buschtrottel-highlander', 'buschtrottel-agro', 'eflite-se5a-900', 'hobbyzone-aeroscout']) {
    it(`${id}: full rudder for a second rolls it only moderately`, () => {
      const ac = trimmed(id);
      const r0 = ac.attitude().roll;
      ac.controls.yaw = 1;
      ac.update(1);
      // Was 41° (ShockCub), 46° (Agro), 72° (S.E.5a: a biplane rolls more).
      // The AeroScout's rudder throw is bigger: it yaws more than it rolls.
      // ShockCub and Highlander ~32-34° with their tuned 2° down-thrust.
      const limit = id.includes('se5a') ? 40 : id.includes('aeroscout') ? 35 : 36;
      expect(Math.abs(ac.attitude().roll - r0)).toBeLessThan(limit * deg);
    });

    it(`${id}: aileron gives adverse yaw at first (nose swings out of the roll)`, () => {
      const ac = trimmed(id);
      ac.controls.roll = 1;
      let adverse = -Infinity;
      for (let i = 0; i < 15; i++) {
        ac.update(0.01);
        // Body yaw rate the same sign as the roll rate is away from the roll
        // here (as for the S.E.5a, which shows adverse yaw throughout).
        adverse = Math.max(adverse, ac.omega.y * Math.sign(ac.omega.x));
      }
      expect(adverse).toBeGreaterThan(0.25);
    });
  }
});

describe('gliding: draggy foamies come down', () => {
  for (const id of ['eflite-se5a-900', 'buschtrottel-shockcub', 'buschtrottel-highlander', 'buschtrottel-agro']) {
    it(`${id}: hands-off, motor off, glides between 3:1 and 6:1`, () => {
      const ac = new Aircraft(getAircraft(id).def, { ground });
      ac.assistMode = 'off';
      ac.resetInAir(new Vector3(0, 400, 0), 0, 12);
      ac.controls = { roll: 0, pitch: 0, yaw: 0, throttle: 0 };
      ac.update(6);
      const p0 = ac.position.clone();
      ac.update(12);
      const d = ac.position.clone().sub(p0);
      const glide = Math.hypot(d.x, d.z) / -d.y;
      expect(glide).toBeGreaterThan(3);
      expect(glide).toBeLessThan(6); // the S.E.5a glided 7.7:1, the Buschtrottels ~5:1
    });
  }
});

describe('S.E.5a: full-power pull-ups', () => {
  for (const pull of [0.5, 1]) {
    it(`loops cleanly at full power with ${pull === 1 ? 'full' : 'half'} up elevator (AS3X), without rolling off`, () => {
      const ac = new Aircraft(getAircraft('eflite-se5a-900').def, { ground });
      ac.assistMode = 'as3x';
      ac.resetInAir(new Vector3(0, 200, 0), 0, 17);
      ac.controls = { roll: 0, pitch: 0, yaw: 0, throttle: 1 };
      ac.update(2);
      ac.controls.pitch = pull;
      // In a clean loop the right wing keeps pointing straight right (+z).
      let worst = 0;
      for (let i = 0; i < 20; i++) {
        ac.update(0.1);
        const w = new Vector3(0, 0, 1).applyQuaternion(ac.orientation);
        worst = Math.max(worst, Math.acos(Math.min(1, w.z)));
      }
      expect(worst).toBeLessThan(20 * deg); // full up used to flick it over (98° in a second)
    });
  }
});
