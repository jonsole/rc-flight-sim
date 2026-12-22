// Local occlusion of diffuse skylight, independent of the sun's projected
// shadow. Share the field materials' world coordinates (addCloudShadows).
import { Vector3, Vector4 } from 'three';

const spots = Array.from({ length: 4 }, () => new Vector4(0, 0, 0, 0));
const centre = new Vector3();
const point = new Vector3();

export function updateLandingShadows(aircraft, ground) {
  let count = 0;
  for (const c of aircraft.contacts) {
    if (c.type !== 'wheel' && c.type !== 'skid') continue;
    if (c.part && aircraft.broken.has(c.part)) continue;
    point.copy(c.pos).applyQuaternion(aircraft.orientation).add(aircraft.position);
    const gap = Math.max(0, point.y - ground.heightAt(point.x, point.z));
    if (gap >= 0.16) continue;
    const radius = (c.type === 'wheel' ? 0.065 : 0.085) + gap * 0.65;
    spots[count++].set(point.x, point.z, 1 / (radius * radius), 0.48 * (1 - gap / 0.16) ** 2);
    if (count === spots.length) break;
  }
  for (let i = count; i < spots.length; i++) spots[i].w = 0;
  centre.set(aircraft.position.x, aircraft.position.z, count);
}

export function addLandingShadows(material) {
  const prev = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + '|landing';
  material.onBeforeCompile = (shader, renderer) => {
    prev.call(material, shader, renderer);
    shader.uniforms.gearSpots = { value: spots };
    shader.uniforms.gearCentre = { value: centre };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform vec4 gearSpots[4];
        uniform vec3 gearCentre;`)
      .replace('#include <opaque_fragment>', `
        vec2 gearDelta = vCloudWorld.xz - gearCentre.xy;
        if (gearCentre.z > 0.0 && dot(gearDelta, gearDelta) < 1.0) {
          float shade = 0.0;
          for (int i = 0; i < 4; i++) {
            vec4 spot = gearSpots[i];
            vec2 delta = vCloudWorld.xz - spot.xy;
            float weight = max(0.0, 1.0 - dot(delta, delta) * spot.z);
            shade = max(shade, spot.w * weight * weight * weight);
          }
          outgoingLight *= 1.0 - shade;
        }
        #include <opaque_fragment>`);
  };
  return material;
}
