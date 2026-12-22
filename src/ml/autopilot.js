// A classic autopilot for flying a precise path: through hoops, under the
// limbo bar, round pylons (src/ml/challengeGuides.js). The "fly" network
// flies loosely from point to point (a few metres off in height, 10° or so
// off in heading): fine for circuits, not for a hoop 2.5 m across. This
// flies the way a pilot does it: aims along the line, banks to turn onto it,
// holds the height with the elevator and the speed with the throttle.
//
//   line, circle or point (guide)  ->  heading, climb angle, speed wanted
//     -> bank and pitch rate  ->  roll and pitch rates  ->  sticks
//
// The rates go to the sticks as the aerobatics' rate controller does
// (src/ml/rates.js: feed-forward from the model's full-stick rates plus a
// correction), then on through the same smoothing as the networks' (a
// person's thumbs). Output in the networks' action form (src/ml/policy.js
// toControls).
import { rateLimits } from './rates.js';

const G = 9.81;
const deg = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export const AUTOPILOT = {
  maxBank: 50 * deg, // steepest bank it turns with
  turnGain: 1, // rad/s of turn per radian off heading
  rollGain: 4, // rad/s of roll rate per radian off the bank wanted
  heightGain: 0.6, // m/s of climb per metre off the height wanted
  maxClimb: 14 * deg,
  maxDive: 12 * deg,
  pathGain: 4, // rad/s of pitch rate per radian off the climb angle wanted
  pathI: 2, // and per radian-second (holds the trim)
  speedGain: 0.12, // throttle per m/s off the speed wanted
  speedI: 0.05,
  yawGain: 3, // rudder per radian of sideslip (turns coordinated: no skid or slip)
};

/**
 * Gentle flying (cmd.gentle: circuits, take-off and landing): as a pilot
 * flies a circuit, smooth curves round the sky. Banks at most 30°, rolled
 * into and out of slowly.
 */
export const GENTLE = { maxBank: 30 * deg, rollGain: 2, maxRollRate: 0.7 };

export class PathAutopilot {
  constructor(def, vCruise) {
    this.def = def;
    this.vCruise = vCruise;
    this.limits = rateLimits(def, vCruise);
    const hasRudder = def.surfaces.some((s) => s.controls.some((c) => c.input === 'yaw'));
    this.kp = hasRudder ? 1 : 0; // (as RateController: elevons saturate with the correction)
    // Rudder to keep the turns coordinated: with ailerons and a separate
    // rudder (not the EasyStar, whose roll stick is its rudder).
    const ailerons = def.surfaces.some((s) => s.controls.some((c) => c.input === 'roll') && !s.controls.some((c) => c.input === 'yaw' || c.input === 'pitch'));
    this.coordinate = hasRudder && ailerons;
    // Rolled with the rudder (the EasyStar): slow to answer, through the
    // dihedral, so gently, without the rate correction (it overdrove the stick).
    this.rudderRoll = def.surfaces.some((s) => s.controls.some((c) => c.input === 'roll') && s.controls.some((c) => c.input === 'yaw'));
    this.reset();
  }

  reset() {
    this.iPath = 0;
    this.iSpeed = 0;
  }

