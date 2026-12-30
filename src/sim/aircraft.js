// Rigid-body flight model built from individual lifting surfaces.
//
// Every wing segment, tail surface and fin is evaluated separately using the
// local airflow it sees (including rotation, prop wash and downwash), so
// stability, damping, adverse yaw, tip stalls and spins emerge naturally
// rather than being scripted.

import { Vector3, Quaternion } from 'three';
import { propDynamics, addPropMoments, addSwirl } from './propEffects.js';
import { driveParameters, driveStep } from './drive.js';
import { petrolState } from './petrol.js';
import { servoSpec, linkServos, moveServos, loadedTravel } from './servos.js';
import { prepareAirframe, flexWings, tailLoss, bodyForces } from './airframe.js';
import { wingFlow, buffet } from './wingFlow.js';
import { coefficients, liftSlope } from './aero.js';
import { Obstacles } from './obstacles.js';
import { prepareHydro, findWater, dryOff, waterForces, restOnWater } from './hydro.js';

const RHO = 1.225;
const G = 9.81;
// Far beyond what any of the models can do: only a numerical blow-up gets here.
const MAX_SPEED = 120; // m/s
const MAX_SPIN = 60; // rad/s
const FLOWN_ON = 1.5; // s in the clear after a knock: it's flying on
const AXES = ['roll', 'pitch', 'yaw'];
const PARTS = { wheelL: 'Left wheel', wheelR: 'Right wheel', tailwheel: 'Tail wheel', wingL: 'Left wing', wingR: 'Right wing', tail: 'Tail', fin: 'Fin', nose: 'Nose', prop: 'Prop', canopy: 'Canopy' };
// Extra profile drag per rad² of aileron deflection, [trailing edge down, up].
const AILERON_DRAG = [0.08, 0.015];

const _v = new Vector3();
const _yAxis = new Vector3(0, 1, 0);
const _windCG = new Vector3();
const _sp = new Vector3();
const _sw = new Vector3();
const _w = new Vector3();
const _u = new Vector3();
const _up = new Vector3();
const _lift = new Vector3();
const _f = new Vector3();
const _m = new Vector3();
const _r = new Vector3();
const _q = new Quaternion();
const _qi = new Quaternion();
const _n = new Vector3();
const _vt = new Vector3();
const _tmp = new Vector3();
const _cp = new Vector3();
const _fw = new Vector3();
const _sf = new Vector3();
// Drag of snow on the airframe ploughing through it (N per m² of surface,
// per m deep, per (m/s)²-ish: F = K · area · depth · v · (v + 3)): a wing tip
// dragging in the snow slows the model and swings it round (a brush, a
// newton or two; not a cartwheel).
const SNOW_PLOUGH = 15;
// Points this near a wheel or skid (m) ride on the snow with it (their
// friction is the contact's own), not through it.
const SNOW_RIDE = 0.12;

/**
 * Which breakable part a contact / collision point belongs to: prop, wingL,
 * wingR, tail, wheelL, wheelR or canopy (null for the fuselage itself).
 */
/**
 * How solid the branch is in this half metre of a tree: 0 for just leaves and
 * twigs (most of it), else 0.3-0.55. By place, so a tree is always the same.
 */
export function branchAt(x, y, z) {
  const h = Math.sin(Math.floor(x * 2) * 127.1 + Math.floor(y * 2) * 311.7 + Math.floor(z * 2) * 74.7) * 43758.5453;
  const r = h - Math.floor(h);
  return r < 0.45 ? 0.3 + (r / 0.45) * 0.25 : 0;
}

export function partOf(name) {
  if (name === 'prop-low' || name === 'nose') return 'prop';
  if (/^(wheel|float)-L/.test(name)) return 'wheelL'; // (its undercarriage, whatever it stands on)
  if (/^(wheel|float)-R/.test(name)) return 'wheelR';
  if (/fin-top|tail-end|skid|tail-wheel|stab-tip/.test(name)) return 'tail';
  if (/cabin-top|upper-centre|wing-top/.test(name)) return 'canopy';
  if (/tip-L|-L\d-le$/.test(name)) return 'wingL';
  if (/tip-R|-R\d-le$/.test(name)) return 'wingR';
  return null;
}

function vec(a) {
  return new Vector3(a[0], a[1], a[2]);
}

