// Faults players reported on GitHub (the numbers are the issues').
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Vector3 } from 'three';
import { AIRCRAFT, getAircraft } from '../src/aircraft/index.js';
import { buildEntry } from '../src/aircraft/defs.js';
import { Aircraft } from '../src/sim/aircraft.js';
import { ground } from '../src/sim/terrain.js';
import { balance, loadTuning, tunablesFor, tunedDef } from '../src/sim/tuning.js';

const json = (id) => JSON.parse(readFileSync(new URL(`../src/aircraft/models/${id}.json`, import.meta.url)));
const tunable = (def, key) => tunablesFor(def).find((t) => t.key === key);
const maxOf = (def, name, input) => def.surfaces.find((s) => s.name === name).controls.find((c) => c.input === input).max;

describe('keys and sticks', () => {
  let input;
  let pads;
  let on;
  let Input;
  let mapChannel;
  const key = (type, code, tagName = 'BODY') => on[type]({ code, target: { tagName }, preventDefault() {} });
  const run = (s) => {
    for (let i = 0; i < Math.round(s * 60); i++) input.update(1 / 60);
    return input.output.throttle;
  };
  const transmitter = () => ({ id: 'radio', index: 0, axes: [0, 0, -1, 0], buttons: [] });
  /** On-screen sticks, without the page. */
  const thumbs = () => {
    const t = { visible: true, held: false, v: 0, read: () => ({ roll: 0, pitch: 0, yaw: 0, throttle: t.v }), setThrottle: (v) => { if (!t.held) t.v = v; } };
    return t;
  };

  beforeEach(async () => {
    on = {};
    pads = [];
    vi.stubGlobal('window', { addEventListener: (type, f) => (on[type] = f) });
    vi.stubGlobal('navigator', { getGamepads: () => pads });
    vi.stubGlobal('localStorage', { getItem: () => null, setItem() {} });
    ({ Input, mapChannel } = await import('../src/input/input.js'));
    input = new Input();
  });
  afterEach(() => vi.unstubAllGlobals());

  it('#3: Esc works from a control in the menu; the other keys are left to it', () => {
    const got = [];
    input.onAction = (code) => got.push(code);
    key('keydown', 'Escape', 'INPUT');
    key('keydown', 'KeyR', 'INPUT');
    key('keydown', 'Escape', 'SELECT');
    key('keydown', 'KeyR');
    expect(got).toEqual(['Escape', 'Escape', 'KeyR']);
  });

  it('#4: a channel moved to another axis forgets the old one\'s calibration', () => {
    const a = { index: 2, invert: true, min: -0.7, max: 0.8, center: 0.1 };
    mapChannel(a, 'axis', 2); // (the same one: kept)
    expect(a.min).toBe(-0.7);
    mapChannel(a, 'axis', 5);
    expect(a).toEqual({ kind: 'axis', index: 5, invert: true, min: -1, max: 1, center: 0 });
    a.max = 0.5;
    mapChannel(a, 'button', 5);
    expect(a).toMatchObject({ kind: 'button', max: 1 });
  });

  it('#9: W and S work the throttle with a transmitter, until its stick is moved', () => {
    pads = [transmitter()];
    expect(run(0.1)).toBeCloseTo(0);
    key('keydown', 'KeyW');
    expect(run(1)).toBeCloseTo(0.6, 2);
    key('keyup', 'KeyW');
    expect(run(1)).toBeCloseTo(0.6, 2); // stays there
    pads[0].axes[2] = -0.98; // (a stick is never quite still)
    expect(run(0.1)).toBeCloseTo(0.6, 2);
    pads[0].axes[2] = 0;
    expect(run(0.1)).toBeCloseTo(0.5, 2);
    key('keydown', 'KeyS'); // from where the stick has it
    expect(run(0.5)).toBeCloseTo(0.2, 2);
  });

  it('#9: and with the on-screen sticks, which move with it', () => {
    input.touch = thumbs();
    input.touch.v = 0.5;
    key('keydown', 'KeyW');
    expect(run(0.5)).toBeCloseTo(0.8, 2);
    expect(input.touch.v).toBeCloseTo(0.8, 2);
    input.touch.held = true; // a thumb on the stick wins
    expect(run(0.5)).toBeCloseTo(0.8, 2);
  });

  it('W and S leave the throttle alone while paused (they fly the editor\'s camera)', () => {
    input.paused = true;
    key('keydown', 'KeyW');
    expect(run(1)).toBe(0);
  });

  it('#6: a start in the air sets the on-screen throttle too', () => {
    input.touch = thumbs();
    input.setThrottle(0.5);
    expect(run(0.1)).toBeCloseTo(0.5);
  });

  it('#5: the on-screen throttle stays put when any setting changes', async () => {
    const el = () => ({ style: {}, dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, append() {}, addEventListener() {}, clientWidth: 120 });
    vi.stubGlobal('document', { createElement: el, body: el(), documentElement: {}, addEventListener() {} });
    vi.useFakeTimers();
    const { TouchControls } = await import('../src/input/touch.js');
    const t = new TouchControls({ onAction() {}, onMenu() {} });
    expect(t.read().throttle).toBe(0); // idle to begin with
    t.setThrottle(0.7);
    t.setMode(2);
    expect(t.read().throttle).toBeCloseTo(0.7);
    t.setMode(1); // the other hand: it goes across, and the left one springs
    expect(t.read()).toMatchObject({ pitch: 0 });
    expect(t.read().throttle).toBeCloseTo(0.7);
    vi.useRealTimers();
  });
});

