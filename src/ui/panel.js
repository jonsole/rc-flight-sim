// Settings / setup panel (plain DOM).
import { FPS_LIMITS, limitStep } from '../view/pacer.js';
import { canFullscreen, isFullscreen, toggleFullscreen } from './fullscreen.js';
import { cloudSettingKey } from './settings.js';
import { CLOUD_TYPES } from '../world/clouds.js';
import { CHANNELS, mapChannel, rawInput } from '../input/input.js';
import { SWITCHES, movedInput, readAll } from '../input/switches.js';
import { CAMERA_LABELS } from '../view/cameras.js';
import { AIRCRAFT, getAircraft } from '../aircraft/index.js';
import { formatHours } from '../world/sun.js';
import { formatDay } from '../world/seasons.js';
import { phaseSign } from '../world/moon.js';
import { julianDay } from '../world/nightSky.js';
import { launches, launchOptions } from '../sim/launch.js';
import { listedLocations, LOCATION } from '../sim/location.js';
import { QUALITY, DISTANCES, GRASS_RANGES, grassRange, qualityPreset } from '../world/quality.js';
import { googleSessions } from '../world/googleTiles.js';
import { boardId, scoreText } from '../net/scores.js';
import { MODES, LEVELS, MINUTES, loadBest, bestKey } from '../game/challenges.js';
import { netTunables, loadNetTuning, saveNetTuning } from '../sim/net.js';
import { AircraftPreview } from './preview.js';
import { tunablesFor, loadTuning, saveTuning, tunedDef, powerSummary, balance } from '../sim/tuning.js';
import { AI_AIRCRAFT } from '../ml/aiFlyers.js';
import { VIDEO_SYSTEMS, VIDEO_POWERS } from '../sim/videoLink.js';
import { LOD_COLOURS } from '../view/perf.js';

const CH_LABEL = { roll: 'Aileron (roll)', pitch: 'Elevator (pitch)', yaw: 'Rudder (yaw)', throttle: 'Throttle' };

function el(tag, attrs = {}, ...children) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null) e.append(c);
  return e;
}

export class Panel {
  /**
   * @param {HTMLElement} root
   * @param {object} opts { settings, input, onChange(key), onReset(), onClose() }
   */
  constructor(root, opts) {
    this.root = root;
    this.opts = opts;
    this.settings = opts.settings;
    this.input = opts.input;
    this.visible = false;
    this.tab = 'fly';
    this.detecting = null;
    this.calibrating = null;
    this.render();
  }

  show(v = !this.visible) {
    if (v && !this.visible) this.openedAt = performance.now();
    this.visible = v;
    this.root.classList.toggle('open', v);
    if (v) this.render();
    // (Else the slider you last touched keeps the keyboard.)
    else if (this.root.contains(document.activeElement)) document.activeElement.blur();
  }

