// Track actual servo travel between sound updates. Switching the aircraft
// being watched, resetting and pausing must not produce a stick movement.
export function airframeLevels(ac, prev) {
  const dt = ac.time - prev.time;
  const s = ac.servo;
  let servo = 0;
  if (s && ac === prev.aircraft && dt > 0 && dt < 0.25 && !ac.crashed) {
    const travel = Math.abs(s.roll - prev.roll) + Math.abs(s.pitch - prev.pitch) + Math.abs(s.yaw - prev.yaw);
    servo = Math.min(1, Math.max(0, travel / dt - 0.3) / 12);
  }
  prev.aircraft = ac;
  prev.time = ac.time;
  if (s) {
    prev.roll = s.roll;
    prev.pitch = s.pitch;
    prev.yaw = s.yaw;
  }

  // Rolling resistance already includes the surface, wheel size and load.
  // The narrow whistle fades into broad buffet as the wing loses flow.
  const wheels = Math.min(1, Math.sqrt((ac.rollingPower || 0) / 12));
  const fast = Math.min(1, Math.max(0, ((ac.airspeed || 0) - 16) / 16));
  const whistle = fast * fast * (1 - (ac.wingStall || 0));
  return { servo, wheels, whistle };
}

export function airframeSound(ctx, master, wind) {
  const prev = {};
  function band(source, q) {
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(master);
    return (hz, level, t) => {
      filter.frequency.setTargetAtTime(hz, t, 0.025);
      gain.gain.setTargetAtTime(level, t, level > 0 ? 0.012 : 0.045);
    };
  }
  const gear = ctx.createOscillator();
  gear.type = 'sawtooth';
  const buzz = band(gear, 1.3);
  gear.start();
  const roll = band(wind, 0.85);
  const whistle = band(wind, 28);
  return (ac, dop, fpv, distance, t) => {
    const level = airframeLevels(ac, prev);
    const near = fpv ? 1 : Math.min(1, 3 / Math.max(1, distance));
    const motorHz = (290 + 230 * level.servo) * dop;
    gear.frequency.setTargetAtTime(motorHz, t, 0.015);
    buzz(2 * motorHz, 0.045 * near * level.servo, t);
    roll((145 + 180 * level.wheels) * dop, 0.52 * level.wheels, t);
    whistle((400 + 44 * Math.min(50, ac.airspeed || 0)) * dop, 0.32 * level.whistle, t);
  };
}
