import { newGame } from './deal';
import { applyAction } from './reducer';
import type { Action, ActionError, GameMode, GameState } from './types';

export type ReplayResult =
  | { readonly ok: true; readonly state: GameState }
  /** `at` is the index of the first action that could not be applied. */
  | { readonly ok: false; readonly error: ActionError; readonly at: number };

/**
 * Deal `seed` in `mode` and apply every action in order. Used by the leaderboard
 * server to check that a submitted game really was won (owner request 2026-12-13).
 * Safe on untrusted input: an unknown or malformed action fails instead of throwing.
 */
export function replay(seed: number, mode: GameMode, actions: readonly Action[]): ReplayResult {
  let state = newGame(seed, mode);
  for (let i = 0; i < actions.length; i++) {
    let result;
    try {
      result = applyAction(state, actions[i] as Action);
    } catch {
      result = undefined;
    }
    if (!result) return { ok: false, error: 'INVALID_MOVE', at: i };
    if (!result.ok) return { ok: false, error: result.error, at: i };
    state = result.state;
  }
  return { ok: true, state };
}
