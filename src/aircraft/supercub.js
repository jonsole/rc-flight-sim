// FMS 1300 mm PA-18 Super Cub: a moulded-foam bush plane. High wing with
// slotless flaps on its inner half, V lift struts, big balloon tyres on a
// sprung tripod undercarriage, a steerable tail wheel.
//
// Published (manual MAN-G0191 and FMS's product page): 1300 mm span, 986 mm
// long, 30 dm² wing, about 1450 g flying (48 g/dm²), 3536-850Kv motor, 40 A
// ESC, 11x7 two-blade prop, 3S 2200 mAh, six 9 g servos, 120 mm tyres, CG
// 60-70 mm behind the wing's leading edge; throws (high rates) elevator
// 18 mm, aileron 18 mm, rudder 18 mm. The outline (wing, flaps, tail,
// fuselage, wheels) is measured off FMS's side and top photographs.
// Estimated: flap angles, thrust, rpm and current, inertia, the wing section
// and its drag, trim.
//
// Body axes (metres, origin at the centre of gravity):
//   +x forward, +y up, +z right (right-handed).

import { liftSlope } from '../sim/aero.js';

const deg = Math.PI / 180;

/** The airframe's layout, shared by the flight model and the 3D model. */
function layout(o) {
  const chord = 0.231;
  const half = o.span / 2;
  const le = o.cgFromLe;
  // Quarter-ellipses round off the tips, from these stations out.
  const round = (z, from) => 1 - Math.sqrt(Math.max(0, 1 - Math.max(0, (z - from) / (half - from)) ** 2));
  return {
    span: o.span,
    half,
    chord,
    wingLeX: le,
    wingY: 0.08, // the wing's underside
    thickness: 0.125,
    incidence: 1.5 * deg,
    hinge: 0.82, // flap and aileron hinge, fraction of the chord
    flap: [0.049, 0.248],
    aileron: [0.25, 0.566],
    leAt: (z) => le - 0.42 * chord * round(z, 0.55),
    teAt: (z) => le - chord + 0.58 * chord * round(z, 0.5),
    tail: { leX: -0.45, hingeX: -0.562, teX: -0.617, half: 0.207, y: 0.01, incidence: o.tailIncidence },
    // Fin and rudder, side view [x, y].
    fin: [[-0.44, 0.03], [-0.485, 0.045], [-0.51, 0.085], [-0.532, 0.13], [-0.553, 0.163], [-0.575, 0.182], [-0.594, 0.187]],
    rudder: [[-0.596, 0.187], [-0.618, 0.181], [-0.638, 0.16], [-0.654, 0.125], [-0.665, 0.08], [-0.669, 0.035], [-0.664, 0.002], [-0.648, -0.018], [-0.622, -0.027], [-0.596, -0.027]],
    rudderX: -0.595,
    // Fuselage stations: x, half-width, bottom, top, corner radius.
    fuselage: [
      [0.27, 0.031, -0.032, 0.022, 0.026], [0.263, 0.041, -0.042, 0.028, 0.03], [0.245, 0.046, -0.05, 0.031, 0.03],
      [0.2, 0.049, -0.057, 0.032, 0.026], [0.145, 0.048, -0.063, 0.028, 0.016], [0.1, 0.047, -0.078, 0.056, 0.01],
      [0.072, 0.047, -0.083, 0.08, 0.007], [0.0, 0.047, -0.084, 0.086, 0.007], [-0.1, 0.045, -0.075, 0.084, 0.007],
      [-0.166, 0.038, -0.069, 0.074, 0.007], [-0.3, 0.028, -0.057, 0.055, 0.007], [-0.44, 0.017, -0.044, 0.034, 0.006],
      [-0.54, 0.0095, -0.035, 0.026, 0.005], [-0.594, 0.006, -0.028, 0.02, 0.004],
    ],
    prop: { x: 0.283, y: -0.002, radius: (o.prop.diameterIn * 0.0254) / 2 },
    wheel: { x: 0.1, y: -0.155, z: 0.125, radius: 0.06, width: 0.046 },
    tailWheel: { x: -0.632, y: -0.06, radius: 0.015 },
    strut: { front: [0.015, -0.076], top: [0.045, -0.075], z: 0.33 },
    floats: o.floats ? floatShape(o.floats) : null,
  };
}

