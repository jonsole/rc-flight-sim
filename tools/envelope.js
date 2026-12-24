// Repeatable still-air estimates, SI units. Run via node tools/envelope.js.
import { readdirSync, readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { buildEntry } from '../src/aircraft/defs.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { tunedDef } from '../src/sim/tuning.js';

const models = new URL('../src/aircraft/models/', import.meta.url);
const start = new Vector3(0, 300, 0);
const rad = Math.PI / 180;
const up = new Vector3(0, 1, 0);
const rotation = new Vector3();
const round = n => Number(n.toFixed(4));

function measure(def) {
  const ac = new Aircraft(def, { ground: { heightAt: () => 0 } });
  ac.assistMode = 'off';
  ac.wingOverstress = false;
  const ref = Math.sqrt(2 * def.mass * 9.81 / (1.225 * def.wingArea));
  const yaw = ac.surfaces.some(s => s.controls.some(c => c.input === 'yaw'));
  const neutral = { pitch: 0, yaw: 0, roll: 0, throttle: 0 };
  function reset(speed) {
    ac.resetInAir(start, 0, speed);
    ac.throttleActual = 0;
    Object.assign(ac.controls, neutral);
  }

  // Hold attitude and velocity for half a second to settle wake and flex.
  function hold(alpha, beta, speed) {
    reset(speed);
    for (let i = 0; i < 300; i++) {
      ac.orientation.identity();
      ac.omega.set(0, 0, 0);
      ac.velocity.set(Math.cos(alpha) * Math.cos(beta), -Math.sin(alpha) * Math.cos(beta), Math.sin(beta)).multiplyScalar(speed);
      ac.step(1 / 600);
    }
    const tail = ac.surfaces.find(s => s.downwash && !s.wing);
    return {
      tailMS: tail ? round(Math.sqrt(2 * tail.pressure / 1.225)) : null,
      g: round(ac.lastForces.aero.y / (9.81 * def.mass)),
      yawNm: round(ac.lastForces.moment.y),
      twistDeg: round(Math.max(...ac.surfaces.map(s => Math.abs(s.twist || 0))) / rad),
    };
  }

  function fly(kind, dir, counter = false) {
    const spin = kind === 'upright' || kind === 'inverted';
    const inverted = kind === 'inverted';
    const duration = spin ? 400 : kind === 'snap' ? 45 : 70;
    reset(ref * (spin ? 1.25 : kind === 'snap' ? 1.7 : 2.25));
    if (!spin) ac.orientation.setFromAxisAngle(new Vector3(0, 0, 1), (kind === 'upset' ? 20 : 14) * rad);
    if (inverted) ac.orientation.set(1, 0, 0, 0);
    let stalled = 0, peakG = 0, roll = 0, turns = 0, continuous = 0, longest = 0;
    for (let i = 0; i < duration; i++) {
      ac.controls.pitch = (inverted ? -1 : 1) * (spin ? Math.min(1, i / 75) : 1);
      if (!spin || i >= 75) {
        ac.controls.roll = kind === 'snap' ? dir : yaw ? 0 : dir * .5;
        ac.controls.yaw = yaw ? dir : 0;
      }
      ac.update(.01);
      const rate = rotation.copy(ac.omega).applyQuaternion(ac.orientation).dot(up);
      roll += ac.omega.x * .01 / rad;
      if (i >= duration - 100) turns += rate * .01 / (2 * Math.PI);
      const sign = Math.sign(rate);
      continuous = ac.velocity.y < -1 && ac.wingStall > .5 && Math.abs(rate) > 2
        ? sign * (1 + Math.max(0, sign * continuous)) : 0;
      longest = Math.max(longest, Math.abs(continuous));
      if (ac.wingStall > .5) stalled++;
      peakG = Math.max(peakG, Math.abs(ac.loads.g));
    }
    const release = ac.position.y;
    Object.assign(ac.controls, neutral);
    let stable = 0, recovery = null;
    for (let i = 1; i <= 400; i++) {
      if (counter && yaw) ac.controls.yaw = i <= 40 ? -dir : 0;
      ac.update(.01);
      stable = ac.wingStall < .1 && ac.omega.length() < 1 && ac.airspeed > ref ? stable + 1 : 0;
      if (stable === 20) { recovery = i / 100; break; }
    }
    if (!Number.isFinite(ac.position.y + roll + turns + peakG) || ac.crashed) throw Error(def.name);
    return { peakG: round(peakG), separatedS: stalled / 100, rollDeg: round(roll),
      finalTurnsPerS: round(turns), rotatingStallS: longest / 100,
      recoveryS: recovery, lossM: recovery ? round(release - ac.position.y) : null };
  }
  reset(ref * 1.65);
  ac.update(3);
  const glide = { speed: round(ac.airspeed), lossM: round(start.y - ac.position.y) };
  return { glide, upset: fly('upset', 0), ref: round(ref), yaw, wake: hold(18 * rad, 0, ref * 1.5), pull: hold(8 * rad, 0, ref * 2.5),
    slip: hold(0, 25 * rad, ref * 1.5), accelerated: fly('accelerated', 0),
    ...Object.fromEntries(['upright', 'inverted', 'snap'].flatMap(kind =>
      [-1, 1].map(dir => [kind + (dir > 0 ? 'R' : 'L'), {
        ...fly(kind, dir),
        ...(yaw && kind !== 'snap' ? { counterS: fly(kind, dir, true).recoveryS } : {}),
      }]))) };
}

const results = {};
for (const file of readdirSync(models).sort().filter(f => f.endsWith('.json'))) {
  const { id, def } = buildEntry(JSON.parse(readFileSync(new URL(file, models), 'utf8')));
  results[id] = measure(def);
  if (id === 'arrows-l39-50') results[id + '-4s'] = measure(tunedDef(def, { cells: 4, capacity: 1400 }));
}
console.log(JSON.stringify(results, null, 2));
