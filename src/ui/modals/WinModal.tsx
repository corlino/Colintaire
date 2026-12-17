import { useState, type FormEvent } from 'react';
import { classicScore, gameNet } from '../../engine/selectors';
import { aliasProblem, normalizeAlias } from '../../leaderboard/rules';
import { useGameStore } from '../../store/gameStore';
import { ERROR_TEXT, LeaderboardError, loadAlias, saveAlias, submissionFor, submitScore } from '../../store/leaderboard';
import { vegasBalance } from '../../store/session';
import { formatScore, formatTime, formatVegas } from '../format';
import { ModalShell } from './ModalShell';

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between border-b border-border py-md last:border-b-0">
      <span className="text-stat-label">{label}</span>
      <span className="text-stat-value">{value}</span>
    </div>
  );
}

const MODE_NAME = { classic: 'Classic', trini: 'Trini', vegas: 'Vegas' } as const;

/** Submit this win to the mode's public leaderboard with a 1–5 character alias. */
function SubmitScore() {
  const mode = useGameStore((s) => s.session.game.mode);
  const canSubmit = useGameStore((s) => submissionFor(s, 'X') !== null);
  const submitted = useGameStore((s) => (s.submitted?.dealId === s.dealId ? s.submitted : null));
  const { openLeaderboard, markSubmitted } = useGameStore.getState();
  const [alias, setAlias] = useState(loadAlias);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!canSubmit) {
    return <p className="mt-lg text-center text-text-secondary">This game began before leaderboards, so it can&rsquo;t be submitted.</p>;
  }

  if (submitted) {
    return (
      <div className="mt-lg flex flex-col items-center gap-md">
        <p className="text-center text-instruction" role="status">
          {submitted.rank ? `You’re #${submitted.rank} on the ${MODE_NAME[mode]} leaderboard!` : `Submitted. Not in the top 100 yet.`}
        </p>
        <button
          type="button"
          onClick={() => openLeaderboard(mode, submitted.entryId)}
          className="w-full rounded-md border border-border py-md text-button text-text-primary active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-white"
        >
          View leaderboard
        </button>
      </div>
    );
  }

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const problem = aliasProblem(alias);
    if (problem) return setError(ERROR_TEXT[problem]);
    const submission = submissionFor(useGameStore.getState(), alias);
    if (!submission) return;
    setBusy(true);
    setError(null);
    try {
      const res = await submitScore(submission);
      saveAlias(alias);
      markSubmitted(res.entry.id, res.rank);
    } catch (err) {
      setError(ERROR_TEXT[err instanceof LeaderboardError ? err.code : 'UNAVAILABLE']);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={onSubmit} className="mt-lg flex flex-col gap-sm" aria-label="Submit to leaderboard">
      <label htmlFor="alias" className="text-center text-text-secondary">
        Submit to the {MODE_NAME[mode]} leaderboard
      </label>
      <div className="flex gap-sm">
        <input
          id="alias"
          value={alias}
          onChange={(e) => {
            setAlias(normalizeAlias(e.target.value));
            setError(null);
          }}
          placeholder="USER"
          maxLength={5}
          autoComplete="nickname"
          autoCapitalize="characters"
          spellCheck={false}
          aria-describedby={error ? 'alias-error' : undefined}
          className="min-w-0 flex-1 rounded-md border border-border bg-black px-lg py-md text-center text-button tracking-[0.3em] text-text-primary uppercase placeholder:text-text-muted focus-visible:outline-2 focus-visible:outline-white"
        />
        <button
          type="submit"
          disabled={busy || alias.length === 0}
          className="rounded-md bg-surface-elevated px-xl text-button text-text-primary active:scale-[0.98] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-white"
        >
          {busy ? 'Sending…' : 'Submit'}
        </button>
      </div>
      {error && (
        <p id="alias-error" role="alert" className="text-center text-card-red">
          {error}
        </p>
      )}
    </form>
  );
}

/** Game completion (PRD 5.7): final stats; Vegas adds this game's net and the running balance. */
export function WinModal() {
  const session = useGameStore((s) => s.session);
  const timer = useGameStore((s) => s.timer);
  const { closeModal, openModal } = useGameStore.getState();
  const { game } = session;
  const vegas = game.mode === 'vegas';

  return (
    <ModalShell title="You Won" onClose={closeModal}>
      <p className="mt-lg text-center text-instruction">All four foundations are complete.</p>
      <div className="mt-xl rounded-lg bg-black px-lg py-xs">
        <Row label="Moves" value={String(game.moves)} />
        <Row label="Time" value={formatTime(timer.accumulatedMs / 1000)} />
        {vegas ? (
          <>
            <Row label="This game" value={formatVegas(gameNet(game))} />
            <Row label="Balance" value={formatVegas(vegasBalance(session))} />
          </>
        ) : (
          <Row label="Score" value={formatScore(classicScore(game))} />
        )}
      </div>
      <SubmitScore />
      <button
        type="button"
        onClick={() => openModal('newGame')}
        className="mt-xl w-full rounded-md bg-black py-lg text-button text-text-primary active:scale-[0.98] focus-visible:outline-2 focus-visible:outline-white"
      >
        New game
      </button>
    </ModalShell>
  );
}
