import { describe, expect, it } from 'vitest';
import { classicScore, replay, type Action } from '../../src/engine';
import { aliasProblem, minPlausibleMs, normalizeAlias, parseSubmission, rankValue, verifySubmission, type Submission } from '../../src/leaderboard/rules';
import { winnableSeed } from '../helpers';

const won = winnableSeed('classic');
const wonVegas = winnableSeed('vegas');
const slow = (actions: readonly Action[]) => minPlausibleMs(actions.length) + 60_000;
const sub = (over: Partial<Submission> = {}): Submission => ({ mode: 'classic', seed: won.seed, actions: won.actions, timeMs: slow(won.actions), alias: 'ACE', ...over });

describe('alias', () => {
  it('types as capitals, letters and digits only, at most 5', () => {
    expect(normalizeAlias('ab c-d!e9z')).toBe('ABCDE');
    expect(normalizeAlias('trini')).toBe('TRINI');
  });
  it('accepts 1–5 capitals or digits and blocks rude words, lookalikes included', () => {
    expect(aliasProblem('TRINI')).toBeNull();
    expect(aliasProblem('BASS')).toBeNull();
    expect(aliasProblem('')).toBe('BAD_ALIAS');
    expect(aliasProblem('TOOLONG')).toBe('BAD_ALIAS');
    expect(aliasProblem('ab')).toBe('BAD_ALIAS');
    expect(aliasProblem('SH1T')).toBe('BLOCKED_ALIAS');
    expect(aliasProblem('XFUCK')).toBe('BLOCKED_ALIAS');
    expect(aliasProblem('ASSY')).toBe('BLOCKED_ALIAS');
  });
});

describe('Russian names (owner request 2026-12-13)', () => {
  it('types Russian letters as capitals, Ё included, alongside numbers', () => {
    expect(normalizeAlias('иван')).toBe('ИВАН');
    expect(normalizeAlias('ёжик7')).toBe('ЁЖИК7');
    expect(normalizeAlias('й'.normalize('NFD'))).toBe('Й'); // a decomposed Й becomes one letter
    expect(normalizeAlias('мир!? 2024')).toBe('МИР20');
  });
  it('accepts Russian or English names, with numbers, but not the two alphabets mixed', () => {
    expect(aliasProblem('ИВАН')).toBeNull();
    expect(aliasProblem('ГЛЕБ')).toBeNull();
    expect(aliasProblem('ОЛЯ22')).toBeNull();
    expect(aliasProblem('12345')).toBeNull();
    expect(aliasProblem('COLIN')).toBeNull();
    expect(aliasProblem('СOLIN')).toBe('MIXED_ALIAS'); // Cyrillic С and О posing as English
    expect(aliasProblem('иван')).toBe('BAD_ALIAS'); // must arrive in capitals
  });
  it('blocks common Russian swear words, in Cyrillic and in Latin spelling', () => {
    for (const bad of ['ХУЙ', 'БЛЯ', 'СУКА', 'ПИЗДА', 'ЕБАЛ', 'ЗАЕБИ', 'ХУЁВ', 'SUKA', 'BLYA', 'PIZDA']) expect(aliasProblem(bad)).toBe('BLOCKED_ALIAS');
  });
});

describe('ranking', () => {
  const e = (score: number, moves: number, timeMs: number) => rankValue('classic', { score, moves, timeMs, balance: null });
  it('Classic and Trini: higher score, then fewer moves, then faster time', () => {
    expect(e(600, 200, 300_000)).toBeLessThan(e(590, 100, 60_000));
    expect(e(600, 150, 300_000)).toBeLessThan(e(600, 151, 60_000));
    expect(e(600, 150, 60_000)).toBeLessThan(e(600, 150, 61_000));
  });
  it('ranks negative scores below every positive and zero score', () => {
    expect(e(0, 400, 900_000)).toBeLessThan(e(-5, 10, 10_000));
    expect(e(-5, 100, 60_000)).toBeLessThan(e(-300, 100, 60_000));
    expect(Number.isSafeInteger(e(-99_999, 9_999, 99_999_000))).toBe(true);
  });
  it('Vegas: higher balance first, negative balances included', () => {
    const v = (balance: number) => rankValue('vegas', { score: null, moves: 0, timeMs: 0, balance });
    expect(v(500)).toBeLessThan(v(208));
    expect(v(208)).toBeLessThan(v(-40));
  });
});

describe('checking a submission', () => {
  it('replays a real win and takes moves and score from the replay', () => {
    const r = replay(won.seed, 'classic', won.actions);
    if (!r.ok) throw new Error();
    expect(verifySubmission(sub())).toEqual({ ok: true, score: classicScore(r.state), moves: r.state.moves, balance: null });
  });
  it('Vegas keeps the balance the app sent', () => {
    expect(verifySubmission(sub({ mode: 'vegas', seed: wonVegas.seed, actions: wonVegas.actions, timeMs: slow(wonVegas.actions), balance: 416 }))).toMatchObject({ ok: true, score: null, balance: 416 });
  });
  it('rejects a game that was not won, or a different deal', () => {
    expect(verifySubmission(sub({ actions: won.actions.slice(0, -1) }))).toEqual({ ok: false, error: 'NOT_WON' });
    expect(verifySubmission(sub({ seed: won.seed + 1 }))).toEqual({ ok: false, error: 'NOT_WON' });
  });
  it('rejects impossible times and bad aliases', () => {
    expect(verifySubmission(sub({ timeMs: 5000 }))).toEqual({ ok: false, error: 'IMPLAUSIBLE_TIME' });
    expect(verifySubmission(sub({ alias: 'SH1T' }))).toEqual({ ok: false, error: 'BLOCKED_ALIAS' });
  });
  it('parses request bodies strictly', () => {
    const body = JSON.parse(JSON.stringify(sub()));
    expect(parseSubmission(body)).toEqual(sub());
    expect(parseSubmission({ ...body, mode: 'poker' })).toBeNull();
    expect(parseSubmission({ ...body, actions: [] })).toBeNull();
    expect(parseSubmission({ ...body, actions: [{ type: 'MOVE', from: { kind: 'tableau', index: 9 }, cardIndex: 0, to: { kind: 'waste' } }] })).toBeNull();
    expect(parseSubmission({ ...body, mode: 'vegas' })).toBeNull(); // Vegas needs a balance
    expect(parseSubmission({ ...body, actions: [{ type: 'DRAW', extra: 'x' }] })).toMatchObject({ actions: [{ type: 'DRAW' }] });
  });
});
