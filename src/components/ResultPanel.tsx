import type { ResultView, StatsSummary } from '../app/selectors';
import { Button } from '../ui/Button';
import { cx } from '../ui/cx';
import { PixelText } from '../ui/PixelArt';
import { Stamp, type StampTone } from '../ui/Stamp';
import { Countdown } from './Countdown';
import { QuestionHead } from './QuestionHead';
import styles from './ResultPanel.module.css';

const STAMP_TONE: Record<ResultView['status'], StampTone> = { won: 'ok', lost: 'warn', abandoned: 'ink' };

export interface ResultPanelProps {
  view: ResultView;
  question: string;
  qualifier?: string | undefined;
}

/** The closed survey on the glass: outcome stamp, the true top five with values, and the source. */
export function ResultPanel({ view, question, qualifier }: ResultPanelProps) {
  return (
    <div className={styles.result} data-result>
      <div className={styles.stampRow}>
        <Stamp text={view.stamp} tone={STAMP_TONE[view.status]} size={2} angle={-5} data-outcome-stamp />
      </div>
      <QuestionHead question={question} qualifier={qualifier} />
      <ol className={styles.rows}>
        {view.rows.map((row) => (
          <li
            key={row.rank}
            className={cx(styles.row, row.found ? styles.found : styles.missed, row.rank === 1 && styles.rare)}
            data-result-row={row.rank}
          >
            <span className={styles.cell}>
              <PixelText text={String(row.rank)} />
            </span>
            <span className={styles.body}>
              <span className={styles.name}>{row.name}</span>
              {row.value && (
                <span className={styles.value} data-result-value>
                  {row.value}
                  {view.unit ? ` ${view.unit}` : ''}
                </span>
              )}
            </span>
            <Stamp
              text={row.found ? 'Verified' : 'Unverified'}
              tone={row.found ? (row.rank === 1 ? 'rare' : 'ok') : 'ink'}
              slashed={!row.found}
              angle={-4}
              seed={row.rank}
              className={styles.stamp}
            />
          </li>
        ))}
      </ol>
      <p className={styles.meta}>{view.summary}</p>
      {view.source && <p className={styles.source}>Source: {view.source}</p>}
    </div>
  );
}

export interface ResultDockProps {
  stats: StatsSummary;
  onShare: () => void;
}

/** Below the glass once the survey closes: the share key, the wait for the next one, and your record. */
export function ResultDock({ stats, onShare }: ResultDockProps) {
  return (
    <>
      <div className={styles.dockRow}>
        <p className={styles.next}>
          <span>Next survey</span>
          <Countdown className={styles.clock} />
        </p>
        <Button tone="phos" onClick={onShare} data-share>
          Share
        </Button>
      </div>
      <dl className={styles.record}>
        <div>
          <dt>Played</dt>
          <dd>{stats.played}</dd>
        </div>
        <div>
          <dt>Win</dt>
          <dd>{stats.winRate}%</dd>
        </div>
        <div>
          <dt>Streak</dt>
          <dd>{stats.currentStreak}</dd>
        </div>
        <div>
          <dt>Best</dt>
          <dd>{stats.bestStreak}</dd>
        </div>
      </dl>
    </>
  );
}
