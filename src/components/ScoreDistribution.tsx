import { useId } from 'react';
import type { ScoresState } from '../app/useRoundScores';
import { histogram, standing, totalRounds, type Counts } from '../game/distribution';
import { ROUND_MAX } from '../game/round';
import { Button } from '../ui/Button';
import styles from './ScoreDistribution.module.css';

export interface ScoreDistributionProps {
  scores: ScoresState;
  /** The most recent round confirmed by the shared score log. */
  mine: number | null;
  onRetry?: () => void;
  animate?: boolean;
}

const WIDTH = 320;
const LEFT = 10;
const RIGHT = WIDTH - LEFT;
const TOP = 36;
const BASE = 132;
const HEIGHT = 156;
const MAX_SCORE = ROUND_MAX;
const number = (value: number) => value.toLocaleString('en-US');
const xOf = (score: number) => LEFT + (score / MAX_SCORE) * (RIGHT - LEFT);

/** Actual recorded rounds, never a simulated or fitted population. */
function Histogram({ counts, mine }: { counts: Counts | null; mine: number | null }) {
  const bins = counts ? histogram(counts) : [];
  const max = Math.max(1, ...bins.map((bin) => bin.count));
  const step = (RIGHT - LEFT) / 14;
  const youX = mine === null ? null : xOf(mine);
  const anchor = youX === null || youX > WIDTH - 72 ? 'end' : youX < 72 ? 'start' : 'middle';

  return (
    <svg className={styles.chart} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden="true">
      <path className={styles.guide} d={`M${LEFT} ${TOP + 48}H${RIGHT}`} />
      <g className={styles.bars}>
        {bins.map((bin, i) => {
          if (bin.count === 0) return null;
          const height = Math.max(2, Math.round((bin.count / max) * (BASE - TOP)));
          const isYou = mine !== null && mine >= bin.from && mine <= bin.to;
          return (
            <rect
              key={bin.from}
              className={isYou ? styles.yourBar : styles.bar}
              x={Math.round(LEFT + i * step + 2)}
              y={BASE - height}
              width={Math.round(step) - 4}
              height={height}
            />
          );
        })}
      </g>
      <path className={styles.axis} d={`M${LEFT} ${BASE + 1}H${RIGHT}`} />
      {youX !== null && (
        <g className={styles.you}>
          <path className={styles.marker} d={`M${youX} ${TOP - 9}V${BASE + 4}`} />
          <rect x={youX - 2} y={TOP - 10} width={4} height={4} />
          <text x={youX} y={TOP - 18} textAnchor={anchor}>You · {number(mine!)}</text>
        </g>
      )}
      {[0, 3500, MAX_SCORE].map((score) => (
        <text
          key={score}
          className={styles.tick}
          x={xOf(score)}
          y={HEIGHT - 3}
          textAnchor={score === 0 ? 'start' : score === MAX_SCORE ? 'end' : 'middle'}
        >
          {number(score)}
        </text>
      ))}
    </svg>
  );
}

export function ScoreDistribution({ scores, mine, onRetry, animate = true }: ScoreDistributionProps) {
  const id = useId();
  const counts = scores.status === 'ready' ? scores.counts : null;
  const rounds = counts ? totalRounds(counts) : null;
  // A score can be displayed before there is a population; a place cannot.
  const place = counts && mine !== null && (counts[mine] ?? 0) > 0 ? standing(counts, mine) : null;
  const figures = [
    ['Beat', place?.beat == null ? '—' : `${place.beat}%`],
    ['Rank', place ? `#${number(place.rank)}` : '—'],
    ['Rounds', rounds === null ? '—' : number(rounds)],
  ];

  const message = scores.status === 'error'
    ? 'Scores unavailable.'
    : scores.status === 'loading'
      ? 'Loading scores…'
      : rounds === 0
        ? 'No completed rounds yet.'
        : place?.beat === null
          ? ''
          : mine === null
            ? 'Finish a round to see your place.'
            : place
              ? `Better than ${place.beat}% of other rounds.`
              : 'Your score is being recorded.';

  return (
    <section
      className={styles.root}
      aria-label="Score distribution"
      aria-describedby={message ? id : undefined}
      aria-busy={scores.status === 'loading'}
      data-loading={scores.status === 'loading' ? '' : undefined}
      data-animate={animate ? '' : undefined}
    >
      <dl className={styles.figures}>
        {figures.map(([label, value]) => (
          <div key={label} className={styles.figure}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {message && (
        <div className={styles.status}>
          <p id={id} className={styles.caption} role="status">{message}</p>
          {scores.status === 'error' && onRetry && <Button small onClick={onRetry}>Retry</Button>}
        </div>
      )}
      <Histogram counts={counts} mine={mine} />
      <p className="visually-hidden">
        {mine !== null && `Your score: ${number(mine)} out of ${number(MAX_SCORE)}. `}
        {place && `Rank ${number(place.rank)} of ${number(place.rounds)} completed rounds. `}
        Higher scores rank better. Ties share a rank.
      </p>
      {counts && rounds !== 0 && (
        <ul className="visually-hidden" aria-label="Recorded scores by range">
          {histogram(counts).map((bin) => (
            <li key={bin.from}>{number(bin.from)} to {number(bin.to)} points: {number(bin.count)} rounds.</li>
          ))}
        </ul>
      )}
    </section>
  );
}
