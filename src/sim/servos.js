// Estimated installed servos. Torque in kgf·cm, unloaded speed in ms/60°.
// These include the effective linkage ratio and can be overridden in Tuning.
export function servoSpec(def) {
  const torque = def.motor.edf ? (def.mass > .9 ? 2.2 : .8)
    : def.mass > 1 ? 2.5 : def.mass < .3 ? .8 : 1.6;
  return { torque: def.servoTorque ?? torque, ms: def.servoTime ?? (def.motor.edf ? 100 : 90) };
}

// Group strips driven by one servo. The elevator halves share an actuator,
// while ailerons and mixed elevons on opposite sides move independently.
export function linkServos(surfaces, spec) {
  const groups = new Map();
  for (const s of surfaces) {
    if (!s.controls.length) continue;
    const roll = s.controls.some(c => c.input === 'roll');
    // (Flaps too have a servo each side.)
    const flap = s.controls[0].input === 'flap';
    const key = roll ? Math.sign(s.pos.z) : flap ? `flap${Math.sign(s.pos.z)}` : s.controls[0].input;
    if (!groups.has(key)) groups.set(key, { area: 0, panels: [], link: { resistance: 0, axes: s.controls.map(c => c.input) } });
    const group = groups.get(key);
    group.panels.push(s);
    group.area += s.area;
    s.link = group.link;
  }
  for (const group of groups.values()) {
    for (const s of group.panels) {
      // Hinge moment ≈ q S_control c_control C_hδ δ. Estimate control
      // chord fraction from the flap effectiveness already in each model.
      const chord = s.chordLen ?? Math.sqrt(group.area / s.foil.ar);
      // (s.hingeChord: measured, where a model gives it.)
      const fraction = s.hingeChord ?? Math.min(.55, .65 * Math.max(...s.controls.map(c => c.tau)));
      s.hingeFactor = 1.15 * s.area * chord * fraction ** 2 / (spec.torque * .0980665);
    }
  }
  return [...groups.values()];
}

export function moveServos(ac, command, dt) {
  const { servo, servoLoad, links } = ac;
  for (const { link, panels } of links) {
    link.resistance = 0;
    for (const s of panels) {
      if (s.part && ac.broken.has(s.part)) continue;
      link.resistance += s.pressure * s.hingeFactor;
    }
  }
  for (const axis of AXES) {
    const target = Math.max(-1, Math.min(1, command[axis]));
    // Air loads resist increasing throw but help a return to neutral.
    const opposing = (target - servo[axis]) * servo[axis] > 0;
    const drag = opposing ? Math.max(0, servoLoad[axis] - .2) : 0;
    const travel = ac.servoRate * dt * Math.max(.15, 1 - drag);
    servo[axis] += Math.max(-travel, Math.min(travel, target - servo[axis]));
    servoLoad[axis] = 0;
  }
  // Flaps creep to where the switch is set.
  if (ac.def.flaps) {
    const step = dt / ac.def.flaps.time;
    servo.flap += Math.max(-step, Math.min(step, ac.flaps - servo.flap));
    servoLoad.flap = 0;
  }
}

const AXES = ['roll', 'pitch', 'yaw'];

// Compliance above the holding deadband, followed by the torque limit.
// Return a multiplier so hinge position and aerodynamic effect stay in sync.
export function loadedTravel(s, angle, loads) {
  const demand = s.link.resistance * Math.abs(angle);
  const flex = Math.max(0, Math.min(1, demand) - .2);
  const scale = 1 / Math.max(demand, 1 + .2 * flex * flex);
  for (const axis of s.link.axes) loads[axis] = Math.max(loads[axis], demand * scale);
  return scale;
}
