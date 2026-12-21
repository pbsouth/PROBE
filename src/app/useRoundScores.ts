import { useCallback, useEffect, useState } from 'react';
import type { Counts } from '../game/distribution';
import { canSubmitScores, fetchCounts, syncPendingRounds } from '../online/scores';
import { loadRounds, saveRounds, STORAGE_KEYS, type CompletedRound } from '../storage';

export type ScoresState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; counts: Counts };

/**
 * Today's shared scores, and the player's own once it is recorded. `date` picks the day compared against.
 * `pending` is true while the day's latest round is saved on this device but not yet sent.
 * It stays false where uploads are off (dev and preview builds), because a retry there cannot send.
 */
export function useRoundScores(date: string, completed: CompletedRound | null, active: boolean) {
  const [rounds, setRounds] = useState(loadRounds);
  const [scores, setScores] = useState<ScoresState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);

  useEffect(() => {
    window.addEventListener('online', retry);
    // Another tab saves the round in play on each keystroke; only its recorded scores matter here.
    // A cleared store reports no key.
    const onStorage = (event: StorageEvent) => {
      if (event.key === null || event.key === STORAGE_KEYS.rounds) retry();
    };
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('online', retry);
      window.removeEventListener('storage', onStorage);
    };
  }, [retry]);

  useEffect(() => {
    let live = true;
    let recorded = loadRounds();
    if (completed && !recorded.some((round) => round.id === completed.id)) {
      saveRounds([...recorded, { ...completed, sent: false }]);
      recorded = loadRounds();
    }
    setRounds(recorded);
    if (active) setScores({ status: 'loading' });

    void (async () => {
      try {
        if (canSubmitScores()) {
          // A failed upload leaves the round in the outbox. The distribution needs no sign-in, so it is still read.
          try {
            const synced = await syncPendingRounds();
            if (live) setRounds(synced);
          } catch {
            // Rounds sent before the failure are already saved; the rest go on a later attempt.
            if (live) setRounds(loadRounds());
          }
        }
        if (!active || !live) return;
        const counts = await fetchCounts(date);
        if (live) setScores({ status: 'ready', counts });
      } catch {
        if (live && active) setScores({ status: 'error' });
      }
    })();
    return () => { live = false; };
  }, [date, completed?.id, completed?.score, active, attempt]);

  const latest = rounds.filter((round) => round.date === date).at(-1);
  return { scores, mine: latest?.sent ? latest.score : null, pending: canSubmitScores() && latest !== undefined && !latest.sent, retry };
}