export class Aircraft {
  /**
   * @param {object} def   aircraft definition (see se5a.js)
   * @param {object} env   { ground: { heightAt(x,z), normalAt(x,z,out) }, wind: { at(pos,t,out) },
   *                       water: { at(x,z,out) } (src/sim/water.js), obstacles }
   */
  constructor(def, env) {
    this.def = def;
    this.env = env;
    this.mass = def.mass;
    this.inertia = vec(def.inertia);

    this.surfaces = def.surfaces.map((s) => {
      const chord = vec(s.chord).normalize();
      const span = vec(s.span).normalize();
      // Orthonormalise chord against span.
      chord.addScaledVector(span, -chord.dot(span)).normalize();
      const normal = new Vector3().crossVectors(span, chord).normalize();
      return { ...s, pos: vec(s.pos), chord, span, normal, flow: new Vector3(), alpha: 0, cl: 0, load: 0, stalled: 0, sep: null, deflection: 0 };
    });
    // Wingspan for ground effect: given by the definition, else estimated from
    // the outermost wing panel.
    const wingZ = this.surfaces.filter((s) => s.wing).map((s) => Math.abs(s.pos.z));
    this.wingSpan = def.wingSpan || (wingZ.length ? 2.3 * Math.max(...wingZ) : 1);
    this.groundEffect = 0; // telemetry: 0 = none .. 1 = full
    this.contacts = def.contacts.map((c) => ({ ...c, pos: vec(c.pos), load: 0, rimSpeed: 0, onGround: false, part: partOf(c.name) }));
    // (Nothing to come off there on a model with no separate canopy.)
    if (def.canopy === false) for (const c of this.contacts) if (c.part === 'canopy') c.part = null;
    // A knock on the nose breaks a prop that's on it, not one behind the wing
    // or a fan inside the body.
    for (const c of this.contacts) {
      if (c.name === 'nose' && (def.motor.edf || def.motor.position[0] < c.pos.x - 0.1)) c.part = null;
    }
    // Parts that can break off: lifting surfaces know which part they're on.
    for (const s of this.surfaces) {
      s.part = s.wing ? (s.pos.z < 0 ? 'wingL' : 'wingR') : /^stab|^fin/.test(s.name) ? 'tail' : null;
    }
    prepareAirframe(this);
    this.broken = new Set();
    this.damage = {};
    this.breakEvents = []; // drained by the renderer to spawn debris
    this.drive = driveParameters(def);
    this.motorTemp = this.escTemp = 20;
    this.motorPos = vec(def.motor.position);
    // Average the slipstream over a strip at its height. Use the tuned
    // disc area and motor position, without mutating shared definitions.
    for (const s of this.surfaces) {
      if (!s.washSpan) continue;
      const reach = Math.sqrt(Math.max(0, def.motor.discArea / Math.PI - (s.pos.y - this.motorPos.y) ** 2));
      const inner = Math.abs(s.pos.z) - s.washSpan / 2;
      s.propwash *= Math.max(0, Math.min(1, (reach - inner) / s.washSpan));
    }
    this.propEffects = false;
    this.wingOverstress = false;
    this.loads = new FlightLoads();
    this.propDynamics = propDynamics(def.motor);

    // Points checked against obstacles (trees, buildings...): every ground
    // contact plus the leading edge of each wing panel, so a wing can't slice
    // through a trunk between its tip and the fuselage.
    this.collisionPoints = [...this.contacts];
    // The prop's disc: its middle and points round the rim. (The lowest one is
    // a contact already, and holds the nose up.)
    this.propTips = [];
    const low = this.contacts.find((c) => c.type === 'prop');
    if (low) {
      const r = Math.max(0, def.motor.position[1] - low.pos.y);
      for (const [y, z] of [[0, 0], [1, 0], [0.7, 0.7], [0.7, -0.7], [0, 1], [0, -1], [-0.7, 0.7], [-0.7, -0.7]]) {
        this.propTips.push(new Vector3(low.pos.x, def.motor.position[1] + y * r, (def.motor.position[2] ?? 0) + z * r));
      }
    }
    for (const s of this.surfaces) {
      if (!s.wing) continue;
      const le = s.pos.clone().addScaledVector(s.chord, 0.25 * (s.chordLen || 0));
      this.collisionPoints.push({ name: `${s.name}-le`, pos: le, type: 'hard', crashSpeed: 3.5, part: s.part });
    }
    this.reach = Math.max(...this.collisionPoints.map((c) => c.pos.length())) + 0.5;
    this._near = [];
    this.inFoliage = false;

    // State
    this.windNow = new Vector3(); // where it is, at the last step
    prepareHydro(this);
    this.position = new Vector3();
    this.velocity = new Vector3();
    this.orientation = new Quaternion();
    this.omega = new Vector3(); // body frame rad/s

    this.controls = { roll: 0, pitch: 0, yaw: 0, throttle: 0 };
    /** Control positions actually sent to the servos (after flight assist). */
    this.command = { roll: 0, pitch: 0, yaw: 0 };
    this.servo = { roll: 0, pitch: 0, yaw: 0, flap: 0 };
    /** Flap switch, 0 (up) .. 1 (full), on a model with def.flaps. */
    this.flaps = 0;
    const spec = servoSpec(def);
    this.servoRate = 4000 / spec.ms; // ±15° horn motion, time specified per 60°
    this.servoLoad = { roll: 0, pitch: 0, yaw: 0, flap: 0 };
    this.links = linkServos(this.surfaces, spec);
    /** 'off' | 'as3x' (rate damping) | 'safe' (self-levelling with angle limits) */
    this.assistMode = def.assist ? 'as3x' : 'off';
    this.throttleActual = 0;
    this.thrust = 0;
    this.propWash = 0;
    this.rpm = 0;
    this.motorRpm = 0;
    this.time = 0;
    this.rollingPower = 0;

    // (A petrol model's def.battery is its tank: capacity and used are in ml.)
    this.battery = { used: 0, voltage: def.battery.cells * 4.2, current: 0 };
    /** A petrol engine's state (src/sim/petrol.js), or null: electric. */
    this.engine = def.engine ? petrolState(def) : null;

    this.crashed = false;
    this.crashReason = '';
    this.touched = -1; // when it last hit or rested on anything (this.time)
    this.propBroken = false;
    /** What's been damaged, oldest first, one for each part: { part, text, at (this.time), severity }. */
    this.notices = [];
    /**
     * Things hit, for their sounds (src/audio/engine.js takes them):
     * { kind, speed (m/s) }, kind: 'ground' | 'wheel' | 'wood' | 'hard' |
     * 'metal' | 'twigs' | 'water' | 'crunch' (a part breaking) | 'prop' (a prop strike).
     */
    this.impacts = [];
    this._impactAt = {};
    /** How fast it's pushing through leaves and twigs (m/s), for the rustle. */
    this.foliageSpeed = 0;
    /** In the pilot's hand before a hand launch: { pos, q } or null. */
    this.held = null;
    /** Towed on a cord from the tail (the insect net, src/sim/net.js), or null. */
    this.tow = null;

    // Telemetry (updated each step)
    this.airspeed = 0;
    this.alpha = 0;
    this.beta = 0;
    this.wingCL = 0;
    this.wingStall = 0; // area-weighted stall fraction of the wing, 0..1
    this.onGround = false;
    this.lastForces = { aero: new Vector3(), moment: new Vector3() };
  }

  /** The flap switch's next position: up, half, full, then up again. */
  cycleFlaps() {
    const steps = this.def.flaps?.steps;
    if (!steps) return;
    this.flaps = steps[(steps.indexOf(this.flaps) + 1) % steps.length];
  }

  /** The flap switch at 0 (up) .. 1 (full): the nearest position these flaps have. */
  setFlaps(at) {
    const steps = this.def.flaps?.steps;
    if (steps) this.flaps = steps.reduce((a, b) => (Math.abs(b - at) < Math.abs(a - at) ? b : a));
  }

