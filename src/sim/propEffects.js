// Body axes: +X forward, +Y up, +Z right. The animated prop rotates
// about +X (right blade descending), opposite the motor reaction torque.
export function propDynamics(motor) {
  const radius = Math.sqrt(motor.discArea / Math.PI);
  // Estimated 6 g for a two-blade 8" prop, scaled by plan area.
  // Tapered blades carry less inertia than a uniform rod (1/3 m r²).
  const mass = 0.006 * (radius / 0.1016) ** 2 * (motor.prop?.blades ?? 2) / 2;
  return { radius, inertia: 0.26 * mass * radius * radius };
}

export function addPropMoments(moment, prop, rpm, thrust, air, rates) {
  const speed = rpm * (2 * Math.PI / 60);
  // Gyroscopic reaction on the airframe: -omega cross H.
  const momentum = prop.inertia * speed;
  moment.y -= rates.z * momentum;
  moment.z += rates.y * momentum;
  // P-factor: cross-flow shifts the centre of thrust towards the
  // advancing blade. Limit the offset in deep stalls and at low rpm.
  const crossFlow = Math.hypot(air.y, air.z);
  const shift = Math.max(0, thrust) * prop.radius /
    Math.max(1, speed * prop.radius, 5 * crossFlow);
  moment.y -= air.y * shift;
  moment.z -= air.z * shift;
}

// Propeller wake rotates with the prop. Subtract its transverse velocity
// from the flow seen by each surface already assigned to the slipstream.
export function addSwirl(air, surface, motorPos, radius, wash) {
  if (surface.pos.x >= motorPos.x) return;
  const y = (surface.pos.y - motorPos.y) / radius;
  const z = (surface.pos.z - motorPos.z) / radius;
  const swirl = 0.12 * wash * surface.propwash / (1 + y * y + z * z);
  air.y += swirl * z;
  air.z -= swirl * y;
}
