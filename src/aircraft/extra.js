// E-flite Extra 300 3D 1.3 m: a moulded-foam aerobat. Mid wing, no dihedral,
// a symmetrical section, very large control surfaces, wheel pants on
// one-piece legs, a steerable tail wheel.
//
// Published (manual EFL115500): 1308 mm span, 1260 mm long, 36.9 dm² wing,
// 1510-1696 g flying, 4250-910Kv motor, 60 A ESC, 13 in wooden prop, 4S
// 2200-3200 mAh, CG 90-100 mm behind the wing's leading edge at the fuselage;
// throws (high rates) aileron 50 mm, elevator 60 mm, rudder 100 mm. The
// outline is measured off the manual's drawings: the wing and tail off the
// plan view, the body, fin and wheels off the side view.
// Estimated: inertia, the wing section and its drag, tail setting, how much
// the wooden prop falls short of APC's figures for their 13x6.5E.
//
// Body axes (metres, origin at the centre of gravity):
//   +x forward, +y up, +z right (right-handed).

import { liftSlope } from '../sim/aero.js';

const deg = Math.PI / 180;

/** The airframe's layout, shared by the flight model and the 3D model. */
function layout(o) {
  const half = o.span / 2;
  const le = o.cgFromLe;
  // Measured with the balance point 95 mm behind the root's leading edge.
  return movedBack(le - 0.095, {
    span: o.span,
    half,
    rootZ: 0.073, // where the wing meets the body
    wingY: -0.013, // its chord line
    thickness: 0.145,
    leAt: (z) => le - 0.0716 * (z - 0.073),
    teAt: (z) => le - 0.348 + 0.174 * (z - 0.073),
    hingeAt: (z) => le - 0.263 + 0.1523 * (z - 0.08),
    aileron: [0.08, 0.645],
    // Tailplane: leading edge, hinge, trailing edge (with its notch for the rudder).
    tail: { y: 0.004, half: 0.25, le: [-0.64, -0.694], hingeX: -0.741, te: [-0.858, -0.843], notch: [[-0.77, 0.042], [-0.858, 0.092]], incidence: o.tailIncidence },
    // Fin and rudder, side view [x, y]. The rudder has a balance over the fin.
    fin: [[-0.64, 0.056], [-0.665, 0.064], [-0.711, 0.157], [-0.784, 0.157], [-0.784, -0.05], [-0.68, -0.05]],
    rudder: [[-0.788, -0.05], [-0.788, 0.1595], [-0.714, 0.1595], [-0.757, 0.249], [-0.868, 0.249], [-0.915, -0.036], [-0.87, -0.05]],
    rudderX: -0.788,
    // Body stations: x, half-width, bottom, top.
    fuselage: [
      [0.287, 0.056, -0.03, 0.045], [0.283, 0.066, -0.043, 0.049], [0.27, 0.074, -0.057, 0.052], [0.245, 0.079, -0.068, 0.056],
      [0.2, 0.084, -0.081, 0.062], [0.15, 0.085, -0.09, 0.0665], [0.1, 0.085, -0.0925, 0.0695], [0.05, 0.083, -0.091, 0.07],
      [-0.03, 0.079, -0.0885, 0.07], [-0.075, 0.077, -0.086, 0.0685], [-0.095, 0.0755, -0.085, 0.056], [-0.16, 0.071, -0.081, 0.054], [-0.265, 0.063, -0.0765, 0.054],
      [-0.315, 0.058, -0.074, 0.09], [-0.34, 0.055, -0.0725, 0.104], [-0.42, 0.046, -0.069, 0.091], [-0.52, 0.036, -0.064, 0.075], [-0.62, 0.029, -0.0595, 0.059],
      [-0.7, 0.024, -0.056, 0.045], [-0.76, 0.019, -0.052, 0.035], [-0.784, 0.012, -0.05, 0.03],
    ],
    // Canopy: x, top, half-width, sill.
    canopy: [
      [-0.07, 0.0695, 0.012, 0.062], [-0.085, 0.082, 0.032, 0.056], [-0.105, 0.0945, 0.043, 0.05], [-0.13, 0.1045, 0.05, 0.045], [-0.165, 0.1135, 0.055, 0.04],
      [-0.2, 0.1175, 0.057, 0.038], [-0.237, 0.117, 0.056, 0.038], [-0.275, 0.1135, 0.052, 0.042], [-0.31, 0.1085, 0.045, 0.055], [-0.335, 0.1045, 0.036, 0.068],
    ],
    prop: { x: 0.297, y: 0.015, radius: (o.prop.diameterIn * 0.0254) / 2 },
    wheel: { x: 0.127, y: -0.206, z: 0.148, radius: 0.0285, width: 0.018 },
    tailWheel: { x: -0.82, y: -0.079, radius: 0.0135 },
  });
}

