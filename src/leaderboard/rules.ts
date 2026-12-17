/**
 * Leaderboard rules shared by the app and the server (owner request 2026-12-13).
 * Pure: imports only the engine. The server is the authority; the app uses the
 * same functions so the alias box and table agree with what the server accepts.
 */
import { classicScore, replay, type Action, type GameMode } from '../engine';

/** Entries kept per board, and how many the table shows. */
export const LEADERBOARD_KEEP = 100;
export const LEADERBOARD_SHOWN = 50;
export const ALIAS_MAX = 5;
/** Longest game the server accepts, in actions. */
export const MAX_ACTIONS = 5000;

export const MODES: readonly GameMode[] = ['classic', 'trini', 'vegas'];

export interface LeaderboardEntry {
  readonly id: string;
  readonly alias: string;
  /** Classic and Trini: the game's score. Vegas: null. */
  readonly score: number | null;
  readonly moves: number;
  readonly timeMs: number;
  /** Vegas: the running balance at the moment of the win. Classic and Trini: null. */
  readonly balance: number | null;
  /** When it was submitted (ms since epoch). */
  readonly at: number;
}

/** What the app sends when the player submits a win. */
export interface Submission {
  readonly mode: GameMode;
  readonly seed: number;
  readonly actions: readonly Action[];
  readonly timeMs: number;
  readonly alias: string;
  /** Vegas only. */
  readonly balance?: number;
}

export interface BoardResponse {
  readonly mode: GameMode;
  readonly entries: readonly LeaderboardEntry[];
}

export interface SubmitResponse {
  readonly entry: LeaderboardEntry;
  /** 1-based place on the board, or null if it didn't make the top LEADERBOARD_KEEP. */
  readonly rank: number | null;
}

export type SubmitError =
  | 'BAD_REQUEST'
  | 'BAD_ALIAS'
  | 'MIXED_ALIAS'
  | 'BLOCKED_ALIAS'
  | 'NOT_WON'
  | 'IMPLAUSIBLE_TIME'
  | 'ALREADY_SUBMITTED'
  | 'RATE_LIMITED'
  | 'UNAVAILABLE';

// ---------------------------------------------------------------- alias

/** A valid name: 1–5 capitals (English or Russian, Ё included) and digits. */
export const ALIAS_PATTERN = /^[A-Z0-9А-ЯЁ]{1,5}$/;

/** What the name box does as you type: capitals, English or Russian letters and digits only, at most 5. */
export function normalizeAlias(raw: string): string {
  return raw
    .normalize('NFC') // a Й typed as И + breve becomes one letter
    .toUpperCase()
    .replace(/[^A-Z0-9А-ЯЁ]/g, '')
    .slice(0, ALIAS_MAX);
}

/** Letter-lookalike digits, so "SH1T" and "П0ЛЕ"-style spellings are caught too. */
const LOOKALIKE_LATIN: Record<string, string> = { '0': 'O', '1': 'I', '3': 'E', '4': 'A', '5': 'S', '7': 'T', '8': 'B', '9': 'G' };
const LOOKALIKE_CYRILLIC: Record<string, string> = { '0': 'О', '3': 'З', '4': 'Ч', '6': 'Б' };
/** Blocked anywhere in the name. Includes Russian swear words spelled in English letters. */
const BLOCKED = [
  'FUCK', 'FUK', 'FCK', 'SHIT', 'CUNT', 'COCK', 'DICK', 'PUSSY', 'PUSSI', 'TWAT', 'WANK', 'SLUT', 'WHORE', 'BITCH', 'NIGG', 'NIGA', 'NIGR', 'FAG', 'KIKE', 'SPIC', 'CHINK', 'RAPE', 'NAZI', 'HITLR', 'KKK', 'PENIS', 'PORN', 'RETRD', 'TRANY', 'DYKE',
  'HUY', 'HUJ', 'XUY', 'PIZD', 'BLYA', 'BLJA', 'SUKA', 'SUKI', 'EBAL', 'EBAT', 'EBAN', 'EBLO', 'PIDOR', 'PIDAR', 'MUDAK', 'ZHOPA', 'GOVNO',
  // Russian (owner request 2026-12-13)
  'ХУЙ', 'ХУЕ', 'ХУЁ', 'ХУЯ', 'ПИЗД', 'ЕБАЛ', 'ЕБАН', 'ЕБАТ', 'ЕБЛ', 'ЕБУ', 'ЕБИ', 'ЁБ', 'БЛЯ', 'СУКА', 'СУКИ', 'СУЧ', 'МУДАК', 'МУДИЛ', 'ПИДОР', 'ПИДАР', 'ПИДР', 'ГОВН', 'ДЕРЬМ', 'ЖОПА', 'ЖОПУ', 'ШЛЮХ', 'ГАНДО', 'ЗАЛУП', 'МАНДА', 'ДРОЧ', 'ЧМО',
];
/** Short words blocked only as the whole name or its start, so BASS, CLASS and ГЛЕБ stay fine. */
const BLOCKED_START = ['ASS', 'TITS', 'CUM', 'SEX', 'ANAL', 'BOOB', 'ЕБ'];

