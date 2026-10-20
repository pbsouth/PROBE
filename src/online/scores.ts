import { emptyCounts, isScore, type Counts } from '../game/distribution';
import { loadRounds, saveRounds, type CompletedRound, type StoredRound } from '../storage';
import { commit, DOCUMENTS, readDocument, RemoteError, signIn } from './firebase';

export const DISTRIBUTION = 'distributions/round-v1';
const RECEIPTS = 'roundReceipts';

export async function fetchCounts(): Promise<Counts> {
  const document = await readDocument(DISTRIBUTION);
  const counts: Record<number, number> = { ...emptyCounts() };
  for (const [key, field] of Object.entries(document?.fields ?? {})) {
    if (!/^s(0|[1-9]\d{0,3})$/.test(key)) continue;
    const score = Number(key.slice(1));
    const count = Number(field.integerValue);
    if (isScore(score) && Number.isSafeInteger(count) && count > 0) counts[score] = count;
  }
  return counts;
}

/** A receipt and its single score increment are created together, or neither is. */
export async function submitRound(round: CompletedRound): Promise<void> {
  if (!isScore(round.score) || !/^[A-Za-z0-9_-]{1,80}$/.test(round.id)) throw new Error('Invalid round');
  const { uid, idToken } = await signIn();
  const receiptPath = `${RECEIPTS}/${round.id}`;
  const bucket = `s${round.score}`;
  try {
    await commit(idToken, [
      {
        update: { name: `${DOCUMENTS}/${receiptPath}`, fields: { uid: { stringValue: uid }, score: { integerValue: String(round.score) } } },
        currentDocument: { exists: false },
      },
      {
        update: { name: `${DOCUMENTS}/${DISTRIBUTION}`, fields: { lastRoundId: { stringValue: round.id } } },
        updateMask: { fieldPaths: ['lastRoundId'] },
        updateTransforms: [{ fieldPath: bucket, increment: { integerValue: '1' } }],
      },
    ]);
  } catch (error) {
    // A lost response can retry an already-committed batch. Confirm its receipt,
    // rather than treating a permissions/configuration error as a successful send.
    if (error instanceof RemoteError && [400, 403, 409].includes(error.status)) {
      const receipt = await readDocument(receiptPath, idToken);
      if (receipt?.fields?.uid?.stringValue === uid && Number(receipt.fields.score?.integerValue) === round.score) return;
    }
    throw error;
  }
}

let draining: Promise<StoredRound[]> | null = null;

/** StrictMode, reopening Stats and reconnecting all join the same idempotent outbox. */
export function syncPendingRounds(): Promise<StoredRound[]> {
  if (!draining) draining = (async () => {
    for (;;) {
      const pending = loadRounds().find((round) => !round.sent);
      if (!pending) return loadRounds();
      await submitRound(pending);
      saveRounds(loadRounds().map((round) => round.id === pending.id ? { ...round, sent: true } : round));
    }
  })().finally(() => { draining = null; });
  return draining;
}

/** Preview/dev sessions must never populate the real distribution. */
export function canSubmitScores(): boolean {
  return import.meta.env.PROD && typeof location !== 'undefined'
    && ['probe-ee546.web.app', 'probe-ee546.firebaseapp.com'].includes(location.hostname);
}
