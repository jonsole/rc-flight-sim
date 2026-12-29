// Original 900 mm electric aerobat. SI units. Performance and inertia
// are design estimates. Share the 900 mm taildragger's gear and power setup.
import { buildBuschtrottel } from './buschtrottel.js';
import { liftSlope } from '../sim/aero.js';

const rad = Math.PI / 180;
export function buildKestrel(o) {
  const { def, views } = buildBuschtrottel({
    ...o, mount: 'low', fullSpanAilerons: true, lowTail: true,
    tailIncidence: 0.9 * rad, tail: 'square', rollTrim: 0,
  });
  const geometry = { nose: 0.235, wingY: -0.012, tailY: 0.01, wheelRadius: 0.032 };
  def.inertia = [0.009, 0.019, 0.012];
  def.tipTwist = .035; // Estimated stiffer aerobatic wing, radians at full bend.
  def.parasite = { x: 0.008, y: 0.03, z: 0.045 };
  def.motor.downThrust = 2.5 * rad;
  def.bodyVolume = 0.0075;
  def.motor.torqueFactor = 0.0016;
  // Less wing-to-tail incidence difference gives a faster neutral trim.
  def.cruiseThrottle = 0.70;
  // Preserve fine control near centre with the large 3D elevator.
  def.pitchExpo = 0.7;
  // Linear taper from 260 to 180 mm. The aileron hinges stay straight.
  def.wingArea = 0.9 * 0.22;
  def.wingAspectRatio = 0.9 ** 2 / def.wingArea;
  for (const s of def.surfaces) {
    if (s.wing) {
      const z = Math.abs(s.pos[2]);
      const chord = 0.26 - 0.08 * z / 0.45;
      s.chordLen = chord;
      s.pos[0] = 0.08 - 0.035 * z / 0.45 - chord / 4;
      s.pos[1] = geometry.wingY;
      s.span = [0, Math.sign(s.pos[2]) * Math.sin(2.6 * rad), Math.cos(2.6 * rad)];
      s.area = chord * 0.41 / 3;
      s.foil = { cla: liftSlope(def.wingAspectRatio), alpha0: 0, alphaStall: 16 * rad,
        stallWidth: 0.032, cd0: 0.022, ar: def.wingAspectRatio, e: 0.84 };
      // Inner ailerons in the prop stream retain roll authority in a
      // hover. Outer panels buffet independently in high-alpha flight.
      const t = z / .45;
      s.foil.alphaStall += (.45 - .95 * t) * rad;
      s.foil.rock = .055 * t;
      s.washSpan = .41 / 3;
      s.propwash = 1;
    } else if (s.name.startsWith('stab')) {
      s.pos = [-0.39, geometry.tailY, Math.sign(s.pos[2]) * 0.1];
      s.area = 0.029;
      // The elevator occupies about half the tail chord. Estimate its
      // effectiveness at 70% of an all-moving tail at full travel.
      s.controls[0].tau = 0.70;
      s.propwash = 0.85;
    } else if (s.name === 'fin') {
      s.area = 0.026;
      s.pos = [-0.435, 0.065, 0];
      s.controls[0].max = o.throws.rudder;
    } else if (s.name === 'fuselage-side') {
      // Side force from the deep fuselage supports knife-edge flight.
      s.area = 0.078;
      s.foil = { ...s.foil, cla: liftSlope(.35), stallWidth: .05, stallDrop: .9 };
    }
  }
  for (const c of def.contacts) {
    if (c.name.startsWith('wheel-')) c.pos[1] = -0.176;
    if (c.name.startsWith('wing-tip')) {
      c.pos[1] = geometry.wingY;
      c.pos[0] = c.name.endsWith('le') ? 0.045 : c.name.endsWith('te') ? -0.135 : -0.045;
    }
    if (c.name === 'wing-top') c.pos[1] = 0.005;
    if (c.name === 'cabin-top') c.pos = [-0.085, 0.123, 0];
    if (c.name === 'fin-top') c.pos = [-0.465, 0.165, 0];
    if (c.name.startsWith('stab-tip')) c.pos[1] = geometry.tailY;
  }
  views.cockpit = [-0.065, 0.096, 0];
  views.pod = [0.12, 0.079, 0];
  return { id: o.id, name: o.name, summary: o.summary, defaultAssist: 'off', def, views, geometry };
}
