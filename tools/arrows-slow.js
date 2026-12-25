// Still-air longitudinal trim sweep. Run with node tools/arrows-slow.js.
import { readdirSync, readFileSync } from 'node:fs';
import { Vector3 } from 'three';
import { buildEntry } from '../src/aircraft/defs.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { tunedDef } from '../src/sim/tuning.js';

const models = new URL('../src/aircraft/models/', import.meta.url);
const start = new Vector3(0, 300, 0);
const axis = new Vector3(0, 0, 1);
const rad = Math.PI / 180;
const round = x => +x.toFixed(3);

function sweep(def) {
  const ac = new Aircraft(def, { ground: { heightAt: () => 0 } });
  ac.assistMode = 'off';
  const weight = 9.81 * def.mass;
  const points = [];
  for (let angle = 6; angle <= 21; angle += .125) {
    const a = angle * rad, c = Math.cos(a), s = Math.sin(a);
    let speed = 12, throttle = .5, elevator = .5;
    ac.resetInAir(start, 0, speed);
    // Hold pitch and velocity while iterating airspeed, throttle and
    // elevator to balance average vertical force, drag and pitch moment.
    for (let j = 0; j < 10; j++) {
      let vertical = 0, forward = 0, pitch = 0, wing = 0, separation = 0;
      ac.controls.throttle = ac.throttleActual = throttle;
      ac.controls.pitch = ac.servo.pitch = elevator;
      const n = j === 9 ? 240 : 60;
      for (let i = 0; i < n; i++) {
        ac.orientation.setFromAxisAngle(axis, a);
        ac.velocity.set(speed, 0, 0);
        ac.omega.set(0, 0, 0);
        ac.step(1 / 600);
        const { aero, moment } = ac.lastForces;
        vertical += aero.y * c + aero.x * s;
        forward += aero.x * c - aero.y * s;
        pitch += moment.z;
        separation += ac.wingStall;
        for (const w of ac.wings) wing += w.pressure * w.cl * w.area;
      }
      if (j === 9) {
        if (Math.abs(vertical / n - weight) < .02 * weight && Math.abs(forward / n) < .02 * weight &&
            Math.abs(pitch / n) < .002 * weight && separation / n < .5) {
          points.push({ angle, speed: round(speed), throttle: round(throttle), elevator: round(elevator),
            wingN: round(wing / n), separation: round(separation / n) });
        }
        break;
      }
      speed *= Math.sqrt(weight / Math.max(.5 * weight, vertical / n));
      throttle = Math.max(0, Math.min(1, throttle - forward / n / def.motor.staticThrust));
      const tail = ac.surfaces.find(x => x.downwash);
      const slope = 2 * tail.pressure * tail.area * tail.foil.cla * tail.controls[0].max *
        tail.controls[0].tau * Math.abs(tail.pos.x);
      elevator = Math.max(-1, Math.min(1, elevator - .85 * pitch / n / Math.max(.01, slope)));
    }
  }
  if (!points.length) throw Error(def.name);

  // Same attitude, speed and unpowered wing on both packs. Sum the
  // individual panel lift magnitudes, excluding thrust and fuselage.
  ac.resetInAir(start, 0, 10);
  ac.controls.pitch = ac.controls.throttle = ac.throttleActual = 0;
  let fixedWingN = 0;
  for (let i = 0; i < 480; i++) {
    ac.velocity.set(10, 0, 0);
    ac.orientation.setFromAxisAngle(axis, 12 * rad);
    ac.omega.set(0, 0, 0);
    ac.step(1 / 600);
    if (i >= 240) for (const w of ac.wings) fixedWingN += w.pressure * w.cl * w.area / 240;
  }
  // Reject points that cannot sustain the trim in unconstrained flight.
  for (const slow of points.sort((x, y) => x.speed - y.speed)) {
    ac.resetInAir(start, 0, slow.speed);
    ac.orientation.setFromAxisAngle(axis, slow.angle * rad);
    ac.controls.throttle = ac.throttleActual = slow.throttle;
    ac.controls.pitch = ac.servo.pitch = slow.elevator;
    let drift = 0;
    for (let i = 0; i < 150; i++) {
      ac.update(.02);
      drift = Math.max(drift, Math.abs(ac.position.y - start.y));
    }
    if (drift <= .1 && Math.abs(ac.airspeed - slow.speed) < .25) {
      return { slow, fixedWingN: round(fixedWingN), maxDriftM: round(drift) };
    }
  }
  throw Error('No sustained trim for ' + def.name);
}

for (const file of readdirSync(models).filter(f => /^arrows-.*\.json$/.test(f)).sort()) {
  const { id, def } = buildEntry(JSON.parse(readFileSync(new URL(file, models))));
  for (const d of [def, tunedDef(def, { cells: 4, capacity: 1400 })]) {
    console.log(JSON.stringify({ id, cells: d.battery.cells, ...sweep(d) }));
  }
}