  #set(key, value) {
    this.settings[key] = value;
    this.opts.onChange(key, value);
  }

  #range(label, key, min, max, step, fmt = (v) => v) {
    const out = el('span', { class: 'val' }, fmt(this.settings[key]));
    const input = el('input', {
      type: 'range', min, max, step, value: this.settings[key],
      oninput: (e) => {
        const v = parseFloat(e.target.value);
        out.textContent = fmt(v);
        this.#set(key, v);
      },
    });
    return el('label', { class: 'row' }, el('span', { class: 'lbl' }, label), input, out);
  }

  #fpsLimit() {
    const text = (i) => (FPS_LIMITS[i] ? `${FPS_LIMITS[i]} fps` : 'No limit');
    const at = limitStep(this.settings.fpsLimit);
    const out = el('span', { class: 'val' }, text(at));
    const input = el('input', {
      type: 'range', min: 0, max: FPS_LIMITS.length - 1, step: 1, value: at, 'aria-valuetext': text(at),
      oninput: (e) => {
        const i = Number(e.target.value);
        out.textContent = text(i);
        e.target.setAttribute('aria-valuetext', text(i));
        this.#set('fpsLimit', FPS_LIMITS[i]);
      },
    });
    return el('label', { class: 'row' }, el('span', { class: 'lbl' }, 'Frame rate limit'), input, out);
  }

  #select(label, key, options) {
    const s = el('select', { onchange: (e) => this.#set(key, e.target.value) },
      Object.entries(options).map(([v, t]) => el('option', { value: v, selected: this.settings[key] === v }, t)));
    return el('label', { class: 'row' }, el('span', { class: 'lbl' }, label), s);
  }

  #text(label, key, attrs = {}) {
    const i = el('input', {
      type: 'text', value: this.settings[key] ?? '', spellcheck: 'false', autocomplete: 'off', ...attrs,
      onchange: (e) => this.#set(key, e.target.value.trim()),
    });
    return el('label', { class: 'row' }, el('span', { class: 'lbl' }, label), i);
  }

  #check(label, key) {
    const c = el('input', { type: 'checkbox', checked: this.settings[key], onchange: (e) => this.#set(key, e.target.checked) });
    return el('label', { class: 'row' }, el('span', { class: 'lbl' }, label), c);
  }

  render() {
    const tabs = { fly: 'Flying', game: 'Challenges', tune: 'Tuning', mp: 'Multiplayer', view: 'View', env: 'Weather', controls: 'Transmitter', debug: 'Debug', help: 'Help' };
    this.root.replaceChildren(
      el('div', { class: 'panel' },
        el('div', { class: 'panel-head' },
          el('h2', {}, 'RC Flight Sim'),
          el('div', { class: 'head-btns' },
            // Back to the start (as R), and on with flying.
            el('button', { title: 'Put the aircraft back at the start (R)', onclick: () => { if (performance.now() - (this.openedAt ?? 0) > 400) { this.opts.onReset(); this.opts.onClose(); } } }, 'Restart'),
            // (Not the tap that opened the menu, landing where this now is.)
            el('button', { class: 'close', onclick: () => performance.now() - (this.openedAt ?? 0) > 400 && this.opts.onClose() }, 'Resume ▶'))),
        el('div', { class: 'tabs' }, Object.entries(tabs).map(([k, t]) =>
          el('button', { class: k === this.tab ? 'tab on' : 'tab', onclick: () => { this.tab = k; this.render(); } }, t))),
        el('div', { class: 'body' }, this[`tab_${this.tab}`]())));
    this.#flyPreview();
  }

  /** A drop-down on its own, for the start-screen style (a heading above it); `off`: choices greyed out. */
  #pick(key, options, off = [], shown = this.settings[key]) {
    return el('select', { onchange: (e) => this.#set(key, e.target.value) },
      Object.entries(options).map(([v, t]) => el('option', { value: v, selected: String(shown) === v, disabled: off.includes(v) }, t)));
  }

  /**
   * Flying: laid out like the start screen. The aircraft (with the same
   * turning preview, on a computer) on the left; where and how you fly on
   * the right. (Restart and Resume are at the top, on every tab.)
   */
  tab_fly() {
    const entry = getAircraft(this.settings.aircraft);
    const sub = (t) => el('p', { class: 'sub' }, t);
    const challenge = MODES[this.settings.challenge] ? this.settings.challenge : 'none';
    // One canvas and preview for the menu's life (a fresh 3D renderer on
    // every redraw would soon run out of them): started once it's on the page.
    this.flyCanvas ||= el('canvas', { class: 'fly-preview', 'aria-label': 'The selected aircraft, turning' });
    return [
      el('div', { class: 'fly' },
        el('div', { class: 'fly-col' },
          sub('Aircraft'),
          this.#pick('aircraft', Object.fromEntries(AIRCRAFT.map((a) => [a.id, a.name]))),
          this.flyCanvas,
          el('p', { class: 'hint' }, entry.summary)),
        el('div', { class: 'fly-col' },
          sub('Flying field'),
          this.#pick('location', Object.fromEntries(listedLocations(LOCATION.id).map((l) => [l.id, l.name]))),
          sub('Launch site'),
          entry.def.floats && LOCATION.layout.water
            ? el('p', { class: 'hint' }, 'Float planes start on the water.')
            : this.#pick('launchSite', launchOptions(LOCATION.id)),
          el('p', { class: 'hint' }, launches[LOCATION.id][this.settings.launchSite]?.hint ??
            (LOCATION.data?.ski ? LOCATION.summary : 'Changing field reloads the simulator.')),
          sub('Challenge'),
          el('div', { class: 'pair' },
            this.#pick('challenge', Object.fromEntries(Object.entries(MODES).map(([k, m]) => [k, m.title]))),
            challenge === 'none' ? null : this.#pick('challengeLevel', LEVELS)),
          sub('Flight assist'),
          this.#pick('assist', { off: 'Off (manual)', as3x: 'AS3X (gyro stabilised)', safe: 'SAFE (self-levelling)' }),
          sub('Aerobatics'),
          this.#check('Aerobatic smoke (B)', 'smoke'),
          this.#check('Extra propeller effects', 'propEffects'),
          el('p', { class: 'hint' }, 'Adds gyroscopic reaction, P-factor and spiralling propwash. Try a powered climb in manual mode.'),
          this.#check('Wing overstress damage', 'wingOverstress'),
          this.#check('Show G and wing loads', 'showLoads'),
          el('p', { class: 'hint' }, 'With the HUD on, PK shows peak flight G. Each wing turns amber at 80% load. With damage enabled, 100% is the bending limit and 150% breaks the wing. Limits are estimates.'),
          sub('Camera'),
          this.#pick('cameraMode', CAMERA_LABELS),
          sub('Start'),
          // (Saved position only once there is one here: X saves it.)
          // (Set to it, but none at this field: shown as the runway, where you start.)
          (() => {
            const has = !!this.opts.hasSavedSpot?.();
            const shown = this.settings.startMode === 'saved' && !has ? 'runway' : this.settings.startMode;
            return this.#pick('startMode', { runway: LOCATION.data?.ski ? (entry.def.handLaunch ? 'Hand launch' : 'On the strip') : 'On the runway', air: 'In the air (30 m)', saved: 'Saved position' }, has ? [] : ['saved'], shown);
          })(),
          el('p', { class: 'hint' }, this.opts.savedSpotText?.() ?? ''),
          ...this.#aiRows(sub),
          sub('Volume'),
          this.#range('', 'volume', 0, 1, 0.05, (v) => `${Math.round(v * 100)}%`),
          this.#check('Mute (M)', 'muted'))),
    ];
  }

  /** The Flying tab's turning aircraft: started, or switched to the chosen one, once the tab is on screen. */
  #flyPreview() {
    if (this.tab !== 'fly' || !this.visible || !this.flyCanvas?.isConnected) return;
    this.flyPreview ||= new AircraftPreview(this.flyCanvas);
    const entry = getAircraft(this.settings.aircraft);
    const shown = `${entry.id}:${!!entry.fileScene}`; // (again once its model file has loaded)
    if (this.flyPreview.shown !== shown) {
      this.flyPreview.setAircraft(entry);
      this.flyPreview.shown = shown;
    }
  }

  /** Challenges (src/game/challenges.js): pick one, start again, best scores here. */
  tab_game() {
    const mode = MODES[this.settings.challenge] ? this.settings.challenge : 'none';
    const level = LEVELS[this.settings.challengeLevel] ? this.settings.challengeLevel : 'normal';
    const minutes = Number(this.settings.balloonMinutes) || 5;
    const best = loadBest();
    const rows = Object.entries(MODES).filter(([k]) => k !== 'none').map(([k, m]) =>
      el('tr', {}, el('td', {}, k === 'balloons' ? `${m.title} (${minutes} min)` : m.title),
        Object.keys(LEVELS).map((l) => {
          const b = best[bestKey(k, l, LOCATION.id, minutes)];
          return el('td', { title: b?.aircraft ?? '' }, b ? b.text : '–');
        })));
    const restart = () => {
      this.opts.onRestartChallenge();
      this.opts.onClose();
    };
    // Start again, beside the challenge: only once it's under way (choosing
    // another challenge or difficulty sets a fresh one out, not started).
    const course = this.opts.challenges?.()?.course;
    const started = !!course && course.state !== 'ready';
    const pick = this.#select('Challenge', 'challenge', Object.fromEntries(Object.entries(MODES).map(([k, m]) => [k, m.title])));
    if (mode !== 'none') pick.append(el('button', { disabled: !started, title: started ? 'Set the course out again, from the start' : 'Not started yet', onclick: restart }, 'Start again'));
    return [
      pick,
      el('p', { class: 'hint' }, MODES[mode].about),
      mode === 'none' ? null : this.#select('Difficulty', 'challengeLevel', LEVELS),
      mode === 'balloons' ? el('label', { class: 'row' }, el('span', { class: 'lbl' }, 'Time limit'),
        el('select', { onchange: (e) => this.#set('balloonMinutes', Number(e.target.value)) },
          MINUTES.map((n) => el('option', { value: n, selected: n === minutes }, `${n} minutes`)))) : null,
      mode === 'none' ? null : el('p', { class: 'hint' }, MODES[mode].hint ?? {
        hoops: 'Easy: big hoops, gentle height changes. Hard: small hoops, big climbs and dives.',
        balloons: 'Easy: lots of big balloons (1.6 m), all about 8 to 11 m up. Normal: 1 m balloons, 4 to 18 m up. Hard: fewer, small ones (0.6 m), from just off the grass to 25 m up.',
        limbo: 'Easy: 14 m between the poles. Hard: 7 m.',
        pylons: 'Easy: 2 laps. Normal: 3. Hard: 5.',
        streamers: 'Easy: slow planes, long streamers. Hard: fast planes, short streamers.',
        spot: 'The 360° only counts while the turn is gentle: wider than 10 m on easy, 15 m on normal, 20 m on hard. Climb to 10 m (20 m on hard).',
      }[mode]),
      mode === 'none' ? null : el('p', { class: 'hint' }, `${mode === 'run' ? 'This race belongs to this field.' : 'The course is set out in the most open part of the field, in front of you.'} Restart (or R) starts it again too${mode === 'balloons' ? ', except during a balloon burst, where it just puts you back in the air with the clock running' : ''}. The arrow on screen points to what's next.`),
      ...this.#online(mode, level, minutes),
      el('h3', {}, `Your best here (${LOCATION.name})`),
      el('table', { class: 'best' }, el('tr', {}, el('th', {}, 'Challenge'), Object.values(LEVELS).map((t) => el('th', {}, t))), rows),
    ];
  }

  /** Typing in a box: not to be redrawn under it. */
  get typing() {
    return this.root.contains(document.activeElement) && document.activeElement.type === 'text';
  }

  /** The online table for the challenge chosen, and your name in it. */
  #online(mode, level, minutes) {
    const online = this.opts.online;
    const rows = [
      el('h3', {}, 'Online scores'),
      this.#text('Your name', 'mpName', { maxlength: 20 }),
      this.#check('Share my scores', 'shareScores'),
      el('p', { class: 'hint' }, 'Everyone can see your name, score and plane: a nickname is best. Each player\'s best counts.'),
    ];
    if (!this.settings.shareScores || mode === 'none') return rows;
    if (!online?.base) return [...rows, el('p', { class: 'hint' }, 'No score server is set (Multiplayer → Advanced → Server): scores stay in this browser.')];
    const board = boardId(mode, level, LOCATION.id, minutes);
    const t = online.table(board);
    const d = t?.data;
    if (!d) return [...rows, el('p', { class: 'hint' }, t?.error ? 'The score server isn\'t answering. Your scores are kept and sent later.' : 'Fetching the scores…')];
    if (!d.top.length) return [...rows, el('p', { class: 'hint' }, `Nobody has finished ${MODES[mode].title} on ${LEVELS[level]} here yet: be the first!`)];
    const row = (r) => el('tr', { class: r.you ? 'you' : '' }, el('td', {}, String(r.rank)), el('td', {}, r.name), el('td', {}, scoreText(board, r.value)), el('td', {}, AIRCRAFT.find((a) => a.id === r.aircraft)?.name ?? ''));
    return [...rows, el('table', { class: 'best' }, el('tr', {}, ['', 'Pilot', MODES[mode].title, 'Plane'].map((h) => el('th', {}, h))), d.top.map(row), d.you && d.you.rank > d.top.length ? row(d.you) : null)];
  }

  /** AI flyers: how many, and which aircraft (only those with a trained policy). */
  #aiRows(sub) {
    if (!AI_AIRCRAFT.length) return [];
    const kinds = { mix: AI_AIRCRAFT.length > 1 ? 'A mix' : getAircraft(AI_AIRCRAFT[0]).name };
    if (AI_AIRCRAFT.includes(this.settings.aircraft) && AI_AIRCRAFT.length > 1) kinds.same = 'Same as mine';
    if (AI_AIRCRAFT.length > 1) for (const id of AI_AIRCRAFT) kinds[id] = getAircraft(id).name;
    if (!(this.settings.aiAircraft in kinds)) this.settings.aiAircraft = 'mix';
    return [
      sub('AI flyers'),
      this.#pick('aiFlyers', Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((n) => [String(n), n ? String(n) : 'None']))),
      ...(Number(this.settings.aiFlyers) ? [this.#pick('aiAircraft', kinds), this.#check('Show their labels', 'aiLabels')] : []),
      el('p', { class: 'hint' }, 'Aeroplanes flown by small neural networks trained in this simulator: circuits, landings and aerobatics (or just flying round) on the far side from you. Only you see them; you can collide with them.'),
    ];
  }

  /** Tuning: the flight settings of the model you're flying (src/sim/tuning.js), in collapsible groups. */
  tab_tune() {
    const entry = this.opts.aircraftEntry();
    const values = loadTuning(entry.id);
    const decimals = (step) => (step >= 1 ? 0 : step >= 0.1 ? 1 : 2);
    const fmt = (t, v) => (t.choices ? t.choices[Math.round(v)] : `${Number(v).toFixed(decimals(t.step))}${t.unit ? ` ${t.unit}` : ''}`);
    // Which groups are open (remembered in this browser).
    let open = {};
    try {
      open = JSON.parse(localStorage.getItem('rcsim.tuneOpen')) ?? {};
    } catch {
      /* none */
    }
    const saveOpen = () => {
      try {
        localStorage.setItem('rcsim.tuneOpen', JSON.stringify(open));
      } catch {
        /* storage blocked */
      }
    };
    // Save, rebuild the flight model, and redraw where you were.
    const commit = () => {
      saveTuning(entry.id, values);
      this.opts.onRetune();
      const body = this.root.querySelector('.body');
      const top = body?.scrollTop ?? 0;
      this.render();
      const b2 = this.root.querySelector('.body');
      if (b2) b2.scrollTop = top;
    };
    const setValue = (t, v, vals = values, save = commit) => {
      const nv = Math.min(t.max, Math.max(t.min, Math.round(v / t.step) * t.step));
      if (Math.abs(nv - t.dflt) < t.step / 2) delete vals[t.key];
      else vals[t.key] = Number(nv.toFixed(6));
      save();
    };
    const tuned = tunedDef(entry.def, values);
    const cgText = el('strong');
    const cgNote = el('small');
    const cgTrack = el('div', { class: 'cg-track', 'aria-hidden': 'true' });
    const cgDisplay = el('div', { class: 'cg-display' },
      cgText, cgTrack,
      el('div', { class: 'cg-edges' }, el('span', {}, 'Leading edge'), el('span', {}, 'Trailing edge')),
      cgNote);
    const previewCG = offset => {
      const { base, cg, chord } = balance(tuned, offset);
      const pct = x => Math.max(0, Math.min(100, 100 * x / chord)) + '%';
      cgTrack.style.setProperty('--base', pct(base));
      cgTrack.style.setProperty('--cg', pct(cg));
      cgText.textContent = `CG ${cg.toFixed(1)} mm behind leading edge · ${Math.round(100 * cg / chord)}% chord`;
      const delta = Math.abs(cg - base);
      cgNote.textContent = `Base ${base.toFixed(1)} mm · ` + (delta < .05 ? 'No battery shift' :
        `${delta.toFixed(1)} mm ${cg < base ? 'forward' : 'aft'} of base`);
    };
    previewCG();

    // (A row for one setting, kept in `vals` and saved by `save`: the model's
    // tuning, or the insect net's.)
    const row = (t, vals = values, save = commit) => {
      const v = vals[t.key] ?? t.dflt;
      const changed = vals[t.key] != null;
      const show = el('span', { class: 'val' }, fmt(t, v));
      const note = t.note ? el('small', { class: 'tune-note' }, t.note(tuned, v)) : null;
      // A setting with named choices is a drop-down rather than a slider.
      if (t.choices) {
        const sel = el('select', { class: 'tune-choice', onchange: (e) => setValue(t, Number(e.target.value), vals, save) },
          Object.entries(t.choices).map(([k, label]) => el('option', { value: k, selected: Number(k) === Math.round(v) }, label)));
        return el('div', { class: changed ? 'tune-row tuned' : 'tune-row' },
          el('div', { class: 'tune-head' },
            el('span', { class: 'tune-lbl' }, t.label),
            el('small', {}, `default ${fmt(t, t.dflt)}`),
            el('button', {
              class: 'tune-reset', title: `Back to ${fmt(t, t.dflt)}`, disabled: !changed,
              onclick: () => { delete vals[t.key]; save(); },
            }, '↺')),
          el('div', { class: 'tune-ctl' }, sel));
      }
      const input = el('input', {
        type: 'range', 'aria-label': t.label, min: t.min, max: t.max, step: t.step, value: v,
        oninput: (e) => {
          show.textContent = fmt(t, e.target.value);
          if (t.key === 'batteryOffset') previewCG(Number(e.target.value));
          if (note) note.textContent = t.note(tuned, Number(e.target.value));
        },
        onchange: (e) => setValue(t, Number(e.target.value), vals, save),
      });
      const btn = (label, d, title) => el('button', { class: 'tune-step', title, onclick: (e) => { e.preventDefault(); setValue(t, v + d * t.step, vals, save); } }, label);
      return el('div', { class: changed ? 'tune-row tuned' : 'tune-row' },
        el('div', { class: 'tune-head' },
          el('span', { class: 'tune-lbl' }, t.label),
          el('small', {}, `default ${fmt(t, t.dflt)}`),
          el('button', {
            class: 'tune-reset', title: `Back to ${fmt(t, t.dflt)}`, disabled: !changed,
            onclick: () => { delete vals[t.key]; save(); },
          }, '↺')),
        el('div', { class: 'tune-ctl' }, btn('−', -1, 'Less'), input, btn('+', 1, 'More'), show),
        note);
    };

    // Store ordinary tuning values so manual changes, export and reset
    // work exactly as they do with the sliders.
    const batteryPicker = () => {
      if (!entry.batteryPresets?.length) return null;
      const stock = entry.def.battery;
      const packs = [stock, ...entry.batteryPresets];
      const active = packs.findIndex(p => p.cells === tuned.battery.cells && p.capacity === tuned.battery.capacity);
      const select = el('select', {
        class: 'tune-choice', 'aria-label': 'Battery preset',
        onchange: e => {
          const pack = packs[Number(e.target.value)];
          if (!pack) return;
          for (const key of ['cells', 'capacity']) {
            if (pack[key] === stock[key]) delete values[key];
            else values[key] = pack[key];
          }
          commit();
        },
      }, el('option', { value: -1, disabled: true, selected: active === -1 }, 'Custom'),
      packs.map((p, i) => el('option', { value: i, selected: i === active },
        `${p.cells}S · ${p.capacity} mAh${i === 0 ? ' (default)' : ''}`)));
      return el('div', { class: 'tune-row' },
        el('span', { class: 'tune-lbl' }, 'Battery preset'),
        el('div', { class: 'tune-ctl' }, select));
    };

    // Summaries shown at the end of a group.
    const after = {
      'Petrol engine': () => el('p', { class: 'hint' }, `Full throttle standing still: ${Math.round(tuned.motor.maxRpm / 100) * 100} rpm, ${tuned.motor.staticThrust.toFixed(0)} N static thrust. It burns about 25 ml a minute flat out and much less throttled back: around ${Math.round(tuned.battery.capacity / 25)} minutes at full throttle. A smaller tank makes a lighter model and a shorter flight.`),
      Battery: () => {
        const p = powerSummary(tuned);
        if (tuned.motor.edf) {
          const { cells, capacity } = tuned.battery;
          const weight = Math.round(tuned.mass * 1000);
          const rpm = Math.round(p.rpm / 100) * 100;
          const limit = tuned.motor.escAmps;
          const warning = p.current > limit + 0.05
            ? el('strong', { class: 'esc-warning' }, `Estimated current exceeds the stock ${limit} A ESC rating. `)
            : null;
          return el('p', { class: 'hint' },
            `${cells}S · ${capacity} mAh · ${Math.round(p.batteryGrams)} g pack · ${weight} g all-up. ` +
            `Static full throttle is estimated at ${rpm} rpm, ${p.current.toFixed(1)} A, ${Math.round(p.watts)} W, ` +
            `${p.thrust.toFixed(1)} N static thrust and ${p.pitchSpeed.toFixed(1)} m/s fan exit speed. ` +
            `About ${p.fullThrottleMinutes.toFixed(1)} min to 80% discharge. `,
            warning, 'Simulation estimates only. Check the real motor, fan and ESC ratings before changing packs.');
        }
        return el('p', { class: 'hint' }, `Full throttle on a fresh pack: ${Math.round(p.rpm / 100) * 100} rpm, ${p.current.toFixed(1)} A, ${Math.round(p.watts)} W; ${p.thrust.toFixed(1)} N static thrust, ${p.pitchSpeed.toFixed(1)} m/s pitch speed. Battery about ${Math.round(p.batteryGrams)} g (bigger packs add weight); about ${p.fullThrottleMinutes.toFixed(1)} min at full throttle.`);
      },
    };

    const groups = [];
    for (const t of tunablesFor(entry.def)) {
      let g = groups.find((x) => x.name === t.group);
      if (!g) groups.push((g = { name: t.group, items: [] }));
      g.items.push(t);
    }
    const out = [
      el('p', { class: 'hint' }, `${entry.name}. Changes apply straight away, in flight too, and are saved in this browser for this model. Export them to send in and have them built in.`),
    ];
    // The insect net, while that challenge is on: per model and difficulty.
    if (this.settings.challenge === 'net') {
      const level = LEVELS[this.settings.challengeLevel] ? this.settings.challengeLevel : 'normal';
      const netVals = loadNetTuning(entry.id, level);
      const saveNet = () => {
        saveNetTuning(entry.id, level, netVals);
        this.opts.onNetRetune?.();
        const body = this.root.querySelector('.body');
        const top = body?.scrollTop ?? 0;
        this.render();
        const b2 = this.root.querySelector('.body');
        if (b2) b2.scrollTop = top;
      };
      const n = Object.keys(netVals).length;
      const det = el('details', { class: 'tune-group', open: open.net !== false },
        el('summary', {}, `Insect net (${LEVELS[level].toLowerCase()})`, n ? el('span', { class: 'tune-count' }, `${n} changed`) : null),
        ...netTunables(entry.def, level).map((t) => row(t, netVals, saveNet)),
        el('p', { class: 'hint' }, 'For the insect net tow challenge, on this model and difficulty. Changing the net starts the challenge again; best times only count with the standard net.'));
      det.addEventListener('toggle', () => {
        open.net = det.open;
        saveOpen();
      });
      out.push(det);
    }
    for (const g of groups) {
      const n = g.items.filter((t) => values[t.key] != null).length;
      const det = el('details', { class: 'tune-group', open: !!open[g.name] },
        el('summary', {}, g.name, n ? el('span', { class: 'tune-count' }, `${n} changed`) : null),
        g.name === 'Battery' ? [batteryPicker(), cgDisplay] : null,
        ...g.items.map((t) => row(t)), // (not map(row): its index and array would be taken as where to save)
        after[g.name]?.());
      det.addEventListener('toggle', () => {
        open[g.name] = det.open;
        saveOpen();
      });
      out.push(det);
    }

    const fileIn = el('input', {
      type: 'file', accept: '.json,application/json', style: 'display:none',
      onchange: async (e) => {
        const f = e.target.files?.[0];
        e.target.value = '';
        if (!f) return;
        try {
          const j = JSON.parse(await f.text());
          if (j.aircraft && j.aircraft !== entry.id && !confirm(`This tuning is for "${j.aircraft}", not the ${entry.name}. Load it anyway?`)) return;
          for (const k of Object.keys(values)) delete values[k];
          Object.assign(values, j.tuning ?? j);
          commit();
        } catch (err) {
          alert(`Couldn't read that file: ${err.message}`);
        }
      },
    });
    out.push(el('div', { class: 'row tune-files' },
      el('button', {
        onclick: () => {
          if (!Object.keys(values).length || !confirm(`Put all the ${entry.name}'s settings back to default?`)) return;
          for (const k of Object.keys(values)) delete values[k];
          commit();
        },
      }, 'Reset all'),
      el('button', {
        onclick: () => {
          const blob = new Blob([JSON.stringify({ aircraft: entry.id, tuning: values }, null, 1)], { type: 'application/json' });
          const a2 = el('a', { href: URL.createObjectURL(blob), download: `${entry.id}-tuning.json` });
          document.body.append(a2);
          a2.click();
          a2.remove();
        },
      }, 'Export'),
      el('button', { onclick: () => fileIn.click() }, 'Import'),
      fileIn));
    return out;
  }

  tab_mp() {
    const mp = this.opts.mp;
    const o = this.opts;
    const status = {
      off: 'Not connected.',
      connecting: mp.error || 'Connecting…',
      on: `Connected to room ${mp.room}.`,
      error: mp.error || 'Connection failed.',
    }[mp.status];
    const out = [
      el('p', { class: 'hint' }, 'Fly with friends: everyone who joins the same room code sees each other\'s aeroplanes. Each player keeps their own weather.'),
      this.#text('Your name', 'mpName', { maxlength: 20 }),
      el('label', { class: 'row' },
        el('span', { class: 'lbl' }, 'Room code'),
        el('input', {
          type: 'text', value: this.settings.mpRoom, maxlength: 24, spellcheck: 'false', autocomplete: 'off', style: 'text-transform: uppercase',
          // Save on every keystroke so Connect enables as soon as there is a code.
          oninput: (e) => {
            this.#set('mpRoom', e.target.value.trim().toUpperCase().replace(/[^A-Z0-9-]/g, ''));
            const btn = this.root.querySelector('#mp-connect');
            if (btn) btn.disabled = !this.settings.mpRoom;
          },
          onkeydown: (e) => {
            if (e.key === 'Enter' && this.settings.mpRoom && (mp.status === 'off' || mp.status === 'error')) o.onMpConnect();
          },
        }),
        el('button', { onclick: () => { this.#set('mpRoom', o.newRoomCode()); this.render(); } }, 'New code')),
      el('div', { class: 'row' },
        mp.status === 'on' || mp.status === 'connecting'
          ? el('button', { onclick: () => o.onMpDisconnect() }, 'Disconnect')
          : el('button', { id: 'mp-connect', onclick: () => o.onMpConnect(), disabled: !this.settings.mpRoom }, 'Connect'),
        el('span', { class: mp.status === 'error' ? 'mp-status err' : 'mp-status' }, status)),
    ];
    if (mp.status === 'on') {
      const name = (id) => getAircraft(id)?.name || id;
      out.push(
        el('h3', {}, `Pilots in the room (${mp.peers.size + 1})`),
        el('ul', { class: 'mp-list' },
          el('li', {}, `${this.settings.mpName} (you): ${name(this.settings.aircraft)}`),
          [...mp.peers.values()].map((p) => el('li', {}, `${p.name}: ${name(p.aircraft)}`))),
        el('div', { class: 'row' },
          el('span', { class: 'lbl' }, 'Invite link'),
          el('input', { type: 'text', readonly: true, value: o.inviteLink(), onclick: (e) => e.target.select() }),
          el('button', {
            onclick: (e) => {
              navigator.clipboard?.writeText(o.inviteLink()).then(() => (e.target.textContent = 'Copied'), () => {});
            },
          }, 'Copy')),
      );
    }
    out.push(
      el('h3', {}, 'Advanced'),
      this.#text('Server', 'mpServer', { placeholder: 'wss://…' }),
      el('p', { class: 'hint' }, 'The relay server to meet on (there is no built-in one): its wss:// address, e.g. your own Cloudflare Worker (see server/ in the code). Invite links include it.'),
    );
    return out;
  }

  /**
   * Collapsible groups for a tab (as Tuning, Weather and View have), which
   * are open remembered in this browser under `key`. Returns group(name, ...rows).
   */
  #groups(key, openAtFirst) {
    let open = {};
    try {
      open = JSON.parse(localStorage.getItem(key)) ?? openAtFirst;
    } catch {
      open = openAtFirst;
    }
    return (name, ...rows) => {
      const det = el('details', { class: 'tune-group weather-group', open: !!open[name] }, el('summary', {}, name), ...rows);
      det.addEventListener('toggle', () => {
        open[name] = det.open;
        try {
          localStorage.setItem(key, JSON.stringify(open));
        } catch {
          /* storage blocked */
        }
      });
      return det;
    };
  }

  tab_view() {
    const rangeLabel = r => r.cut ? `${r.name} (${r.cut} m / ${r.rough} m)` : r.name;
    const grassOptions = {
      auto: `Auto · ${rangeLabel(grassRange(qualityPreset(this.settings)))}`,
      ...Object.fromEntries(Object.entries(GRASS_RANGES).map(([key, r]) => [key, rangeLabel(r)])),
    };
    const group = this.#groups('rcsim.viewOpen', { Screen: true });
    return [
      group('Screen',
      this.#check('Show HUD / OSD (H)', 'showHud'),
      this.#check('Motor and ESC telemetry', 'showPower'),
      el('p', { class: 'hint' }, 'HUD shows rotor RPM, current and estimated motor and ESC temperatures in °C. Amber indicates current above the configured ESC rating. These estimates cannot establish safe hardware limits.'),
      this.#check('Control surface airspeed', 'showControlFlow'),
      el('p', { class: 'hint' }, 'Effective airflow in m/s at each control and the highest servo load. Paired aileron or elevon speeds are left / right.'),
      this.#check('Show stall on wings', 'showStall'),
      el('p', { class: 'hint' }, 'Green means attached flow, yellow approaching stall, orange partial separation and red heavy separation. The HUD shows the most separated section of each wing.'),
      this.#check('Full screen on phones and tablets (when you press Fly)', 'fullscreen'),
      ...(canFullscreen()
        ? [el('div', { class: 'row' }, el('button', { onclick: () => { toggleFullscreen(); this.opts.onClose(); } }, isFullscreen() ? 'Leave full screen (F)' : 'Full screen (F)'))]
        : [el('p', { class: 'hint' }, 'This browser can\'t go full screen. On an iPhone: tap Share, then Add to Home Screen, and open the simulator from there: it opens with no browser bars.')])),
      group('FPV',
      this.#select('Camera mount', 'fpvMount', { cockpit: "Pilot's eye (cockpit)", wing: 'Top wing pod' }),
      this.#range('Camera uptilt', 'fpvTilt', -10, 40, 1, (v) => `${v}°`),
      this.#range('Field of view (across)', 'fpvFov', 70, 170, 1, (v) => `${v}°`),
      this.#check('Motor vibration', 'fpvShake'),
      this.#select('Video system', 'fpvSystem', Object.fromEntries(Object.entries(VIDEO_SYSTEMS).map(([k, v]) => [k, v.name]).sort(([a], [b]) => (a === 'clear') - (b === 'clear')))),
      this.#select('Video transmitter power', 'fpvPower', VIDEO_POWERS),
      el('p', { class: 'hint' }, 'The picture weakens with distance, behind trees, buildings and hills, low over the ground, straight overhead, and in a steep bank that points a wingtip at the sky. Analog fills with static. DJI goes soft and blocky, then freezes. Walksnail is a little softer and smears and sticks for longer before it freezes. HDZero breaks up into coloured pixels. More power reaches further; 25 mW is the usual licence-free limit in the UK and Europe. Only the video is affected: you never lose control of the model.')),
      group('Line of sight',
      this.#range('Field of view (across)', 'losFov', 30, 170, 1, (v) => `${v}°`),
      this.#select('Auto-zoom', 'losZoom', { 0: 'Off', 1: 'Gentle', 2: 'Strong' }),
      this.#range('Pilot position (left/right)', 'pilotX', -60, 60, 1, (v) => `${v} m`),
      this.#range('Pilot position (fwd/back)', 'pilotZ', -10, 30, 1, (v) => `${v} m`)),
      group('Graphics',
      this.#select('Quality', 'graphics', Object.fromEntries(Object.entries(QUALITY).map(([k, q]) => [k, q.name]))),
      this.#select('Scenery distance', 'viewDistance', DISTANCES),
      this.#select('Grass detail distance', 'grassDistance', grassOptions),
      el('p', { class: 'hint' }, 'Distances show short grass first, then rough grass and flowers. Changes apply immediately. Off keeps the grass texture.'),
      this.#select('Trees and bushes', 'treeStyle', { fluffy: 'Leafy', classic: 'Classic (solid)' }),
      this.#check('Leaves face the camera (off: face the screen, as before)', 'cardsFaceCamera'),
      this.#check('Sun glare', 'sunGlare'),
      this.#fpsLimit(),
      this.#check('Lower the sharpness when needed to keep it smooth', 'autoSharpness'),
      this.#check('Vsync (in step with the screen)', 'vsync'),
      el('p', { class: 'hint' }, 'With vsync on, the frame rate can\'t go above the screen\'s refresh rate, so a higher limit does nothing. A limit saves battery and heat, and a steady 30 can feel smoother than a rate that jumps about. With vsync off, the game draws as fast as it can up to the limit: slightly less delay on the sticks, but more heat, and the browser still shows only as many frames as the screen can.'),
      el('p', { class: 'hint' }, 'Lower these if the picture is jerky. Low draws simpler trees and fewer pixels; a shorter distance leaves out far trees and brings the haze in. Leafy trees lose their leaves in winter; classic ones are a little quicker to draw. Changing quality, scenery distance or tree style reloads the simulator.')),
      ...(LOCATION.data ? [group('Scenery',
        this.#select('Scenery', 'scenery', { built: 'Built in (LIDAR and OpenStreetMap)', google: 'Google photorealistic 3D' }),
        this.#text('Google Maps API key', 'googleKey', { type: 'password', placeholder: 'AIza…' }),
        el('p', { class: 'hint' }, 'Google photorealistic 3D needs your own Google Maps Platform API key with the Map Tiles API enabled (and billing set up). The key stays in this browser. Google\'s tiles replace the ground and buildings; the trees, hedges and fences stay, and are what you fly into. Press O to switch them on and off in flight.'),
        el('p', { class: 'hint' }, `Google bills per session: each page load that shows the tiles starts one (good for 3 hours); switching off and on again doesn't. Sessions started from this browser this month: ${googleSessions().count}. Tip: leave the tiles off while reloading a lot, and set a daily cap on root tileset requests in the Google Cloud console.`))] : []),
    ];
  }

  tab_debug() {
    const report = this.opts.perfReport?.() ?? '';
    const box = el('textarea', { class: 'perf-report', readonly: true, rows: 14, onfocus: (e) => e.target.select() });
    box.value = report;
    const copy = el('button', {
      onclick: async () => {
        try {
          await navigator.clipboard.writeText(report);
          copy.textContent = 'Copied';
        } catch {
          box.focus(); // (not allowed here: selected, to copy by hand)
        }
      },
    }, 'Copy results');
    return [
      this.#check('Show position', 'debugPosition'),
      el('p', { class: 'hint' }, 'Shows where the plane and the camera are, to report a problem by. Tap it to copy it.'),
      el('div', { class: 'row' }, el('button', { onclick: () => this.opts.onMoveView() }, 'Move the view by hand')),
      el('p', { class: 'hint' }, 'Stops the plane where it is, and lets you move the camera anywhere: drag to look, hold the arrows to move. For taking pictures of something.'),
      this.#select('Drawing times', 'debugStats', { off: 'Off', times: 'Frame rate and totals', parts: 'Everything, by part' }),
      el('p', { class: 'hint' }, 'Shows how long each frame takes, and whether the processor or the graphics card is holding it back. "By part" also times trees, grass, buildings and so on, which slows things a little itself. Graphics card times need Chrome or Edge, and not every phone gives them; triangles and draws always show.'),
      this.#check('Colour the levels of detail', 'debugLod'),
      el('div', { class: 'lod-key' }, Object.entries(LOD_COLOURS).map(([name, { css, what }]) =>
        el('div', {}, el('span', { class: 'swatch', style: `background:${css}` }), `${name}: ${what}`))),
      ...(report
        ? [el('p', { class: 'hint' }, 'Where you are, and your last ten seconds of flying if the times are on:'), box, el('div', { class: 'row' }, copy)]
        : [el('p', { class: 'hint' }, 'Turn the times on and fly for ten seconds, then come back here to copy the results.')]),
    ];
  }

  tab_env() {
    const compass = (v) => {
      const names = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
      return `${v}° (${names[Math.round(v / 45) % 8]})`;
    };
    // Collapsible groups (which are open: remembered in this browser).
    const cloudKey = cloudSettingKey(this.settings.graphics);
    const group = this.#groups('rcsim.weatherOpen', { Wind: true, Time: true });
    return [
      group('Wind',
        this.#range('Wind speed', 'windSpeed', 0, 12, 0.5, (v) => `${v} m/s (${Math.round(v * 3.6)} km/h)`),
        this.#range('Wind from', 'windDir', 0, 359, 5, compass),
        this.#range('Turbulence', 'turbulence', 0, 1, 0.05, (v) => `${Math.round(v * 100)}%`),
        this.#check('Moving wind arrows (U)', 'windArrows'),
        this.#select('Arrow density', 'windArrowDensity', { sparse: 'Sparse', normal: 'Normal', dense: 'Dense' }),
        this.#select('Arrow range', 'windArrowRange', { close: 'Close (18 m)', local: 'Local (36 m)', field: 'Field (120 m)' }),
        el('p', { class: 'hint' }, 'Arrows follow the air. Longer arrows mean faster wind. Blue shows smooth air, amber and red show stronger gusts and eddies. The HUD shows wind and gust strength at the model in m/s.')),
      group('Soaring',
        this.#range('Thermals', 'thermalStrength', 0, 6, 0.5, (v) => v ? `${v} m/s` : 'Off'),
        this.#check('Slope lift', 'slopeLift'),
        el('p', { class: 'hint' }, 'Try 4 m/s thermals in calm air. Start in the air, cut power and circle near the start. AIR shows rising (+) or sinking (−) air. For slope lift, fly along a hillside facing the wind.')),
      group('Time',
        this.#range('Time of day', 'timeOfDay', 0, 24, 0.25, formatHours),
        this.#range('Time of year', 'dayOfYear', 1, 365, 1, (d) => `${formatDay(d)} ${phaseSign(julianDay(new Date().getFullYear(), d, 22))}`),
        this.#check('Use my clock (time and date)', 'useClock'),
        this.#select('Moon', 'moon', { real: 'Real (its phase that night)', full: 'Always full (brighter nights)' })),
      group('Clouds',
        this.#range('Cloud cover', 'cloudCover', 0, 1, 0.05, (v) => (v < 0.05 ? 'Clear' : v > 0.85 ? 'Overcast' : `${Math.round(v * 100)}%`)),
        this.#select('Cloud type', 'cloudType', { auto: 'Changing (by season and day)', ...Object.fromEntries(Object.entries(CLOUD_TYPES).map(([k, t]) => [k, t.name])) }),
        this.#check('Sunbeams through the clouds', 'godRays'),
        cloudKey ? this.#check('3D clouds (higher GPU load)', cloudKey) : null),
      group('Mist and fog',
        this.#select('Mist and fog', 'mist', { seasonal: 'Seasonal (spring and autumn mornings)', off: 'Off', light: 'Light mist', thick: 'Thick fog' }),
        this.#select('Low cloud', 'lowCloud', { seasonal: 'Seasonal (spring and autumn)', off: 'Off', broken: 'Broken', overcast: 'Overcast' })),
      group('Snow and ice',
        this.#select('Snow', 'snow', { seasonal: 'Seasonal (some winter days)', off: 'Off', dusting: 'A dusting on the ground', lying: 'Lying snow', light: 'Light snowfall', heavy: 'Heavy snowfall' }),
        this.#select('Ice on the water', 'ice', { seasonal: 'Seasonal (January and February)', off: 'Off', deep: 'Deep winter' })),
      el('p', { class: 'hint' }, 'You stand at the flight line facing north; the runway runs east–west in front of you.'),
    ];
  }

  tab_controls() {
    const inp = this.input;
    const cfg = inp.config;
    const pads = inp.listGamepads();
    const padSel = el('select', {
      onchange: (e) => { cfg.gamepadIndex = e.target.value === '' ? null : Number(e.target.value); inp.save(); },
    }, el('option', { value: '' }, pads.length ? 'First connected' : 'None detected — plug in and move a stick'),
    pads.map((p) => el('option', { value: p.index, selected: cfg.gamepadIndex === p.index }, `${p.index}: ${p.id}`)));

    const rows = CHANNELS.map((ch) => {
      const a = cfg.axes[ch];
      const pad = inp.getGamepad();
      const nAxes = Math.max(8, pad?.axes.length ?? 0);
      const nButtons = pad?.buttons.length ?? 0;
      const isBtn = a.kind === 'button';
      const axisSel = el('select', {
        onchange: (e) => {
          const v = e.target.value;
          mapChannel(a, v[0] === 'b' ? 'button' : 'axis', Number(v.slice(1)));
          inp.save();
        },
      },
      Array.from({ length: nAxes }, (_, i) => el('option', { value: `a${i}`, selected: !isBtn && a.index === i }, `Axis ${i}`)),
      Array.from({ length: nButtons }, (_, i) => el('option', { value: `b${i}`, selected: isBtn && a.index === i }, `Button ${i} (analog)`)));
      const bar = el('div', { class: 'bar' }, el('div', { class: 'fill', 'data-ch': ch }));
      return el('div', { class: 'chan' },
        el('span', { class: 'lbl' }, CH_LABEL[ch]),
        axisSel,
        el('label', { class: 'inv' }, el('input', { type: 'checkbox', checked: a.invert, onchange: (e) => { a.invert = e.target.checked; inp.save(); } }), 'Reverse'),
        el('button', { onclick: (e) => this.#detect(ch, e.target) }, 'Detect'),
        bar);
    });

    const expoRow = (ch) => el('div', { class: 'chan' },
      el('span', { class: 'lbl' }, CH_LABEL[ch]),
      el('span', {}, 'Expo'),
      el('input', { type: 'range', min: 0, max: 0.9, step: 0.05, value: cfg.expo[ch], oninput: (e) => { cfg.expo[ch] = parseFloat(e.target.value); inp.save(); } }),
      el('span', {}, 'Rate'),
      el('input', { type: 'range', min: 0.3, max: 1, step: 0.05, value: cfg.rates[ch], oninput: (e) => { cfg.rates[ch] = parseFloat(e.target.value); inp.save(); } }));

    const switchRow = ([name, def]) => {
      const m = cfg.switches[name];
      const change = (o) => { inp.setSwitch(name, { ...m, ...o }); this.render(); };
      return el('div', { class: 'chan switch' },
        el('span', { class: 'lbl' }, def.label),
        el('span', { class: 'val' }, m ? `${m.kind === 'axis' ? 'Axis' : 'Button'} ${m.index}` : 'not set'),
        m && el('span', { class: 'val', 'data-switch': name }, ''),
        el('button', { onclick: (e) => this.#detectSwitch(name, e.target) }, 'Detect'),
        m && el('button', { title: 'Take this switch off', onclick: () => { inp.setSwitch(name, null); this.render(); } }, 'Clear'),
        m && el('label', { class: 'inv' }, el('input', { type: 'checkbox', checked: m.invert, onchange: (e) => change({ invert: e.target.checked }) }), 'Reverse'),
        m && def.kind !== 'follow' ? null : m && el('select', { onchange: (e) => change({ mode: e.target.value }) },
          el('option', { value: 'follow', selected: m.mode !== 'press' }, 'Follows the switch'),
          el('option', { value: 'press', selected: m.mode === 'press' }, 'Next at each press')));
    };

    const group = this.#groups('rcsim.txOpen', { Device: true, 'Channel mapping': true });
    return [
      group('Device',
      el('p', { class: 'hint' }, 'Connect your transmitter by USB (EdgeTX/OpenTX: choose "USB Joystick (HID)"), or use a USB sim dongle. Move a stick so the browser notices it.'),
      this.#select('On-screen sticks', 'touchControls', { auto: 'Auto (touch screens)', on: 'Always show', off: 'Off' }),
      this.#select('Stick mode', 'stickMode', { 2: 'Mode 2 (throttle left)', 1: 'Mode 1 (throttle right)' }),
      el('label', { class: 'row' }, el('span', { class: 'lbl' }, 'Device'), padSel),
      el('div', { class: 'status', id: 'pad-status' }, inp.gamepadName || 'No transmitter detected — keyboard active'),
      el('div', { class: 'hint', id: 'pad-raw', style: 'font-family: monospace; word-break: break-all' }, ''),
      el('p', { class: 'hint' }, 'On phones the browser may move or drop some joystick axes, or report them as analog buttons. Use Detect and move just that stick; if a channel never responds, set your radio\'s USB joystick to map the channels to X, Y, Z and Rz.')),
      group('Channel mapping',
      el('p', { class: 'hint' }, 'Bars should move right for: right aileron, pull back (up elevator), right rudder, throttle up. Use Reverse if not.'),
      ...rows,
      el('div', { class: 'row' },
        el('button', { onclick: (e) => this.#calibrate(e.target) }, this.calibrating ? 'Finish calibration' : 'Calibrate sticks'),
        el('button', { onclick: () => { inp.resetConfig(); this.render(); } }, 'Reset to defaults')),
      el('p', { class: 'hint', id: 'cal-hint' }, this.calibrating ? 'Move every stick to all its extremes, centre the sticks (throttle low), then press Finish.' : '')),
      group('Expo & rates',
      ...['roll', 'pitch', 'yaw'].map(expoRow)),
      group('Switches & knobs',
      el('p', { class: 'hint' }, 'Put the switch in its off (or up) position, press Detect, then flip it. Any switch, button, slider or knob will do, as long as your radio sends it: in EdgeTX, give it a channel in the model\'s Mixes. Flaps, dual rates and flight assist use all three positions of a 3-position switch.'),
      ...Object.entries(SWITCHES).map(switchRow),
      el('label', { class: 'row' }, el('span', { class: 'lbl' }, 'Low rates'),
        el('input', { type: 'range', min: 0.3, max: 1, step: 0.05, value: cfg.lowRate, oninput: (e) => { cfg.lowRate = parseFloat(e.target.value); e.target.nextSibling.textContent = `${Math.round(cfg.lowRate * 100)}%`; inp.save(); } }),
        el('span', { class: 'val' }, `${Math.round(cfg.lowRate * 100)}%`))),
      group('Keyboard',
      el('p', { class: 'hint' }, 'Arrows (or I J K L): aileron/elevator · A/D: rudder · W/S: throttle · R: reset · X: save start position · C: camera · V: watch an AI flyer · G: flight assist · Q: flaps (Super Cub, Ultra Stick) · E: start or stop the engine (Ultra Stick) · B: smoke · U: wind arrows · P: pause · H: HUD · M: mute · F: full screen · Enter/T: chat · Esc: menu')),
    ];
  }

  tab_help() {
    return [
      el('h3', {}, 'Flying the Buschtrottel'),
      el('ul', {},
        el('li', {}, 'A light, slow STOL foamie: it lifts off in a few metres at full power. Ease the throttle back once airborne.'),
        el('li', {}, 'The tail wheel steers with the rudder. The high-wing versions roll strongly with rudder, so you can fly them on three channels.'),
        el('li', {}, 'Power pitches the nose up a little; it is trimmed for hands-off cruise at about 40% throttle.')),
      el('h3', {}, 'Flying the S.E.5a'),
      el('ul', {},
        el('li', {}, 'Take off into wind (the windsock tail points downwind). Open the throttle smoothly and hold a little right rudder against the swing; let the tail come up, then ease back.'),
        el('li', {}, 'It is a biplane with lots of drag: it slows down fast when you throttle back. Keep speed up on the approach and flare gently for a three-pointer.'),
        el('li', {}, 'The 900 mm E-flite is light and quick: it reacts fast, and hauled back when slow it stalls abruptly and drops a wing.'),
        el('li', {}, 'Flight assist mirrors E-flite BNF receivers: AS3X damps gusts and wobbles; SAFE also levels the wings when you let go and limits bank and pitch. Switch modes in flight with G or an assigned transmitter switch.'),
        el('li', {}, 'Coordinate turns with a little rudder; rudder alone also rolls it, slowly.'),
        el('li', {}, 'Low and slow in a turn will drop a wing. Unload (release elevator) to recover.')),
      el('h3', {}, 'Views'),
      el('ul', {},
        el('li', {}, 'Line of sight: you stand at the flight line like a real RC pilot. Auto-zoom keeps the model visible at distance.'),
        el('li', {}, "FPV: from the pilot's seat looking past the guns and the radiator, or a top-wing camera pod. Adjust uptilt and FOV under View."),
        el('li', {}, 'Chase: a follow camera, handy for learning.')),
      ...(LOCATION.data || LOCATION.credits ? [el('h3', {}, `${LOCATION.name} scenery`), el('p', { class: 'hint' }, LOCATION.data?.credits ?? LOCATION.credits)] : []),
    ];
  }

  /** Called every frame while open to animate live bars. */
  tick() {
    if (!this.visible || this.tab !== 'controls') return;
    for (const ch of CHANNELS) {
      const f = this.root.querySelector(`.fill[data-ch="${ch}"]`);
      if (!f) continue;
      const v = this.input.raw[ch];
      const pos = ch === 'throttle' ? v : (v + 1) / 2;
      f.style.width = `${Math.max(0, Math.min(1, pos)) * 100}%`;
    }
    for (const s of this.root.querySelectorAll('[data-switch]')) {
      s.textContent = this.input.gamepadName ? this.input.switches.describe(s.dataset.switch, this.input.config.switches[s.dataset.switch]) : '';
    }
    const st = this.root.querySelector('#pad-status');
    if (st) st.textContent = this.input.gamepadName ? `Connected: ${this.input.gamepadName} (${this.input.source})` : 'No transmitter detected — keyboard active';
    const pad = this.input.getGamepad();
    const rawEl = this.root.querySelector('#pad-raw');
    if (rawEl) {
      const pressed = pad?.buttons.map((b, i) => (b.value ? `${i}:${b.value.toFixed(2)}` : null)).filter(Boolean);
      rawEl.textContent = pad
        ? `Axes: ${pad.axes.map((v, i) => `${i}:${v.toFixed(2)}`).join(' ')} | Buttons: ${pressed.join(' ') || 'none'} | mapping: ${pad.mapping || 'none'}`
        : '';
    }
    if (this.calibrating && pad) {
      const c = this.calibrating;
      const note = (key, v) => {
        c.min[key] = Math.min(c.min[key] ?? v, v);
        c.max[key] = Math.max(c.max[key] ?? v, v);
      };
      pad.axes.forEach((v, i) => note(`a${i}`, v));
      pad.buttons.forEach((b, i) => note(`b${i}`, b.value * 2 - 1));
    }
  }

  #detect(ch, btn) {
    const pad = this.input.getGamepad();
    if (!pad) {
      btn.textContent = 'No device';
      return;
    }
    const read = (p) => [...p.axes.map((v, i) => ['axis', i, v]), ...p.buttons.map((b, i) => ['button', i, b.value * 2 - 1])];
    const base = read(pad);
    btn.textContent = 'Move stick…';
    const start = performance.now();
    const poll = () => {
      const p = this.input.getGamepad();
      if (!p) return;
      let best = null;
      let bestD = 0.4;
      read(p).forEach(([kind, i, v], k) => {
        const d = Math.abs(v - (base[k]?.[2] ?? v));
        if (d > bestD) {
          bestD = d;
          best = [kind, i];
        }
      });
      if (best) {
        mapChannel(this.input.config.axes[ch], best[0], best[1]);
        this.input.save();
        this.render();
        return;
      }
      if (performance.now() - start < 8000) requestAnimationFrame(poll);
      else btn.textContent = 'Detect';
    };
    requestAnimationFrame(poll);
  }

  #detectSwitch(name, btn) {
    const inp = this.input;
    const pad = inp.getGamepad();
    if (!pad) {
      btn.textContent = 'No device';
      return;
    }
    if (inp.detecting) return;
    const base = readAll(pad);
    btn.textContent = 'Flip switch…';
    inp.detecting = true; // (don't reset the plane while finding the reset switch)
    const start = performance.now();
    let found = null;
    let foundAt = 0;
    const done = () => {
      inp.detecting = false;
      if (found) inp.setSwitch(name, found);
      this.render();
    };
    const poll = () => {
      const p = inp.getGamepad();
      const now = performance.now();
      if (p && !found) {
        const m = movedInput(base, p);
        if (m) {
          // Whichever way it went is on.
          found = { kind: m.kind, index: m.index, invert: !m.up, mode: 'follow' };
          foundAt = now;
          btn.textContent = 'Got it…';
        }
      } else if (p && found && found.mode === 'follow' && found.kind === 'button') {
        // Let go again already: a push button, not a switch.
        const was = base.find((b) => b[0] === 'button' && b[1] === found.index)[2];
        if (Math.abs(rawInput(p, 'button', found.index) - was) < 0.4) found.mode = 'press';
      }
      if (found ? now - foundAt > 700 : now - start > 8000) done();
      else requestAnimationFrame(poll);
    };
    requestAnimationFrame(poll);
  }

  #calibrate() {
    const pad = this.input.getGamepad();
    if (!this.calibrating) {
      if (!pad) return;
      this.calibrating = { min: [], max: [] };
      this.render();
      return;
    }
    const c = this.calibrating;
    const cfg = this.input.config;
    if (pad) {
      for (const ch of CHANNELS) {
        const a = cfg.axes[ch];
        const key = `${a.kind === 'button' ? 'b' : 'a'}${a.index}`;
        const lo = c.min[key];
        const hi = c.max[key];
        if (lo == null || hi == null || hi - lo < 0.2) continue;
        a.min = lo;
        a.max = hi;
        a.center = ch === 'throttle' ? (lo + hi) / 2 : rawInput(pad, a.kind, a.index);
      }
    }
    this.calibrating = null;
    this.input.save();
    this.render();
  }
}