describe('aircraft', () => {
  it('#10: thrown with the stick exactly at the launch throttle, and not below it', () => {
    for (const { id, def } of AIRCRAFT.filter((a) => a.def.handLaunch)) {
      const held = (throttle) => {
        const ac = new Aircraft(def, { ground });
        ac.resetHandLaunch(0, 0, 0);
        ac.controls = { roll: 0, pitch: 0, yaw: 0, throttle };
        for (let i = 0; i < 300 && ac.held; i++) ac.update(1 / 60);
        return !!ac.held;
      };
      expect(held(def.handLaunch.throttle), id).toBe(false);
      expect(held(def.handLaunch.throttle - 0.02), id).toBe(true);
    }
  });

  it('#7: the Mini F-22 balances about a third of the way back', () => {
    const { def } = getAircraft('ft-mini-f22');
    const { cg, chord } = balance(def);
    expect(cg).toBeCloseTo(129.6, 0);
    expect(cg / chord).toBeGreaterThan(0.33);
    expect(cg / chord).toBeLessThan(0.37);
    // Set further back, it is.
    const back = tunedDef(def, { cgFromLE: tunable(def, 'cgFromLE').dflt + 10 });
    expect(def.surfaces[0].pos[0] - back.surfaces[0].pos[0]).toBeCloseTo(-0.01);
  });

  it('#7: an F-22 already tuned flies as it did', () => {
    const { def } = getAircraft('ft-mini-f22');
    // Saved before: 23 mm, 10 behind the 13 it called standard.
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ 'ft-mini-f22': { cgFromLE: 23 } }) });
    const d = tunedDef(def, loadTuning('ft-mini-f22'));
    vi.unstubAllGlobals();
    expect(def.surfaces[0].pos[0] - d.surfaces[0].pos[0]).toBeCloseTo(-0.01, 3);
  });

  it('#13: the S.E.5a\'s dihedral comes from its file', () => {
    const j = json('eflite-se5a-900');
    const wing = (o) => buildEntry(o).def.surfaces.find((s) => s.name === 'upper-R2');
    const rise = (s) => s.span[1] / s.span[2];
    expect(wing(j).pos).toEqual(getAircraft(j.id).def.surfaces.find((s) => s.name === 'upper-R2').pos);
    expect(rise(wing({ ...j, dihedralDeg: 5 }))).toBeGreaterThan(rise(wing(j)) + 0.03);
  });

  it('#14: the EasyStar has a rudder setting and no aileron one', () => {
    const { def } = getAircraft('multiplex-easystar');
    expect(tunable(def, 'aileron')).toBeUndefined();
    const off = tunedDef(def, { rudder: 0 });
    expect(maxOf(off, 'fin', 'yaw')).toBe(0);
    expect(maxOf(off, 'fin', 'roll')).toBe(0); // the roll stick works the rudder too
    // An aileron throw saved from before does nothing.
    expect(maxOf(tunedDef(def, { aileron: 5 }), 'fin', 'roll')).toBe(maxOf(def, 'fin', 'roll'));
    // The ones with ailerons still have it, elevons included.
    for (const id of ['ft-mini-f22', 'eflite-se5a-900']) expect(tunable(getAircraft(id).def, 'aileron')).toBeDefined();
  });

  it('#18: only a model with a canopy can lose it', () => {
    for (const { id, def } of AIRCRAFT) {
      const j = json(id);
      let has = !['fms-super-cub-1300', 'fms-super-cub-1300-floats', 'hangar9-ultra-stick-30cc'].includes(id); // (drawn in code)
      if (j.model) {
        const b = readFileSync(new URL(`../src/aircraft/models/${j.model}`, import.meta.url));
        has = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12))).nodes.some((n) => n.name === 'canopy');
      }
      const ac = new Aircraft(def, { ground });
      expect(ac.contacts.some((c) => c.part === 'canopy'), id).toBe(has);
      if (!has) continue;
      ac.breakAt(ac.contacts.find((c) => c.part === 'canopy'), 5);
      expect(ac.broken.has('canopy')).toBe(true);
    }
  });
});

describe('multiplayer', () => {
  afterEach(() => vi.unstubAllGlobals());
  it.each(['you leave', 'the server goes'])('#16: when %s, it doesn\'t say everyone left', async (how) => {
    const sockets = [];
    vi.stubGlobal('WebSocket', class {
      constructor() { sockets.push(this); }
      send() {}
      close() {}
    });
    vi.stubGlobal('fetch', () => Promise.resolve({ ok: true }));
    const { Multiplayer } = await import('../src/net/multiplayer.js');
    const mp = new Multiplayer();
    mp.connect('wss://test.invalid', 'room', 'Me', 'eflite-se5a-900');
    await vi.waitFor(() => expect(sockets.length).toBe(1));
    mp.status = 'on';
    for (const name of ['Ann', 'Bob']) mp.peers.set(name, { id: name, name });
    const said = [];
    const gone = [];
    mp.onEvent = (type, p) => {
      if (type !== 'leave') return;
      gone.push(p.name);
      if (mp.connected) said.push(p.name); // (what main.js announces)
    };
    if (how === 'you leave') mp.disconnect();
    else sockets[0].onclose();
    expect(gone).toEqual(['Ann', 'Bob']); // (their planes still go)
    expect(said).toEqual([]);
    expect(mp.peers.size).toBe(0);
    expect(mp.status).toBe(how === 'you leave' ? 'off' : 'error');
  });
});
