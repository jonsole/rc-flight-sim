// Reduced-order estimates for foam aircraft. Dimensions in body axes, SI units.
export function prepareAirframe(ac) {
  const wings = ac.surfaces.filter(s => s.wing);
  const half = ac.wingSpan / 2;
  ac.wings = wings;
  ac.flex = [0, 0];
  ac.bodyLength = ac.def.bodyLength ?? Math.max(half, ...ac.surfaces
    .filter(s => s.part === 'tail').map(s => -2.2 * (s.pos.x - (ac.def.bodyOffset ?? 0))));
  for (const s of wings) {
    const r = Math.min(1, Math.abs(s.pos.z) / half);
    s.twist = 0;
    s.side = s.pos.z < 0 ? 0 : 1;
    s.restSpan = s.span.clone();
    s.restChord = s.chord.clone();
    // Derivative of the cantilever curve drawn in wingFlex.js.
    s.slope = Math.sign(s.pos.z) * .06 * (4 * r - 4 * r * r + 4 * r ** 3 / 3);
    s.torsion = (ac.def.tipTwist ?? .055) * r * r;
  }
  // Relative positions are fixed for the lifetime of a tuned aircraft.
  for (const s of ac.surfaces) {
    if (s.part !== 'tail') continue;
    s.blanket = 0;
    s.sources = [];
    for (const w of wings) {
      const dx = w.pos.x - s.pos.x;
      if (dx <= 0) continue;
      const chord = w.chordLen ?? ac.def.wingArea / ac.wingSpan;
      const width = w.area / chord;
      s.sources.push({ w, dx, dy: s.pos.y - w.pos.y, dz: s.pos.z - w.pos.z,
        height: .32 * chord + .14 * dx, radius: .65 * width + .13 * dx, width });
    }
  }
}

export function flexWings(ac, left, right, dt) {
  const scale = Math.min(.22, ac.def.wingAspectRatio * .022) / (.115 * ac.mass * 9.81 * ac.wingSpan);
  const k = -Math.expm1(-dt / .065);
  ac.flex[0] += k * (Math.tanh(left * scale) - ac.flex[0]);
  ac.flex[1] += k * (Math.tanh(right * scale) - ac.flex[1]);
  for (const s of ac.wings) {
    // Cruise polars already include ordinary elastic deflection.
    const b = ac.flex[s.side];
    const bend = b * b * b / (b * b + .045);
    s.span.copy(s.restSpan);
    s.span.y += s.slope * bend;
    s.span.normalize();
    s.chord.copy(s.restChord).addScaledVector(s.span, -s.restChord.dot(s.span)).normalize();
    s.normal.crossVectors(s.span, s.chord);
    // Passive washout under positive bending, reversed when inverted.
    s.twist = -s.torsion * bend;
  }
}

// Project separated strips downstream along relative flow. The velocity
// deficit grows and clears over a convection time. Powered slipstream
// dilutes the deficit. Preserve the delta's calibrated close-coupled wake.
export function tailLoss(s, v, downwash, wash, dt) {
  let coverage = 0;
  const forward = Math.max(0, v.x);
  const axial = Math.max(1, forward);
  for (const a of s.sources) {
    if (a.w.stalled < .01 || a.w.detached) continue;
    const y = (a.dy + a.dx * (v.y / axial + downwash)) / a.height;
    const z = (a.dz + a.dx * v.z / axial) / a.radius;
    coverage += a.w.stalled * a.width / a.radius * Math.exp(-y * y - z * z) / Math.sqrt(Math.PI);
  }
  const target = .65 * Math.min(1, coverage) * (forward / (axial + wash)) ** 2;
  const tau = Math.min(.18, Math.abs(s.pos.x) / axial);
  s.blanket += (target - s.blanket) * -Math.expm1(-dt / Math.max(.008, tau));
  return s.blanket;
}

// Distribute existing transverse drag fore and aft. Local angular velocity
// produces damping even when the CG itself has no crossflow.
export function bodyForces(ac, v, force, moment, rho) {
  const { parasite: p, bodyOffset = 0, motor } = ac.def;
  for (let side = -1; side <= 1; side += 2) {
    const x = bodyOffset + side * .19 * ac.bodyLength;
    const y = v.y + ac.omega.z * x;
    const z = v.z - ac.omega.y * x;
    const fy = -.25 * rho * p.y * y * Math.abs(y);
    const fz = -.25 * rho * p.z * z * Math.abs(z);
    force.y += fy;
    force.z += fz;
    moment.z += x * fy;
    moment.y -= x * fz;
  }
  // A body in a slanting flow is turned further across it (Munk's moment):
  // nose up with angle of attack, against the tailplane. `bodyVolume` in m³.
  if (ac.def.bodyVolume) moment.z -= .9 * rho * ac.def.bodyVolume * v.x * v.y;
  // Prop models already include body panels. Estimate additional normal
  // force on the EDF forebody, perpendicular to flow, fading in reverse.
  if (!motor.edf || v.x <= 0) return;
  const cross = Math.hypot(v.y, v.z);
  const speed = Math.max(1, v.length());
  const k = .5 * rho * .42 * cross / speed;
  const fy = -k * p.y * v.y * v.x;
  const fz = -k * p.z * v.z * v.x;
  force.x += k * (p.y * v.y ** 2 + p.z * v.z ** 2);
  force.y += fy;
  force.z += fz;
  const arm = bodyOffset + .085 * ac.bodyLength * v.x / speed;
  moment.z += arm * fy;
  moment.y -= arm * fz;
}