export function aliasProblem(alias: string): 'BAD_ALIAS' | 'MIXED_ALIAS' | 'BLOCKED_ALIAS' | null {
  if (!ALIAS_PATTERN.test(alias)) return 'BAD_ALIAS';
  // Cyrillic С, О, А, Е, Р look like English letters: a mixed name could pass for someone else's.
  if (/[A-Z]/.test(alias) && /[А-ЯЁ]/.test(alias)) return 'MIXED_ALIAS';
  const spellings = [LOOKALIKE_LATIN, LOOKALIKE_CYRILLIC].map((map) => alias.replace(/[0-9]/g, (d) => map[d] ?? d));
  const blocked = spellings.some((plain) => BLOCKED.some((w) => plain.includes(w)) || BLOCKED_START.some((w) => plain.startsWith(w)));
  return blocked ? 'BLOCKED_ALIAS' : null;
}

// ---------------------------------------------------------------- ranking

const cap = (n: number, max: number, min = 0) => Math.min(Math.max(Math.round(n), min), max);

/**
 * Sort key, lowest first. Classic and Trini: higher score, then fewer moves, then
 * faster time (whole seconds); scores can be negative. Vegas: higher balance. Exact in a double: at most ~2e14.
 */
export function rankValue(mode: GameMode, entry: Pick<LeaderboardEntry, 'score' | 'moves' | 'timeMs' | 'balance'>): number {
  if (mode === 'vegas') return -(entry.balance ?? 0);
  return (99_999 - cap(entry.score ?? 0, 99_999, -99_999)) * 1e9 + cap(entry.moves, 9_999) * 1e5 + cap(entry.timeMs / 1000, 99_999);
}

// ---------------------------------------------------------------- checking a submission

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x);
const isMode = (x: unknown): x is GameMode => x === 'classic' || x === 'trini' || x === 'vegas';

const REF_KINDS = new Set(['stock', 'waste', 'foundation', 'tableau']);
function isRef(x: unknown): boolean {
  if (!isObj(x) || typeof x.kind !== 'string' || !REF_KINDS.has(x.kind)) return false;
  return x.kind === 'stock' || x.kind === 'waste' || (isInt(x.index) && x.index >= 0 && x.index < 7);
}

/** Rebuild one action from untrusted JSON, keeping only the fields the engine reads. */
function parseAction(x: unknown): Action | null {
  if (!isObj(x)) return null;
  switch (x.type) {
    case 'DRAW':
    case 'RECYCLE':
    case 'UNDO':
      return { type: x.type };
    case 'RESHUFFLE':
      return isInt(x.seed) && x.seed >= 0 && x.seed <= 0xffffffff ? { type: 'RESHUFFLE', seed: x.seed } : null;
    case 'MOVE':
      if (!isRef(x.from) || !isRef(x.to) || !isInt(x.cardIndex) || x.cardIndex < 0 || x.cardIndex > 51) return null;
      return { type: 'MOVE', from: x.from as never, cardIndex: x.cardIndex, to: x.to as never };
    default:
      return null;
  }
}

/** Shape check of a request body. Null if anything is missing or the wrong type. */
export function parseSubmission(body: unknown): Submission | null {
  if (!isObj(body) || !isMode(body.mode) || !isInt(body.seed) || body.seed < 0 || body.seed > 0xffffffff) return null;
  if (!isInt(body.timeMs) || body.timeMs < 0 || typeof body.alias !== 'string') return null;
  if (!Array.isArray(body.actions) || body.actions.length === 0 || body.actions.length > MAX_ACTIONS) return null;
  const actions: Action[] = [];
  for (const raw of body.actions) {
    const a = parseAction(raw);
    if (!a) return null;
    actions.push(a);
  }
  if (body.mode === 'vegas' && (!isInt(body.balance) || Math.abs(body.balance) > 10_000_000)) return null;
  return {
    mode: body.mode,
    seed: body.seed,
    actions,
    timeMs: body.timeMs,
    alias: body.alias,
    ...(body.mode === 'vegas' ? { balance: body.balance as number } : {}),
  };
}

/** Fastest believable game: 10 s, and at least 0.25 s per move. */
export const minPlausibleMs = (moves: number) => Math.max(10_000, moves * 250);
/** Longest believable game: 24 hours of play. */
export const MAX_TIME_MS = 24 * 3600 * 1000;

export type Verified =
  | { readonly ok: true; readonly score: number | null; readonly moves: number; readonly balance: number | null }
  | { readonly ok: false; readonly error: SubmitError };

/**
 * Replay the game and work out what goes on the board. Moves and score come from
 * the replay, never from the app. Time and the Vegas balance can only be sanity-checked.
 */
export function verifySubmission(sub: Submission): Verified {
  const aliasError = aliasProblem(sub.alias);
  if (aliasError) return { ok: false, error: aliasError };
  const r = replay(sub.seed, sub.mode, sub.actions);
  if (!r.ok || r.state.status !== 'won') return { ok: false, error: 'NOT_WON' };
  const moves = r.state.moves;
  if (sub.timeMs < minPlausibleMs(moves) || sub.timeMs > MAX_TIME_MS) return { ok: false, error: 'IMPLAUSIBLE_TIME' };
  if (sub.mode === 'vegas') return { ok: true, score: null, moves, balance: sub.balance ?? 0 };
  return { ok: true, score: classicScore(r.state), moves, balance: null };
}
