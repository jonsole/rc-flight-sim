// The model's throttle curve is calibrated with a fresh pack under load.
// Compare against that same load, so the resistance accounted for in the
// tuning calculation isn't subtracted a second time.
export function batteryDrive(pack, state, throttle, dt, load = 1) {
  const { cells, capacity, maxCurrent, internalResistance } = pack;
  const remaining = Math.max(0, capacity - state.used);
  // Approximate an ESC soft cutoff over the last 5% of usable capacity.
  // A square-root current taper reaches empty in finite time.
  const limit = Math.sqrt(Math.min(1, remaining / (capacity * 0.05)));
  const demand = maxCurrent * Math.pow(throttle, 1.6) * limit * load;
  state.current = dt > 0 ? Math.min(demand, remaining * 3.6 / dt) : demand;
  state.used = Math.min(capacity, state.used + state.current * dt / 3.6);
  const soc = 1 - state.used / capacity;
  const restCell = 3.3 + 0.9 * soc - 0.25 * Math.pow(1 - soc, 6);
  const sag = state.current * internalResistance;
  state.restFrac = restCell / 4.2;
  state.voltage = Math.max(0, cells * restCell - sag);
  const freshLoaded = cells * 4.2 - sag;
  if (soc <= 0 || freshLoaded <= 0) return 0;
  return Math.pow(throttle, 0.75) * Math.sqrt(limit) * state.voltage / freshLoaded;
}
