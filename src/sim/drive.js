import { batteryDrive } from './battery.js';
import { petrolParameters, petrolStep } from './petrol.js';

// Static RPM and current are the reference point shared with tuning.
// h is the voltage headroom for unloading, relative to back EMF.
export function driveParameters(def) {
  if (def.engine) return petrolParameters(def);
  const { motor: m, battery: b } = def;
  const emf = m.maxRpm / m.kv;
  const headroom = m.kv && emf > 0 ? Math.max(.03, Math.min(.45, 3.95 * b.cells / emf - 1)) : .15;
  const resistance = m.resistance ?? (m.kv && emf > 0
    ? Math.max(.005, (3.95 * b.cells - emf) / b.maxCurrent - b.internalResistance) : .04);
  return { headroom, resistance };
}

// One thermal mass per component. Estimated losses and cooling, for
// telemetry only. No assumed thermal trip or automatic throttle limiting.
function updateHeat(ac, speed, dt) {
  const amps = ac.battery.current;
  const cooling = 1 + .045 * Math.min(60, speed) + .7 * ac.throttleActual;
  const power = ac.def.battery.cells * ac.def.battery.maxCurrent * 3.95;
  const size = Math.max(.3, power / 350);
  const motorLoss = amps * amps * ac.drive.resistance + .025 * amps * ac.battery.voltage;
  const escLoss = .006 * amps * amps + .009 * amps * ac.battery.voltage;
  ac.motorTemp += dt * (motorLoss / size - .29 * cooling * (ac.motorTemp - 20)) / 32;
  ac.escTemp += dt * (escLoss / size - .09 * cooling * (ac.escTemp - 20)) / 10;
}

export function driveStep(ac, velocity, dt) {
  if (ac.engine) {
    petrolStep(ac, velocity, dt);
    return;
  }
  const { motor: m, battery: pack } = ac.def;
  // A crash doesn't cut the power: the motor answers the throttle for as long
  // as it has a prop to turn and a battery to run on.
  const target = ac.propBroken || ac.propInWater || ac.battery.used >= pack.capacity ? 0 : ac.controls.throttle;
  const coast = target < ac.throttleActual;
  const tau = m.spoolTime * (coast ? (m.edf ? 1.35 : 1.12) : 1);
  ac.throttleActual += (target - ac.throttleActual) * -Math.expm1(-dt / tau);
  // Stop the exponential coast at the ESC deadband. The rotor can still windmill.
  if (target === 0 && ac.throttleActual < .001) ac.throttleActual = 0;
  const throttle = ac.propBroken || ac.propInWater ? 0 : ac.throttleActual;
  const axial = Math.max(0, velocity.x);
  const pitch = m.pitchSpeed;
  const advance = axial / Math.max(1, pitch * Math.pow(throttle, .75));
  // Approximate the fall in shaft torque at fixed RPM as the prop/fan
  // advances. Solve n = 1 + h(1 - load*n²) for the new RPM ratio n.
  const load = Math.max(.22, 1 - (m.edf ? .65 : .38) * advance * advance);
  const h = ac.drive.headroom;
  const n = 2 * (1 + h) / (1 + Math.sqrt(1 + 4 * h * load * (1 + h)));
  const rpm = n * batteryDrive(pack, ac.battery, throttle, dt, load * n * n);
  // Thrust falls off as it flies faster: in a straight line to nothing at
  // the pitch speed, unless the prop's own curve is known (m.advance): a real
  // one holds on better at first and pulls past its nominal pitch speed.
  const { zero = 1, curve = 1 } = m.advance ?? {};
  const slipping = rpm > 0 ? axial / (pitch * zero * rpm) : 0; // 1 = no thrust left
  const pull = rpm > 0 ? rpm * rpm * (1 - (slipping < 1 ? slipping ** curve : slipping)) : -axial / pitch * rpm;
  const powered = Math.max(-.1 * rpm, pull);
  // Off-axis approach to a duct reduces pressure recovery. Restrict
  // losses at low speed, where the fan draws its own inlet flow.
  const cross2 = velocity.y ** 2 + velocity.z ** 2;
  const loss = m.edf && powered > 0 ? .48 * cross2 / (cross2 + axial * axial + (.14 * pitch * rpm) ** 2) : 0;

  // A free rotor can overrun the motor in a dive. The duct's windmilling
  // loss is separate from powered inlet loss. No charge from freewheeling.
  const slip = m.edf ? .7 : .5;
  const wind = ac.propBroken ? 0 : slip * Math.max(0, axial - (m.edf ? 1.5 : 3)) / pitch;
  const overrun = Math.max(0, wind - rpm) / slip;
  const brake = (m.edf ? .24 : .12) * overrun ** 2;
  ac.motorRpm = rpm * m.maxRpm;
  ac.rpm = Math.max(rpm, wind) * m.maxRpm;
  ac.thrust = m.staticThrust * (powered * (1 - loss) - brake);
  updateHeat(ac, axial, dt);
}
