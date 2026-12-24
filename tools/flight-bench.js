// Repeatable still-air estimates, SI units. Run via npm run --silent bench:flight.
import { readdirSync, readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { buildEntry } from '../src/aircraft/defs.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { tunedDef } from '../src/sim/tuning.js';

const models = new URL('../src/aircraft/models/', import.meta.url);
const start = new Vector3(0, 300, 0);
const axis = new Vector3(0, 0, 1);
const rad = Math.PI / 180;
const g = 9.81;
const round = n => n == null ? null : Number(n.toFixed(3));

function measure(def) {
  const ac = new Aircraft(def, { ground: { heightAt: () => 0 } });
  ac.assistMode = 'off';
  const weight = g * ac.mass;

  // Constrained longitudinal force balance. Seed downwash with one evaluation
  // before reading forces. Hold elevator at the requested servo position.
  function force(speed, alpha, power, elevator) {
    ac.resetInAir(start, 0, speed);
    ac.orientation.setFromAxisAngle(axis, alpha);
    ac.controls.throttle = ac.throttleActual = power;
    ac.servo.pitch = elevator;
    ac.step(1e-7);
    ac.step(1e-7);
    const { aero, moment } = ac.lastForces;
    return {
      lift: aero.y * Math.cos(alpha) + aero.x * Math.sin(alpha),
      excess: aero.x * Math.cos(alpha) - aero.y * Math.sin(alpha),
      pitch: moment.z, separation: ac.wingStall,
    };
  }

  function trim(speed, alpha, power) {
    let lo = -1, hi = 1;
    if (force(speed, alpha, power, lo).pitch > 0 || force(speed, alpha, power, hi).pitch < 0) return null;
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) / 2;
      if (force(speed, alpha, power, mid).pitch > 0) hi = mid;
      else lo = mid;
    }
    return force(speed, alpha, power, (lo + hi) / 2);
  }

  // Sample the trimmed glide polar and stop at the first stall. Resolve
  // speed at each angle iteratively because the polar depends on Reynolds.
  let stall = Infinity, glide = 0, sink = null;
  for (let i = -8; i <= 60; i++) {
    let v = 12, f;
    for (let j = 0; j < 4; j++) {
      f = trim(v, i * .5 * rad, 0);
      if (!f || f.lift <= 0) break;
      v *= Math.sqrt(weight / f.lift);
    }
    if (!f || f.lift <= 0) continue;
    if (f.separation > .6) break;
    stall = Math.min(stall, v);
    if (f.excess < 0 && -f.lift / f.excess > glide) {
      glide = -f.lift / f.excess;
      sink = v / Math.sqrt(1 + glide * glide);
    }
  }
  if (!Number.isFinite(stall) || !glide) throw Error('No polar for ' + def.name);

  function level(speed) {
    let lo = -10, hi = 12;
    for (let i = 0; i < 14; i++) {
      const mid = (lo + hi) / 2;
      const f = trim(speed, mid * rad, 1);
      if (!f) return null;
      if (f.lift < weight) lo = mid;
      else hi = mid;
    }
    const f = trim(speed, lo * rad, 1);
    return f && Math.abs(f.lift / weight - 1) < .02 ? f.excess : null;
  }
  let lo = 1.5 * stall, hi = 100;
  const excess = level(lo);
  for (let i = 0; i < 15; i++) {
    const mid = (lo + hi) / 2;
    if (level(mid) > 0) lo = mid;
    else hi = mid;
  }
  const top = level(lo) != null && Math.abs(level(lo)) < weight * .02 ? lo : null;

  // Axial terminal speed in a constrained vertical dive, motor off.
  lo = 0;
  hi = 120;
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) / 2;
    if (force(mid, 0, 0, 0).excess > -weight) lo = mid;
    else hi = mid;
  }
  const terminal = lo;
  force(20, 0, 1, 0);
  const amps = ac.battery.current;
  const rotor = ac.rpm;

  // Free flight with no attitude hold. Full power vertical entry and a
  // separate power-off dive. Recovery ends when the descent stops.
  function entry(angle, speed, power, pitch) {
    ac.resetInAir(start, 0, speed);
    ac.orientation.setFromAxisAngle(axis, angle * rad);
    ac.velocity.applyQuaternion(ac.orientation);
    ac.controls.throttle = ac.throttleActual = power;
    ac.controls.pitch = pitch;
  }
  entry(90, 1.5 * stall, 1, 0);
  ac.update(1);
  const climb = ac.position.y - start.y;
  entry(-35, 2 * stall, 0, .45);
  for (let i = 0; i < 1800 && ac.velocity.y < 0; i++) ac.step(1 / 600);
  const loss = ac.velocity.y >= 0 ? start.y - ac.position.y : null;
  return {
    levelMaxMS: round(top), accelerationMS2: round(excess == null ? null : excess / ac.mass),
    verticalGainM: round(climb), glideRatio: round(glide), sinkMS: round(sink),
    stallMS: round(stall), diveLossM: round(loss), terminalMS: round(terminal),
    ampsAt20: round(amps), rpmAt20: Math.round(rotor),
  };
}

const results = {};
for (const file of readdirSync(models).sort().filter(f => f.endsWith('.json'))) {
  const { id, def } = buildEntry(JSON.parse(readFileSync(new URL(file, models), 'utf8')));
  results[id] = measure(def);
  if (id === 'arrows-l39-50') results[id + '-4s'] = measure(tunedDef(def, { cells: 4, capacity: 1400 }));
}
console.log(JSON.stringify(results, null, 2));
