// The petrol engine (src/sim/petrol.js), its sound, and the Ultra Stick that has it.
import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { Aircraft } from '../src/sim/aircraft.js';
import { stopEngine, switchEngine } from '../src/sim/petrol.js';
import { getAircraft } from '../src/aircraft/index.js';
import { bangLoop, carries, loopMix, LOOPS, twoStroke } from '../src/audio/twoStroke.js';
import { EXHAUST_LIFE, SmokeTrail, exhaustSize, exhaustSmoke, puffSize } from '../src/view/smoke.js';
import { tunablesFor, tunedDef } from '../src/sim/tuning.js';

const ID = 'hangar9-ultra-stick-30cc';
const def = getAircraft(ID).def;
const env = { ground: { heightAt: () => 0, normalAt: (_x, _z, o) => o.set(0, 1, 0) }, wind: null, obstacles: null };
const parked = (d = def) => {
  const a = new Aircraft(d, env);
  a.resetOnGround(0, 0);
  return a;
};
const run = (a, seconds, each = () => {}) => {
  for (let i = 0; i < seconds * 60; i++) {
    each(i / 60);
    a.update(1 / 60);
  }
};
const tied = (a) => () => a.velocity.set(0, 0, 0);

describe('the petrol engine', () => {
  it('ticks over with the throttle closed, held by the tail until it is opened', () => {
    const a = parked();
    run(a, 10);
    expect(a.rpm).toBeGreaterThan(1550);
    expect(a.rpm).toBeLessThan(1750);
    expect(a.thrust).toBeGreaterThan(2);
    expect(Math.hypot(a.position.x, a.position.z)).toBeLessThan(0.02);
    // A touch of throttle and it's let go.
    a.controls.throttle = 0.15;
    run(a, 3);
    expect(a.position.x).toBeGreaterThan(1);
  });

  it('turns its prop at its rated speed flat out, and takes over a second to get there', () => {
    const a = parked();
    run(a, 1);
    a.controls.throttle = 1;
    let when = null;
    run(a, 6, (t) => {
      a.velocity.set(0, 0, 0);
      if (when == null && a.rpm > 6500) when = t;
    });
    expect(a.rpm / def.motor.maxRpm).toBeCloseTo(1, 1);
    expect(a.thrust / def.motor.staticThrust).toBeCloseTo(1, 1);
    expect(when).toBeGreaterThan(0.7);
    expect(when).toBeLessThan(2);
    // Flying, the prop is easier to turn: faster, but pulling less.
    const still = [a.rpm, a.thrust];
    run(a, 3, () => a.velocity.set(20, 0, 0).applyQuaternion(a.orientation));
    expect(a.rpm).toBeGreaterThan(1.05 * still[0]);
    expect(a.thrust).toBeLessThan(0.8 * still[1]);
    // And more throttle is always more pull.
    const pulls = [0, 0.2, 0.4, 0.6, 0.8, 1].map((t) => {
      const b = parked();
      b.controls.throttle = t;
      run(b, 5, tied(b));
      return b.thrust;
    });
    for (let i = 1; i < pulls.length; i++) expect(pulls[i]).toBeGreaterThan(pulls[i - 1] + 1.5);
  });

  it('is started and stopped with a switch, on the ground with the throttle down', () => {
    const a = parked();
    run(a, 0.5);
    expect(switchEngine(a)).toBe('Engine off');
    run(a, 3);
    expect(a.rpm).toBeCloseTo(0, 6);
    a.controls.throttle = 1;
    run(a, 1);
    expect(a.thrust).toBeCloseTo(0, 6); // (nothing: it's not an electric motor)
    expect(switchEngine(a)).toMatch(/Throttle down/);
    a.controls.throttle = 0;
    expect(switchEngine(a)).toBe('Starting…');
    run(a, 0.8);
    expect(a.engine.state).toBe('cranking');
    expect(a.rpm).toBeGreaterThan(200);
    expect(a.rpm).toBeLessThan(700);
    run(a, 3);
    expect(a.engine.state).toBe('running');
    expect(a.rpm).toBeGreaterThan(1500);
  });

  it('can\'t be started again in the air, and the model glides', () => {
    const a = new Aircraft(def, env);
    a.assistMode = 'safe';
    a.resetInAir(new Vector3(0, 200, 0), 0, 16);
    stopEngine(a);
    run(a, 8);
    expect(a.rpm).toBeLessThan(1500);
    expect(switchEngine(a)).toMatch(/on the ground/);
    expect(a.airspeed).toBeGreaterThan(9);
    expect(a.velocity.y).toBeGreaterThan(-5);
  });

  it('burns its fuel, gets lighter, and stops when the tank is dry', () => {
    const a = parked(tunedDef(def, { tank: 60 }));
    const full = a.mass;
    a.controls.throttle = 1;
    run(a, 60, tied(a));
    expect(a.battery.used).toBeGreaterThan(18);
    expect(a.battery.used).toBeLessThan(32);
    expect(full - a.mass).toBeCloseTo((a.battery.used * 0.74) / 1000, 4);
    run(a, 120, tied(a));
    expect(a.engine.state).toBe('stopped');
    expect(a.rpm).toBe(0);
    expect(a.battery.used).toBe(60);
    a.controls.throttle = 0;
    expect(switchEngine(a)).toBe('Out of fuel');
    a.resetOnGround(0, 0);
    expect(a.battery.used).toBe(0);
    expect(a.mass).toBe(full);
  });

  it('stops when the prop breaks or goes under water', () => {
    for (const k of ['propBroken', 'propInWater']) {
      const a = parked();
      run(a, 0.5);
      a[k] = true;
      a.step(1 / 600);
      expect(a.engine.state, k).toBe('stopped');
    }
  });

  it('is the same at any frame rate', () => {
    const at = (fps) => {
      const a = parked();
      a.controls.throttle = 0.7;
      for (let i = 0; i < 1.2 * fps; i++) { a.update(1 / fps); a.velocity.set(0, 0, 0); }
      return a.rpm;
    };
    expect(at(30) / at(144)).toBeCloseTo(1, 1);
  });

  it('leaves the weight AI training gives an electric model alone', () => {
    const a = new Aircraft(getAircraft('kestrel-3d').def, env);
    a.mass = 1.1 * a.def.mass;
    a.resetInAir(new Vector3(0, 100, 0), 0, 14);
    expect(a.mass).toBe(1.1 * a.def.mass);
  });

  it('leaves electric models as they were', () => {
    const a = new Aircraft(getAircraft('eflite-extra-300-1300').def, env);
    expect(a.engine).toBeNull();
    expect(switchEngine(a)).toBe('');
    expect(a.mass).toBe(a.def.mass);
  });
});

