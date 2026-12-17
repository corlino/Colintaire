/**
 * The leaderboard endpoint, /api/scores (owner request 2026-12-13).
 *
 *   GET  /api/scores?mode=classic   → { mode, entries }   top LEADERBOARD_SHOWN, best first
 *   POST /api/scores  Submission    → 201 { entry, rank }  after replaying the game
 *
 * Written against a small ScoreStore so it runs on Upstash Redis in production,
 * in memory under `npm run dev` and in tests. Bundled into api/scores.mjs by `npm run api`.
 */
import {
  LEADERBOARD_KEEP,
  LEADERBOARD_SHOWN,
  MODES,
  parseSubmission,
  rankValue,
  verifySubmission,
  type BoardResponse,
  type LeaderboardEntry,
  type SubmitError,
  type SubmitResponse,
} from '../src/leaderboard/rules';
import type { GameMode } from '../src/engine';

export interface ScoreStore {
  /** Set `key` if it isn't set yet. True if this call set it. */
  claim(key: string, ttlSeconds: number): Promise<boolean>;
  /** Count a hit on `key` in a window that starts with the first hit. Returns the count. */
  hit(key: string, windowSeconds: number): Promise<number>;
  /** Add to a sorted board (lowest value first), keep the best `keep`, and return the new member's 0-based place or null. */
  add(board: string, value: number, member: string, keep: number): Promise<number | null>;
  /** The first `n` members of a board. */
  top(board: string, n: number): Promise<string[]>;
}

export interface Deps {
  /** Null when no database is configured: the endpoint answers 503. */
  readonly store: ScoreStore | null;
  /** The caller's IP address, for rate limiting (only a hash of it is stored). */
  readonly ip: string | null;
  readonly now: () => number;
  readonly newId: () => string;
}

/** Submissions allowed per IP address per hour. */
export const SUBMITS_PER_HOUR = 20;
/** Largest request body accepted, in characters. */
export const MAX_BODY = 200_000;

/**
 * Board keys carry a season. Bump it to start every board afresh; old boards stay
 * in the database untouched. v2 (2026-12-17): the recycle penalty and negative scores.
 */
export const SEASON = 'v2';
const boardKey = (mode: GameMode) => `lb:${SEASON}:${mode}`;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const fail = (status: number, error: SubmitError) => json(status, { error });
/** No database keys found. `reason` helps the owner tell this apart from a database error. */
const notConfigured = () => json(503, { error: 'UNAVAILABLE', reason: 'NOT_CONFIGURED' });

async function sha256(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function parseEntry(member: string): LeaderboardEntry | null {
  try {
    return JSON.parse(member) as LeaderboardEntry;
  } catch {
    return null;
  }
}

export async function handleScores(request: Request, deps: Deps): Promise<Response> {
  const { store } = deps;
  if (request.method === 'GET') {
    const mode = new URL(request.url).searchParams.get('mode');
    if (!MODES.includes(mode as GameMode)) return fail(400, 'BAD_REQUEST');
    if (!store) return notConfigured();
    const members = await store.top(boardKey(mode as GameMode), LEADERBOARD_SHOWN);
    const body: BoardResponse = { mode: mode as GameMode, entries: members.map(parseEntry).filter((e): e is LeaderboardEntry => e !== null) };
    return json(200, body);
  }
  if (request.method !== 'POST') return new Response(null, { status: 405, headers: { allow: 'GET, POST' } });

  const text = await request.text();
  if (text.length > MAX_BODY) return fail(413, 'BAD_REQUEST');
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return fail(400, 'BAD_REQUEST');
  }
  const sub = parseSubmission(body);
  if (!sub) return fail(400, 'BAD_REQUEST');
  const checked = verifySubmission(sub);
  if (!checked.ok) return fail(checked.error === 'NOT_WON' || checked.error === 'IMPLAUSIBLE_TIME' ? 422 : 400, checked.error);
  if (!store) return notConfigured();

  if (deps.ip) {
    const hits = await store.hit(`rate:${(await sha256(deps.ip)).slice(0, 16)}`, 3600);
    if (hits > SUBMITS_PER_HOUR) return fail(429, 'RATE_LIMITED');
  }
  // One entry per game: the same deal played the same way can't be submitted twice.
  const gameKey = `game:${(await sha256(JSON.stringify([sub.mode, sub.seed, sub.actions]))).slice(0, 32)}`;
  if (!(await store.claim(gameKey, 90 * 24 * 3600))) return fail(409, 'ALREADY_SUBMITTED');

  const entry: LeaderboardEntry = {
    id: deps.newId(),
    alias: sub.alias,
    score: checked.score,
    moves: checked.moves,
    timeMs: sub.timeMs,
    balance: checked.balance,
    at: deps.now(),
  };
  const place = await store.add(boardKey(sub.mode), rankValue(sub.mode, entry), JSON.stringify(entry), LEADERBOARD_KEEP);
  const response: SubmitResponse = { entry, rank: place === null ? null : place + 1 };
  return json(201, response);
}
