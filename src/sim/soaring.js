// Vertical air motion in m/s. Training conditions, independent of the
// selected date and cloud textures. No forces applied directly to a model.
function fade(t) {
  t = Math.min(1, Math.max(0, t));
  return t * t * (3 - 2 * t);
}

// Resolve the terrain gradient along the wind. Higher up, the flow
// follows broader features. Limit steep slopes and soften lee-side sink.
export function slopeLift(height, x, z, agl, dx, dz, speed) {
  if (speed <= 0 || agl <= 0 || agl >= 300) return 0;
  const reach = 18 + 0.6 * agl;
  const upwind = height(x - reach * dx, z - reach * dz);
  const downwind = height(x + reach * dx, z + reach * dz);
  const grade = (downwind - upwind) / (2 * reach);
  const slope = grade / Math.sqrt(1 + grade * grade);
  return speed * slope * (slope < 0 ? 0.55 : 1) * fade(agl / 6) * (1 - fade(agl / 300));
}

// The first source is under the airborne start. More columns are spread
// around the site, each pulsing at its own rate over the course of minutes.
const sources = [[0, 0, 1], [145, -80, 0.85], [-120, -145, 0.95], [-95, 110, 0.75]];

export function thermalLift(x, z, agl, vx, vz, time, strength) {
  if (agl <= 0 || agl >= 400 || strength <= 0) return 0;
  // Plumes lean downwind as they rise, and widen with height.
  const travel = agl / (strength + 2);
  const radius = 25 + 0.13 * agl;
  const invR2 = 1 / (radius * radius);
  const px = x - vx * travel, pz = z - vz * travel;
  let lift = 0;
  for (let i = 0; i < sources.length; i++) {
    const [cx, cz, scale] = sources[i];
    const r2 = ((px - cx) ** 2 + (pz - cz) ** 2) * invR2;
    if (r2 > 16) continue;
    // Rising core with compensating sink. The signed radial profile
    // integrates to zero over the horizontal plane.
    const pulse = 0.8 + 0.2 * Math.cos(time * (0.035 + i * 0.005) + 2 * i);
    lift += scale * pulse * (1 - r2) * Math.exp(-r2);
  }
  return lift * strength * fade(agl / 22) * (1 - fade((agl - 180) / 220));
}
