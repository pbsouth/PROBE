import { Fragment, useId, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import type { ScoresState } from '../app/useRoundScores';
import { histogram, standing, totalRounds, type Counts } from '../game/distribution';
import { ROUND_MAX } from '../game/round';
import { Button } from '../ui/Button';
import styles from './ScoreDistribution.module.css';

export interface ScoreDistributionProps {
  scores: ScoresState;
  /** The most recent round confirmed by the shared score log. */
  mine: number | null;
  /** The player finished the day's round, but it has not reached the shared score log. */
  pending?: boolean;
  onRetry?: () => void;
  animate?: boolean;
}

/*
  The chart is drawn on the pixel grid: one viewBox unit is one --px, so
  bars, rules and the 8-unit Tiny5 labels land on whole units at any width.
  Heights are fixed in units; the width is however many whole units fit.
*/
const TOP = 16;
const BASE = 72;
const HEIGHT = 85;
/** Baselines: the "You" label above the bars and the scale under them (Tiny5 ascent is 7). */
const LABEL_Y = 7;
const TICK_Y = BASE + 11;
const MAX_SCORE = ROUND_MAX;
const BINS = 14;
const number = (value: number) => value.toLocaleString('en-US');

/** Whole units across the chart's box, and the unit itself in CSS px. Null until measured. */
function useGrid(ref: RefObject<HTMLElement | null>): { cols: number; unit: number } | null {
  const [grid, setGrid] = useState<{ cols: number; unit: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const unit = parseFloat(getComputedStyle(el).getPropertyValue('--px')) || 2;
      const cols = Math.floor(el.clientWidth / unit);
      setGrid((prev) => (prev?.cols === cols && prev.unit === unit ? prev : { cols, unit }));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return grid;
}

let measurer: CanvasRenderingContext2D | null | undefined;

/** A label's width in units: Tiny5 at 8 units has whole-unit advances, plus one unit of tracking between letters. */
function labelWidth(text: string): number {
  measurer ??= document.createElement('canvas').getContext('2d');
  const chars = [...text].length;
  if (!measurer) return chars * 6;
  measurer.font = "8px 'Tiny5'";
  return Math.round(measurer.measureText(text).width) + Math.max(0, chars - 1);
}

/** Left edge for a label centred on `x`, kept inside the chart. */
function centred(text: string, x: number, cols: number): number {
  const w = labelWidth(text);
  return Math.max(0, Math.min(cols - w, Math.round(x - w / 2)));
}

/** Actual recorded rounds, never a simulated or fitted population. */
function Histogram({ counts, mine }: { counts: Counts | null; mine: number | null }) {
  const box = useRef<HTMLDivElement>(null);
  const grid = useGrid(box);
  return (
    <div ref={box} className={styles.plot}>
      {grid && grid.cols > BINS * 3 && <Plot cols={grid.cols} unit={grid.unit} counts={counts} mine={mine} />}
    </div>
  );
}

function Plot({ cols, unit, counts, mine }: { cols: number; unit: number; counts: Counts | null; mine: number | null }) {
  const bins = counts ? histogram(counts) : [];
  const max = Math.max(1, ...bins.map((bin) => bin.count));
  const slots = Array.from({ length: BINS }, (_, i) => bins[i] ?? null);
  const left = 0;
  const right = cols;
  const edge = (i: number) => left + Math.round((i * (right - left)) / BINS);
  const xOf = (score: number) => Math.min(right - 1, left + Math.round((score / MAX_SCORE) * (right - left - 1)));
  const youX = mine === null ? null : xOf(mine);
  const youLabel = mine === null ? '' : `You · ${number(mine)}`;
  const guideY = Math.round((TOP + BASE) / 2);

  return (
    <svg
      className={styles.chart}
      width={cols * unit}
      height={HEIGHT * unit}
      viewBox={`0 0 ${cols} ${HEIGHT}`}
      aria-hidden="true"
    >
      <path className={styles.guide} d={`M${left} ${guideY + 0.5}H${right}`} />
      <g className={styles.bars} style={{ transformOrigin: `0 ${BASE}px` }}>
        {slots.map((bin, i) => {
          const x = edge(i) + 1;
          const width = edge(i + 1) - edge(i) - 2;
          // No rounds yet, or none in this range: a one-unit stub on the axis.
          if (!bin || bin.count === 0) return <rect key={i} className={styles.stub} x={x} y={BASE - 1} width={width} height={1} />;
          const height = Math.max(2, Math.round((bin.count / max) * (BASE - TOP)));
          const isYou = mine !== null && mine >= bin.from && mine <= bin.to;
          // Inset half a unit, so the one-unit outline covers whole units rather than straddling them.
          return (
            <Fragment key={bin.from}>
              {isYou && <rect className={styles.glow} x={x - 1} y={BASE - height - 1} width={width + 2} height={height + 1} />}
              <rect
                className={isYou ? styles.yourBar : styles.bar}
                x={x + 0.5}
                y={BASE - height + 0.5}
                width={width - 1}
                height={height - 1}
              />
            </Fragment>
          );
        })}
      </g>
      <rect className={styles.axis} x={left} y={BASE} width={right - left} height={1} />
      {!counts && <rect className={styles.seek} x={left} y={BASE} width={3} height={1} style={{ '--travel': `${right - left - 3}px` } as CSSProperties} />}
      {youX !== null && (
        <g className={styles.you}>
          <path className={styles.marker} d={`M${youX + 0.5} ${TOP - 3}V${BASE + 3}`} />
          <rect x={youX - 1} y={TOP - 6} width={3} height={3} />
          <text x={centred(youLabel, youX + 0.5, cols)} y={LABEL_Y}>{youLabel}</text>
        </g>
      )}
      {[0, MAX_SCORE / 2, MAX_SCORE].map((score) => {
        const label = number(score);
        const x = score === 0 ? left : score === MAX_SCORE ? right - labelWidth(label) : centred(label, (left + right) / 2, cols);
        return (
          <text key={score} className={styles.tick} x={x} y={TICK_Y}>
            {label}
          </text>
        );
      })}
    </svg>
  );
}

export function ScoreDistribution({ scores, mine, pending = false, onRetry, animate = true }: ScoreDistributionProps) {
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

  // The scores were read, but this player's finished round was not sent. Retry sends it again.
  const unsent = scores.status === 'ready' && mine === null && pending;
  const message = scores.status === 'error'
    ? 'Scores unavailable.'
    : scores.status === 'loading'
      ? 'Loading scores…'
      : unsent
        ? 'Your score is not recorded yet.'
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
      data-chart
      data-animate={animate ? '' : undefined}
    >
      <dl className={styles.figures}>
        {figures.map(([label, value]) => (
          <div key={label} className={styles.figure}>
            <dt className={styles.figureLabel}>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {message && (
        <div className={styles.status}>
          <p id={id} className={scores.status === 'error' ? `${styles.caption} ${styles.failed}` : styles.caption} role="status">{message}</p>
          {(scores.status === 'error' || unsent) && onRetry && <Button small tone="warn" onClick={onRetry}>Retry</Button>}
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
