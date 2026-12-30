// Online high scores: the server's rules (server/src/scores.js) and the game's side (src/net/scores.js).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FIELDS, KEEP, handleScores, limiter, parseBoard, parseEntry, place, view } from '../server/src/scores.js';
import { OnlineScores, boardId, scoreText } from '../src/net/scores.js';
import { LOCATIONS } from '../src/sim/location.js';
import { MODES, MINUTES, LEVELS } from '../src/game/challenges.js';

const key = (n) => String(n).padStart(20, 'a');
const entry = (n, value, name = `P${n}`) => ({ player: key(n), name, aircraft: 'x', value, date: 1 });

describe('the score server', () => {
  it('has a table for every challenge the game has, and no others', () => {
    for (const field of FIELDS) {
      for (const [mode, m] of Object.entries(MODES)) {
        if (mode === 'none') continue;
        for (const level of Object.keys(LEVELS)) {
          for (const min of MINUTES) {
            const b = parseBoard(boardId(mode, level, field, min));
            expect(b, `${mode} ${field}`).not.toBeNull();
            expect(b.higher).toBe(!!m.Course.higher);
          }
        }
      }
    }
    const known = LOCATIONS.map((l) => l.id).filter((f) => f !== 'dolomites');
    expect([...FIELDS].sort()).toEqual(known.sort());
    for (const id of ['', 'run', 'run:hard', 'run:hard:mars', 'run:silly:home', 'constructor:hard:home', 'balloons:hard:home', 'run:hard:x:home']) expect(parseBoard(id), id).toBeNull();
  });

  it('refuses scores that can\'t be right', () => {
    const run = parseBoard('run:hard:home');
    const ok = { player: key(1), name: ' Ann\u0007 <b>', aircraft: 'x', value: 40 };
    expect(parseEntry(run, ok).name).toBe('Ann b');
    for (const bad of [{ name: '' }, { name: '\u200b' }, { player: 'me' }, { player: undefined }, { value: '40' }, { value: NaN }, { value: 0.5 }, { value: -3 }, { value: 1e9 }]) expect(parseEntry(run, { ...ok, ...bad })).toBeNull();
    expect(parseEntry(run, null)).toBeNull();
    expect(parseEntry(parseBoard('spot:easy:home'), { ...ok, value: 0.4 })).not.toBeNull();
  });

  it('keeps each player\'s best, best first, and a new name', () => {
    let rows = [];
    for (const e of [entry(1, 50), entry(2, 40), entry(1, 45), entry(1, 60), entry(3, 40)]) ({ rows } = place(rows, e, false));
    expect(rows.map((r) => [r.name, r.value])).toEqual([['P2', 40], ['P3', 40], ['P1', 45]]);
    ({ rows } = place(rows, entry(1, 99, 'New'), false));
    expect(rows[2]).toMatchObject({ name: 'New', value: 45 });
    for (let i = 10; i < 10 + KEEP + 20; i++) ({ rows } = place(rows, entry(i, 100 + i), false));
    expect(rows).toHaveLength(KEEP);
    expect(place([entry(1, 5)], entry(2, 7), true).rows[0].name).toBe('P2');
  });

  it('shows the top ten and yours, never anyone\'s key', () => {
    const rows = Array.from({ length: 30 }, (_, i) => entry(i, 10 + i));
    const v = view({ id: 'b' }, rows, key(20));
    expect(v.top).toHaveLength(10);
    expect(v.you).toMatchObject({ rank: 21, value: 30, you: true });
    expect(JSON.stringify(v)).not.toContain('aaaa');
  });

  it('answers requests: only from the game\'s pages, and not too many', async () => {
    const boards = new Map();
    const store = (id) => ({ get: async () => boards.get(id) ?? [], put: async (r) => boards.set(id, r) });
    const limit = limiter(2);
    const ask = (method, path, body, allowed = true) => handleScores(new Request(`http://s${path}`, { method, body: body && JSON.stringify(body) }), { origin: 'https://game', allowed, store, allow: () => limit('ip') });
    const send = { player: key(1), name: 'Ann', aircraft: 'x', value: 40 };
    const r = await ask('POST', '/scores/run%3Ahard%3Ahome', send);
    expect(r.status).toBe(200);
    expect(r.headers.get('access-control-allow-origin')).toBe('https://game');
    expect((await r.json()).you.rank).toBe(1);
    expect((await (await ask('GET', `/scores/run:hard:home?player=${key(1)}`)).json()).you.name).toBe('Ann');
    expect((await ask('GET', '/scores/%zz')).status).toBe(404);
    expect((await ask('POST', '/scores/run:hard:home', send, false)).status).toBe(403);
    expect((await ask('POST', '/scores/run:hard:home', { ...send, name: 'x'.repeat(3000) })).status).toBe(400);
    expect((await ask('POST', '/scores/run:hard:home', send)).status).toBe(429);
    expect((await ask('OPTIONS', '/scores/run:hard:home')).status).toBe(204);
  });
});

describe('the game\'s side', () => {
  let kept;
  beforeEach(() => {
    kept = new Map();
    vi.stubGlobal('localStorage', { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v) });
  });
  afterEach(() => vi.unstubAllGlobals());
  const make = (o = {}) => new OnlineScores({ server: () => 'wss://s.example', name: () => 'Ann', on: () => true, ...o });

  it('sends a score with your name, and says where it puts you', async () => {
    const fetch = vi.fn(async (_url, o) => ({ ok: true, json: async () => ({ top: [], you: { rank: 3, value: JSON.parse(o.body).value } }) }));
    vi.stubGlobal('fetch', fetch);
    const s = make();
    expect(await s.send('run:hard:home', 41.2, 'x')).toMatchObject({ rank: 3 });
    expect(fetch.mock.calls[0][0]).toBe('https://s.example/scores/run%3Ahard%3Ahome');
    expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ player: s.player, name: 'Ann', aircraft: 'x', value: 41.2 });
    expect(make().player).toBe(s.player); // (the same next time)
  });

  it('sends nothing with sharing off, or with no server', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    for (const o of [{ on: () => false }, { server: () => '' }]) {
      expect(await make(o).send('run:hard:home', 41, 'x')).toBeNull();
      expect(make(o).table('run:hard:home')).toBeNull();
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('keeps the best score it couldn\'t send, and sends it later', async () => {
    let up = false;
    const sent = [];
    vi.stubGlobal('fetch', async (_u, o) => {
      if (!up) throw new Error('offline');
      sent.push(JSON.parse(o.body).value);
      return { ok: true, json: async () => ({ top: [], you: null }) };
    });
    const s = make();
    for (const v of [44, 41, 47]) expect(await s.send('run:hard:home', v, 'x')).toBeNull();
    up = true;
    await make().catchUp();
    expect(sent).toEqual([41]);
    await make().catchUp();
    expect(sent).toEqual([41]);
  });

  it('writes scores as the challenge does', () => {
    expect(['run:hard:home', 'balloons:easy:5min:home', 'limbo:easy:home', 'spot:easy:home'].map((b, i) => scoreText(b, [61.24, 1, 4, 2.5][i]))).toEqual(['1:01.2', '1 balloon', '4 under', '2.5 m']);
  });
});
