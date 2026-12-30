// Hangar 9 Ultra Stick 30cc: a big, boxy balsa sport model with a two-stroke
// petrol engine on its nose. High, straight wing with a symmetrical section,
// flaps and ailerons along nearly all of it, a tail wheel.
//
// Published: 80.75 in (2051 mm) span, 74 in (1880 mm) long, 87.76 dm² wing,
// 12-14 lb (5.4-6.35 kg), balance point 102-133 mm behind the leading edge, a
// 30 cc engine with a 17x6 to 18x10 prop; high throws: aileron 68 mm up and
// 55 down, elevator 55, rudder 70, flaps 25 (take-off) and 55 (landing). The
// plan is measured off a photo of it hovering, seen square from above, which
// comes out at the published length.
// The engine's figures are the DLE-30's: 1600 rpm idle, 8.5 kg static pull.
// Estimated: the side view, inertia, drag, tail setting, tank size.
//
// Body axes (metres, origin at the centre of gravity):
//   +x forward, +y up, +z right (right-handed).
import { liftSlope } from '../sim/aero.js';

const deg = Math.PI / 180;

/** The airframe's layout, shared by the flight model and the 3D model. */
function layout(o) {
  const le = o.cgFromLe;
  const at = (back) => le - back; // metres behind the wing's leading edge
  return {
    span: o.span,
    half: o.span / 2,
    chord: 0.447,
    le,
    te: at(0.447),
    hingeX: at(0.362),
    wingY: 0.045,
    thickness: 0.15,
    tipLe: 0.94, // the tip's front corner: it slants out to the full span at the back
    flap: [0.075, 0.49],
    aileron: [0.495, 0.905],
    fuselage: [ // x, half-width, bottom, top
      [at(-0.21), 0.058, -0.075, 0.045], [at(-0.02), 0.07, -0.1, 0.05], [at(0.2), 0.072, -0.105, 0.045], [at(0.447), 0.066, -0.095, 0.048],
      [at(0.75), 0.05, -0.062, 0.047], [at(1.06), 0.032, -0.028, 0.044], [at(1.235), 0.012, -0.014, 0.042],
    ],
    tail: { y: 0.03, le: at(1.06), hingeX: at(1.232), te: at(1.333), leHalf: 0.325, half: 0.363, notch: [[0.022, at(1.24)], [0.075, at(1.333)]], incidence: o.tailIncidence },
    fin: [[at(0.92), 0.044], [at(1.05), 0.12], [at(1.11), 0.305], [at(1.235), 0.305], [at(1.235), -0.014], [at(1.06), 0.04]],
    rudder: [[at(1.24), -0.03], [at(1.24), 0.305], [at(1.33), 0.305], [at(1.43), 0.06], [at(1.4), -0.03]],
    rudderX: at(1.2375),
    prop: { x: at(-0.375), y: 0, radius: (o.prop.diameterIn * 0.0254) / 2 },
    firewall: at(-0.21),
    wheel: { x: at(0.017), y: -0.285, z: 0.27, radius: 0.05, width: 0.028 },
    tailWheel: { x: at(1.27), y: -0.073, radius: 0.022 },
  };
}

