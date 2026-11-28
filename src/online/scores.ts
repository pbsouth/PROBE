import { emptyCounts, isScore, type Counts } from '../game/distribution';
import { addDays, isDateKey } from '../game/schedule';
import { loadRounds, saveRounds, type CompletedRound, type StoredRound } from '../storage';
import { commit, DOCUMENTS, readDocument, RemoteError, signIn } from './firebase';

/** Each day's rounds are counted together: everyone on that date played the same seven prompts. */
export function distributionPath(date: string): string {
  return `distributions/${date}`;
}
const RECEIPTS = 'roundReceipts';

export async function fetchCounts(date: string): Promise<Counts> {
  if (!isDateKey(date)) throw new Error('Invalid date');
  const document = await readDocument(distributionPath(date));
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
  if (!isScore(round.score) || !/^[A-Za-z0-9_-]{1,80}$/.test(round.id) || !isDateKey(round.date)) throw new Error('Invalid round');
  const { uid, idToken } = await signIn();
  const receiptPath = `${RECEIPTS}/${round.id}`;
  const bucket = `s${round.score}`;
  try {
    await commit(idToken, [
      {
        update: {
          name: `${DOCUMENTS}/${receiptPath}`,
          fields: { uid: { stringValue: uid }, date: { stringValue: round.date }, score: { integerValue: String(round.score) } },
        },
        currentDocument: { exists: false },
      },
      {
        update: { name: `${DOCUMENTS}/${distributionPath(round.date)}`, fields: { lastRoundId: { stringValue: round.id } } },
        updateMask: { fieldPaths: ['lastRoundId'] },
        updateTransforms: [{ fieldPath: bucket, increment: { integerValue: '1' } }],
      },
    ]);
  } catch (error) {
    // A lost response can retry an already-committed batch. Confirm its receipt,
    // rather than treating a permissions/configuration error as a successful send.
    if (error instanceof RemoteError && [400, 403, 409].includes(error.status)) {
      const receipt = await readDocument(receiptPath, idToken);
      const filed = receipt?.fields;
      if (filed?.uid?.stringValue === uid && filed.date?.stringValue === round.date && Number(filed.score?.integerValue) === round.score) return;
    }
    throw error;
  }
}

/**
 * `writableDate` in firestore.rules accepts a round only for a date from 30 days before the
 * server's UTC date to one day after it. The outbox stops a day short at both edges, so a
 * device clock up to a day slow or a day fast never offers a round the rules refuse.
 * Nothing is lost at the new edge: a round is filed under New York's date, which is never
 * ahead of the UTC date.
 */
const OLDEST_OFFERED_DAYS = 29;

/** False for a round the rules would refuse on every try, by the device's UTC date. */
function offered(date: string): boolean {
  const today = new Date().toISOString().slice(0, 10);
  return date >= addDays(today, -OLDEST_OFFERED_DAYS) && date <= today;
}

let draining: Promise<StoredRound[]> | null = null;

/**
 * StrictMode, reopening Stats and reconnecting all join the same idempotent outbox.
 * A round outside the dates the rules accept is passed over: it stays stored and unsent, is
 * never offered while it is outside, and does not hold back the rounds after it.
 */
export function syncPendingRounds(): Promise<StoredRound[]> {
  if (!draining) draining = (async () => {
    for (;;) {
      const pending = loadRounds().find((round) => !round.sent && offered(round.date));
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
    && ['probedaily.com', 'probe-ee546.web.app', 'probe-ee546.firebaseapp.com'].includes(location.hostname);
}
