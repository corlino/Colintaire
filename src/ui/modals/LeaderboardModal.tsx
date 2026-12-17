import { useEffect, useState } from 'react';
import type { GameMode } from '../../engine/types';
import type { LeaderboardEntry } from '../../leaderboard/rules';
import { useGameStore } from '../../store/gameStore';
import { ERROR_TEXT, fetchBoard, LeaderboardError } from '../../store/leaderboard';
import { formatScore, formatTime, formatVegas } from '../format';
import { ModalShell } from './ModalShell';
import { ModeSelector } from './NewGameModal';

type Load = { mode: GameMode; entries: readonly LeaderboardEntry[] } | { mode: GameMode; error: string };

/**
 * Public leaderboard (owner request 2026-12-13): one board per mode. Classic and
 * Trini rank by score, then moves, then time; Vegas by the balance at the win.
 */
export function LeaderboardModal() {
  const view = useGameStore((s) => s.leaderboard);
  const closeModal = useGameStore((s) => s.closeModal);
  const [mode, setMode] = useState<GameMode>(view.mode);
  const [loaded, setLoaded] = useState<Load | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    fetchBoard(mode).then(
      (b) => live && setLoaded({ mode, entries: b.entries }),
      (e: unknown) => live && setLoaded({ mode, error: ERROR_TEXT[e instanceof LeaderboardError ? e.code : 'UNAVAILABLE'] }),
    );
    return () => {
      live = false;
    };
  }, [mode, attempt]);

  const current = loaded?.mode === mode ? loaded : null;
  const vegas = mode === 'vegas';

  return (
    <ModalShell title="Leaderboard" onClose={closeModal}>
      <div className="mt-lg">
        <ModeSelector value={mode} onChange={setMode} label="Leaderboard mode" />
      </div>
      <p className="mt-md text-center text-text-secondary">
        {vegas ? 'Ranked by balance at the moment of the win.' : 'Ranked by score, then fewest moves, then fastest time.'}
      </p>
      <div className="mt-lg flex-1" aria-live="polite">
        {!current && <p className="mt-xl text-center text-text-secondary">Loading…</p>}
        {current && 'error' in current && (
          <div className="mt-xl flex flex-col items-center gap-md">
            <p className="text-center text-text-secondary">{current.error}</p>
            <button type="button" onClick={() => setAttempt((n) => n + 1)} className="rounded-md bg-surface-elevated px-xl py-sm">
              Try again
            </button>
          </div>
        )}
        {current && 'entries' in current && current.entries.length === 0 && (
          <p className="mt-xl text-center text-text-secondary">No scores yet. Win a game to be the first.</p>
        )}
        {current && 'entries' in current && current.entries.length > 0 && (
          <table className="w-full border-collapse" aria-label={`${mode} leaderboard`}>
            <thead>
              <tr className="text-left">
                <th scope="col" className="w-8 py-sm font-normal text-stat-label">#</th>
                <th scope="col" className="py-sm font-normal text-stat-label">User</th>
                {vegas ? (
                  <th scope="col" className="py-sm text-right font-normal text-stat-label">Balance</th>
                ) : (
                  <>
                    <th scope="col" className="py-sm text-right font-normal text-stat-label">Score</th>
                    <th scope="col" className="py-sm text-right font-normal text-stat-label">Moves</th>
                    <th scope="col" className="py-sm text-right font-normal text-stat-label">Time</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {current.entries.map((e, i) => {
                const mine = e.id === view.highlightId;
                return (
                  <tr key={e.id} className={`border-t border-border text-stat-value-sm ${mine ? 'text-accent' : ''}`} aria-current={mine ? 'true' : undefined}>
                    <td className={`py-sm ${mine ? '' : 'text-text-secondary'}`}>{i + 1}</td>
                    <td className="py-sm tracking-wider">{e.alias}</td>
                    {vegas ? (
                      <td className="py-sm text-right">{formatVegas(e.balance ?? 0)}</td>
                    ) : (
                      <>
                        <td className="py-sm text-right">{formatScore(e.score ?? 0)}</td>
                        <td className="py-sm text-right">{e.moves}</td>
                        <td className="py-sm text-right">{formatTime(e.timeMs / 1000)}</td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </ModalShell>
  );
}
