/** Exact completed-round scores. Bins are presentation only; standings use every point. */
import { ROUND_MAX } from './round';

export type Counts = Readonly<Record<number, number>>;

export interface ScoreStanding {
  /** Competition rank: tied scores share the same rank. Zero before any rounds exist. */
  readonly rank: number;
  readonly rounds: number;
  /** Percentage of other rounds scored strictly lower; null without another round. */
  readonly beat: number | null;
}

export interface HistogramBin {
  readonly from: number;
  /** Inclusive bounds: the last bin also contains the perfect score. */
  readonly to: number;
  readonly count: number;
}

export function isScore(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= ROUND_MAX;
}

export function emptyCounts(): Counts {
  return {};
}

export function withScore(counts: Counts, score: number): Counts {
  if (!isScore(score)) return counts;
  return { ...counts, [score]: (counts[score] ?? 0) + 1 };
}

export function totalRounds(counts: Counts): number {
  return Object.values(counts).reduce((sum, count) => sum + count, 0);
}

/** `counts` includes the player's completed round. Equal scores never count as beaten. */
export function standing(counts: Counts, score: number): ScoreStanding {
  const rounds = totalRounds(counts);
  if (rounds === 0 || !isScore(score)) return { rank: 0, rounds, beat: null };
  let higher = 0;
  let lower = 0;
  for (const [value, count] of Object.entries(counts)) {
    const other = Number(value);
    if (other > score) higher += count;
    if (other < score) lower += count;
  }
  return {
    rank: higher + 1,
    rounds,
    beat: rounds > 1 ? Math.floor((lower / (rounds - 1)) * 100) : null,
  };
}

/** Fourteen 500-point bins, with 7,000 included in the final bin. */
export function histogram(counts: Counts): HistogramBin[] {
  const width = 500;
  const bins: HistogramBin[] = Array.from({ length: ROUND_MAX / width }, (_, i) => ({
    from: i * width,
    to: i === ROUND_MAX / width - 1 ? ROUND_MAX : (i + 1) * width - 1,
    count: 0,
  }));
  for (const [value, count] of Object.entries(counts)) {
    const score = Number(value);
    if (!isScore(score)) continue;
    const index = Math.min(bins.length - 1, Math.floor(score / width));
    const bin = bins[index]!;
    bins[index] = { ...bin, count: bin.count + count };
  }
  return bins;
}