describe('the Ultra Stick', () => {
  const turned = (a, v) => v.applyQuaternion(a.orientation);
  it('takes off in a short run and climbs', () => {
    const a = parked();
    a.assistMode = 'safe';
    a.controls.throttle = 1;
    let off = null;
    run(a, 7, (t) => {
      a.controls.pitch = t > 1.2 ? 0.35 : 0;
      if (off == null && a.position.y > 1) off = a.position.x;
    });
    expect(a.crashed).toBe(false);
    expect(off).toBeGreaterThan(8);
    expect(off).toBeLessThan(60);
    expect(a.position.y).toBeGreaterThan(12);
  });

  it('is about as fast as a 30 cc sport model, and slower with its flaps down', () => {
    const level = (throttle, flaps) => {
      const a = new Aircraft(def, env);
      a.assistMode = 'safe';
      a.resetInAir(new Vector3(0, 200, 0), 0, 18);
      a.controls.throttle = throttle;
      a.flaps = flaps;
      run(a, 20, () => (a.controls.pitch = Math.max(-1, Math.min(1, 0.03 * (200 - a.position.y) - 0.08 * a.velocity.y))));
      expect(Math.abs(a.position.y - 200)).toBeLessThan(15);
      return a.airspeed;
    };
    const top = level(1, 0);
    expect(top).toBeGreaterThan(26);
    expect(top).toBeLessThan(38);
    expect(level(0.4, 1)).toBeLessThan(level(0.4, 0) - 3);
  });

  it('answers its controls the right way', () => {
    for (const [axis, read] of [['roll', (a) => turned(a, new Vector3(0, 0, 1)).y < -0.3], ['pitch', (a) => turned(a, new Vector3(1, 0, 0)).y > 0.3], ['yaw', (a) => turned(a, new Vector3(1, 0, 0)).z > 0.1]]) {
      const a = new Aircraft(def, env);
      a.assistMode = 'off';
      a.resetInAir(new Vector3(0, 200, 0), 0, 20);
      a.controls.throttle = 0.5;
      a.controls[axis] = 0.6;
      run(a, 0.5);
      expect(read(a), axis).toBe(true);
    }
  });

  it('has the published size, and its prop clears the ground', () => {
    const { geometry: g } = getAircraft(ID);
    expect(def.wingArea).toBeCloseTo(0.8776, 1);
    expect(g.prop.x + 0.088 - Math.min(...g.rudder.map(([x]) => x))).toBeCloseTo(1.88, 1);
    expect(g.prop.y - g.prop.radius).toBeGreaterThan(g.wheel.y - g.wheel.radius + 0.08);
    const box = getAircraft(ID).fileScene;
    for (const n of ['prop', 'flap_L', 'flap_R', 'aileron_L', 'aileron_R', 'elevator', 'rudder', 'wheel_L', 'wing_R', 'tail']) expect(box.getObjectByName(n), n).toBeTruthy();
  });

  it('has an engine\'s settings in the Tuning tab, not a battery\'s', () => {
    const groups = new Set(tunablesFor(def).map((t) => t.group));
    expect(groups.has('Petrol engine')).toBe(true);
    for (const g of ['Battery', 'Electric motor']) expect(groups.has(g), g).toBe(false);
    expect(tunablesFor(getAircraft('kestrel-3d').def).some((t) => t.group === 'Petrol engine')).toBe(false);
    expect(tunedDef(def, { tank: 200 }).mass).toBeCloseTo(def.mass - 0.27 * 0.74, 3);
    const quick = parked(tunedDef(def, { idle: 2200 }));
    run(quick, 5);
    expect(quick.rpm).toBeGreaterThan(2050);
  });
});

