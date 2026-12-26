// Transmitter switches (src/input/switches.js): axes or buttons, two or
// three positions, followed or stepped through by a push button.
import { describe, it, expect } from 'vitest';
import { SWITCHES, SwitchReader, fromOldButtons, levelAt, movedInput, readAll } from '../src/input/switches.js';

const pad = (axes, buttons = []) => ({ axes, buttons: buttons.map((value) => ({ value, pressed: value > 0.5 })) });
function rig(map) {
  const r = new SwitchReader();
  const said = [];
  const to = { onPress: (k) => said.push(k), onLevel: (n, l) => said.push(`${n} ${l}`), onKnob: (n, v) => said.push(`${n} ${v}`) };
  return { r, go: (p) => { said.length = 0; r.update(p, map, to); return [...said]; } };
}

describe('transmitter switches', () => {
  it('a 3-position switch on an axis sets the flaps up, half and full', () => {
    const { go } = rig({ flaps: { kind: 'axis', index: 4, invert: false, mode: 'follow' } });
    expect(go(pad([0, 0, 0, 0, -1]))).toEqual(['flaps 0']);
    expect(go(pad([0, 0, 0, 0, 0]))).toEqual(['flaps 1']);
    expect(go(pad([0, 0, 0, 0, 0]))).toEqual([]);
    expect(go(pad([0, 0, 0, 0, 1]))).toEqual(['flaps 2']);
    expect(go(pad([0, 0, 0, 0, -1]))).toEqual(['flaps 0']);
  });

  it('a reversed switch, and a latching button, are followed too', () => {
    const a = rig({ smoke: { kind: 'axis', index: 0, invert: true, mode: 'follow' } });
    expect(a.go(pad([1]))).toEqual(['smoke 0']);
    expect(a.go(pad([-1]))).toEqual(['smoke 1']);
    const b = rig({ assist: { kind: 'button', index: 1, invert: false, mode: 'follow' } });
    expect(b.go(pad([], [0, 0]))).toEqual(['assist 0']);
    expect(b.go(pad([], [0, 1]))).toEqual(['assist 2']);
  });

  it('a push button steps on at each press, not while held', () => {
    const { go } = rig({ flaps: { kind: 'button', index: 0, mode: 'press' }, rates: { kind: 'button', index: 1, mode: 'press' } });
    expect(go(pad([], [0, 0]))).toEqual([]);
    expect(go(pad([], [1, 1]))).toEqual(['KeyQ', 'rates 1']);
    expect(go(pad([], [1, 1]))).toEqual([]);
    go(pad([], [0, 0]));
    expect(go(pad([], [1, 1]))).toEqual(['KeyQ', 'rates 2']);
    go(pad([], [0, 0]));
    expect(go(pad([], [0, 1]))).toEqual(['rates 0']);
  });

  it('a switch already on when plugged in does not reset the plane', () => {
    const { go } = rig({ reset: { kind: 'axis', index: 0 } });
    expect(go(pad([1]))).toEqual([]);
    expect(go(pad([-1]))).toEqual([]);
    expect(go(pad([1]))).toEqual(['KeyR']);
  });

  it('says where the switches are again for a new aeroplane', () => {
    const { r, go } = rig({ flaps: { kind: 'axis', index: 0, mode: 'follow' } });
    go(pad([1]));
    expect(go(pad([1]))).toEqual([]);
    r.resend();
    expect(go(pad([1]))).toEqual(['flaps 2']);
  });

  it('a knob resting on the edge of a position does not flutter', () => {
    let l = levelAt(0.34, 3);
    expect(l).toBe(2);
    for (const v of [0.32, 0.35, 0.3, 0.34]) expect((l = levelAt(v, 3, l))).toBe(2);
    expect(levelAt(0.1, 3, l)).toBe(1);
    // A middle position is still off for an on/off switch.
    expect(levelAt(0, 2)).toBe(0);
  });

  it('finds the switch that was flipped, axis or button, and which way', () => {
    const base = readAll(pad([0.01, 0, -1, 0, 1], [0, 0]));
    expect(movedInput(base, pad([0.05, 0, -1, 0, 1], [0, 0]))).toBe(null);
    expect(movedInput(base, pad([0, 0, -1, 0, -1], [0, 0]))).toEqual({ kind: 'axis', index: 4, up: false });
    expect(movedInput(base, pad([0, 0, -1, 0, 1], [0, 1]))).toEqual({ kind: 'button', index: 1, up: true });
  });

  it('keeps buttons assigned before switches could be axes', () => {
    expect(fromOldButtons({ reset: 3, camera: null, smoke: 0 })).toEqual({
      reset: { kind: 'button', index: 3, invert: false, mode: 'press' },
      smoke: { kind: 'button', index: 0, invert: false, mode: 'press' },
    });
    for (const d of Object.values(SWITCHES)) expect(d.kind === 'press' ? !!d.key : true).toBe(true);
  });
});