  /**
   * Sticks for the guide's command `cmd` (see AiPilot #steer): `out`
   * [roll, pitch, yaw, throttle] in -1..1. `groundY(x, z)` for the lowest
   * it may go (cmd.minAgl, default 3 m).
   */
  act(ac, cmd, groundY, dt, out) {
    const K = AUTOPILOT;
    const p = ac.position;
    const v = ac.velocity;
    const vh = Math.hypot(v.x, v.z) || 0.1;
    const V = Math.max(3, ac.airspeed);
    const track = Math.atan2(v.z, v.x);
    // Heading wanted: onto the line (closing at up to ~55°, sooner the
    // faster it goes), or straight at the point.
    let want;
    let ff = 0; // turn rate needed anyway (round a circle)
    const l = cmd.line;
    const o = cmd.circle;
    if (o) {
      // Round a circle (centre x, z, radius r; turn +1 right, -1 left):
      // along its tangent, closing on it.
      const rx = p.x - o.x;
      const rz = p.z - o.z;
      const dist = Math.hypot(rx, rz) || 1;
      const tangent = Math.atan2(o.turn * rx, -o.turn * rz); // (heading of (-turn rz, turn rx))
      const L1 = Math.max(8, 1.2 * vh);
      want = tangent + o.turn * Math.atan((dist - o.r) / L1);
      ff = (o.turn * vh) / o.r;
    } else if (l) {
      const lat = -(p.x - l.x) * l.dz + (p.z - l.z) * l.dx; // right of the line
      const L1 = Math.max(8, 1.2 * vh);
      want = Math.atan2(l.dz, l.dx) - Math.atan(lat / L1);
    } else {
      want = Math.atan2(cmd.z - p.z, cmd.x - p.x);
    }
    const turn = clamp(K.turnGain * wrap(want - track) + ff, -1.2, 1.2);
    const at = ac.attitude();
    // Slow: gentler turns (a steep turn near the stall drops a wing).
    const slow = clamp((V - 0.75 * this.vCruise) / (0.3 * this.vCruise), 0.3, 1);
    // Right down low, gentler still (a steep turn near the ground loses
    // height a pilot can't spare): from 60% of it below 2 m to all of it from
    // 6 m (the lowest hoops are 4-6 m up).
    const agl = p.y - groundY(p.x, p.z);
    const low = clamp(0.6 + (0.4 * (agl - 2)) / 4, 0.6, 1);
    const style = cmd.gentle ? GENTLE : K;
    const maxBank = (cmd.maxBank ?? style.maxBank) * Math.min(slow, low);
    const bank = clamp(Math.atan((V * turn) / G), -maxBank, maxBank);
    const maxRate = Math.min(0.8 * this.limits.roll, style.maxRollRate ?? Infinity);
    const rollRate = clamp(style.rollGain * (this.rudderRoll ? 0.5 : 1) * (bank - at.roll), -maxRate, maxRate);
    // Height: never below minAgl over the ground here or a little ahead.
    const ahead = 1.5 * vh;
    const floor = Math.max(groundY(p.x, p.z), groundY(p.x + (v.x / vh) * ahead, p.z + (v.z / vh) * ahead)) + (cmd.minAgl ?? 3);
    const y = Math.max(cmd.y, floor);
    let climb = clamp(Math.atan2(K.heightGain * (y - p.y), V), -(cmd.maxDive ?? K.maxDive), cmd.maxClimb ?? K.maxClimb);
    if (V < 0.8 * this.vCruise) climb = Math.min(climb, 0); // (slow: no climbing, get the speed back)
    // Or a sink rate to hold (m/s, the flare), whatever the height.
    if (cmd.sink != null) climb = Math.atan2(-cmd.sink, V);
    const gamma = Math.asin(clamp(v.y / Math.max(1, v.length()), -1, 1));
    const eg = climb - gamma;
    this.iPath = clamp(this.iPath + eg * dt, -0.3, 0.3);
    // Pitch rate: onto the climb angle, plus what a level turn needs (the
    // lift tilted with the bank: g tan(bank) / V turning, sin(bank) of it
    // about the wing's axis).
    const turnRate = (G * Math.tan(clamp(at.roll, -1.2, 1.2))) / V;
    const pitchRate = K.pathGain * eg + K.pathGain * K.pathI * this.iPath + turnRate * Math.sin(Math.abs(at.roll)) * (Math.cos(at.roll) > 0 ? 1 : -1);
    const L = this.limits;
    const w = ac.omega;
    out[0] = clamp((rollRate + (this.rudderRoll ? 0 : this.kp) * (rollRate - w.x)) / L.roll, -1, 1);
    out[1] = clamp((pitchRate + this.kp * (pitchRate - w.z)) / L.pitch, -1, 1);
    out[2] = this.coordinate ? clamp(K.yawGain * ac.beta, -0.6, 0.6) : 0;
    // Speed with the throttle (more to climb, less to descend).
    const speed = cmd.speed ?? this.vCruise;
    const es = speed - V;
    this.iSpeed = clamp(this.iSpeed + es * dt * K.speedI, -0.4, 0.4);
    const thr = cmd.throttle ?? clamp(0.5 + K.speedGain * es + this.iSpeed + 1.5 * climb, 0, 1);
    out[3] = 2 * thr - 1;
    return out;
  }
}
