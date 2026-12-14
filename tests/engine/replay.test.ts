import { describe, expect, it } from 'vitest';
import { applyAction, classicScore, newGame, replay, type Action } from '../../src/engine';
import { F, ok, T, W, winnableSeed } from '../helpers';

describe('replay (leaderboard verification)', () => {
  const { seed, actions } = winnableSeed('classic');

  it('with no actions, gives the fresh deal', () => {
    expect(replay(42, 'classic', [])).toEqual({ ok: true, state: newGame(42, 'classic') });
  });

  it('replays a real winning game to the same won state', () => {
    const r = replay(seed, 'classic', actions);
    if (!r.ok) throw new Error(r.error);
    expect(r.state.status).toBe('won');
    const manual = actions.reduce((s, a) => ok(applyAction(s, a)), newGame(seed, 'classic'));
    expect(r.state).toEqual(manual);
    expect(r.state.moves).toBe(manual.moves);
    expect(classicScore(r.state)).toBe(classicScore(manual));
  });

  it('stops at the first illegal action and says which one', () => {
    const bad: Action[] = [{ type: 'DRAW' }, { type: 'MOVE', from: W, cardIndex: 5, to: F(0) }, { type: 'DRAW' }];
    expect(replay(seed, 'classic', bad)).toEqual({ ok: false, error: 'INVALID_MOVE', at: 1 });
  });

  it('rejects actions after the game is won', () => {
    expect(replay(seed, 'classic', [...actions, { type: 'DRAW' }])).toMatchObject({ ok: false, error: 'GAME_OVER', at: actions.length });
  });

  it('rejects a reshuffle outside Trini', () => {
    expect(replay(seed, 'classic', [{ type: 'RESHUFFLE', seed: 7 }])).toEqual({ ok: false, error: 'WRONG_MODE', at: 0 });
  });

  it('replays Trini reshuffles exactly, from the seed stored in the action', () => {
    const list: Action[] = [{ type: 'DRAW' }, { type: 'RESHUFFLE', seed: 99 }, { type: 'DRAW' }, { type: 'RESHUFFLE', seed: 5 }];
    const r = replay(seed, 'trini', list);
    const manual = list.reduce((s, a) => ok(applyAction(s, a)), newGame(seed, 'trini'));
    expect(r).toEqual({ ok: true, state: manual });
  });

  it('survives malformed actions from untrusted input', () => {
    const junk = [{ type: 'MOVE', from: { kind: 'tableau', index: 99 }, cardIndex: -1, to: T(0) }, { type: 'NOPE' }] as unknown as Action[];
    expect(replay(seed, 'classic', junk)).toMatchObject({ ok: false, at: 0 });
    expect(replay(seed, 'classic', [junk[1] as Action])).toMatchObject({ ok: false, at: 0 });
  });
});
