import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { API_OUT, bundleApi } from '../../scripts/build-api.mjs';
import { minPlausibleMs, type BoardResponse, type SubmitResponse } from '../../src/leaderboard/rules';
import { memoryStore } from '../../server/memoryStore';
import { handleScores, SEASON, SUBMITS_PER_HOUR, type Deps } from '../../server/scores';
import { upstashStore } from '../../server/upstashStore';
import { winnableSeed } from '../helpers';

const won = winnableSeed('classic');
const second = winnableSeed('classic', won.seed + 1);
const vegas = winnableSeed('vegas');

let ids = 0;
const deps = (over: Partial<Deps> = {}): Deps => ({ store: memoryStore(), ip: '1.2.3.4', now: () => 1000, newId: () => `id${++ids}`, ...over });
const post = (body: unknown) => new Request('https://x/api/scores', { method: 'POST', body: JSON.stringify(body) });
const get = (mode: string) => new Request(`https://x/api/scores?mode=${mode}`);
const game = (g = won, over: Record<string, unknown> = {}) => ({
  mode: 'classic',
  seed: g.seed,
  actions: g.actions,
  timeMs: minPlausibleMs(g.actions.length) + 30_000,
  alias: 'ACE',
  ...over,
});

describe('/api/scores', () => {
  it('accepts a real win, ranks it and lists it', async () => {
    const d = deps();
    const res = await handleScores(post(game()), d);
    expect(res.status).toBe(201);
    const body = (await res.json()) as SubmitResponse;
    expect(body.rank).toBe(1);
    expect(body.entry).toMatchObject({ alias: 'ACE', balance: null });
    const list = (await (await handleScores(get('classic'), d)).json()) as BoardResponse;
    expect(list.entries).toEqual([body.entry]);
    expect((await (await handleScores(get('trini'), d)).json()) as BoardResponse).toEqual({ mode: 'trini', entries: [] });
  });

  it('writes to the current season boards, so a new season starts empty', async () => {
    const store = memoryStore();
    await store.add('lb:classic', 1, JSON.stringify({ id: 'old', alias: 'OLD' }), 100); // a pre-season entry
    const d = deps({ store });
    expect((await (await handleScores(get('classic'), d)).json()) as BoardResponse).toEqual({ mode: 'classic', entries: [] });
    await handleScores(post(game()), d);
    expect(await store.top(`lb:${SEASON}:classic`, 10)).toHaveLength(1);
    expect(await store.top('lb:classic', 10)).toHaveLength(1); // the old board is left alone
  });

  it('stores and returns a Russian name intact', async () => {
    const d = deps();
    expect((await handleScores(post(game(won, { alias: 'ЁЖИК7' })), d)).status).toBe(201);
    const list = (await (await handleScores(get('classic'), d)).json()) as BoardResponse;
    expect(list.entries[0]!.alias).toBe('ЁЖИК7');
    const mixed = await handleScores(post(game(second, { alias: 'СOLIN' })), d);
    expect([mixed.status, await mixed.json()]).toEqual([400, { error: 'MIXED_ALIAS' }]);
  });

  it('keeps one board per mode, Vegas ranked by balance', async () => {
    const d = deps();
    const v = (balance: number, alias: string, g = vegas) => handleScores(post(game(g, { mode: 'vegas', balance, alias })), d);
    await v(100, 'LOW');
    const v2 = winnableSeed('vegas', vegas.seed + 1);
    expect(((await (await v(900, 'HIGH', v2)).json()) as SubmitResponse).rank).toBe(1);
    const list = (await (await handleScores(get('vegas'), d)).json()) as BoardResponse;
    expect(list.entries.map((e) => [e.alias, e.balance, e.score])).toEqual([
      ['HIGH', 900, null],
      ['LOW', 100, null],
    ]);
  });

  it('refuses the same game twice, fakes, bad aliases and junk', async () => {
    const d = deps();
    expect((await handleScores(post(game()), d)).status).toBe(201);
    const again = await handleScores(post(game(won, { alias: 'TWO' })), d);
    expect([again.status, await again.json()]).toEqual([409, { error: 'ALREADY_SUBMITTED' }]);
    const fake = await handleScores(post(game(won, { actions: won.actions.slice(0, 10) })), d);
    expect([fake.status, await fake.json()]).toEqual([422, { error: 'NOT_WON' }]);
    const quick = await handleScores(post(game(second, { timeMs: 1000 })), d);
    expect([quick.status, await quick.json()]).toEqual([422, { error: 'IMPLAUSIBLE_TIME' }]);
    expect((await handleScores(post(game(second, { alias: 'SH1T' })), d)).status).toBe(400);
    expect((await handleScores(new Request('https://x/api/scores', { method: 'POST', body: 'nope' }), d)).status).toBe(400);
    expect((await handleScores(get('poker'), d)).status).toBe(400);
    expect((await handleScores(new Request('https://x/api/scores', { method: 'DELETE' }), d)).status).toBe(405);
  });

  it('limits submissions per address', async () => {
    const d = deps();
    // Every checked submission counts, including repeats of a game already on the board.
    for (let i = 0; i < SUBMITS_PER_HOUR; i++) await handleScores(post(game()), d);
    const res = await handleScores(post(game(second)), d);
    expect([res.status, await res.json()]).toEqual([429, { error: 'RATE_LIMITED' }]);
    const other = await handleScores(post(game(second)), { ...d, ip: '5.6.7.8' });
    expect(other.status).toBe(201);
  });

  it('answers 503 when no database is set up', async () => {
    const res = await handleScores(get('classic'), deps({ store: null }));
    expect([res.status, await res.json()]).toEqual([503, { error: 'UNAVAILABLE', reason: 'NOT_CONFIGURED' }]);
    expect((await handleScores(post(game()), deps({ store: null }))).status).toBe(503);
  });
});

describe('Upstash store', () => {
  it('sends pipelines with the token and reads the results', async () => {
    const fetchFn = vi.fn(async (_url: string, init: RequestInit) => {
      const cmds = JSON.parse(init.body as string) as unknown[][];
      const results: Record<string, unknown> = { SET: 'OK', INCR: 3, EXPIRE: 1, ZADD: 1, ZREMRANGEBYRANK: 0, ZRANK: 4, ZRANGE: ['a', 'b'] };
      return new Response(JSON.stringify(cmds.map((c) => ({ result: results[c[0] as string] }))));
    });
    const s = upstashStore('https://db.upstash.io/', 'tok', fetchFn as unknown as typeof fetch);
    expect(await s.claim('k', 60)).toBe(true);
    expect(await s.hit('r', 3600)).toBe(3);
    expect(await s.add('lb:classic', 5, 'm', 100)).toBe(4);
    expect(await s.top('lb:classic', 50)).toEqual(['a', 'b']);
    const [url, init] = fetchFn.mock.calls[2]!;
    expect(url).toBe('https://db.upstash.io/pipeline');
    expect((init.headers as Record<string, string>).authorization).toBe('Bearer tok');
    expect(JSON.parse(init.body as string)).toEqual([
      ['ZADD', 'lb:classic', 5, 'm'],
      ['ZREMRANGEBYRANK', 'lb:classic', 100, -1],
      ['ZRANK', 'lb:classic', 'm'],
    ]);
  });
});

describe('api/scores.mjs', () => {
  it('is up to date with server/ (run `npm run api` after changing it)', async () => {
    expect(readFileSync(API_OUT, 'utf8')).toBe(await bundleApi());
  });
});