/** @param {object} o  settings from the JSON file (angles in radians by now) */
export function buildStick(o) {
  const L = layout(o);
  const HALF = L.half;
  const area = 2 * L.chord * ((HALF + L.tipLe) / 2);
  const AR = L.span ** 2 / area;
  const strips = [[0, 0.075], [0.075, 0.28], [0.28, 0.4925], [0.4925, 0.7], [0.7, 0.905], [0.905, (HALF + L.tipLe) / 2]];
  const wing = [];
  for (const side of [-1, 1]) {
    strips.forEach(([z0, z1], i) => {
      const z = (z0 + z1) / 2;
      const flap = i === 1 || i === 2;
      const aileron = i === 3 || i === 4;
      wing.push({
        name: `wing-${side > 0 ? 'R' : 'L'}${i}`,
        pos: [L.le - L.chord / 4, L.wingY, side * z],
        chord: [Math.cos(o.wingIncidence), Math.sin(o.wingIncidence), 0],
        span: [0, side * Math.sin(o.aeroDihedral), Math.cos(o.aeroDihedral)],
        area: L.chord * (z1 - z0),
        foil: {
          cla: liftSlope(AR), alpha0: 0, cd0: 0.016, ar: AR, e: 0.78, // (a plank)
          alphaStall: (15.6 - (i === 0 ? 0.6 : 0) - (i === 5 && side < 0 ? 0.3 : 0)) * deg,
          stallWidth: 0.034, stallDrop: 1.05, rock: 0.03 * (z / HALF),
        },
        wing: true,
        chordLen: L.chord,
        propwash: 1,
        washSpan: z1 - z0,
        ...(flap ? { flap: true } : {}),
        controls: flap ? [{ input: 'flap', gain: 1, max: o.throws.flap, tau: 0.42 }]
          : aileron ? [{ input: 'roll', gain: -side, max: o.throws.aileron, tau: 0.42 }] : [],
        ...(flap || aileron ? { hingeChord: 0.19 } : {}),
      });
    });
  }

  const T = L.tail;
  const tailArea = (T.leHalf + T.half) * (T.le - T.te) - 0.011; // less the notch for the rudder
  const tailAr = (2 * T.half) ** 2 / tailArea;
  const tailFoil = { cla: liftSlope(tailAr), alpha0: 0, alphaStall: 17 * deg, cd0: 0.016, ar: tailAr, e: 0.75 };
  const tail = [-1, 1].map((side) => ({
    name: `stab-${side > 0 ? 'R' : 'L'}`,
    pos: [T.le - 0.25 * (T.le - T.te), T.y, side * T.half * 0.48],
    chord: [Math.cos(T.incidence), Math.sin(T.incidence), 0],
    span: [0, 0, 1],
    area: tailArea / 2,
    foil: tailFoil,
    downwash: true,
    propwash: 0.75,
    controls: [{ input: 'pitch', gain: -1, max: o.throws.elevator, tau: 0.58 }],
    hingeChord: 0.38,
  }));

  const finAr = 1.4;
  const fin = {
    name: 'fin', pos: [L.rudderX + 0.02, 0.15, 0], chord: [1, 0, 0], span: [0, -1, 0], // normal = +z (right)
    area: 0.088,
    foil: { cla: liftSlope(finAr), alpha0: 0, alphaStall: 21 * deg, cd0: 0.016, ar: finAr, e: 0.7 },
    propwash: 0.75,
    controls: [{ input: 'yaw', gain: -1, max: o.throws.rudder, tau: 0.7 }],
    hingeChord: 0.45,
  };
  const slab = { cla: liftSlope(0.4), alpha0: 0, alphaStall: 28 * deg, stallWidth: 0.05, stallDrop: 0.9, ar: 0.4, e: 0.5 };
  const body = [
    { name: 'fuselage-side', pos: [0.02, -0.02, 0], chord: [1, 0, 0], span: [0, -1, 0], area: 0.19, foil: { ...slab, cd0: 0.02 }, controls: [] },
    { name: 'fuselage-plan', pos: [0.05, -0.02, 0], chord: [1, 0, 0], span: [0, 0, 1], area: 0.08, foil: { ...slab, cd0: 0 }, controls: [] },
  ];

  const hard = (name, pos, crashSpeed = 4) => ({ name, pos, type: 'hard', k: 6500, c: 45, crashSpeed });
  const W = L.wheel;
  const TW = L.tailWheel;
  const P = o.prop;
  const E = o.engine;

  const def = {
    name: o.name,
    mass: o.mass, // with a full tank
    inertia: o.inertia, // roll, yaw, pitch (estimated)
    parasite: { x: 0.03, y: 0.16, z: 0.2 }, // the square nose, the bare engine and its silencer, legs, wheels
    surfaces: [...wing, ...tail, fin, ...body],
    wingAspectRatio: AR,
    wingArea: area,
    wingSpan: L.span,
    tipTwist: 0.04,
    downwashGain: 0.9,
    bodyVolume: o.bodyVolume, // (m³): turns the nose up with angle of attack
    holdsBank: true, // hardly any dihedral: it stays in a bank it's put into
    pitchExpo: o.pitchExpo,
    flaps: { steps: [0, 0.43, 1], time: 1.8, elevator: o.flapElevator },
    cruiseThrottle: 0.22,
    servoTorque: 15, // large metal-geared servos
    motor: {
      prop: { diameterIn: P.diameterIn, pitchIn: P.pitchIn, blades: P.blades, tip: P.tip, color: P.color },
      staticThrust: P.staticThrust,
      pitchSpeed: (P.pitchIn * 0.0254 * P.rpm) / 60,
      advance: { zero: 1.25, curve: 1.45 }, // as for the other models' props of about this pitch
      spoolTime: 0.4,
      torqueFactor: o.engine.torque / P.staticThrust,
      downThrust: o.downThrust,
      rightThrust: o.rightThrust,
      maxRpm: P.rpm,
      blades: P.blades,
      position: [L.prop.x, L.prop.y, 0],
      discArea: Math.PI * L.prop.radius ** 2,
    },
    // The petrol engine (src/sim/petrol.js).
    engine: { cc: E.cc, idleRpm: E.idleRpm, inertia: E.inertia, exhaust: [L.firewall + 0.068, L.prop.y - 0.11, 0.045] },
    // Its tank, in ml (and the receiver's little battery).
    battery: { cells: 2, capacity: E.tank, maxCurrent: 1, internalResistance: 0.05 },
    trim: { roll: o.rollTrim },
    assist: {
      rateGain: { roll: 0.06, pitch: 0.08, yaw: 0.08 },
      refSpeed: 14, maxBank: 45 * deg, maxPitch: 30 * deg,
      levelGain: { roll: 1.4, pitch: 1.6 },
    },
    contacts: [
      { name: 'wheel-L', pos: [W.x, W.y - W.radius, -W.z], type: 'wheel', k: 3200, c: 62, crashSpeed: 5, trackWidth: W.width },
      { name: 'wheel-R', pos: [W.x, W.y - W.radius, W.z], type: 'wheel', k: 3200, c: 62, crashSpeed: 5, trackWidth: W.width },
      { name: 'tail-wheel', pos: [TW.x, TW.y - TW.radius, 0], type: 'wheel', k: 3000, c: 34, crashSpeed: 5, steer: 28 * deg, trackWidth: 0.014 },
      { name: 'prop-low', pos: [L.prop.x, L.prop.y - L.prop.radius, 0], type: 'prop', k: 4500, c: 30, crashSpeed: 0 },
      hard('nose', [L.prop.x + 0.07, L.prop.y, 0], 3),
      ...[-1, 1].flatMap((s) => {
        const S = s < 0 ? 'L' : 'R';
        return [
          hard(`wing-tip-${S}`, [L.le - 0.22, L.wingY, s * (HALF - 0.04)]),
          hard(`wing-tip-${S}-le`, [L.le - 0.005, L.wingY, s * L.tipLe]),
          hard(`wing-tip-${S}-te`, [L.te + 0.005, L.wingY, s * HALF]),
          hard(`stab-tip-${S}`, [T.hingeX, T.y, s * (T.half - 0.01)], 3.5),
        ];
      }),
      hard('cowl', [L.firewall, -0.075, 0], 3),
      hard('belly', [L.le - 0.2, -0.105, 0], 3),
      hard('wing-top', [L.le - 0.13, 0.08, 0], 3),
      hard('fin-top', [L.rudderX - 0.03, 0.305, 0], 3),
      hard('tail-end', [L.le - 1.42, 0, 0], 3.5),
    ],
  };

  return {
    id: o.id, name: o.name, summary: o.summary, defaultAssist: o.defaultAssist || 'off', def,
    geometry: { ...L, colors: o.colors },
    views: {
      span: L.span,
      cockpit: [L.le - 0.02, 0.13, 0], // a camera on top of the wing
      pod: [L.firewall - 0.03, 0.09, 0], // on the tank hatch, behind the engine
      chase: { back: L.span * 1.7, up: L.span * 0.42 },
    },
  };
}