/**
 * The optional foam float set in place of the wheels (src/sim/hydro.js says
 * what each figure is). FMS sells one for this model but gives no
 * measurements, so its size is an estimate by the usual rules: floats three
 * quarters of the aeroplane's length that would carry about twice its weight,
 * bows ahead of the prop, the step just behind the balance point.
 */
function floatShape(f) {
  return {
    bow: f.bow, step: f.step, stern: f.stern, keel: f.keel, beam: f.beam, height: f.height, z: f.spread / 2,
    rise: 0.6 * f.height, stepUp: 0.011, afterbody: f.afterbody, vee: Math.tan(f.deadrise), sit: 0.02,
    rudder: { x: f.stern - 0.012, y: f.keel + 0.004, depth: 0.03, area: 0.0011, throw: 35 * deg },
  };
}

/** Its keels, for the ground (a beach, wet grass or snow): they slide. */
function floatContacts(F) {
  const at = (S, side, n, x, y) => ({ name: `float-${S}-${n}`, pos: [x, y, side * F.z], type: 'skid', k: 900, c: 14, mu: 0.3, crashSpeed: 3.6, trackWidth: 0.05 });
  return [['L', -1], ['R', 1]].flatMap(([S, side]) => [
    at(S, side, 'step', F.step, F.keel),
    at(S, side, 'fore', F.step + 0.4 * (F.bow - F.step), F.keel),
    at(S, side, 'bow', F.bow - 0.02, F.keel + F.rise * 0.9),
    at(S, side, 'stern', F.stern, F.keel + F.stepUp + (F.step - F.stern) * Math.tan(F.afterbody)),
  ]);
}

