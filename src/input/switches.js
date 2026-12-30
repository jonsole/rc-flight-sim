// Transmitter switches, buttons and knobs: what each one does.
//
// A radio's switches reach the browser either as extra axes (EdgeTX/OpenTX:
// channels 5 to 8; a 3-position switch reads -1, 0, 1) or as buttons
// (channels 9 up; also gamepads). Either can be given any job here.

/**
 * The jobs. kind:
 *   'press'   something that happens once, when the switch goes on (key: the
 *             keyboard key that does the same)
 *   'follow'  goes with the switch's position: `levels` names them, up first.
 *             On a push button (mode 'press') each press gives the next one.
 *   'knob'    goes smoothly with a slider or knob, -1..1
 */
export const SWITCHES = {
  flaps: { label: 'Flaps', kind: 'follow', levels: ['Up', 'Half', 'Full'], key: 'KeyQ' },
  engine: { label: 'Start or stop engine (petrol)', kind: 'press', key: 'KeyE' },
  smoke: { label: 'Smoke', kind: 'follow', levels: ['Off', 'On'], key: 'KeyB' },
  throttleCut: { label: 'Throttle cut (motor off)', kind: 'follow', levels: ['Off', 'Cut'] },
  rates: { label: 'Dual rates', kind: 'follow', levels: ['Full', 'Middle', 'Low'] },
  assist: { label: 'Flight assist', kind: 'follow', levels: ['Manual', 'AS3X', 'SAFE'], key: 'KeyG' },
  tilt: { label: 'FPV camera tilt', kind: 'knob' },
  reset: { label: 'Reset aircraft', kind: 'press', key: 'KeyR' },
  camera: { label: 'Change camera', kind: 'press', key: 'KeyC' },
  watch: { label: 'Watch AI flyers', kind: 'press', key: 'KeyV' },
  save: { label: 'Save start position', kind: 'press', key: 'KeyX' },
  pause: { label: 'Pause', kind: 'press', key: 'KeyP' },
  hud: { label: 'Show or hide HUD', kind: 'press', key: 'KeyH' },
  windArrows: { label: 'Wind arrows', kind: 'press', key: 'KeyU' },
  mute: { label: 'Mute sound', kind: 'press', key: 'KeyM' },
  menu: { label: 'Open or close menu', kind: 'press', key: 'Escape' },
};

/** Raw value of an axis, or an analog button scaled to -1..1. */
export function rawInput(pad, kind, index) {
  if (kind === 'button') {
    const b = pad.buttons[index];
    return b ? b.value * 2 - 1 : 0;
  }
  return pad.axes[index] ?? 0;
}

/** Every axis and button now: [[kind, index, value -1..1], ...]. */
export function readAll(pad) {
  return [...pad.axes.map((v, i) => ['axis', i, v]), ...pad.buttons.map((b, i) => ['button', i, b.value * 2 - 1])];
}

/** The input that has moved most since `base` (readAll), as { kind, index, up }, or null if none has moved far. */
export function movedInput(base, pad) {
  let best = null;
  let bestD = 0.4;
  readAll(pad).forEach(([kind, index, v]) => {
    const was = base.find((b) => b[0] === kind && b[1] === index)?.[2] ?? v;
    if (Math.abs(v - was) > bestD) {
      bestD = Math.abs(v - was);
      best = { kind, index, up: v > was };
    }
  });
  return best;
}

const HOLD = 0.1; // how far past the edge of a position before it changes (a knob resting on the edge)

/** Position (0 .. n - 1) of a switch at v (-1..1), last at `was` (null: not known). */
export function levelAt(v, n, was = null) {
  const at = (x) => Math.max(0, Math.min(n - 1, Math.floor(((x + 1) / 2) * n)));
  // (On or off: a 3-position switch's middle is still off.)
  const level = n === 2 ? (x) => (x > 0.3 ? 1 : 0) : at;
  const now = level(v);
  if (was == null || now === was) return now;
  return level(v + (now > was ? -HOLD : HOLD)) === was ? was : now;
}

/** Settings saved before switches could be axes: { reset: 3 } was button 3. */
export function fromOldButtons(buttons) {
  const out = {};
  for (const [name, i] of Object.entries(buttons ?? {})) {
    if (i != null && SWITCHES[name]) out[name] = { kind: 'button', index: i, invert: false, mode: 'press' };
  }
  return out;
}

/**
 * Turns the pad's inputs into what the switches do.
 * onPress(key) for a press; onLevel(name, level) and onKnob(name, value) when
 * one that's followed moves.
 */
export class SwitchReader {
  constructor() {
    this.level = {}; // where each switch is now (presses: 0 or 1)
    this.held = {}; // steps by push button: which one they're on
    this.sent = {};
  }

  /** Say again where every followed switch is (a new aeroplane to set). */
  resend() {
    this.sent = {};
  }

  /** The switch was given something else to do, or taken off: start afresh. */
  forget(name) {
    delete this.level[name];
    delete this.held[name];
    delete this.sent[name];
  }

  update(pad, map, { onPress, onLevel, onKnob }) {
    for (const [name, def] of Object.entries(SWITCHES)) {
      const m = map[name];
      if (!m) continue;
      const v = rawInput(pad, m.kind, m.index) * (m.invert ? -1 : 1);
      if (def.kind === 'knob') {
        this.level[name] = v;
        if (this.sent[name] == null || Math.abs(v - this.sent[name]) > 0.02) onKnob(name, (this.sent[name] = v));
        continue;
      }
      const press = def.kind === 'press' || m.mode === 'press';
      const was = this.level[name];
      const now = (this.level[name] = levelAt(v, press ? 2 : def.levels.length, was));
      if (!press) {
        if (now !== this.sent[name]) onLevel(name, (this.sent[name] = now));
      } else if (now && was === 0) {
        // (Only on going on: not one that was already on when plugged in.)
        if (def.key) onPress(def.key);
        else onLevel(name, (this.held[name] = ((this.held[name] ?? 0) + 1) % def.levels.length));
      }
    }
  }

  /** For the menu: where the switch is, in words. */
  describe(name, m) {
    const def = SWITCHES[name];
    const l = this.level[name];
    if (!m || l == null) return '';
    if (def.kind === 'knob') return `${Math.round(l * 100)}%`;
    if (m.mode === 'press' && def.levels && !def.key) return def.levels[this.held[name] ?? 0];
    if (def.kind === 'press' || m.mode === 'press') return l ? 'Pressed' : '';
    return def.levels[l];
  }
}
