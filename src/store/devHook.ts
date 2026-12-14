/**
 * Development/test-only hook (TAD §16.1): window.__colintaire lets E2E tests and
 * manual checks start from a known deal or load an arbitrary game state.
 */
import { newGame, type Action, type GameMode, type GameState, type Result } from '../engine';
import { useGameStore } from './gameStore';

declare global {
  interface Window {
    __colintaire?: {
      newGame(opts: { seed: number; mode?: GameMode }): void;
      loadGame(game: GameState): void;
      getState(): GameState;
      dispatch(action: Action): Result;
    };
  }
}

export function installDevHook() {
  window.__colintaire = {
    // A known fresh deal, so its actions are recorded and a win can go to the leaderboard.
    newGame: ({ seed, mode = 'classic' }) => {
      useGameStore.getState().loadGame(newGame(seed, mode));
      useGameStore.setState({ actions: [] });
    },
    loadGame: (game) => useGameStore.getState().loadGame(game),
    getState: () => useGameStore.getState().session.game,
    dispatch: (action) => useGameStore.getState().dispatch(action),
  };
}
