import {
  applyAction,
  assertInvariants,
  buildDeck,
  canUndo,
  isLegalMove,
  newGame,
  type Action,
  type Board,
  type Card,
  type GameMode,
  type GameState,
  type PileRef,
  type Rank,
  type Suit,
} from '../src/engine';

/** Parse "S01" / "h13" style tokens. Uppercase suit = face up, lowercase = face down. */
export function c(token: string): Card {
  const suitChar = token[0] as string;
  const suit = suitChar.toUpperCase() as Suit;
  const rank = Number(token.slice(1)) as Rank;
  return { id: `${suit}${rank.toString().padStart(2, '0')}`, suit, rank, faceUp: suitChar === suitChar.toUpperCase() };
}
export const cs = (...tokens: string[]): Card[] => tokens.map(c);

export const T = (index: number): PileRef => ({ kind: 'tableau', index });
export const F = (index: number): PileRef => ({ kind: 'foundation', index });
export const W: PileRef = { kind: 'waste' };
export const S: PileRef = { kind: 'stock' };

/** Build a state from a partial board. Not necessarily 52 cards — for targeted rule tests only. */
export function stateWith(partial: Partial<Board>, mode: GameMode = 'classic'): GameState {
  const base = newGame(1, mode);
  const board: Board = {
    stock: partial.stock ?? [],
    waste: partial.waste ?? [],
    foundations: partial.foundations ?? [[], [], [], []],
    tableau: partial.tableau ?? [[], [], [], [], [], [], []],
  };
  return { ...base, board };
}

/**
 * A full, valid 52-card state where every tableau pile is empty and drawing
 * from the stock yields ♠A..♠K, ♥A..♥K, ♣A..♣K, ♦A..♦K in order. Each draw can
 * go straight to a foundation, which makes scoring scenarios easy to script.
 */
export function orderedStockState(mode: GameMode): GameState {
  const deck = buildDeck(); // S, H, C, D order, Ace..King, face down
  return stateWith({ stock: [...deck].reverse() }, mode);
}

/** Draw and send the next card to its foundation, n times. */
export function depositNext(state: GameState, n: number): GameState {
  let s = state;
  for (let i = 0; i < n; i++) {
    s = ok(applyAction(s, { type: 'DRAW' }));
    const card = s.board.waste[s.board.waste.length - 1] as Card;
    const slot = ['S', 'H', 'C', 'D'].indexOf(card.suit);
    s = ok(applyAction(s, { type: 'MOVE', from: W, cardIndex: s.board.waste.length - 1, to: F(slot) }));
  }
  return s;
}

export function ok(result: ReturnType<typeof applyAction>): GameState {
  if (!result.ok) throw new Error(`expected ok, got ${result.error}`);
  return result.state;
}

/** Every legal action in this state, including UNDO when available. */
export function legalActions(state: GameState): Action[] {
  if (state.status === 'won') return [];
  const actions: Action[] = [];
  const { board } = state;
  if (board.stock.length > 0) actions.push({ type: 'DRAW' });
  else if (board.waste.length > 0) actions.push({ type: 'RECYCLE' });
  if (canUndo(state)) actions.push({ type: 'UNDO' });
  if (state.mode === 'trini' && board.tableau.some((p) => p.length > 0)) actions.push({ type: 'RESHUFFLE', seed: state.moves });

  const sources: { ref: PileRef; length: number }[] = [
    { ref: W, length: board.waste.length },
    ...board.foundations.map((f, i) => ({ ref: F(i), length: f.length })),
    ...board.tableau.map((p, i) => ({ ref: T(i), length: p.length })),
  ];
  const targets: PileRef[] = [...board.foundations.map((_, i) => F(i)), ...board.tableau.map((_, i) => T(i))];
  for (const { ref, length } of sources) {
    for (let idx = 0; idx < length; idx++) {
      for (const to of targets) {
        if (isLegalMove(board, ref, idx, to)) actions.push({ type: 'MOVE', from: ref, cardIndex: idx, to });
      }
    }
  }
  return actions;
}

export { assertInvariants };

/**
 * A simple greedy player for real deals: foundation moves first, then tableau moves
 * that turn a card over or empty a pile, then waste to tableau, then draw/recycle.
 * Returns the actions if it wins, null if it gets stuck. Used to find winnable seeds.
 */
export function playGreedy(seed: number, mode: GameMode, maxRecycles = 20): Action[] | null {
  let state = newGame(seed, mode);
  const actions: Action[] = [];
  let recycles = 0;
  const step = (a: Action) => {
    const r = applyAction(state, a);
    if (!r.ok) throw new Error(`greedy picked an illegal action: ${r.error}`);
    state = r.state;
    actions.push(a);
  };
  for (let guard = 0; guard < 5000 && state.status === 'playing'; guard++) {
    const { board } = state;
    const tops: { ref: PileRef; idx: number }[] = [
      { ref: W, idx: board.waste.length - 1 },
      ...board.tableau.map((p, i) => ({ ref: T(i), idx: p.length - 1 })),
    ].filter((t) => t.idx >= 0);
    const toFoundation = tops.flatMap(({ ref, idx }) => [0, 1, 2, 3].filter((f) => isLegalMove(board, ref, idx, F(f))).map((f) => ({ ref, idx, f })))[0];
    if (toFoundation) {
      step({ type: 'MOVE', from: toFoundation.ref, cardIndex: toFoundation.idx, to: F(toFoundation.f) });
      continue;
    }
    let moved = false;
    for (let from = 0; from < 7 && !moved; from++) {
      const pile = board.tableau[from] as Card[];
      const base = pile.findIndex((card) => card.faceUp);
      if (base < 0) continue;
      // Only useful moves: one that turns a card over, or a King run leaving a pile that still has cards under it.
      if (base === 0) continue;
      for (let to = 0; to < 7 && !moved; to++) {
        if (isLegalMove(board, T(from), base, T(to))) {
          step({ type: 'MOVE', from: T(from), cardIndex: base, to: T(to) });
          moved = true;
        }
      }
    }
    if (moved) continue;
    if (board.waste.length > 0) {
      const to = [0, 1, 2, 3, 4, 5, 6].find((t) => isLegalMove(board, W, board.waste.length - 1, T(t)));
      if (to !== undefined) {
        step({ type: 'MOVE', from: W, cardIndex: board.waste.length - 1, to: T(to) });
        continue;
      }
    }
    if (board.stock.length > 0) step({ type: 'DRAW' });
    else if (board.waste.length > 0 && recycles++ < maxRecycles) step({ type: 'RECYCLE' });
    else return null;
  }
  return state.status === 'won' ? actions : null;
}

/** The first seed from `start` that the greedy player wins, with its actions. */
export function winnableSeed(mode: GameMode, start = 1): { seed: number; actions: Action[] } {
  for (let seed = start; seed < start + 5000; seed++) {
    const actions = playGreedy(seed, mode);
    if (actions) return { seed, actions };
  }
  throw new Error('no winnable seed found');
}
