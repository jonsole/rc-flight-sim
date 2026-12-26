// Scenery shadows: one big shadow map over the flying area for the trees,
// bushes, buildings, cars and gazebo. They never move, so the map is only
// redrawn when the sun does (time of day), not every frame. The built-in
// soft filter gives naturally soft edges. Aeroplanes are left out of it:
// their shadows are drawn separately (src/view/planeShadow.js), every
// frame, blurred by their height above the ground.
//
// The map is fitted to the area as the sun sees it. When it's low the ground
// is a thin strip to it, so the map is made that much wider and shallower,
// with as many pixels in all: a trunk's long winter shadow is still a line,
// not a smear.
import { MeshDepthMaterial, RGBADepthPacking, Vector3 } from 'three';
import { heightAt } from '../sim/terrain.js';

const AREA = 700; // m round the field centre
const CENTRE = { x: 0, z: -40 };
const TALL = 32; // m: trees and buildings on it
const AWAY = 1500; // m to the light

/** Points of the ground over the area (and as high as the trees on it). */
function groundPoints() {
  const out = [];
  for (let r = AREA; r > 0; r -= AREA / 5) {
    for (let k = 0; k < 24; k++) {
      const x = CENTRE.x + r * Math.cos((k * Math.PI) / 12);
      const z = CENTRE.z + r * Math.sin((k * Math.PI) / 12);
      const y = heightAt(x, z);
      out.push(new Vector3(x, y - 2, z), new Vector3(x, y + TALL, z));
    }
  }
  return out;
}

/**
 * How far up and down the area reaches as seen from the light, about the
 * middle of the field (m), and how many times wider than square to make the map.
 */
export function shadowFit(towards, points) {
  // (The light camera's own up, as lookAt has it.)
  const right = new Vector3(0, 1, 0).cross(towards).normalize();
  const up = new Vector3().crossVectors(towards, right);
  let [lo, hi] = [Infinity, -Infinity];
  for (const p of points) {
    const v = (p.x - CENTRE.x) * up.x + p.y * up.y + (p.z - CENTRE.z) * up.z;
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  // (In steps, so the map isn't made afresh each time the sun moves a little.)
  const across = (2 * AREA) / (hi - lo);
  const wider = across >= 3.6 ? 2 : across >= 1.9 ? Math.SQRT2 : 1;
  return { lo, hi, wider };
}

/**
 * For something that lets part of the light through (GLSL): a shadow map
 * pixel is all or nothing, so keep it if its share of light stopped is more
 * than this. An even pattern over 3 x 3 pixels, which the soft filter blends.
 */
export const DITHER = /* glsl */ `
  float shadowDither() {
    ivec2 i = ivec2(mod(floor(gl_FragCoord.xy), 3.0));
    int n[9] = int[9](0, 7, 3, 6, 5, 2, 4, 1, 8);
    return (float(n[i.y * 3 + i.x]) + 0.5) / 9.0;
  }`;

let crownDepth = null;
/**
 * For the shadow map: a distant crown's leaves, as a solid shape that thins
 * out and goes as they fall (aBare). Its branches cast their own
 * (src/world/impostor.js bareShadowMaterial).
 */
export function crownDepthMaterial() {
  if (crownDepth) return crownDepth;
  crownDepth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking });
  crownDepth.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aBare;\nflat out float vLeaves;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        // (Many leaves fall early: a crown looks bare well before the last one's down.)
        vLeaves = 1.0 - smoothstep(0.05, 0.8, aBare);
        if (vLeaves <= 0.0) transformed = vec3(0.0);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nflat in float vLeaves;\n${DITHER}`)
      .replace('#include <map_fragment>', 'if (vLeaves < shadowDither()) discard;');
  };
  crownDepth.customProgramCacheKey = () => 'crownDepth';
  return crownDepth;
}

export class Shadows {
  /**
   * @param {import('three').DirectionalLight} light  the sun (or moon) light
   * @param {{ mapSize?: number }} opts
   */
  constructor(light, { mapSize = 4096 } = {}) {
    this.light = light;
    this.mapSize = mapSize;
    this.points = groundPoints();
    light.castShadow = true;
    light.shadow.mapSize.set(mapSize, mapSize);
    Object.assign(light.shadow.camera, { left: -AREA, right: AREA, top: AREA, bottom: -AREA, near: 100, far: 2 * AWAY - 400 });
    light.shadow.camera.updateProjectionMatrix();
    light.shadow.bias = -0.00005;
    light.shadow.normalBias = 0.25;
    light.shadow.autoUpdate = false;
    this.dirty = true;
  }

  /** Point the light along `towards` (unit vector to the sun/moon). */
  setDirection(towards) {
    const l = this.light;
    l.target.position.set(CENTRE.x, 0, CENTRE.z);
    l.position.copy(towards).multiplyScalar(AWAY).add(l.target.position);
    l.target.updateMatrixWorld();
    l.updateMatrixWorld();
    const { lo, hi, wider } = shadowFit(towards, this.points);
    const cam = l.shadow.camera;
    cam.bottom = lo;
    cam.top = hi;
    cam.updateProjectionMatrix();
    const w = Math.round(this.mapSize * wider);
    const h = Math.round(this.mapSize / wider);
    if (this.wide !== w) {
      this.wide = w; // (three.js may cut mapSize down to what the GPU can do)
      l.shadow.mapSize.set(w, h);
      l.shadow.map?.dispose(); // (made again at its new shape)
      l.shadow.map = null;
    }
    this.dirty = true;
  }

  /** Redraw the shadow map on the next frame if the sun has moved. */
  update() {
    if (this.dirty) {
      this.light.shadow.needsUpdate = true;
      this.dirty = false;
    }
  }
}

// Three r170 filters shadow casters against the viewing camera's layers.
// Include the tree proxies for this pass alone, even with a cached light.
// Leave the main view and the aircraft silhouette cameras untouched.
export function useShadowLayers(renderer, light) {
  const map = renderer.shadowMap;
  const render = map.render;
  map.render = function (lights, scene, camera) {
    const shadow = light.shadow;
    const refresh = shadow.autoUpdate || shadow.needsUpdate;
    return render.call(this, lights, scene, refresh && lights.includes(light) ? shadow.camera : camera);
  };
}
