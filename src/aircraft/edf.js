import { liftSlope } from '../sim/aero.js';

const rad = Math.PI / 180;
function foil(ar, stall, cd0) {
  return { ar, cla: liftSlope(ar), alpha0: 0, alphaStall: stall * rad, stallWidth: 0.035, cd0, e: 0.82 };
}

// Estimated model-scale section polars at Re = 150,000. Angles in degrees
// relative to zero lift. Root/tip mark the knee, not the peak of the
// blended curve. Smaller width gives a sharper break. Drop is per radian.
//                              root   tip   twist  width  drop  recovery
const STALL = {
  'arrows-l39-50':             [14.1, 14.6, 1.25, 1.35, 2.1, 2.6],
  'arrows-hawk-50':            [15.7, 14.9,  .2 , 1.25, 2.4, 3.0],
  'arrows-t33-50':             [15.3, 15.8, 1.6,  1.55, 1.8, 2.3],
  'arrows-avanti-50':          [15.6, 15.5, 1.2,  1.45, 2.0, 2.5],
  'arrows-viper-50':           [15.5, 15.9, 1.45, 1.6,  1.9, 2.4],
  'eflite-habu-ss-50':         [15.8, 16.3, 1.8,  1.8,  1.5, 2.0],
  'fms-futura-64':             [15.4, 15.2, 1.1,  1.4,  2.2, 2.7],
};

// Estimated section lift asymptotes for the Arrows foam wings. These
// soften the high-incidence lift curve before the separation blend.
// The L-39 has less high-alpha lift based on pilot feedback.
const LIFT_LIMIT = {
  'arrows-l39-50': .81,
  'arrows-hawk-50': .96,
  'arrows-t33-50': .99,
  'arrows-avanti-50': .96,
  'arrows-viper-50': .98,
};

