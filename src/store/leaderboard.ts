/**
 * Talking to /api/scores (owner request 2026-12-13), and remembering the alias.
 * The server replays the game; this only packages what it needs.
 */
import type { GameMode } from '../engine';
import type { BoardResponse, SubmitError, SubmitResponse, Submission } from '../leaderboard/rules';
import type { GameStore } from './gameStore';
import { defaultStorage, KEYS, load, save, validateAlias } from './persistence';
import { vegasBalance } from './session';

export const SCORES_URL = '/api/scores';

/** A failed request: one of the server's codes, or OFFLINE when it couldn't be reached. */
export class LeaderboardError extends Error {
  constructor(readonly code: SubmitError | 'OFFLINE') {
    super(code);
  }
}

async function call<T>(input: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(input, init);
  } catch {
    throw new LeaderboardError('OFFLINE');
  }
  const body = (await res.json().catch(() => null)) as (T & { error?: SubmitError }) | null;
  if (!res.ok || !body) throw new LeaderboardError(body?.error ?? 'UNAVAILABLE');
  return body;
}

export const fetchBoard = (mode: GameMode) => call<BoardResponse>(`${SCORES_URL}?mode=${mode}`);

export const submitScore = (submission: Submission) =>
  call<SubmitResponse>(SCORES_URL, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(submission) });

/** The submission for the game on the board, or null if it can't be submitted (not won, or its start is unknown). */
export function submissionFor(s: Pick<GameStore, 'session' | 'timer' | 'actions'>, alias: string): Submission | null {
  const { game } = s.session;
  if (game.status !== 'won' || !s.actions || s.actions.length === 0) return null;
  return {
    mode: game.mode,
    seed: game.seed,
    actions: s.actions,
    timeMs: Math.round(s.timer.accumulatedMs),
    alias,
    ...(game.mode === 'vegas' ? { balance: vegasBalance(s.session) } : {}),
  };
}

export const loadAlias = (storage = defaultStorage()) => load(storage, KEYS.alias, validateAlias) ?? '';
export const saveAlias = (alias: string, storage = defaultStorage()) => save(storage, KEYS.alias, alias);

export const ERROR_TEXT: Record<SubmitError | 'OFFLINE', string> = {
  BAD_REQUEST: 'Something went wrong sending this game.',
  BAD_ALIAS: 'Use 1 to 5 letters or numbers.',
  MIXED_ALIAS: 'Use English or Russian letters, not both.',
  BLOCKED_ALIAS: 'Please choose a different user name.',
  NOT_WON: 'This game couldn’t be verified.',
  IMPLAUSIBLE_TIME: 'This game’s time couldn’t be verified.',
  ALREADY_SUBMITTED: 'This game is already on the leaderboard.',
  RATE_LIMITED: 'Too many submissions. Try again in an hour.',
  UNAVAILABLE: 'The leaderboard isn’t available right now.',
  OFFLINE: 'Couldn’t reach the leaderboard. Check your connection.',
};
