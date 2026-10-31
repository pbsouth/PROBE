import { formatClock, isUrgent } from '../game/clock';
import { cx } from '../ui/cx';
import styles from './PromptClock.module.css';

export interface PromptClockProps {
  seconds: number;
  /** The prompt's full time, which the bar depletes from. */
  total: number;
  /** Counting down right now: the digits flash as they change. */
  live: boolean;
  /** Printed but not yet started: full and dim. */
  armed?: boolean;
}

/** Cells in the depleting bar: one for each five seconds. */
const SECONDS_PER_CELL = 5;

/** The prompt's clock on the instrument: 0:60 down to 0:00 over a bar that runs out with it. */
export function PromptClock({ seconds, total, live, armed = false }: PromptClockProps) {
  // The last five seconds stay in the warning colour, and so does a clock that ran out.
  const urgent = isUrgent(seconds) && !armed;
  const cells = Math.round(total / SECONDS_PER_CELL);
  const lit = Math.ceil((seconds / total) * cells);
  return (
    <span className={cx(styles.clock, urgent && styles.urgent, armed && styles.armed)} role="timer" aria-label={`${seconds} seconds left`} data-clock>
      {/* Re-keyed each second so the flash plays again; motion-reduced players get the number only. */}
      <span key={seconds} className={cx(styles.digits, live && 'tick')} aria-hidden="true">
        {formatClock(seconds)}
      </span>
      <span className={styles.bar} aria-hidden="true">
        {Array.from({ length: cells }, (_, i) => (
          <i key={i} className={i < lit ? styles.lit : undefined} />
        ))}
      </span>
    </span>
  );
}
