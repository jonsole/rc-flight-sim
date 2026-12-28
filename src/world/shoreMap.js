// Lake Bohinj's shoreline (src/sim/bohinj.js) for shaders: SHORE_MAP and
// shoreDistance() in src/sim/lake.js's LAKE_GLSL.
import { DataTexture, DataUtils, HalfFloatType, LinearFilter, RedFormat, Vector4 } from 'three';
import { STEP, shoreMap } from '../sim/bohinj.js';

let uniforms = null;

/** Add it to a shader about to be compiled. */
export function withShore(shader) {
  if (!uniforms) {
    const { d, w, h, x0, z0 } = shoreMap;
    const map = new DataTexture(Uint16Array.from(d, (v) => DataUtils.toHalfFloat(v)), w, h, RedFormat, HalfFloatType);
    map.minFilter = map.magFilter = LinearFilter;
    map.needsUpdate = true;
    uniforms = { shoreMap: { value: map }, shoreBox: { value: new Vector4(x0 - STEP / 2, z0 - STEP / 2, 1 / (w * STEP), 1 / (h * STEP)) } };
  }
  Object.assign(shader.uniforms, uniforms);
  shader.defines = { ...shader.defines, SHORE_MAP: '' };
}
