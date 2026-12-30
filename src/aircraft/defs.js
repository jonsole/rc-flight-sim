import { buildEDF } from './edf.js';
import { buildKestrel } from './kestrel.js';
// The flight-model half of the aircraft registry, with nothing that needs
// Vite or a browser: turns a model's JSON file (src/aircraft/models/) into
// its builder's entry ({ id, name, def, ... }) with the built-in tuning
// applied. src/aircraft/index.js adds the 3D models on top; the ML training
// harness (ml/) uses this directly under plain Node.
import { buildSE5a } from './se5a.js';
import { buildF22 } from './f22.js';
import { buildBuschtrottel } from './buschtrottel.js';
import { buildAeroScout } from './aeroscout.js';
import { buildEasyStar } from './easystar.js';
import { buildSuperCub } from './supercub.js';
import { buildExtra } from './extra.js';
import { buildStick } from './stick.js';
import { tunedDef } from '../sim/tuning.js';

export const BUILDERS = { edf: buildEDF, kestrel: buildKestrel, se5a: buildSE5a, buschtrottel: buildBuschtrottel, f22: buildF22, aeroscout: buildAeroScout, easystar: buildEasyStar, supercub: buildSuperCub, extra: buildExtra, stick: buildStick };

/** JSON options to the builders' terms: `…Deg` angles to radians (key without "Deg"); notes dropped. */
export function fromJson(o) {
  if (Array.isArray(o)) return o.map(fromJson);
  if (!o || typeof o !== 'object') return o;
  const out = {};
  for (const [k, v] of Object.entries(o)) {
    if (k === 'notes') continue;
    if (k.endsWith('Deg') && typeof v === 'number') out[k.slice(0, -3)] = (v * Math.PI) / 180;
    else if (k.endsWith('Deg') && v && typeof v === 'object') {
      // e.g. "throwsDeg": { "aileron": 22 } (a group of angles)
      out[k.slice(0, -3)] = Object.fromEntries(Object.entries(v).map(([kk, vv]) => [kk, (vv * Math.PI) / 180]));
    } else out[k] = fromJson(v);
  }
  return out;
}

// Estimated positive and negative bending limits in multiples of the
// stock 1 g root moment. These are simulation values, not rated limits: set
// so that full elevator does no harm up to a quarter over top level speed,
// and wings only bend or break in a fast dive.
const WING_LIMITS = {
  edf: [14, 13],
  easystar: [5.5, 3.9], aeroscout: [8.5, 6.6], se5a: [8, 5.1],
  buschtrottel: [11, 8.6], f22: [13, 8.7], kestrel: [12, 10],
  supercub: [11, 9.6], extra: [14, 13], stick: [13, 11],
};

/** A builder's entry from a model's JSON file, built-in tuning applied (no 3D model). */
export function buildEntry(json) {
  const { builder, tuning, model: _model, sound, canopy, ...opts } = json;
  const build = BUILDERS[builder];
  if (!build) throw new Error(`${json.id}: unknown builder "${builder}"`);
  let entry = build(fromJson(opts));
  // Built-in tuning: becomes the model's defaults (a changed prop is drawn too).
  if (tuning && Object.keys(tuning).length) entry = { ...entry, def: tunedDef(entry.def, tuning) };
  // (No separate canopy on the 3D model: none to lose in a crash.)
  if (canopy === false) entry = { ...entry, def: { ...entry.def, canopy } };
  // Set the strength before user tuning. A heavier battery adds weight
  // without making the spar stronger. Same 1 g estimate as wingFlex.
  const [positive, negative] = WING_LIMITS[builder];
  const moment = 0.23 * entry.def.mass * 9.81 * entry.def.wingSpan / 2;
  entry.def.wingStrength = { positive: positive * moment, negative: negative * moment };
  // Its sound (src/audio/engine.js), if it has its own.
  // (Measured tones are for the prop it came with: forProp, to tell.)
  if (sound) {
    const P = entry.def.motor.prop || {};
    entry = { ...entry, def: { ...entry.def, sound: { ...fromJson(sound), forProp: `${P.blades || entry.def.motor.blades || 2}${P.tip}` } } };
  }
  return entry;
}