  /** Place the aircraft at rest on the ground in its three-point attitude. */
  resetOnGround(x, z, headingRad = 0) {
    // On floats, over water: floating.
    const W = this.def.floats && this.env.water?.at(x, z);
    if (W && this.env.ground.heightAt(x, z) < W.level - 0.12) {
      this.#resetCommon();
      const { y, pitch } = restOnWater(this, W.level);
      this.orientation.setFromAxisAngle(_yAxis, headingRad).multiply(_q.setFromAxisAngle(new Vector3(0, 0, 1), pitch));
      this.position.set(x, y, z);
      this.velocity.set(W.flowX, 0, W.flowZ);
      this.onGround = true;
      return;
    }
    // Main wheels = front-most gear contact; tail = rear-most (skid or tail wheel).
    const gear = this.contacts.filter((c) => c.type === 'wheel' || c.type === 'skid');
    const wheel = gear.reduce((a, b) => (b.pos.x > a.pos.x ? b : a));
    const skid = gear.reduce((a, b) => (b.pos.x < a.pos.x ? b : a));
    const pitch = Math.atan2(skid.pos.y - wheel.pos.y, wheel.pos.x - skid.pos.x);
    this.#resetCommon();
    const qYaw = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), headingRad);
    const qPitch = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), pitch);
    this.orientation.copy(qYaw).multiply(qPitch);
    const g = this.env.ground.heightAt(x, z);
    // Lift so the wheels just touch.
    const w = wheel.pos.clone().applyQuaternion(this.orientation);
    this.position.set(x, g - w.y + 0.002, z);
  }

  /**
   * Held by the pilot at shoulder height, nose up a little, ready for a hand
   * launch (def.handLaunch). The model stays in the hand while the motor
   * spools up and is thrown once the throttle reaches handLaunch.throttle.
   */
  resetHandLaunch(x, z, headingRad = 0) {
    const h = this.def.handLaunch;
    this.#resetCommon();
    const qYaw = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), headingRad);
    const qPitch = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), h.pitch);
    this.orientation.copy(qYaw).multiply(qPitch);
    this.position.set(x, this.env.ground.heightAt(x, z) + h.height, z);
    this.held = { pos: this.position.clone(), q: this.orientation.clone() };
  }

  /**
   * Before a hand launch: turn (radians, about the vertical) and step
   * (metres along the ground) with the model in your hand, to aim it
   * clear of trees. The ground's height is followed.
   */
  moveHeld(turn, dx, dz) {
    if (!this.held) return;
    _q.setFromAxisAngle(_yAxis, turn);
    this.held.q.premultiply(_q);
    const p = this.held.pos;
    const above = p.y - this.env.ground.heightAt(p.x, p.z);
    p.x += dx;
    p.z += dz;
    p.y = this.env.ground.heightAt(p.x, p.z) + above;
    this.position.copy(p);
    this.orientation.copy(this.held.q);
  }

  /** Start in the air, wings level, flying at `speed` m/s. */
  resetInAir(pos, headingRad, speed) {
    this.#resetCommon();
    this.orientation.setFromAxisAngle(new Vector3(0, 1, 0), headingRad);
    this.position.copy(pos);
    this.velocity.set(speed, 0, 0).applyQuaternion(this.orientation);
    this.throttleActual = 0.5;
    if (this.engine) this.engine.n = (0.7 * this.def.motor.maxRpm) / 60;
  }

  #resetCommon() {
    this.velocity.set(0, 0, 0);
    this.omega.set(0, 0, 0);
    this.throttleActual = 0;
    this.crashed = false;
    this.crashReason = '';
    this.propBroken = false;
    this.onGround = false;
    dryOff(this);
    this.waves = null;
    this.wetFor = 0;
    for (const c of this.contacts) {
      c.onGround = false;
      c.depth = c.load = c.rimSpeed = c.toe = 0;
    }
    this.wingCL = this.wingStall = 0;
    this.loads.reset();
    this.flex.fill(0);
    flexWings(this, 0, 0, 0);
    this.broken.clear();
    this.damage = {};
    this.notices.length = 0;
    this.touched = -1;
    for (const c of this.collisionPoints) c.cell = null;
    this.breakEvents.length = 0;
    this.impacts.length = 0;
    this._impactAt = {};
    for (const axis of AXES) this.servo[axis] = this.servoLoad[axis] = 0;
    // The flaps stay where the switch is.
    this.servo.flap = this.def.flaps ? this.flaps : 0;
    this.servoLoad.flap = 0;
    this.motorTemp = this.escTemp = 20;
    this.battery.used = 0;
    if (this.engine) {
      this.engine = petrolState(this.def);
      this.mass = this.def.mass; // (its tank full again)
    }
    this.battery.restFrac = 1;
    this.battery.current = 0;
    this.battery.voltage = this.def.battery.cells * 4.2;
    this.time = 0;
    this.rollingPower = 0;
    this.held = null;
    for (const s of this.surfaces) {
      s.blanket = s.wakeLoss = 0;
      s.pressure = 0;
      s.flow.set(0, 0, 0);
      s.damage = 0;
      s.sep = null;
      s.stalled = s.buffet = s.reynolds = 0;
      s.load = 0;
      s.deflection = 0;
    }
  }

  /** Something hit (for its sound): one of a kind every 0.12 s at most. */
  #impact(kind, speed) {
    if (this.impacts.length > 12 || this.time - (this._impactAt[kind] ?? -1) < 0.12) return;
    this._impactAt[kind] = this.time;
    this.impacts.push({ kind, speed });
  }

  crash(reason) {
    if (this.crashed && !this.flyingOn) return;
    this.crashed = true;
    this.crashReason = reason;
    this.touched = this.time;
  }

  /**
   * Is it still flying after what was called a crash (clipping a branch,
   * say)? In the clear for a while, both wings and the tail on, and not just
   * falling.
   */
  get flyingOn() {
    return this.crashed && !this.onGround && !this.onWater && this.time - this.touched > FLOWN_ON
      && !['wingL', 'wingR', 'tail'].some((p) => this.broken.has(p))
      && this.airspeed > 5 && this.velocity.y > -0.5 * this.airspeed;
  }

  /** Not a crash after all, if it's flying on: so the next one counts. */
  flyOn() {
    if (!this.flyingOn) return;
    this.crashed = false;
    this.crashReason = '';
  }

  /** Something was damaged: told once for each part, and again when it gets much worse. */
  #notice(part, text, severity) {
    const k = this.notices.findIndex((n) => n.part === part);
    if (k >= 0) {
      if (severity < this.notices[k].severity + 0.25) return;
      this.notices.splice(k, 1);
    }
    this.notices.push({ part, text, at: this.time, severity });
  }

  // Estimate permanent damage from the normal impact energy relative to
  // failure. Keep the worst strike per side so multiple contact points and
  // repeated solver steps cannot multiply the damage from one impact.
  #strike(c, speed) {
    const onset = 0.65;
    if ((this.crashed && !this.flyingOn) || !c.crashSpeed || speed <= onset * c.crashSpeed) return;
    const ratio = speed / c.crashSpeed;
    this.setDamage(c.part, (ratio * ratio - onset ** 2) / (1 - onset ** 2));
  }

  setDamage(part, severity, why = '') {
    // A negative wing value records a downward bend. The aerodynamic
    // penalty depends on magnitude, independent of the direction.
    if (!(Math.abs(severity) > Math.abs(this.damage[part] ?? 0))) return;
    const amount = Math.min(1, Math.abs(severity));
    if (part === 'wheelL' || part === 'wheelR') {
      // Bent main leg: the wheel toes in and scrubs sideways on rollout.
      const wheel = this.contacts.find(c => c.part === part);
      if (!wheel) return;
      wheel.toe = Math.sign(wheel.pos.z) * amount * 10 * Math.PI / 180;
    } else if (part === 'wingL' || part === 'wingR') {
      for (const s of this.surfaces) {
        if (s.part === part) s.damage = amount;
      }
    } else return;
    this.damage[part] = Math.sign(severity) * amount;
    this.#notice(part, `${this.#partName(part)} ${part.startsWith('wing') && !why ? 'damaged' : 'bent'}${why}`, amount);
  }

  /**
   * A hard hit at a contact point: break the part it belongs to (and the prop
   * too on a very hard one). Each part breaks once; a broken wing or tail
   * stops producing lift, a broken wheel no longer holds the model up.
   */
  breakAt(contact, impactSpeed) {
    this.#detach(contact.part, impactSpeed);
    if (impactSpeed > 2.5 * (contact.crashSpeed || 3)) this.#detach('prop', impactSpeed);
  }

  /** The turning blades met something: that's the end of the prop. */
  #propHit(speed) {
    if (this.broken.has('prop')) return;
    this.propBroken = true;
    this.#detach('prop', Math.max(3, speed));
  }

  get #propTurning() {
    return !this.propBroken && (this.throttleActual > 0.05 || this.motorRpm > 500);
  }

  /** Part of the airframe going through a tree at `speed`: is there a branch? */
  #branch(c, x, y, z, speed) {
    const cell = `${Math.floor(x * 2)},${Math.floor(y * 2)},${Math.floor(z * 2)}`;
    if (c.cell === cell) return; // (met this one already)
    c.cell = cell;
    const ratio = (speed * branchAt(x, y, z)) / (c.crashSpeed || 3);
    if (ratio > 1) this.breakAt(c, speed * 0.5);
    else if (ratio > 0.65) this.setDamage(c.part, (ratio * ratio - 0.65 ** 2) / (1 - 0.65 ** 2));
  }

  #detach(part, speed) {
    if (!part || this.broken.has(part)) return;
    this.broken.add(part);
    this.#notice(part, `${this.#partName(part)} ${part === 'prop' ? 'broken' : 'broken off'}`, 2);
    if (part === 'prop') this.propBroken = true;
    this.breakEvents.push({ part, speed });
    this.#impact(part === 'prop' ? 'prop' : 'crunch', speed);
  }

  #partName(part) {
    const name = PARTS[part] ?? 'Part';
    return this.def.floats ? name.replace('wheel', 'float') : name;
  }

  #overload(part, ratio, moment) {
    // Progressive permanent deformation between yield and failure. Use
    // peak damage, so a held load is independent of physics step count.
    if (ratio <= 1) return;
    if (ratio >= 1.5) {
      this.crash(part === 'wingL' ? 'Left wing overstress' : 'Right wing overstress');
      this.#detach(part, 4);
    } else {
      this.setDamage(part, Math.sign(moment) * (ratio - 1) / 0.5, ': too much G');
    }
  }

  /** Advance the simulation by `dt` seconds using fixed sub-steps. */
  update(dt, substep = 1 / 600) {
    const n = Math.max(1, Math.ceil(dt / substep));
    const h = dt / n;
    findWater(this, dt);
    for (let i = 0; i < n; i++) this.step(h);
  }

  step(dt) {
    const def = this.def;
    this.time += dt;
    const q = this.orientation;
    _qi.copy(q).invert();

    // --- Air-relative velocity in body frame -----------------------------
    const W = this.env.wind;
    const agl = W ? this.position.y - this.env.ground.heightAt(this.position.x, this.position.z) : 0;
    const wind = W ? W.at(this.position, this.time, _tmp, agl) : _tmp.set(0, 0, 0);
    _windCG.copy(wind);
    this.windNow.copy(wind);
    _v.copy(this.velocity).sub(wind).applyQuaternion(_qi); // body-frame air velocity
    const vAxial = Math.max(0, _v.x);
    this.airspeed = _v.length();
    this.alpha = Math.atan2(-_v.y, Math.max(0.001, _v.x));
    this.beta = Math.atan2(_v.z, Math.max(0.001, _v.x));

    driveStep(this, _v, dt);
    const thrust = this.thrust;
    // Momentum theory: fully developed slipstream velocity increment.
    this.propWash = Math.sqrt(vAxial * vAxial + (2 * Math.max(0, thrust)) / (RHO * def.motor.discArea)) - vAxial;

    _f.set(0, 0, 0);
    _m.set(0, 0, 0);

    // Thrust force and reaction torque.
    // Thrust line, with optional down- and right-thrust angles (radians).
    const dn = def.motor.downThrust || 0;
    const rt = def.motor.rightThrust || 0;
    _tmp.set(Math.cos(dn) * Math.cos(rt), -Math.sin(dn), Math.cos(dn) * Math.sin(rt)).multiplyScalar(thrust);
    _f.add(_tmp);
    _r.copy(this.motorPos);
    _m.add(_tmp.cross(_r).negate()); // r × F
    _m.x -= Math.max(0, thrust) * def.motor.torqueFactor;

    if (this.propEffects && !def.motor.edf && !this.propBroken) {
      addPropMoments(_m, this.propDynamics, this.rpm, thrust, _v, this.omega);
    }

    // --- Aerodynamic surfaces --------------------------------------------
    // Ground effect: within about a wingspan of the ground the wing's
    // downwash and tip vortices are blocked. McCormick's factor
    // phi = (16h/b)^2 / (1 + (16h/b)^2) scales induced drag and the downwash
    // at the tail, and the wing behaves as if its aspect ratio were AR/phi
    // (steeper lift curve). h = each panel's height above the terrain.
    let phiSum = 0;
    let activeArea = 0;
    for (const s of this.surfaces) {
      if (!s.wing) continue;
      s.detached = this.broken.has(s.part);
      if (s.detached) continue;
      // Read both wings before evaluating either so panel order cannot
      // change the biplane wake. The aft wing sees the stronger deficit.
      if (s.interference) s.wakeLoss = s.interference * this.surfaces[s.partnerIndex].stalled;
      _cp.copy(s.pos).applyQuaternion(q).add(this.position);
      const h = Math.max(0.01, _cp.y - this.env.ground.heightAt(_cp.x, _cp.z));
      const x = (16 * h) / this.wingSpan;
      // Only the component of downwash normal to the ground is blocked.
      // Fade out in knife-edge flight, retaining the effect when inverted.
      const vertical = _tmp.copy(s.normal).applyQuaternion(q).y;
      s.ge = 1 - vertical * vertical / (1 + x * x);
      phiSum += s.ge * s.area;
      activeArea += s.area;
    }
    const phiWing = activeArea ? phiSum / activeArea : 1;
    this.groundEffect = 1 - phiWing;
    // Downwash at the tail from the previous wing CL (reduced near the ground).
    const downwash = (phiWing * def.downwashGain * 2 * this.wingCL) / (Math.PI * def.wingAspectRatio);
    let wingLift = 0;
    let wingArea = 0;
    let wingStall = 0;
    let leftMoment = 0, rightMoment = 0;
    const command = this.#assist(this.command);
    const c = this.servo;
    // Sample once per panel so a shared linkage feels the whole control
    // surface, including asymmetric gusts, on this same physics step.
    for (const s of this.surfaces) {
      s.load = 0;
      if (s.part && this.broken.has(s.part)) continue; // broken off
      // Panel velocity through the air = V + ω × r
      _u.crossVectors(this.omega, s.pos).add(_v);
      if (W) {
        // The air here can differ from the air at the CG (eddies behind
        // trees): one wing in a gust, the other not.
        _sp.copy(s.pos).applyQuaternion(q);
        const ay = agl + _sp.y;
        _sp.add(this.position);
        W.at(_sp, this.time, _sw, ay);
        _sw.sub(_windCG).applyQuaternion(_qi);
        _u.sub(_sw);
      }
      if (s.sources && !s.wake) s.wakeLoss = tailLoss(s, _u, downwash, (s.propwash || 0) * this.propWash, dt);
      if (s.propwash) {
        _u.x += this.propWash * s.propwash;
        if (this.propEffects && !def.motor.edf && !this.propBroken) addSwirl(_u, s, this.motorPos, this.propDynamics.radius, this.propWash);
      }
      // Remove spanwise flow
      s.flow.copy(_u).addScaledVector(s.span, -_u.dot(s.span));
      s.speed2 = s.flow.lengthSq();
      const deficit = s.wake ? s.wake * Math.min(1, 2 * this.wingStall) : (s.wakeLoss ?? 0);
      s.pressure = .5 * RHO * s.speed2 * (1 - deficit);
    }
    moveServos(this, command, dt);
    for (const s of this.surfaces) {
      if (s.part && this.broken.has(s.part)) continue;
      const speed2 = s.speed2;
      _up.copy(s.flow);
      let alpha = Math.atan2(-_up.dot(s.normal), _up.dot(s.chord));
      if (s.wing) alpha += s.twist;
      if (s.downwash) alpha -= downwash;
      let defl = 0;
      let dAlpha = 0;
      for (const ctl of s.controls) {
        const input = c[ctl.input] || 0;
        defl += input * ctl.gain * ctl.max;
        dAlpha += input * ctl.gain * ctl.max * ctl.tau;
      }
      // Mixed surfaces (elevons) can't move past the servo's travel.
      if (s.maxDeflection && Math.abs(defl) > s.maxDeflection) {
        const k = s.maxDeflection / Math.abs(defl);
        defl *= k;
        dAlpha *= k;
      }
      // A damaged wing can bind the aileron or elevon linkage.
      if (s.damage) {
        const travelLeft = 1 - 0.6 * s.damage;
        defl *= travelLeft;
        dAlpha *= travelLeft;
      }
      if (s.link) {
        const ratio = loadedTravel(s, defl, this.servoLoad);
        dAlpha *= ratio;
        defl *= ratio;
      }
      s.deflection = defl;
      // A plain flap turns the air less and less for each extra degree.
      if (s.flap) dAlpha *= 1 - 0.5 * Math.min(1, Math.abs(defl));
      if (speed2 < 1e-6) {
        s.sep = null;
        s.stalled = s.buffet = s.reynolds = 0;
        continue;
      }
      // A separated trailing edge redirects less air. Keep the physical
      // deflection for drag and the visual hinge. Use the preceding step
      // to avoid a feedback loop within this force evaluation.
      if (s.wing && s.controls.length && s.stalled > .3) dAlpha *= 1 - .65 * ((s.stalled - .3) / .7) ** 2;
      alpha += dAlpha;
      const speed = Math.sqrt(speed2);
      // Flaps raise the most lift a wing can make by about as much as they add
      // below the stall. (By itself the flapped part would let go a few
      // degrees early, but the wing beside it holds it up; this way the whole
      // wing peaks a degree lower, with a fifth more lift at full flap.)
      const flapLift = s.flap ? dAlpha : 0;
      const shift = s.wing ? wingFlow(s, alpha - flapLift, speed, dt) + flapLift : 0;
      const co = coefficients(alpha, s.foil, s.wing ? s.stalled : undefined, shift);
      s.alpha = alpha;
      s.buffet = s.wing ? buffet(s, this.time, this.wingSpan) : 0;
      let cl = co.cl * (1 + s.buffet);
      // Control deflection adds a little profile drag; an aileron deflected
      // down (into the wing's pressure side) much more than one deflected up,
      // which is where most of a model's adverse yaw comes from.
      const aileron = s.wing && s.controls.length > 0 && s.controls.every((ct) => ct.input === 'roll');
      // s.aileronDrag: [down, up] for a model with differential ailerons
      // (less down-going travel: less adverse yaw).
      const ad = s.aileronDrag ?? AILERON_DRAG;
      let cd = co.cd + (aileron ? (defl > 0 ? ad[0] : ad[1]) : 0.04) * defl * defl;
      if (s.flap) cd += 0.16 * Math.sin(defl) ** 2; // (plain flap, a fifth of the chord)
      if (s.wing && s.ge < 0.999) {
        const ar = s.foil.ar;
        cl *= liftSlope(ar / s.ge) / liftSlope(ar);
        cd -= co.cdInduced * (1 - s.ge);
      }
      // Additional profile loss at high section lift in loaded turns.
      // Fade with separation as the flat-plate drag takes over.
      if (s.wing) cd += .035 * Math.max(0, Math.abs(cl) - .75) ** 2 * (1 - s.stalled);
      if (s.damage) {
        // Concentrate the loss of effective lifting area towards the tip.
        const loss = s.damage * Math.min(1, 2 * Math.abs(s.pos.z) / this.wingSpan);
        cl *= 1 - 0.35 * loss;
        cd += 0.06 * loss;
      }
      s.cl = cl;
      s.stalled = co.stalled;
      const qa = s.pressure * s.area;
      _lift.crossVectors(s.span, _up).normalize();
      const invSpeed = 1 / speed;
      _tmp.copy(_lift).multiplyScalar(cl * qa).addScaledVector(_up, -cd * qa * invSpeed);
      _f.add(_tmp);
      // As a surface stalls its centre of pressure moves aft, from the quarter
      // chord towards mid-chord: the nose-down pitch break at the stall.
      if (s.chordLen) {
        _cp.copy(s.pos).addScaledVector(s.chord, -0.25 * s.chordLen * co.stalled);
        _m.add(_r.crossVectors(_cp, _tmp));
        // The camber a flap adds carries its lift further aft: nose down.
        if (s.flap) _m.z -= 0.2 * s.foil.cla * dAlpha * (1 - co.stalled) * qa * s.chordLen;
      } else {
        _m.add(_r.crossVectors(s.pos, _tmp));
      }
      if (s.wing) {
        s.load = _tmp.y; // signed body-up force in newtons
        if (s.pos.z < 0) leftMoment -= s.load * s.pos.z;
        else rightMoment += s.load * s.pos.z;
        wingLift += cl * s.area;
        wingArea += s.area;
        wingStall += co.stalled * s.area;
      }
    }
    flexWings(this, leftMoment, rightMoment, dt);
    this.wingCL = wingArea > 0 ? wingLift / wingArea : 0;
    this.wingStall = wingArea > 0 ? wingStall / wingArea : 0;

    // Parasite drag (per axis, quadratic).
    const p = def.parasite;
    // Extra form drag from exposed details and compliant foam at high
    // dynamic pressure. Estimated onset in Pa for streamlined jets and
    // exposed props. Independent of battery weight and motor tuning.
    const onset = def.motor.edf ? 200 : 140;
    const rise = Math.max(0, .5 * RHO * _v.x ** 2 - onset);
    const form = 1 + .32 * rise / (rise + 2 * onset);
    _f.x -= 0.5 * RHO * p.x * form * _v.x * Math.abs(_v.x);
    bodyForces(this, _v, _f, _m, RHO);

    // Small extra rotational damping for unmodelled structure.
    _m.addScaledVector(this.omega, -0.004);

    this.lastForces.aero.copy(_f);
    this.lastForces.moment.copy(_m);

    // --- Convert to world, add gravity and ground --------------------------
    const fWorld = _fw.copy(_f).applyQuaternion(q);
    fWorld.y -= this.mass * G;
    this.#groundContacts(fWorld, _m, q, _qi, dt);
    if (this.water) this.#inWater(waterForces(this, fWorld, _m, q, _qi, dt), dt);
    else if (this.onWater || this.propInWater) dryOff(this);
    this.#snowDrag(fWorld, _m, q, _qi);
    if (this.env.obstacles) this.#obstacleContacts(fWorld, _m, q, _qi);
    // Anything towed on a cord (the insect net, src/sim/net.js) pulls on the tail.
    if (this.tow) this.tow.step(this, dt, fWorld, _m, q, _qi);

    // An accelerometer measures specific force along body up. Remove
    // gravity before projection, retaining gear, thrust and tow forces.
    const up = _tmp.copy(_yAxis).applyQuaternion(q);
    const normalG = this.held ? up.y : fWorld.dot(up) / (this.mass * G) + up.y;
    const down = this.crashed && !this.flyingOn;
    const flying = !this.held && !this.onGround && !down;
    if (!down) this.loads.update(dt, normalG, leftMoment, rightMoment, def.wingStrength, flying);
    if (flying && this.wingOverstress) {
      this.#overload('wingL', this.loads.left, this.loads.leftMoment);
      this.#overload('wingR', this.loads.right, this.loads.rightMoment);
    }

    // --- Integrate (semi-implicit Euler) ----------------------------------
    this.velocity.addScaledVector(fWorld, dt / this.mass);
    this.position.addScaledVector(this.velocity, dt);

    const I = this.inertia;
    const w = this.omega;
    // Euler's equations: I ω̇ = M − ω × (I ω)
    _w.set(I.x * w.x, I.y * w.y, I.z * w.z);
    _tmp.crossVectors(w, _w);
    w.x += ((_m.x - _tmp.x) / I.x) * dt;
    w.y += ((_m.y - _tmp.y) / I.y) * dt;
    w.z += ((_m.z - _tmp.z) / I.z) * dt;

    // Safety net: a model started with its wheels buried, or wedged between
    // the ground and a tree, can be shot out by huge contact forces; never let
    // that run away (speeds of 1e30 also hang the obstacle lookups).
    if (!(this.velocity.lengthSq() < MAX_SPEED * MAX_SPEED)) {
      if (Number.isFinite(this.velocity.lengthSq())) this.velocity.setLength(MAX_SPEED);
      else this.velocity.set(0, 0, 0);
    }
    if (!(w.lengthSq() < MAX_SPIN * MAX_SPIN)) {
      if (Number.isFinite(w.lengthSq())) w.setLength(MAX_SPIN);
      else w.set(0, 0, 0);
    }

    _q.set(w.x * dt * 0.5, w.y * dt * 0.5, w.z * dt * 0.5, 0);
    _q.premultiply(q); // q * (ω dt / 2)
    q.set(q.x + _q.x, q.y + _q.y, q.z + _q.z, q.w + _q.w).normalize();

    // A petrol engine ticking over pulls: it's held by the tail until the
    // throttle is opened (src/sim/petrol.js).
    if (this.engine?.minded && this.onGround && !this.crashed) {
      this.velocity.x = this.velocity.z = 0;
      this.omega.y = 0;
    }

    // Still in the pilot's hand: only the motor runs. Throw it, along the
    // nose, once the throttle is up.
    if (this.held) {
      this.position.copy(this.held.pos);
      this.velocity.set(0, 0, 0);
      this.omega.set(0, 0, 0);
      q.copy(this.held.q);
      if (this.throttleActual >= def.handLaunch.throttle - 0.005) { // (it only creeps up to the stick)
        this.held = null;
        this.velocity.set(def.handLaunch.speed, 0, 0).applyQuaternion(q);
      }
    }
  }

  /** What being in the water means: a splash, a wetting, a capsize. */
  #inWater(state, dt) {
    if (!state) return;
    if (this.onWater) this.onGround = true;
    const level = this.water.level;
    // Parts going in hard: water's as good as solid at speed.
    for (const c of this.contacts) {
      _r.copy(c.pos).applyQuaternion(this.orientation);
      const wet = this.position.y + _r.y < level;
      if (wet && !c.wet && !(c.part && this.broken.has(c.part))) {
        _w.copy(this.omega).applyQuaternion(this.orientation);
        const vn = -_vt.crossVectors(_w, _r).add(this.velocity).y;
        const speed = this.velocity.length();
        if (vn > 0.35) this.#impact('water', vn + 0.15 * speed);
        const float = c.part === 'wheelL' || c.part === 'wheelR';
        // (Flat on, or a part caught at speed.)
        const hit = float ? vn : Math.max(vn, 0.3 * speed);
        if (c.type !== 'prop' && c.crashSpeed && hit > 1.15 * c.crashSpeed) {
          this.crash(float ? 'Landed too hard on the water' : `Hit the water (${c.name})`);
          this.breakAt(c, hit);
        }
      }
      c.wet = wet;
    }
    if (state.prop && this.#propTurning && this.velocity.length() > 5) this.#propHit(this.velocity.length());
    // In it, rather than on it.
    const swamped = this.def.floats ? state.up < 0.35 && state.n > 2 : state.n > 2;
    this.wetFor = swamped ? this.wetFor + dt : 0;
    if (this.wetFor > (this.def.floats ? 0.6 : 0.15)) this.crash(this.def.floats ? 'Capsized' : 'In the water');
  }

  /** Mix stick inputs with gyro/attitude feedback, like AS3X+ and SAFE Select. */
  #assist(out) {
    const c = this.controls;
    const a = this.def.assist;
    // Transmitter trims (set once, like trimming on a first flight).
    const trim = this.def.trim || {};
    out.roll = c.roll + (trim.roll || 0);
    const pitch = c.pitch;
    out.pitch = (this.def.pitchExpo ? pitch * (1 - this.def.pitchExpo * (1 - pitch * pitch)) : pitch) + (trim.pitch || 0);
    // Optional transmitter mix above cruise. SAFE commands pitch directly
    // below, so its attitude controller remains in charge in that mode.
    if (this.def.powerPitchMix) {
      const cruise = this.def.cruiseThrottle ?? 0.5;
      if (cruise < 1 && c.throttle > cruise) {
        out.pitch += this.def.powerPitchMix * (c.throttle - cruise) / (1 - cruise);
      }
    }
    if (this.def.flaps?.elevator) out.pitch -= this.def.flaps.elevator * this.servo.flap;
    out.yaw = c.yaw + (trim.yaw || 0);
    // (Still working after a crash: the receiver has power too.)
    if (!a || this.assistMode === 'off') return out;
    // Surface authority grows with V², so gains fall with 1/V².
    const v = Math.max(6, this.airspeed);
    const gs = Math.min(3, (a.refSpeed / v) ** 2);
    const w = this.omega;
    const g = a.rateGain;
    if (this.assistMode === 'safe') {
      // Stick commands an attitude; the controller flies to it.
      const q = this.orientation;
      _r.set(1, 0, 0).applyQuaternion(q);
      const pitch = Math.asin(Math.max(-1, Math.min(1, _r.y)));
      _r.set(0, 0, 1).applyQuaternion(q);
      _tmp.set(0, 1, 0).applyQuaternion(q);
      const roll = Math.atan2(-_r.y, _tmp.y);
      const rollErr = c.roll * a.maxBank - roll;
      const pitchErr = c.pitch * a.maxPitch - pitch;
      out.roll = (a.levelGain.roll * rollErr - 2.5 * g.roll * w.x) * gs + (trim.roll || 0);
      out.pitch = (a.levelGain.pitch * pitchErr - 2.5 * g.pitch * w.z) * gs;
    } else {
      // Rate damping, backed off as the pilot moves the stick.
      out.roll -= g.roll * w.x * gs * (1 - 0.6 * Math.abs(c.roll));
      out.pitch -= g.pitch * w.z * gs * (1 - 0.6 * Math.abs(c.pitch));
    }
    // Yaw: ω_y > 0 is yawing left, so add it (right rudder opposes).
    out.yaw += g.yaw * w.y * gs * (1 - 0.6 * Math.abs(c.yaw));
    out.roll = Math.max(-1, Math.min(1, out.roll));
    out.pitch = Math.max(-1, Math.min(1, out.pitch));
    out.yaw = Math.max(-1, Math.min(1, out.yaw));
    return out;
  }

  /**
   * Collisions with obstacles. Solids (trunks, buildings, poles, fence) push
   * back like the ground, with friction, and crash the model on a hard enough
   * impact. Foliage is soft: it drags strongly on any point inside it, so a
   * fast hit is a crash and a slow one leaves the model caught in the branches.
   */
  #obstacleContacts(fWorld, mBody, q, qi) {
    // Quick checks first: the grid finds shapes nearby, then whole-aircraft
    // bounding sphere against each shape's; only those left get the
    // point-by-point test.
    const near = this.env.obstacles.near(this.position.x, this.position.z, this.reach, this._near);
    this.inFoliage = false;
    this.foliageSpeed = 0;
    const P = this.position;
    let n = 0;
    for (const s of near) {
      const b = s.bound;
      if (!b || Math.hypot(P.x - b.x, P.y - b.y, P.z - b.z) < b.r + this.reach) near[n++] = s;
    }
    near.length = n;
    if (!near.length) return;
    const kSolid = 2000 * this.mass;
    const cSolid = 40 * this.mass;
    const cFoliage = 3 * this.mass; // N per (m/s) per point inside the foliage
    // Blades into anything at all: leaves, twigs, a trunk, a wall.
    if (this.#propTurning) this.#propInto(near, q);
    for (const c of this.collisionPoints) {
      if (c.part && c.part !== 'prop' && this.broken.has(c.part)) continue; // broken off
      _r.copy(c.pos).applyQuaternion(q);
      const px = this.position.x + _r.x;
      const py = this.position.y + _r.y;
      const pz = this.position.z + _r.z;
      for (const s of near) {
        const hit = Obstacles.test(s, px, py, pz);
        if (!hit) continue;
        // Point velocity (world) = v + (q ω) × r
        _w.copy(this.omega).applyQuaternion(q);
        _vt.crossVectors(_w, _r).add(this.velocity);
        if (hit.soft) {
          // Bare twigs (sparse, out of leaf) hold less, and a faster model
          // gets through them before they bring it down.
          const sparse = hit.sparse ?? 0;
          this.inFoliage = true;
          this.touched = this.time;
          this.foliageSpeed = Math.max(this.foliageSpeed, _vt.length());
          if (c.type === 'prop' && this.#propTurning) this.#propHit(_vt.length());
          if (_vt.length() > 4) this.#branch(c, px, py, pz, _vt.length());
          if (_vt.length() > 4 * (1 + 1.5 * sparse)) {
            if (!this.crashed) this.#impact('twigs', _vt.length());
            this.crash(`Flew into ${s.name}`);
          }
          _f.copy(_vt).multiplyScalar(-cFoliage * (1 - 0.6 * sparse));
        } else {
          this.touched = this.time;
          _n.set(hit.nx, hit.ny, hit.nz);
          const vn = _vt.dot(_n);
          // (Its sound: wood, metal or anything else hard.)
          if (-vn > 0.6) this.#impact(/tree|trunk/.test(s.name) ? 'wood' : /fence|car|container|pole|gazebo|windsock/.test(s.name) ? 'metal' : 'hard', -vn);
          if (c.type === 'prop' && this.motorRpm > 500) {
            if (!this.propBroken) this.#impact('prop', Math.max(3, -vn));
            this.propBroken = true;
            this.crash(`Prop hit ${s.name}`);
            this.breakAt(c, Math.max(-vn, 1));
          } else if (-vn > (c.crashSpeed ?? 3)) {
            this.crash(`Hit ${s.name}`);
            this.breakAt(c, -vn);
          } else this.#strike(c, -vn);
          const fn = Math.max(0, kSolid * Math.min(hit.depth, 0.1) - cSolid * vn);
          _f.copy(_n).multiplyScalar(fn);
          // Friction along the surface.
          _vt.addScaledVector(_n, -vn);
          const vtLen = _vt.length();
          if (vtLen > 1e-5) _f.addScaledVector(_vt, (-0.6 * fn * Math.tanh(vtLen / 0.2)) / vtLen);
        }
        fWorld.add(_f);
        _tmp.copy(_f).applyQuaternion(qi);
        mBody.add(_tmp.crossVectors(c.pos, _tmp));
      }
    }
  }

  /** The rest of the prop's disc against the obstacles nearby. */
  #propInto(near, q) {
    for (const tip of this.propTips) {
      _r.copy(tip).applyQuaternion(q).add(this.position);
      for (const s of near) {
        const hit = Obstacles.test(s, _r.x, _r.y, _r.z);
        if (!hit) continue;
        const speed = this.velocity.length();
        this.#propHit(speed);
        if (!hit.soft || speed > 4) this.crash(`Prop hit ${s.name}`);
        return;
      }
    }
  }

  #groundContacts(fWorld, mBody, q, qi, dt) {
    this.rollingPower = 0;
    const ground = this.env.ground;
    // Nose down, on its side or upside down, other parts of the prop's disc
    // reach the ground first.
    if (this.#propTurning && this.position.y - ground.heightAt(this.position.x, this.position.z) < this.reach) {
      for (const tip of this.propTips) {
        _r.copy(tip).applyQuaternion(q).add(this.position);
        if (_r.y > ground.heightAt(_r.x, _r.z)) continue;
        const speed = this.velocity.length();
        this.#propHit(speed);
        if (speed > 2 || this.throttleActual > 0.3) this.crash('Prop strike');
        break;
      }
    }
    let any = false;
    for (const c of this.contacts) {
      if (c.part && c.part !== 'prop' && this.broken.has(c.part)) {
        c.load = 0;
        c.onGround = false;
        continue;
      }
      _r.copy(c.pos).applyQuaternion(q); // world-frame lever arm
      const px = this.position.x + _r.x;
      const py = this.position.y + _r.y;
      const pz = this.position.z + _r.z;
      // Small wheels drop into dips and hit bumps harder (bumpScale > 1).
      const h = ground.bumpAt && c.bumpScale
        ? ground.baseHeightAt(px, pz) + ground.bumpAt(px, pz, c.bumpScale)
        : ground.heightAt(px, pz);
      const depth = h - py;
      const was = c.onGround;
      c.onGround = depth > 0;
      c.depth = Math.max(0, depth); // spring compression, for the 3D model
      if (!c.onGround) {
        // Bearing drag lets a wheel coast through a bounce or after lift-off.
        if (c.rimSpeed) {
          c.rimSpeed *= Math.exp(-dt / 2);
          if (Math.abs(c.rimSpeed) < 0.01) c.rimSpeed = 0;
        }
        c.load = 0;
        continue;
      }
      any = true;
      ground.normalAt(px, pz, _n);
      // Point velocity (world) = v + (q ω) × r
      _w.copy(this.omega).applyQuaternion(q);
      _vt.crossVectors(_w, _r).add(this.velocity);
      const vn = _vt.dot(_n);
      // Its sound, as it touches down (a tyre's bump, or the airframe's thud).
      if (!was && -vn > 0.7 && c.type !== 'prop') this.#impact(c.type === 'wheel' ? 'wheel' : 'ground', -vn);

      // Crash detection on impact speed.
      if (c.type === 'prop') {
        if (this.throttleActual > 0.05 || this.motorRpm > 500) {
          if (!this.propBroken) this.#impact('prop', Math.max(3, -vn));
          this.propBroken = true;
          if (this.velocity.length() > 2 || this.throttleActual > 0.3) {
            this.crash('Prop strike');
            this.breakAt(c, -vn);
          }
        }
      } else if (-vn > c.crashSpeed) {
        this.crash(c.type === 'wheel' ? 'Undercarriage collapsed' : `Hit the ground (${c.name})`);
        this.breakAt(c, -vn);
      } else if (!was) this.#strike(c, -vn);

      const kSpring = c.k ?? 4000;
      // Foam tyres dissipate more energy on hard compression. Leave small
      // runway bumps and the gear's rebound damping at their nominal rates.
      const compression = c.type === 'wheel' ? Math.max(0, Math.min(2, -vn - 0.3)) : 0;
      const damp = (c.c ?? 50) * (1 + 0.35 * compression);
      // Wheels and skids give a few centimetres; airframe points (wing tips,
      // tail) only about a centimetre before stiffening, so they don't sink in.
      const soft = c.type === 'hard' || c.type === 'prop' ? 0.01 : 0.05;
      let fn = kSpring * Math.min(depth, soft) - damp * vn;
      if (depth > soft) fn += 30000 * (depth - soft);
      if (fn < 0) fn = 0;
      c.load = fn;

      _f.copy(_n).multiplyScalar(fn);

      // Friction in the ground plane.
      _vt.addScaledVector(_n, -vn); // tangential velocity
      const vtLen = _vt.length();
      if (c.type === 'wheel') {
        // Rolling direction = body x projected on ground. A steerable wheel
        // (tail wheel linked to the rudder) turns with the yaw servo: right
        // rudder points it left, so the tail swings left and the nose right.
        const steer = c.steer ? this.servo.yaw * c.steer : (c.toe || 0);
        _u.set(Math.cos(steer), 0, -Math.sin(steer)).applyQuaternion(q);
        _u.addScaledVector(_n, -_u.dot(_n)).normalize();
        _lift.crossVectors(_n, _u); // lateral
        const vRoll = _vt.dot(_u);
        const vLat = _vt.dot(_lift);
        // Rolling resistance from the surface (scaled for the wheel: big soft
        // wheels roll over grass more easily), with stiction near standstill.
        const surf = ground.surfaceAt ? ground.surfaceAt(px, pz) : null;
        const muRoll0 = (surf ? surf.roll : 0.035) * (c.rollScale ?? 1);
        const muRoll = (muRoll0 + 0.4 * Math.abs(c.toe || 0)) * (1 + (surf ? surf.stiction : 0) * Math.exp(-Math.abs(vRoll) / 0.4));
        // Work in rim speed (m/s). I/r² for a foam disc is half its mass.
        // Estimate each main wheel at 1.5% of flying weight, less for the
        // nose or tail wheel. Limit the impulse to reach rolling in one step.
        const rotatingMass = this.mass * (c.steer ? 0.003 : 0.0075);
        const grip = (surf?.grip ?? 0.7) * fn;
        const match = dt > 0 ? (vRoll - c.rimSpeed) * rotatingMass / dt : 0;
        const spinForce = Math.max(-grip, Math.min(grip, match));
        const fRoll = -muRoll * fn * Math.tanh(vRoll / 0.03);
        this.rollingPower -= fRoll * vRoll; // watts dissipated by tyres, for rolling noise
        // Tyre side force builds with slip angle (the angle between where the
        // wheel points and where it is going) and saturates around 10-15°,
        // rather than gripping fully at the slightest sideways motion. At a
        // standstill it still resists sideways sliding.
        const slip = Math.atan2(vLat, Math.abs(vRoll) + 0.3);
        // Spin-up and sideways scrub share a friction circle. Rolling
        // resistance above comes from deformation of the tyre and ground.
        const lateral = -grip * Math.tanh(slip / 0.2);
        const demand = Math.sqrt(spinForce * spinForce + lateral * lateral);
        const scale = demand > grip ? grip / demand : 1;
        const traction = spinForce * scale;
        c.rimSpeed += traction * dt / rotatingMass;
        _f.addScaledVector(_u, fRoll - traction).addScaledVector(_lift, lateral * scale);
      } else if (c.muLat !== undefined) {
        // Tail skid: slides forwards but digs into the grass sideways, which
        // keeps a skid-equipped tail-dragger straight until the tail lifts.
        // A steerable skid (linked to the rudder) turns like a tail wheel.
        const skidSteer = c.steer ? this.servo.yaw * c.steer : 0;
        _u.set(Math.cos(skidSteer), 0, -Math.sin(skidSteer)).applyQuaternion(q);
        _u.addScaledVector(_n, -_u.dot(_n)).normalize();
        _lift.crossVectors(_n, _u);
        const vAlong = _vt.dot(_u);
        const vSide = _vt.dot(_lift);
        const under = ground.surfaceAt ? ground.surfaceAt(px, pz) : null;
        const skidDrag = under ? under.drag : 1;
        _f.addScaledVector(_u, -(c.mu ?? 0.4) * skidDrag * fn * Math.tanh(vAlong / 0.1));
        _f.addScaledVector(_lift, -c.muLat * ((under?.grip ?? 0.7) / 0.7) * fn * Math.tanh(vSide / 0.05));
      } else if (vtLen > 1e-5) {
        const mu = (c.mu ?? 0.6) * (ground.surfaceAt ? ground.surfaceAt(px, pz).drag : 1);
        _f.addScaledVector(_vt, (-mu * fn * Math.tanh(vtLen / 0.2)) / vtLen);
      }

      fWorld.add(_f);
      // Moment in body frame: r_body × F_body
      _tmp.copy(_f).applyQuaternion(qi);
      mBody.add(_tmp.crossVectors(c.pos, _tmp));
    }
    this.onGround = any;
    if (any) this.touched = this.time;
  }

  /**
   * Points over the airframe's surface (body frame, each with its share of
   * the surface area, m²: src/world/snowTracks.js setModel), for drag in
   * lying snow. Those by a wheel or skid are left out: the model rides on
   * the snow there (the contact's own friction).
   * @param {{ p: Vector3, area: number }[]} samples
   */
  setSnowPoints(samples) {
    this.snowSamples = samples;
    const riders = this.contacts.filter((c) => c.type === 'wheel' || c.type === 'skid');
    this.snowPts = samples.filter((s) => !riders.some((c) => c.pos.distanceTo(s.p) < SNOW_RIDE));
    this.snowRadius = this.snowPts.reduce((r, s) => Math.max(r, s.p.length()), 0);
  }

  /** Snow ploughed by any part of the airframe down in it (this.snowDepth, m deep). */
  #snowDrag(fWorld, mBody, q, qi) {
    const depth = this.snowDepth;
    if (!(depth > 0) || !this.snowPts?.length) return;
    const ground = this.env.ground;
    const hAt = ground.baseHeightAt ?? ground.heightAt;
    // Nowhere near: nothing to do.
    if (this.position.y - hAt(this.position.x, this.position.z) > this.snowRadius + depth + 0.5) return;
    _w.copy(this.omega).applyQuaternion(q);
    for (const s of this.snowPts) {
      if (s.part && this.broken.has(s.part)) continue;
      _r.copy(s.p).applyQuaternion(q);
      const px = this.position.x + _r.x;
      const pz = this.position.z + _r.z;
      const under = Math.min(depth, hAt(px, pz) + depth - (this.position.y + _r.y));
      if (under <= 0) continue;
      _vt.crossVectors(_w, _r).add(this.velocity);
      const v = _vt.length();
      if (v < 1e-4) continue;
      _sf.copy(_vt).multiplyScalar(-SNOW_PLOUGH * s.area * under * (v + 3));
      fWorld.add(_sf);
      _tmp.copy(_sf).applyQuaternion(qi);
      mBody.add(_tmp.crossVectors(s.p, _tmp));
    }
  }

  /** Euler angles for display: { heading, pitch, roll } in radians. */
  attitude() {
    const fwd = new Vector3(1, 0, 0).applyQuaternion(this.orientation);
    const up = new Vector3(0, 1, 0).applyQuaternion(this.orientation);
    const right = new Vector3(0, 0, 1).applyQuaternion(this.orientation);
    const pitch = Math.asin(Math.max(-1, Math.min(1, fwd.y)));
    const heading = Math.atan2(fwd.z, fwd.x); // 0 = +x, positive towards +z
    const roll = Math.atan2(-right.y, up.y);
    return { heading, pitch, roll };
  }
}

