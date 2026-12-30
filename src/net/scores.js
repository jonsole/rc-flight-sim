// Online high scores: sends each finished challenge to the score server
// (server/src/scores.js) and fetches the tables. The server keeps each
// player's best. A score that couldn't be sent is kept in this browser and
// sent next time.
import { SCORE_SERVER } from './config.js';
import { formatTime } from '../game/time.js';

const PLAYER_KEY = 'rcsim.player';
const UNSENT_KEY = 'rcsim.unsentScores';
const FRESH = 30000; // ms a fetched table is good for

/** The table a challenge's scores go in: "run:hard:reiteralm", "balloons:easy:5min:home". */
export function boardId(mode, level, field, minutes) {
  return mode === 'balloons' ? `${mode}:${level}:${minutes}min:${field}` : `${mode}:${level}:${field}`;
}

/** A score as shown in a table. */
export function scoreText(board, value) {
  const mode = board.split(':')[0];
  if (mode === 'balloons') return `${value} balloon${value === 1 ? '' : 's'}`;
  if (mode === 'limbo') return `${value} under`;
  if (mode === 'spot') return `${value.toFixed(1)} m`;
  return formatTime(value);
}

/** This browser's own random key: whose row is whose. */
function playerKey(storage) {
  let k = storage?.getItem(PLAYER_KEY);
  if (!k) {
    k = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
    storage?.setItem(PLAYER_KEY, k);
  }
  return k;
}

const store = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null; // blocked
  }
};

export class OnlineScores {
  /** @param {object} o { server() -> address or '', name(), on() -> share scores?, onChange() } */
  constructor(o) {
    this.o = o;
    this.tables = new Map(); // board -> { at, data | null, error, busy }
    try {
      this.player = playerKey(store());
    } catch {
      this.player = playerKey(null);
    }
  }

  /** The server's address for plain requests, or ''. */
  get base() {
    const s = SCORE_SERVER || this.o.server?.() || '';
    return /^wss?:\/\/\S+$/i.test(s) ? s.replace(/^ws/i, 'http').replace(/\/+$/, '') : '';
  }

  get on() {
    return !!this.base && this.o.on();
  }

  async #ask(board, body) {
    const url = `${this.base}/scores/${encodeURIComponent(board)}`;
    const r = await fetch(body ? url : `${url}?player=${this.player}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
      ...(body && { method: 'POST', body: JSON.stringify(body) }), // (as plain text: no extra request to ask first)
    });
    if (!r.ok) throw Object.assign(new Error(`${r.status}`), { status: r.status });
    return r.json();
  }

  /** A table as last fetched ({ data, error }), fetching it again if it's old. */
  table(board) {
    if (!this.on) return null;
    const t = this.tables.get(board) ?? { at: -Infinity, data: null, error: false, busy: false };
    this.tables.set(board, t);
    if (!t.busy && Date.now() - t.at > FRESH) {
      t.busy = true;
      this.#ask(board).then((d) => this.#got(board, d), () => this.#got(board, null));
    }
    return t;
  }

  #got(board, data) {
    this.tables.set(board, { at: Date.now(), data: data ?? this.tables.get(board)?.data ?? null, error: !data, busy: false });
    this.o.onChange?.();
  }

  #unsent() {
    try {
      return JSON.parse(store()?.getItem(UNSENT_KEY)) ?? {};
    } catch {
      return {};
    }
  }

  #keep(all) {
    try {
      store()?.setItem(UNSENT_KEY, JSON.stringify(all));
    } catch {
      /* storage blocked */
    }
  }

  /** Send a finished challenge. Resolves to your place in the table ({ rank, value, ... }), or null. */
  async send(board, value, aircraft) {
    if (!this.on) return null;
    try {
      const data = await this.#ask(board, { player: this.player, name: this.o.name(), aircraft, value });
      this.#got(board, data);
      return data.you;
    } catch (e) {
      // (Refused outright: no use trying it again.)
      if (!(e.status >= 400 && e.status < 500 && e.status !== 429)) this.#later(board, value, aircraft);
      return null;
    }
  }

  #later(board, value, aircraft) {
    const all = this.#unsent();
    const higher = /^(balloons|limbo):/.test(board);
    const old = all[board];
    if (!old || (higher ? value > old.value : value < old.value)) all[board] = { value, aircraft };
    this.#keep(all);
  }

  /** Send what couldn't be sent before. */
  async catchUp() {
    if (!this.on) return;
    const all = this.#unsent();
    this.#keep({});
    for (const [board, s] of Object.entries(all)) await this.send(board, s.value, s.aircraft);
  }
}
