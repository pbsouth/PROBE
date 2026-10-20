import type { CSSProperties } from 'react';
import { winRate, type Stats } from '../game/stats';
import type { GameState } from '../game/types';
import { cx } from '../ui/cx';
import { Lamp } from '../ui/Lamp';
import { Modal } from './Modal';
import styles from './StatsPanel.module.css';

/** Longest a bar may be, in units. Bars are whole units, so they stay on the grid. */
const BAR_MAX = 64;
/** Streak lamps shown before the rest is summarised as a number. */
const STREAK_LAMPS = 10;

export interface StatsPanelProps {
  stats: Stats;
  /** Today's finished game, to light its bar. Null while today is still being played. */
  today: GameState | null;
  onClose: () => void;
}

export function StatsPanel({ stats, today, onClose }: StatsPanelProps) {
  const winBar = today?.status === 'won' ? Math.min(today.strikes.length, 2) : null;
  const lossBar =
    today && today.status !== 'won' && today.status !== 'playing'
      ? Math.min(today.slots.filter((s) => s.filled !== null).length, 4)
      : null;
  const streak = stats.currentStreak;

  return (
    <Modal title="Statistics" onClose={onClose}>
      <div className={styles.stats}>
        <dl className={styles.numbers}>
          <Figure label="Played" value={stats.played} />
          <Figure label="Win %" value={winRate(stats)} />
          <Figure label="Streak" value={streak} />
          <Figure label="Best" value={stats.bestStreak} />
        </dl>

        <section aria-label={`Current streak: ${streak} day${streak === 1 ? '' : 's'}`} className={styles.section}>
          <h3 className={styles.heading} aria-hidden="true">
            Streak
          </h3>
          <div className={styles.streak} aria-hidden="true">
            {Array.from({ length: STREAK_LAMPS }, (_, i) => (
              <Lamp key={i} tone={i < streak ? 'rare' : 'phos'} state={i < streak ? 'lit' : 'dead'} />
            ))}
            {streak > STREAK_LAMPS && <span className={styles.more}>+{streak - STREAK_LAMPS}</span>}
          </div>
        </section>

        <Chart
          title="Wins by strikes used"
          tone="ok"
          labels={['0', '1', '2']}
          counts={stats.winsByStrikes}
          highlight={winBar}
          describe={(label, n) => `${n} win${n === 1 ? '' : 's'} with ${label} strike${label === '1' ? '' : 's'}`}
        />
        <Chart
          title="Losses by slots verified"
          tone="warn"
          labels={['0', '1', '2', '3', '4']}
          counts={stats.lossesByFilled}
          highlight={lossBar}
          describe={(label, n) => `${n} loss${n === 1 ? '' : 'es'} with ${label} verified`}
        />
      </div>
    </Modal>
  );
}

function Figure({ label, value }: { label: string; value: number }) {
  return (
    <div className={styles.number}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

interface ChartProps {
  title: string;
  tone: 'ok' | 'warn';
  labels: readonly string[];
  counts: readonly number[];
  highlight: number | null;
  describe: (label: string, count: number) => string;
}

/** Horizontal pixel bars, each a whole number of units long. */
function Chart({ title, tone, labels, counts, highlight, describe }: ChartProps) {
  const max = Math.max(1, ...counts);
  return (
    <section className={styles.section}>
      <h3 className={styles.heading}>{title}</h3>
      <ol className={styles.chart}>
        {counts.map((n, i) => {
          const label = labels[i] ?? String(i);
          const units = n === 0 ? 0 : Math.max(2, Math.round((n / max) * BAR_MAX));
          return (
            <li key={label} className={styles.bar} aria-label={describe(label, n)}>
              <span className={styles.barLabel} aria-hidden="true">
                {label}
              </span>
              <span
                className={cx(styles.fill, styles[tone], highlight === i && styles.today)}
                style={{ '--n': units } as CSSProperties}
                aria-hidden="true"
              />
              <span className={styles.count} aria-hidden="true">
                {n}
              </span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