/** The same layout measured from a balance point `dx` further back (the wing knows already). */
function movedBack(dx, L) {
  const x0 = (pts) => pts.map(([x, ...rest]) => [x + dx, ...rest]);
  const at = (p) => ({ ...p, x: p.x + dx });
  const T = L.tail;
  return {
    ...L, dx,
    tail: { ...T, le: T.le.map((x) => x + dx), hingeX: T.hingeX + dx, te: T.te.map((x) => x + dx), notch: x0(T.notch) },
    fin: x0(L.fin), rudder: x0(L.rudder), rudderX: L.rudderX + dx,
    fuselage: x0(L.fuselage), canopy: x0(L.canopy),
    prop: at(L.prop), wheel: at(L.wheel), tailWheel: at(L.tailWheel),
  };
}

/** @param {object} o  settings from the JSON file (angles in radians by now) */
export function buildExtra(o) {
  const L = layout(o);
  const HALF = L.half;
  const stations = [0, 0.17, 0.33, 0.49, HALF];
  const chordAt = (z) => L.leAt(z) - L.teAt(z);
  const wingArea = 2 * HALF * chordAt(HALF / 2);
  const AR = L.span ** 2 / wingArea;
  const wing = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i < stations.length - 1; i++) {
      const [z0, z1] = [stations[i], stations[i + 1]];
      const z = (z0 + z1) / 2;
      const chord = chordAt(z);
      const t = z / HALF;
      // How much of the strip the aileron covers.
      const cover = (Math.min(z1, L.aileron[1]) - Math.max(z0, L.aileron[0])) / (z1 - z0);
      const hinge = (L.hingeAt(z) - L.teAt(z)) / chord;
      wing.push({
        name: `wing-${side > 0 ? 'R' : 'L'}${i}`,
        pos: [L.leAt(z) - chord / 4, L.wingY, side * z],
        chord: [Math.cos(o.wingIncidence), Math.sin(o.wingIncidence), 0],
        span: [0, side * Math.sin(o.aeroDihedral), Math.cos(o.aeroDihedral)],
        area: chord * (z1 - z0),
        foil: {
          cla: liftSlope(AR), alpha0: 0, cd0: 0.018, ar: AR, e: 0.82,
          // A thick section with a blunt nose: it lets go gently, the tips a
          // little before the root, and rocks from side to side in a harrier.
          alphaStall: (16.4 - 0.9 * t - (i === 3 && side < 0 ? 0.3 : 0)) * deg,
          stallWidth: 0.034,
          stallDrop: 1.1,
          rock: 0.045 * t,
        },
        wing: true,
        chordLen: chord,
        propwash: 1,
        washSpan: z1 - z0,
        controls: [{ input: 'roll', gain: -side, max: o.throws.aileron, tau: 0.6 * cover }],
        hingeChord: hinge,
      });
    }
  }

  const T = L.tail;
  const tailArea = 0.083; // off the plan, less the rudder's notch
  const tailAr = (2 * T.half) ** 2 / tailArea;
  const tailFoil = { cla: liftSlope(tailAr), alpha0: 0, alphaStall: 18 * deg, cd0: 0.02, ar: tailAr, e: 0.75 };
  const tail = [-1, 1].map((side) => ({
    name: `stab-${side > 0 ? 'R' : 'L'}`,
    pos: [-0.708 + L.dx, T.y, side * T.half * 0.47],
    chord: [Math.cos(T.incidence), Math.sin(T.incidence), 0],
    span: [0, 0, 1],
    area: tailArea / 2,
    foil: tailFoil,
    downwash: true,
    propwash: 0.8,
    // More than half the tail moves.
    controls: [{ input: 'pitch', gain: -1, max: o.throws.elevator, tau: 0.72 }],
    hingeChord: 0.5,
  }));

  const finAr = 1.5;
  const fin = {
    name: 'fin',
    pos: [-0.79 + L.dx, 0.085, 0],
    chord: [1, 0, 0],
    span: [0, -1, 0], // normal = +z (right)
    area: 0.053,
    foil: { cla: liftSlope(finAr), alpha0: 0, alphaStall: 21 * deg, cd0: 0.02, ar: finAr, e: 0.7 },
    propwash: 0.8,
    controls: [{ input: 'yaw', gain: -1, max: o.throws.rudder, tau: 0.76 }],
    // Half its chord moves, but the balance over the fin carries much of the load.
    hingeChord: 0.33,
  };

  const slab = { cla: liftSlope(0.45), alpha0: 0, alphaStall: 28 * deg, stallWidth: 0.05, stallDrop: 0.9, ar: 0.45, e: 0.5 };
  const body = [
    // The deep body holds it up on its side (knife edge).
    { name: 'fuselage-side', pos: [0.005, 0, 0], chord: [1, 0, 0], span: [0, -1, 0], area: 0.16, foil: { ...slab, cd0: 0.02 }, controls: [] },
    { name: 'fuselage-plan', pos: [0.04, 0, 0], chord: [1, 0, 0], span: [0, 0, 1], area: 0.07, foil: { ...slab, cd0: 0 }, controls: [] },
  ];

  const hard = (name, pos, crashSpeed = 4) => ({ name, pos, type: 'hard', k: 2200, c: 15, crashSpeed });
  const W = L.wheel;
  const TW = L.tailWheel;
  const P = o.prop;

  const def = {
    name: o.name,
    mass: o.mass,
    inertia: o.inertia, // roll, yaw, pitch (estimated)
    parasite: { x: 0.0145, y: 0.06, z: 0.085 }, // cowl and its inlets, legs, wheel pants
    surfaces: [...wing, ...tail, fin, ...body],
    wingAspectRatio: AR,
    wingArea,
    wingSpan: L.span,
    tipTwist: 0.035, // a stiff wing on a carbon tube
    downwashGain: 0.9,
    bodyVolume: 0.0135, // (m³): turns the nose up with angle of attack
    flatWing: true, // hardly any dihedral: a released bank eases off only slowly
    pitchExpo: o.pitchExpo,
    cruiseThrottle: 0.45,
    servoTorque: 3.5, // 23 g metal-geared servos
    motor: {
      prop: { diameterIn: P.diameterIn, pitchIn: P.pitchIn, blades: P.blades, tip: P.tip, color: P.color },
      kv: 910,
      noLoadCurrent: 1.6,
      staticThrust: P.staticThrust,
      pitchSpeed: (P.pitchIn * 0.0254 * P.rpm) / 60,
      // How the thrust fades with speed, fitted to APC's figures for the
      // 13x6.5E (PER3_13x65E.dat): none left at 1.27 x the pitch speed.
      advance: { zero: 1.27, curve: 1.42 },
      spoolTime: 0.09,
      torqueFactor: 0.0035,
      downThrust: o.downThrust,
      rightThrust: 0,
      maxRpm: P.rpm,
      blades: P.blades,
      position: [L.prop.x, L.prop.y, 0],
      discArea: Math.PI * L.prop.radius ** 2,
      escAmps: 60,
    },
    battery: { cells: o.battery.cells, capacity: o.battery.capacity, maxCurrent: P.current, internalResistance: 0.008 * o.battery.cells },
    trim: { roll: 0 },
    assist: {
      rateGain: { roll: 0.05, pitch: 0.07, yaw: 0.08 },
      refSpeed: 12,
      maxBank: 45 * deg,
      maxPitch: 30 * deg,
      levelGain: { roll: 1.5, pitch: 1.7 },
    },
    contacts: [
      { name: 'wheel-L', pos: [W.x, W.y - W.radius, -W.z], type: 'wheel', k: 900, c: 16, crashSpeed: 5, trackWidth: W.width },
      { name: 'wheel-R', pos: [W.x, W.y - W.radius, W.z], type: 'wheel', k: 900, c: 16, crashSpeed: 5, trackWidth: W.width },
      { name: 'tail-wheel', pos: [TW.x, TW.y - TW.radius, 0], type: 'wheel', k: 900, c: 9, crashSpeed: 5, steer: 30 * deg, trackWidth: 0.008 },
      { name: 'prop-low', pos: [L.prop.x, L.prop.y - L.prop.radius, 0], type: 'prop', k: 1500, c: 10, crashSpeed: 0 },
      hard('nose', [0.345 + L.dx, L.prop.y, 0], 3),
      ...[-1, 1].flatMap((s) => {
        const S = s < 0 ? 'L' : 'R';
        return [
          hard(`wing-tip-${S}`, [(L.leAt(HALF) + L.teAt(HALF)) / 2, L.wingY, s * HALF]),
          hard(`wing-tip-${S}-le`, [L.leAt(HALF) - 0.005, L.wingY, s * (HALF - 0.005)]),
          hard(`wing-tip-${S}-te`, [L.teAt(HALF) + 0.005, L.wingY, s * (HALF - 0.005)]),
          hard(`stab-tip-${S}`, [-0.77 + L.dx, T.y, s * (T.half - 0.005)], 3.5),
        ];
      }),
      hard('cowl', [0.18 + L.dx, -0.085, 0], 3),
      hard('belly', [-0.1 + L.dx, -0.085, 0], 3),
      hard('cabin-top', [-0.21 + L.dx, 0.1175, 0], 3),
      hard('fin-top', [-0.81 + L.dx, 0.249, 0], 3),
      hard('tail-end', [-0.9 + L.dx, -0.04, 0], 3.5),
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
      cockpit: [-0.17, 0.094, 0], // the pilot's eyes
      pod: [0.12, 0.094, 0], // a camera on the nose, ahead of the canopy
      chase: { back: L.span * 1.8 + 0.3, up: L.span * 0.45 + 0.15 },
    },
  };
}
