import { Vector3, Vector4 } from 'three';

// World-space propeller disc and slipstream. One set shared by the
// runway and surrounding field, so the wake crosses the seam smoothly.
export const washUniforms = {
  washDisc: { value: new Vector4(0, 0, 0, 0) },
  washFlow: { value: new Vector4(0, 0, 0, 0) },
  washTime: { value: 0 },
};
const centre = new Vector3();
const axis = new Vector3();

export function updateGrassWash(ac) {
  const flow = washUniforms.washFlow.value;
  flow.w = 0;
  if (!ac.time || ac.propBroken || !(ac.thrust > 0) || !(ac.propWash > 0)) return;
  const { downThrust: down = 0, rightThrust: right = 0 } = ac.def.motor;
  centre.copy(ac.motorPos).applyQuaternion(ac.orientation).add(ac.position);
  axis.set(-Math.cos(down) * Math.cos(right), Math.sin(down), -Math.cos(down) * Math.sin(right))
    .applyQuaternion(ac.orientation);
  washUniforms.washDisc.value.set(centre.x, centre.y, centre.z, ac.propDynamics.radius);
  flow.set(axis.x, axis.y, axis.z, Math.min(1, ac.propWash / 18));
  washUniforms.washTime.value = ac.time;
}

export const WASH_GLSL = /* glsl */ `
  uniform vec4 washDisc;
  uniform vec4 washFlow;
  uniform float washTime;
  // Only disturb the fine grass texture. The wake spreads and
  // dissipates behind the prop, including when it points down.
  vec3 grassWash(vec3 point) {
    vec3 d = point - washDisc.xyz;
    float s = dot(d, washFlow.xyz);
    if (washFlow.w <= 0.0 || s <= 0.0 || s > 3.5) return vec3(0.0);
    vec3 radial = d - washFlow.xyz * s;
    float width = washDisc.w + 0.21 * s;
    float k = 1.0 - smoothstep(0.12, 1.0, dot(radial, radial) / (width * width));
    k *= washFlow.w * smoothstep(0.0, 0.18, s) * (1.0 - smoothstep(0.3, 3.5, s));
    float pulse = 0.7 + 0.3 * sin(s * 13.0 - washTime * 21.0 + radial.x * 9.0);
    return vec3(washFlow.xz + radial.xz / width, 1.0) * (pulse * k);
  }
`;