// Trapezoidal sport jets. Dimensions in metres relative to the loaded CG.
// A strip's quarter chord moves aft with sweep. Place the mean aerodynamic
// centre just ahead of the CG so the tail contributes to pitch stability.
export function buildEDF(o) {
  const { span, length: l, mass, root, tip, sweepBack, dihedral, fan } = o;
  const [inner, outer, twist, width, drop, recovery] = STALL[o.id] ?? STALL['arrows-l39-50'];
  const area = span * (root + tip) / 2;
  const ar = span ** 2 / area;
  const meanStation = (root + 2 * tip) / (3 * (root + tip));
  const sweep = sweepBack - (root - tip) / 4;
  const le = o.cg ?? root / 4 + meanStation * sweep + 0.009 * l;
  const y = -0.032 * l;
  const tailY = (o.tailHeight ?? 0.043) * l;
  const nose = 0.46 * l;
  const gearY = -0.15 * l;
  const surfaces = [];
  const contacts = [];
  function wheel(name, x, z, steer = 0) {
    contacts.push({ name, type: 'wheel', pos: [x, gearY, z], k: 1100 * mass, c: 11 * mass, steer, crashSpeed: 4 });
  }
  function hard(name, pos) {
    contacts.push({ name, type: 'hard', pos, k: 1800 * mass, c: 12 * mass, crashSpeed: 3 });
  }
  if (o.handLaunch) {
    for (const [name, x, h] of [['front', .19, -.059], ['rear', -.12, -.063]]) {
      contacts.push({ name: 'belly-' + name, pos: [x * l, h * l, 0], type: 'skid',
        k: 850 * mass, c: 14 * mass, mu: 0.42, crashSpeed: 3.5, trackWidth: .055 });
    }
  } else wheel('nose-wheel', 0.255 * l, 0, -24 * rad);
  hard('nose', [nose, 0, 0]);
  hard('fin-top', [-0.49 * l, 0.205 * l, 0]);
  hard('tail-end', [-0.54 * l, -fan.diameter / 2, 0]);
  hard('cabin-top', [0.18 * l, 0.11 * l, 0]);
  for (const side of [-1, 1]) {
    const tag = side > 0 ? 'R' : 'L';
    if (!o.handLaunch) wheel('wheel-' + tag, -0.048 * l, side * span * 0.16);
    for (const edge of [0, tip]) {
      hard('wing-tip-' + tag + (edge ? '-te' : ''), [le - sweepBack - edge, y + span / 2 * Math.tan(dihedral), side * span / 2]);
    }
    for (let i = 0; i < 6; i++) {
      const t = (i + 0.5) / 6;
      const z = span / 2 * t;
      // Centre twist on the area-weighted station to preserve mean incidence.
      const incidence = o.incidence + twist * rad * (meanStation - t);
      const chord = root + (tip - root) * t;
      surfaces.push({
        name: 'wing-' + tag + i, wing: true, chordLen: chord, area: chord * span / 12,
        pos: [le - sweepBack * t - chord / 4, y + z * Math.tan(dihedral), side * z],
        span: [-side * sweep * 2 / span, side * Math.tan(dihedral), 1],
        chord: [Math.cos(incidence), Math.sin(incidence), 0],
        foil: {
          ...foil(ar, inner + (outer - inner) * t, 0.015),
          liftLimit: LIFT_LIMIT[o.id], stallWidth: width * rad, stallDrop: drop, recoveryAngle: recovery * rad,
        },
        controls: i < 3 ? [] : [{ input: 'roll', gain: -side, max: o.throws.roll, tau: 0.48 }],
      });
    }
    surfaces.push({
      name: 'stab-' + tag, pos: [-0.408 * l, tailY + (o.tailSlope ?? 0) * .09 * l, side * 0.09 * l],
      chord: [Math.cos(o.tailIncidence), Math.sin(o.tailIncidence), 0], span: [0, side * (o.tailSlope ?? 0), 1],
      area: 0.019 * l ** 2, foil: foil(3.8, 18, 0.018), downwash: true,
      controls: [{ input: 'pitch', gain: -1, max: o.throws.pitch, tau: 0.52 }],
    });
  }
  surfaces.push({
    name: 'fin', pos: [-0.432 * l, 0.106 * l, 0], chord: [1, 0, 0], span: [0, -1, 0],
    area: 0.021 * l ** 2, foil: foil(1.4, 22, 0.018),
    controls: o.rudder === false ? [] : [{ input: 'yaw', gain: -1, max: o.throws.yaw, tau: 0.55 }],
  });
  const def = {
    name: o.name, bodyLength: l, mass, inertia: [0.036 * span ** 2, 0.071 * l ** 2, 0.045 * l ** 2].map(v => v * mass),
    parasite: { x: o.dragArea, y: 0.05 * l ** 2, z: 0.082 * l ** 2 },
    surfaces, rootLE: le, rootChord: root, wingArea: area, wingSpan: span, wingAspectRatio: ar, downwashGain: 0.9, bodyVolume: 0.007 * l ** 3,
    // Approximate fan thrust with the existing RPM and axial speed curve.
    // Stators straighten the exhaust. No slipstream on the control surfaces.
    motor: {
      edf: true, kv: fan.kv, escAmps: fan.escAmps, staticThrust: fan.thrust, pitchSpeed: fan.jetSpeed, spoolTime: fan.spool,
      torqueFactor: 0, maxRpm: fan.rpm, blades: fan.blades, position: [-0.18 * l, 0, 0],
      discArea: Math.PI * (fan.diameter / 2) ** 2,
    },
    battery: o.battery, cruiseThrottle: o.cruiseThrottle, trim: {}, tricycle: !o.handLaunch, handLaunch: o.handLaunch, contacts,
    assist: {
      rateGain: { roll: 0.055, pitch: 0.065, yaw: 0.05 }, refSpeed: 16,
      maxBank: 45 * rad, maxPitch: 25 * rad, levelGain: { roll: 1.5, pitch: 1.6 },
    },
  };
  const geometry = { ...o, le, y, tailY, nose, wheels: contacts.filter(c => c.type === 'wheel') };
  const views = { span, cockpit: [0.18 * l, 0.115 * l, 0], pod: [0, 0.12 * l, 0], chase: { back: 2.7 * l, up: 0.8 * l } };
  return { id: o.id, name: o.name, summary: o.summary, batteryPresets: o.batteryPresets, defaultAssist: 'off', def, geometry, views };
}