// Signed normal acceleration and per-wing root moments (N m). Smooth
// over 40 ms to suppress isolated solver spikes. Contacts are handled
// separately by the impact model and do not count towards peak flight G.
class FlightLoads {
  constructor() { this.reset(); }

  reset() {
    this.g = this.peakG = 0;
    this.airborne = false;
    this.leftMoment = this.rightMoment = 0;
    this.left = this.right = 0;
  }

  update(dt, normalG, left, right, strength, flying) {
    const k = -Math.expm1(-dt / 0.04);
    // Do not carry a touchdown impulse into the airborne peak on a bounce.
    if (flying && !this.airborne) this.g = 0;
    this.airborne = flying;
    this.g += k * (normalG - this.g);
    if (!flying) {
      this.leftMoment = this.rightMoment = this.left = this.right = 0;
      return;
    }
    if (Math.abs(this.g) > Math.abs(this.peakG)) this.peakG = this.g;
    if (!strength) return;
    this.leftMoment += k * (left - this.leftMoment);
    this.rightMoment += k * (right - this.rightMoment);
    this.left = Math.abs(this.leftMoment) / (this.leftMoment < 0 ? strength.negative : strength.positive);
    this.right = Math.abs(this.rightMoment) / (this.rightMoment < 0 ? strength.negative : strength.positive);
  }
}
