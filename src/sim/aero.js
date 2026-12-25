// Airfoil / lifting-surface coefficients.
//
// Each surface uses a linear lift curve up to the stall, then blends smoothly
// into flat-plate behaviour so the model stays sane at any angle of attack
// (spins, tail slides, flying backwards after a crash...).

const TWO_PI = Math.PI * 2;

/** 3D lift-curve slope (per radian) from aspect ratio (Helmbold-ish). */
export function liftSlope(aspectRatio) {
  const ar = aspectRatio;
  return (TWO_PI * ar) / (2 + Math.sqrt(4 + ar * ar));
}

function wrap(alpha) {
  let a = alpha;
  if (a > Math.PI) a -= TWO_PI * Math.ceil((a - Math.PI) / TWO_PI);
  if (a < -Math.PI) a += TWO_PI * Math.ceil((-Math.PI - a) / TWO_PI);
  return a;
}

/**
 * How separated the flow is at `alpha` in steady conditions: 0 = attached,
 * 1 = fully stalled (flat plate). `shift` moves the stall angle (radians):
 * negative for where separated flow reattaches.
 * Stall transition width: ~1° (abrupt) by default; slotted/slatted wings
 * stall later and more gently.
 */
export function stallBlend(alpha, p, shift = 0) {
  const aLin = wrap(alpha) - p.alpha0;
  const width = p.stallWidth ?? 0.018;
  const over = Math.abs(aLin) - (p.alphaStall + shift) - 1.5 * width;
  return 1 / (1 + Math.exp(-over / width));
}

// Preserve the small-angle slope. At higher loading a low-Re foam
// section progressively loses lift slope as the boundary layer thickens.
// Use the same polar for the retained peak through stall and recovery.
function attachedLift(p, incidence) {
  const cl = p.cla * incidence;
  if (!p.liftLimit || Math.abs(cl) <= .35) return cl;
  const range = p.liftLimit - .35;
  return Math.sign(cl) * (.35 + range * Math.tanh((Math.abs(cl) - .35) / range));
}

/**
 * Lift and drag coefficients at angle of attack `alpha` (radians, any value).
 * @param {number} alpha
 * @param {object} p  { cla, alpha0, alphaStall, cd0, ar, e, stallWidth?, stallDrop?, liftLimit? }
 * @param {number} [separation]  the flow's state (0..1) when it lags the
 *   angle of attack (stall hysteresis, see Aircraft); else the steady value
 * @param {number} [shift] local Reynolds correction to the knee, radians
 * @returns {{cl:number, cd:number, stalled:number}} stalled: 0..1 blend factor
 */
export function coefficients(alpha, p, separation, shift = 0) {
  const a = wrap(alpha);
  const aLin = a - p.alpha0;
  // Stall blend: 0 = attached flow, 1 = fully separated (flat plate).
  const sigma = separation ?? stallBlend(alpha, p, shift);

  const clLin = attachedLift(p, aLin);
  const s = Math.sin(a);
  const c = Math.cos(a);
  // Deep-stall lift of a finite wing (flat plate, reduced for aspect ratio):
  // peaks around 0.75 at 45°, below a normal wing's maximum lift.
  const clPlate = 0.75 * 2 * s * c;
  const cdPlate = 0.05 + 1.9 * s * s;

  // Past the stall a real wing keeps most of its lift for a few degrees and
  // loses it progressively (a rounded peak), rather than dropping straight to
  // flat-plate values. `stallDrop` is the fraction of peak lift lost per radian
  // beyond the stall angle (≈3%/degree by default; less for slatted wings).
  let clPost = clPlate;
  if (Math.abs(a) < Math.PI / 2) {
    // During reattachment separation can still be high at low incidence.
    // Taper the retained lift to zero instead of flipping from +CLmax to
    // -CLmax as a stalled panel crosses its zero-lift angle.
    const knee = p.alphaStall + shift;
    const clPeak = attachedLift(p, knee);
    const past = Math.max(0, Math.abs(aLin) - knee);
    const retained = clPeak * Math.max(0, 1 - (p.stallDrop ?? 1.6) * past);
    const reattach = Math.max(0.001, knee - (p.stallHysteresis ?? 0));
    const fraction = Math.min(1, Math.abs(aLin) / reattach);
    clPost = Math.sign(aLin) * Math.max(Math.abs(clPlate), retained) * fraction * fraction * (3 - 2 * fraction);
  }
  // Lingering separation cannot augment lift on the way out of a stall.
  if (p.recoveryAngle && Math.abs(clPost) > Math.abs(clLin)) clPost = clLin;
  // Swept delta: normal force from leading-edge suction rolling up
  // into a vortex. Project into lift and drag, fading with breakdown.
  const vortex = p.vortexGain && c > 0 ? p.vortexGain * s * Math.abs(s) * (1 - sigma) ** 2 : 0;
  const cl = (1 - sigma) * clLin + sigma * clPost + vortex * c;
  const cdInduced = (clLin * clLin) / (Math.PI * p.e * p.ar);
  const cd = (1 - sigma) * (p.cd0 + cdInduced) + sigma * cdPlate + vortex * s;
  // cdInduced: the induced-drag part of cd (ground effect scales it).
  return { cl, cd, stalled: sigma, cdInduced: (1 - sigma) * cdInduced };
}
