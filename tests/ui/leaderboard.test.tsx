// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { newGame, type GameMode } from '../../src/engine';
import type { LeaderboardEntry } from '../../src/leaderboard/rules';
import { useGameStore } from '../../src/store/gameStore';
import { LeaderboardModal } from '../../src/ui/modals/LeaderboardModal';
import { NewGameModal } from '../../src/ui/modals/NewGameModal';
import { WinModal } from '../../src/ui/modals/WinModal';
import { winnableSeed } from '../helpers';

const store = () => useGameStore.getState();
const won = winnableSeed('classic');

/** Play a real winning game from a fresh deal, as if it took 2 minutes. */
function winGame(mode: GameMode = 'classic') {
  store().loadGame(newGame(won.seed, mode));
  useGameStore.setState({ actions: [] });
  for (const a of won.actions) store().dispatch(a);
  useGameStore.setState({ timer: { accumulatedMs: 120_000, startedAt: null } });
}

const entry = (over: Partial<LeaderboardEntry> = {}): LeaderboardEntry => ({ id: 'e1', alias: 'TRINI', score: 680, moves: 119, timeMs: 95_000, balance: null, at: 1, ...over });
const reply = (status: number, body: unknown) => Promise.resolve(new Response(JSON.stringify(body), { status }));

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  useGameStore.setState(useGameStore.getInitialState(), true);
  localStorage.clear();
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('submitting a win', () => {
  it('sends the game with a capitalised alias, then shows the rank and the table', async () => {
    winGame();
    fetchMock.mockReturnValueOnce(reply(201, { entry: entry({ id: 'mine' }), rank: 3 }));
    render(<WinModal />);
    const box = await screen.findByRole('textbox', { name: /Submit to the Classic leaderboard/ });
    fireEvent.change(box, { target: { value: 'tr in!i9' } });
    expect(box).toHaveValue('TRINI');
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(await screen.findByText('You’re #3 on the Classic leaderboard!')).toBeInTheDocument();

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/scores');
    const sent = JSON.parse(init.body as string);
    expect(sent).toMatchObject({ mode: 'classic', seed: won.seed, alias: 'TRINI', timeMs: 120_000 });
    expect(sent.actions).toHaveLength(won.actions.length);
    expect(localStorage.getItem('colintaire:alias:v1')).toContain('TRINI');

    fetchMock.mockReturnValueOnce(reply(200, { mode: 'classic', entries: [entry(), entry({ id: 'mine', alias: 'ME' })] }));
    fireEvent.click(screen.getByRole('button', { name: 'View leaderboard' }));
    expect(store().activeModal).toBe('leaderboard');
    expect(store().leaderboard).toEqual({ mode: 'classic', highlightId: 'mine' });
    cleanup();
    render(<LeaderboardModal />);
    const mine = await screen.findByText('ME');
    expect(mine.closest('tr')).toHaveAttribute('aria-current', 'true');
  });

  it('sends the Vegas balance at the moment of the win', async () => {
    winGame('vegas');
    fetchMock.mockReturnValueOnce(reply(201, { entry: entry({ score: null, balance: 208 }), rank: 1 }));
    render(<WinModal />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'ace' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    await screen.findByText('You’re #1 on the Vegas leaderboard!');
    expect(JSON.parse((fetchMock.mock.calls[0] as [string, RequestInit])[1].body as string)).toMatchObject({ mode: 'vegas', balance: 208 });
  });

  it('explains a refusal and keeps the form', async () => {
    winGame();
    fetchMock.mockReturnValueOnce(reply(409, { error: 'ALREADY_SUBMITTED' }));
    render(<WinModal />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'ace' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('This game is already on the leaderboard.');
    fetchMock.mockReturnValueOnce(Promise.reject(new TypeError('offline')));
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Couldn’t reach the leaderboard.'));
  });

  it('checks the alias before sending', () => {
    winGame();
    render(<WinModal />);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'sh1t' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Please choose a different user name.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('takes Russian names in capitals and explains a mixed-alphabet name', () => {
    winGame();
    render(<WinModal />);
    const box = screen.getByRole('textbox');
    fireEvent.change(box, { target: { value: 'ёжик7' } });
    expect(box).toHaveValue('ЁЖИК7');
    fireEvent.change(box, { target: { value: 'сolin' } }); // Cyrillic с
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Use English or Russian letters, not both.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('says so when the game started before leaderboards', () => {
    store().loadGame({ ...newGame(1, 'classic'), status: 'won' });
    render(<WinModal />);
    expect(screen.getByText(/began before leaderboards/)).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });
});

describe('leaderboard', () => {
  it('shows Score, Moves and Time for Classic, and only Balance for Vegas', async () => {
    fetchMock.mockImplementation((url: string) =>
      url.endsWith('vegas') ? reply(200, { mode: 'vegas', entries: [entry({ alias: 'RICH', score: null, balance: -40 })] }) : reply(200, { mode: 'classic', entries: [entry()] }),
    );
    render(<LeaderboardModal />);
    expect(await screen.findByText('TRINI')).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['#', 'User', 'Score', 'Moves', 'Time']);
    expect(screen.getByText('1:35')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Vegas' }));
    expect(await screen.findByText('RICH')).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['#', 'User', 'Balance']);
    expect(screen.getByText('−$40')).toBeInTheDocument();
  });

  it('has an empty state and a retry', async () => {
    fetchMock.mockReturnValueOnce(reply(503, { error: 'UNAVAILABLE' })).mockReturnValueOnce(reply(200, { mode: 'classic', entries: [] }));
    render(<LeaderboardModal />);
    expect(await screen.findByText('The leaderboard isn’t available right now.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No scores yet. Win a game to be the first.')).toBeInTheDocument();
  });

  it('opens from the trophy in New Game, on the mode selected there', () => {
    render(<NewGameModal />);
    fireEvent.click(screen.getByRole('radio', { name: 'Trini' }));
    fireEvent.click(screen.getByRole('button', { name: 'Leaderboard' }));
    expect(store().activeModal).toBe('leaderboard');
    expect(store().leaderboard).toEqual({ mode: 'trini', highlightId: null });
  });
});