describe('its sound and smoke', () => {
  it('bangs once a turn', () => {
    const rate = 22050;
    for (const l of LOOPS) {
      const s = bangLoop(l, rate);
      expect(s.length).toBe(Math.round((l.bangs / l.rate) * rate));
      expect(Math.max(...s.map(Math.abs))).toBeCloseTo(1, 5);
      // It repeats at the firing rate more than at any other nearby.
      const like = (hz) => {
        const lag = Math.round(rate / hz);
        let v = 0;
        for (let i = 0; i < s.length; i++) v += s[i] * s[(i + lag) % s.length];
        return v;
      };
      expect(like(l.rate)).toBeGreaterThan(1.5 * Math.max(like(l.rate * 1.35), like(l.rate * 0.72)));
    }
  });

  it('goes with the engine: speed, load, starting, stopped', () => {
    for (const r of [5, 28, 45, 100, 150]) expect(loopMix(r).reduce((a, b) => a + b * b, 0)).toBeCloseTo(1, 6);
    const a = parked();
    run(a, 2);
    const idle = twoStroke(a);
    expect(idle.rate).toBeCloseTo(a.rpm / 60, 6);
    a.controls.throttle = 1;
    run(a, 4, tied(a));
    const full = twoStroke(a);
    expect(full.level).toBeGreaterThan(1.6 * idle.level);
    expect(full.bright).toBeGreaterThan(2 * idle.bright);
    stopEngine(a);
    run(a, 4);
    expect(twoStroke(a)).toBeNull();
    // Another player's, by its speed alone.
    expect(twoStroke({ def, engine: null, motorRpm: 7000 }).level).toBeGreaterThan(0.7);
    expect(twoStroke({ def: getAircraft('kestrel-3d').def, engine: null, motorRpm: 7000 })).toBeNull();
  });

  it('carries further than an electric model', () => {
    expect(carries(3)).toBeCloseTo(1, 6);
    expect(carries(16)).toBeCloseTo((16 / 6) ** 0.8, 6); // no quieter yet
    expect(carries(200)).toBe(carries(16));
  });

  it('is heard on a small speaker: plenty of it is above 400 Hz', () => {
    const rate = 22050;
    for (const l of LOOPS) {
      const s = bangLoop(l, rate);
      let [low, all, high] = [0, 0, 0];
      for (const v of s) {
        low += (v - low) * (1 - Math.exp((-2 * Math.PI * 400) / rate));
        all += v * v;
        high += (v - low) ** 2;
      }
      expect(high / all, l.rate).toBeGreaterThan(0.2);
    }
  });

  it('comes out of the exhaust as a thin jet, soon stopped and gone', () => {
    expect(exhaustSize(0)).toBeLessThan(0.05);
    expect(exhaustSize(EXHAUST_LIFE)).toBeLessThan(0.4);
    expect(exhaustSize(EXHAUST_LIFE)).toBeLessThan(0.4 * puffSize(EXHAUST_LIFE));
    const a = parked();
    run(a, 3);
    a.controls.throttle = 1;
    const smoke = new SmokeTrail();
    const wind = { at: (_p, _t, o) => o.set(0, 0, 0) };
    const both = (seconds) => {
      for (let i = 0; i < seconds * 60; i++) {
        a.update(1 / 60);
        a.velocity.set(0, 0, 0);
        smoke.update(1 / 60, a, wind, false);
        smoke.exhaust(1 / 60, a, wind);
      }
    };
    both(0.4);
    expect(smoke.count).toBeGreaterThan(15);
    both(0.6);
    const far = () => {
      let d = 0;
      for (let i = 0; i < smoke.count; i++) d = Math.max(d, a.position.distanceTo(new Vector3().fromArray(smoke.position.array, 3 * i)));
      return d;
    };
    expect(far()).toBeLessThan(4);
    both(EXHAUST_LIFE + 0.5);
    expect(smoke.count).toBe(0);
  });

  it('smokes as it starts, clears, and puffs when opened up', () => {
    const a = parked();
    stopEngine(a);
    a.engine.n = 0;
    run(a, 0.2);
    expect(exhaustSmoke(a)).toBe(0);
    switchEngine(a);
    run(a, 1.3);
    expect(exhaustSmoke(a)).toBeGreaterThan(0.5);
    run(a, 3);
    expect(exhaustSmoke(a)).toBe(0);
    a.controls.throttle = 1;
    run(a, 0.15);
    expect(exhaustSmoke(a)).toBeGreaterThan(0.2);
    expect(exhaustSmoke({ engine: null })).toBe(0);
    const smoke = new SmokeTrail();
    const wind = { at: (_p, _t, o) => o.set(0, 0, 0) };
    for (let i = 0; i < 10; i++) smoke.exhaust(1 / 60, a, wind);
    expect(smoke.count).toBeGreaterThan(0);
    // It comes out by the engine, and is blown back.
    const p = smoke.position.array;
    expect(new Vector3(p[0], p[1], p[2]).sub(a.position).applyQuaternion(new Quaternion().copy(a.orientation).invert()).x).toBeGreaterThan(0.2);
    expect(smoke.eddy[0]).toBeLessThan(-0.2);
  });
});