/** @param {object} o  settings from the JSON file (angles in radians by now) */
export function buildSuperCub(o) {
  const L = layout(o);
  const HALF = L.half;
  const stations = [0, 0.25, 0.41, 0.566, HALF];
  const wing = [];
  // Strip areas off the outline, rounded tips and all.
  const strip = (z0, z1) => {
    let a = 0;
    const n = 40;
    for (let i = 0; i < n; i++) {
      const z = z0 + ((i + 0.5) / n) * (z1 - z0);
      a += (L.leAt(z) - L.teAt(z)) * (z1 - z0) / n;
    }
    return a;
  };
  let wingArea = 0;
  for (let i = 0; i < stations.length - 1; i++) wingArea += 2 * strip(stations[i], stations[i + 1]);
  const AR = L.span ** 2 / wingArea;
  const foil = {
    cla: liftSlope(AR) * 0.95,
    alpha0: -3 * deg, // flat-bottomed Cub section
    // The row of vortex generators holds the flow on a little longer, and
    // it lets go gently.
    alphaStall: 16.5 * deg,
    stallWidth: 0.03,
    stallDrop: 1.1,
    stallHysteresis: 3 * deg,
    cd0: 0.022, // moulded foam, hinges, servo arms, vortex generators
    ar: AR,
    e: 0.78,
  };
  for (const side of [-1, 1]) {
    for (let i = 0; i < stations.length - 1; i++) {
      const [z0, z1] = [stations[i], stations[i + 1]];
      const zMid = (z0 + z1) / 2;
      const area = strip(z0, z1);
      const chord = area / (z1 - z0);
      const tip = i === stations.length - 2;
      const flap = i === 0;
      wing.push({
        name: `wing-${side > 0 ? 'R' : 'L'}${i}`,
        pos: [L.leAt(zMid) - chord * 0.25, L.wingY + 0.014, side * (tip ? 0.603 : zMid)],
        chord: [Math.cos(L.incidence), Math.sin(L.incidence), 0],
        span: [0, side * Math.sin(o.aeroDihedral), Math.cos(o.aeroDihedral)],
        area,
        // The root lets go first, so the ailerons still work; the left tip a
        // shade before the right (no two wings are quite the same).
        foil: { ...foil, alphaStall: foil.alphaStall + (1.6 * (zMid / HALF) ** 2 - 0.6 - (tip && side < 0 ? 1 : 0)) * deg },
        wing: true,
        chordLen: chord,
        // Flaps cover four fifths of the inner strip (the rest is over the cabin).
        ...(flap ? { flap: true, propwash: 0.8, washSpan: z1 } : { propwash: 0 }),
        controls: flap ? [{ input: 'flap', gain: 1, max: o.throws.flap, tau: 0.48 * 0.8 }]
          : tip ? [] : [{ input: 'roll', gain: -side, max: o.throws.aileron, tau: 0.44 }],
        hingeChord: 1 - L.hinge,
        ...(!flap && !tip ? { aileronDrag: [0.12, 0.05] } : {}),
      });
    }
  }

  const T = L.tail;
  const tailArea = o.tailArea ?? 0.051;
  const tailAr = (2 * T.half) ** 2 / tailArea;
  const tailFoil = { cla: liftSlope(tailAr), alpha0: 0, alphaStall: 17 * deg, cd0: 0.022, ar: tailAr, e: 0.75 };
  const tail = [-1, 1].map((side) => ({
    name: `stab-${side > 0 ? 'R' : 'L'}`,
    pos: [T.leX - 0.042, T.y, side * T.half * 0.45],
    chord: [Math.cos(T.incidence), Math.sin(T.incidence), 0],
    span: [0, 0, 1],
    area: tailArea / 2,
    foil: tailFoil,
    downwash: true,
    propwash: 0.75,
    controls: [{ input: 'pitch', gain: -1, max: o.throws.elevator, tau: 0.55 }],
    hingeChord: 0.34,
  }));

  const finAr = 1.3;
  const fin = {
    name: 'fin',
    pos: [-0.562, 0.085, 0],
    chord: [1, 0, 0],
    span: [0, -1, 0], // normal = +z (right)
    area: 0.0245,
    foil: { cla: liftSlope(finAr), alpha0: 0, alphaStall: 20 * deg, cd0: 0.03, ar: finAr, e: 0.7 },
    propwash: 0.75,
    controls: [{ input: 'yaw', gain: -1, max: o.throws.rudder, tau: 0.65 }],
    hingeChord: 0.45,
  };

  const slab = { cla: liftSlope(0.3), alpha0: 0, alphaStall: 25 * deg, ar: 0.3, e: 0.5 };
  const body = [
    { name: 'fuselage-side', pos: [0.02, 0, 0], chord: [1, 0, 0], span: [0, -1, 0], area: 0.095, foil: { ...slab, cd0: 0.025 }, controls: [] },
    { name: 'fuselage-plan', pos: [0.05, 0, 0], chord: [1, 0, 0], span: [0, 0, 1], area: 0.06, foil: { ...slab, cd0: 0 }, controls: [] },
  ];

  const hard = (name, pos, crashSpeed = 4) => ({ name, pos, type: 'hard', k: 2000, c: 14, crashSpeed });
  const W = L.wheel;
  const TW = L.tailWheel;
  const P = o.prop;
  const topY = L.wingY + L.thickness * L.chord;

  const def = {
    name: o.name,
    mass: o.mass,
    inertia: o.inertia, // roll, yaw, pitch (estimated)
    // Tyres or floats, gear wires, wing struts, square cabin.
    parasite: L.floats ? { x: 0.0145, y: 0.085, z: 0.115 } : { x: 0.013, y: 0.05, z: 0.075 },
    ...(L.floats ? { floats: L.floats } : {}),
    surfaces: [...wing, ...tail, fin, ...body],
    wingAspectRatio: AR,
    wingArea,
    wingSpan: L.span,
    downwashGain: 0.9,
    bodyVolume: 0.007, // cabin and tail cone (m³): turns the nose up with angle of attack
    holdsBank: true, // a flat wing: a bank stays about where you put it
    // Flap positions the switch steps through (fractions of the full angle),
    // and how long the servos take over the whole travel (slowed, so the trim
    // changes gently). `elevator`: down elevator mixed in with full flap, as
    // pilots set on the transmitter, against the nose rising.
    flaps: { steps: [0, 0.5, 1], time: 1.6, elevator: 0.16 },
    cruiseThrottle: 0.47,
    servoTorque: 1.8, // 9 g servos
    motor: {
      prop: { diameterIn: P.diameterIn, pitchIn: P.pitchIn, blades: P.blades, tip: P.tip },
      kv: 850,
      noLoadCurrent: 1.2,
      staticThrust: P.staticThrust,
      pitchSpeed: (P.pitchIn * 0.0254 * P.rpm) / 60,
      // How the thrust fades with speed, fitted to APC's figures for the
      // 11x7E (PER3_11x7E.dat): none left at 1.23 x the pitch speed.
      advance: { zero: 1.23, curve: 1.55 },
      spoolTime: 0.09,
      torqueFactor: 0.003,
      downThrust: o.downThrust,
      rightThrust: o.rightThrust ?? 0,
      maxRpm: P.rpm,
      blades: P.blades,
      position: [L.prop.x, L.prop.y, 0],
      discArea: Math.PI * L.prop.radius ** 2,
      escAmps: 40,
    },
    battery: { cells: o.battery.cells, capacity: o.battery.capacity, maxCurrent: P.current, internalResistance: 0.009 * o.battery.cells },
    trim: { roll: 0, pitch: o.pitchTrim ?? 0 },
    assist: {
      rateGain: { roll: 0.07, pitch: 0.08, yaw: 0.08 },
      refSpeed: 11,
      maxBank: 45 * deg,
      maxPitch: 30 * deg,
      levelGain: { roll: 1.6, pitch: 1.8 },
    },
    contacts: [
      ...(L.floats ? floatContacts(L.floats) : [
      // Fat tyres on bungee-sprung legs: soft, and they roll over anything.
      { name: 'wheel-L', pos: [W.x, W.y - W.radius, -W.z], type: 'wheel', k: 650, c: 13, rollScale: 0.5, crashSpeed: 6, trackWidth: W.width },
      { name: 'wheel-R', pos: [W.x, W.y - W.radius, W.z], type: 'wheel', k: 650, c: 13, rollScale: 0.5, crashSpeed: 6, trackWidth: W.width },
      { name: 'tail-wheel', pos: [TW.x, TW.y - TW.radius, 0], type: 'wheel', k: 900, c: 9, crashSpeed: 5, steer: 25 * deg, trackWidth: 0.01 },
      ]),
      { name: 'prop-low', pos: [L.prop.x, L.prop.y - L.prop.radius, 0], type: 'prop', k: 1500, c: 10, crashSpeed: 0 },
      hard('nose', [0.3, -0.004, 0], 3),
      ...[-1, 1].flatMap((s) => {
        const S = s < 0 ? 'L' : 'R';
        return [
          hard(`wing-tip-${S}`, [L.leAt(HALF), topY - 0.015, s * HALF]),
          hard(`wing-tip-${S}-le`, [L.wingLeX - 0.01, topY - 0.015, s * 0.57]),
          hard(`wing-tip-${S}-te`, [L.teAt(0.57) + 0.01, L.wingY, s * 0.57]),
          hard(`stab-tip-${S}`, [-0.54, T.y, s * (T.half - 0.01)], 3.5),
        ];
      }),
      hard('wing-top', [L.wingLeX - L.chord * 0.3, topY, 0], 3),
      hard('fin-top', [-0.594, 0.187, 0], 3),
      hard('tail-end', [-0.6, -0.028, 0], 3.5),
      hard('belly', [0.04, -0.084, 0], 3),
    ],
  };

  return {
    id: o.id,
    name: o.name,
    summary: o.summary,
    defaultAssist: o.defaultAssist || 'off',
    def,
    geometry: { ...L, colors: o.colors },
    views: {
      span: L.span,
      cockpit: [0.105, 0.045, 0], // just inside the windscreen
      pod: [0.05, topY + 0.03, 0], // a camera on top of the wing
      chase: { back: L.span * 1.8 + 0.3, up: L.span * 0.45 + 0.15 },
    },
  };
}
