import { Vector2 } from 'three';

// The whole field shares a travelling pattern. Integrate travel instead of
// multiplying elapsed time by the latest speed (a gust would jump the phase).
export const grassWindUniforms = {
  grassAxis: { value: new Vector2() },
  grassLean: { value: new Vector2() },
  grassTravel: { value: 0 },
  grassTurbulence: { value: 0 },
};

export function updateGrassWind(wind, dt) {
  const { grassAxis, grassLean, grassTravel, grassTurbulence } = grassWindUniforms;
  const from = wind.directionDeg * Math.PI / 180;
  grassAxis.value.set(-Math.sin(from), Math.cos(from));
  const lean = grassLean.value;
  if (wind.speed <= 0) {
    lean.set(0, 0);
    return;
  }
  lean.copy(grassAxis.value).multiplyScalar(wind.speed);
  lean.x += wind.gust.x;
  lean.y += wind.gust.z;
  // Near the surface the gust fronts travel slower than the 10 m wind.
  grassTravel.value += Math.max(0, lean.dot(grassAxis.value)) * .57 * dt;
  grassTurbulence.value = wind.turbulence;
  lean.multiplyScalar(.115).clampLength(0, .88);
}

export const GRASS_WIND_GLSL = /* glsl */ `
  uniform vec2 grassAxis, grassLean;
  uniform float grassTravel, grassTurbulence;
  vec2 grassBend(vec2 p) {
    if (dot(grassLean, grassLean) == 0.0) return vec2(0.0);
    float along = dot(p, grassAxis) - grassTravel;
    float across = dot(p, vec2(-grassAxis.y, grassAxis.x));
    // Intersect broken fronts of different widths rather than bending
    // every tuft in a straight line. Ripples strengthen in turbulent air.
    float arc = sin(across * 0.73 + along * 0.31);
    float front = sin(along * 1.19 + 1.7 * arc);
    float ripple = sin(along * 2.43 - across * 0.62 + arc);
    float pulse = 0.58 + (0.23 + 0.17 * grassTurbulence) * front
      + (0.06 + 0.12 * grassTurbulence) * ripple;
    return grassLean * clamp(pulse, 0.08, 1.0);
  }
`;
