// A single-cylinder two-stroke petrol engine (def.engine) turning a prop.
//
// It isn't an electric motor with a different sound: nothing holds its speed.
// Each firing turns the crank against the prop, so it speeds up and slows down
// as fast as the difference allows. A throttled engine gets so much air a
// second, whatever its speed, so it settles at an idle instead of stopping;
// too slow and it can't get over compression and dies. It burns its fuel (the
// model gets lighter), and once stopped it needs starting on the ground.
//
// Torques and speeds are relative to the operating point in def.motor: full
// throttle, standing still, at maxRpm with staticThrust.

export const FUEL_DENSITY = 0.74; // g/ml, petrol and oil
const BURN = 1.55e-4; // g of fuel a joule of work done on the crank (model two-strokes are thirsty)
const CRANK = 9; // rev/s the starter turns it at
const DIES = 14; // rev/s it stops running below
const FULL = 2.2; // how much more air than it needs, throttle wide open
const smooth = (x) => x * x * (3 - 2 * x);

/** Torque with all the air it wants, by speed (1 at maxRpm). */
const wideOpen = (x) => Math.max(0, 1.06 - (x < 0.8 ? 1.5 : 2.6) * (x - 0.8) ** 2);
/** How full the cylinder gets, with `air` (1 = just enough). */
const filled = (air) => air / Math.cbrt(1 + air ** 3);

/** What the engine's settings come to: idle air, friction, the crank's inertia. */
export function petrolParameters({ motor: m, engine: e }) {
  const n0 = m.maxRpm / 60;
  const q0 = m.staticThrust * m.torqueFactor; // Nm the prop takes at n0
  const drag = e.friction ?? 0.13; // of q0
  const gross = (q0 * (1 + drag)) / (wideOpen(1) * filled(FULL));
  // The air for its idle speed.
  const x = e.idleRpm / m.maxRpm;
  const need = (q0 * (x * x + drag * (0.7 + 0.3 * x))) / (gross * wideOpen(x));
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (filled(mid) < need) lo = mid;
    else hi = mid;
  }
  return { headroom: 0, resistance: 0, n0, q0, drag, gross, idleAir: lo * x, inertia: e.inertia };
}

/** A fresh engine's state: ticking over, tank full. */
export function petrolState(def) {
  return { state: 'running', n: def.engine.idleRpm / 60, carb: 0, settled: 0, turning: 0, power: 0, since: 99, minded: true };
}

/** Stop it: the ignition cut, or something stopped the prop. */
export function stopEngine(ac) {
  if (ac.engine) ac.engine.state = 'stopped';
}

/**
 * The start / kill switch. Starting needs the model still, on the ground, with
 * the throttle down.
 * @returns what to tell the pilot
 */
export function switchEngine(ac) {
  const e = ac.engine;
  if (!e) return '';
  if (e.state !== 'stopped') {
    e.state = 'stopped';
    return 'Engine off';
  }
  if (ac.propBroken) return 'The prop is broken';
  if (ac.battery.used >= ac.def.battery.capacity) return 'Out of fuel';
  if (ac.propInWater) return 'The engine is under water';
  if (!ac.onGround && ac.velocity.length() > 1.5) return 'It can only be started on the ground';
  if (ac.controls.throttle > 0.25) return 'Throttle down to start it';
  e.state = 'cranking';
  e.turning = 0;
  e.minded = true;
  return 'Starting…';
}

export function petrolStep(ac, velocity, dt) {
  const { motor: m, battery: tank } = ac.def;
  const d = ac.drive;
  const e = ac.engine;
  const empty = ac.battery.used >= tank.capacity;
  if (e.state !== 'stopped' && (ac.propBroken || ac.propInWater || (empty && e.state === 'cranking'))) e.state = 'stopped';
  e.since += dt;
  // Someone has it by the tail until the throttle's opened.
  if (ac.controls.throttle > 0.08 || ac.velocity.lengthSq() > 4) e.minded = false;

  // The throttle servo, and the carburettor's metering catching up with it:
  // opened with a jerk it runs lean for a moment and hesitates.
  e.carb += (ac.controls.throttle - e.carb) * -Math.expm1(-dt / 0.07);
  e.settled += (e.carb - e.settled) * -Math.expm1(-dt / 0.3);
  const x = e.n / d.n0;
  let push = 0;
  if (e.state === 'running') {
    const air = (d.idleAir + (FULL - d.idleAir) * Math.max(0, e.carb) ** 2) / Math.max(0.05, x);
    // The last of the tank: it coughs and dies.
    const left = 1 - ac.battery.used / tank.capacity;
    const fed = left <= 0 ? 0 : left < 0.004 ? 0.55 + 0.45 * Math.sin(ac.time * 23) : 1;
    push = d.gross * wideOpen(x) * filled(air) * fed * (1 - 0.6 * Math.max(0, e.carb - e.settled));
    if (e.n < DIES) e.state = 'stopped';
  } else if (e.state === 'cranking') {
    e.turning += dt;
    push = 1.6 * d.q0 * Math.max(0, 1 - e.n / CRANK);
    // It fires after a turn or two of the starter, and picks up.
    if (e.turning > 1.1) {
      e.state = 'running';
      e.since = 0;
      e.n = Math.max(e.n, 1.3 * DIES);
    }
  }
  const work = push * 2 * Math.PI * e.n;
  const burnt = e.state === 'running' ? (work * BURN * dt) / FUEL_DENSITY : 0;
  ac.battery.used = Math.min(tank.capacity, ac.battery.used + burnt);
  ac.mass = ac.def.mass - (ac.battery.used * FUEL_DENSITY) / 1000;
  e.power = Math.max(0, work);

  // The prop: it takes torque as the square of its speed, less the faster the
  // model flies, and the air turns it once it's faster than its pitch (much
  // less well with its blades stalled, nearly stopped).
  const axial = Math.max(0, velocity.x);
  const { zero = 1, curve = 1 } = m.advance ?? {};
  const free = axial / (m.pitchSpeed * zero * 1.06); // speed the air alone would turn it at
  const grip = x < free ? 0.3 + 0.7 * smooth(Math.min(1, x / Math.max(0.05, free))) : 1;
  const takes = ac.propBroken ? 0 : d.q0 * (x * x - free * free) * grip;
  // Friction, and compression once there's no firing to carry it over.
  const holds = d.q0 * d.drag * (e.state === 'stopped' ? 1.2 : 0.7 + 0.3 * x);
  const stuck = e.state === 'stopped' && e.n < 3;
  const torque = push - takes;
  if (stuck && torque < holds * 1.3) e.n = 0;
  else e.n = Math.max(0, e.n + ((torque - holds) / (d.inertia * 2 * Math.PI)) * dt);

  const r = e.n / d.n0;
  const slip = r > 0.02 ? axial / (m.pitchSpeed * zero * r) : Infinity;
  const over = (axial / (m.pitchSpeed * zero)) ** 2;
  ac.thrust = ac.propBroken ? 0 : m.staticThrust * (slip < 1 ? r * r * (1 - slip ** curve) : -(0.14 + 0.12 * Math.min(1, r * 3)) * (over - r * r));
  ac.throttleActual = e.state === 'running' ? e.carb : 0;
  ac.rpm = e.n * 60;
  ac.motorRpm = ac.rpm;
  ac.battery.current = 0;
  // Its head, for the readings: hotter the harder it works, cooled by the air.
  const heat = 20 + (0.115 * e.power) / (1 + 0.035 * Math.min(40, axial + 0.3 * ac.propWash));
  ac.motorTemp += ((heat - ac.motorTemp) * dt) / 25;
}
