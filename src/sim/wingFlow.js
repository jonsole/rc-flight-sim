import { stallBlend } from './aero.js';

const DEG = Math.PI / 180;
const NU = 1.5e-5; // kinematic viscosity of air, m²/s

// Bounded estimate for small foam wings. The lighter correction on the
// older models preserves their existing low-speed calibration.
export function wingFlow(s, alpha, speed, dt) {
  const p = s.foil;
  const chord = s.chordLen ?? .15;
  const re = s.reynolds = speed * chord / NU;
  const correction = Math.max(-1.5, 2 * (re - 150000) / (re + 75000));
  const shift = DEG * (p.recoveryAngle ? 1.1 * Math.min(.5, correction) : .35 * Math.min(0, correction));
  const steady = stallBlend(alpha, p, shift);
  const chords = dt * speed / chord;
  const entering = steady > s.sep;
  if (s.sep == null) {
    s.sep = steady;
  } else if (p.recoveryAngle) {
    // Separation delays reattachment. Shift the returning branch in
    // proportion to the existing separation, fading the shift as it heals.
    const target = entering ? steady : Math.min(s.sep, stallBlend(alpha, p, shift - p.recoveryAngle * s.sep));
    s.sep += (target - s.sep) * -Math.expm1(-chords / (entering ? 1.3 : 6));
    // Don't carry attached lift into reversed flow during a snap.
    if (entering) s.sep = Math.max(s.sep, stallBlend(alpha, p, shift + 2 * DEG));
  } else if (p.stallHysteresis) {
    // Trainers have a distinct reattachment threshold.
    if (entering || stallBlend(alpha, p, shift - p.stallHysteresis) < .5) {
      s.sep += (steady - s.sep) * Math.min(1, chords / (entering ? 2 : 10));
    }
  } else {
    // Mild lag for wings with no measured recovery threshold.
    s.sep += (steady - s.sep) * -Math.expm1(-chords / (entering ? .5 : 2));
    const limit = stallBlend(alpha, p, shift + (entering ? 1 : -1) * DEG);
    s.sep = entering ? Math.max(limit, s.sep) : Math.min(limit, s.sep);
    s.stalled = steady + .25 * (s.sep - steady);
    return shift;
  }
  s.stalled = s.sep;
  return shift;
}

// Deterministic lift fluctuations in the transition band. Shared low
// frequency motion plus a spanwise travelling disturbance. No camera kick.
export function buffet(s, time, span) {
  const x = (s.stalled - .04) / .86;
  if (x <= 0 || (x >= 1 && !s.foil.rock)) return 0;
  const phase = 2 * s.pos.z / span;
  let rock = 0;
  // Slow alternating vortex shedding in a harrier. Bound it to forward
  // high-alpha flow so it does not drive a hover or a deep flat spin.
  if (s.foil.rock && s.stalled > .8) {
    const band = Math.max(0, 1 - Math.abs(Math.abs(s.alpha) / DEG - 38) / 20);
    const strength = Math.min(1, (s.stalled - .8) * 10);
    rock = s.foil.rock * band * strength * Math.sign(phase) * Math.sin(19 * time);
  }
  if (x >= 1) return rock;
  const wave = .62 * Math.sin(73 * time) + .38 * Math.sin(119 * time + 3 * phase);
  return rock + .045 * 4 * x * (1 - x) * wave;
}
