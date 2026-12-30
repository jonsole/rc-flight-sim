// High scores: one table per board (a field, challenge and difficulty), the
// best of each player, best first. The rules only: where a table is kept is
// up to the caller (a Durable Object in index.js, memory in relay.js).
//
//   GET  /scores/<board>?player=<key>   -> { board, top: [entry], you }
//   POST /scores/<board>                { player, name, aircraft, value } -> the same
//
// entry: { rank, name, aircraft, value, date, you }. `player` is a
// random key each browser makes for itself: it says which row is yours, and is
// never sent back out. Scores come from the players' own browsers, so they
// can only be checked for being possible, not for being honest.

/** The challenges, and whether a higher score is better; `run` is each field's own race. */
const CHALLENGES = { run: false, hoops: false, limbo: true, pylons: false, streamers: false, spot: null, net: false, balloons: true };
export const FIELDS = ['home', 'waterbeach', 'impington', 'glocknerhof', 'reiteralm', 'bohinj'];
const LEVELS = ['easy', 'normal', 'hard'];
const MINUTES = ['2min', '5min', '10min'];
export const KEEP = 100; // rows in a table
const SHOW = 10; // rows sent
const MAX_BODY = 1024;

const clean = (s, max) => String(s ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202f\u2066-\u2069<>]/g, '').trim().slice(0, max);

/** "run:hard:reiteralm" or "balloons:easy:5min:home" -> { id, higher }, or null if there's no such board. */
export function parseBoard(id) {
  const p = String(id).split(':');
  const [mode, level] = p;
  if (!Object.hasOwn(CHALLENGES, mode) || !LEVELS.includes(level) || !FIELDS.includes(p.at(-1))) return null;
  if (mode === 'balloons' ? p.length !== 4 || !MINUTES.includes(p[2]) : p.length !== 3) return null;
  return { id, mode, higher: !!CHALLENGES[mode] };
}

const PLAYER = /^[a-z0-9]{16,40}$/i;

/** A score sent in, checked: the row to keep, or null if it can't be right. */
export function parseEntry(board, body, now = Date.now()) {
  if (!body || typeof body !== 'object') return null;
  const name = clean(body.name, 20);
  const value = body.value;
  if (!name || !PLAYER.test(body.player ?? '') || typeof value !== 'number' || !Number.isFinite(value)) return null;
  // (Nothing takes under 3 s or over an hour; counts are whole and not in the thousands.)
  const timed = !board.higher && board.mode !== 'spot';
  if (timed ? value < 3 || value > 3600 : value < 0 || value > 2000) return null;
  return { player: body.player, name, aircraft: clean(body.aircraft, 40), value, date: now };
}

/** `rows` with `entry` in, if it's that player's best: { rows, changed }. */
export function place(rows, entry, higher) {
  const better = (a, b) => (higher ? a.value > b.value : a.value < b.value);
  const old = rows.find((r) => r.player === entry.player);
  if (old && !better(entry, old)) {
    if (old.name === entry.name) return { rows, changed: false };
    // (Only a new name: shown on the score they have.)
    return { rows: rows.map((r) => (r === old ? { ...r, name: entry.name } : r)), changed: true };
  }
  const out = rows.filter((r) => r !== old);
  let i = 0;
  while (i < out.length && !better(entry, out[i])) i++;
  if (i >= KEEP) return { rows, changed: false };
  out.splice(i, 0, entry);
  return { rows: out.slice(0, KEEP), changed: true };
}

/** What's sent out: the top rows, and yours wherever it is. Never anyone's key. */
export function view(board, rows, player) {
  const out = rows.map(({ player: p, ...r }, i) => ({ rank: i + 1, ...r, you: p === player }));
  return { board: board.id, top: out.slice(0, SHOW), you: out.find((r) => r.you) ?? null };
}

const json = (status, data, headers) => new Response(JSON.stringify(data), { status, headers: { ...headers, 'content-type': 'application/json' } });

/**
 * A request for /scores/...: `store(board)` is { get() -> rows, put(rows) },
 * `allow(request)` false when a sender has sent too many.
 */
export async function handleScores(request, { origin, allowed, store, allow = () => true, now = Date.now }) {
  const cors = { 'access-control-allow-origin': allowed ? origin || '*' : 'null', 'access-control-allow-methods': 'GET, POST', 'access-control-allow-headers': 'content-type', vary: 'origin', 'cache-control': 'no-store' };
  if (!allowed) return json(403, { error: 'Origin not allowed' }, cors);
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  const url = new URL(request.url);
  let id = '';
  try {
    id = decodeURIComponent(url.pathname.slice('/scores/'.length));
  } catch {
    /* not a board */
  }
  const board = parseBoard(id);
  if (!board) return json(404, { error: 'No such board' }, cors);
  if (request.method === 'GET') return json(200, view(board, await store(board.id).get(), url.searchParams.get('player')), cors);
  if (request.method !== 'POST') return json(405, { error: 'GET or POST' }, cors);
  if (!allow(request)) return json(429, { error: 'Too many scores: wait a minute' }, cors);
  const text = await request.text();
  let body = null;
  try {
    if (text.length <= MAX_BODY) body = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  const entry = parseEntry(board, body, now());
  if (!entry) return json(400, { error: 'Not a score' }, cors);
  const s = store(board.id);
  const { rows, changed } = place(await s.get(), entry, board.higher);
  if (changed) await s.put(rows);
  return json(200, view(board, rows, entry.player), cors);
}

/** At most `max` scores a minute from each address. */
export function limiter(max = 12, now = Date.now) {
  const seen = new Map();
  return (who) => {
    const t = now();
    for (const [k, v] of seen) if (t - v.from > 60000) seen.delete(k);
    const s = seen.get(who) ?? { from: t, n: 0 };
    seen.set(who, s);
    return ++s.n <= max;
  };
}
