import { useEffect, useState, type ReactNode } from 'react';
import { NEXT_DAY } from '../app/copy';
import type { ResultsRow, RoundResultsView } from '../app/selectors';
import { formatCountdown, msUntilMidnight } from '../game/schedule';
import { Button } from '../ui/Button';
import { cx } from '../ui/cx';
import { Stamp } from '../ui/Stamp';
import styles from './RoundResults.module.css';

/** The total and where it stands; then the whole round, in the order played: each prompt's points, opening to its detail. */
export function RoundResults({ view, distribution }: { view: RoundResultsView; distribution?: ReactNode }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className={styles.results} data-results data-results-tier={view.tier}>
      <div className={styles.head}>
        <h2 className={styles.title}>Round results</h2>
        <Stamp text={view.stamp} tone={view.tier} size={2} angle={0} clean data-results-stamp />
      </div>
      <p className={styles.total} data-results-total>
        <span className={styles.totalLabel}>Total</span>
        <span className={styles.totalValue} data-score-amount>{view.total.toLocaleString('en-US')}</span>
        <span className={styles.totalMax}> / {view.max.toLocaleString('en-US')}</span>
      </p>
      <div
        className={styles.progress}
        role="progressbar"
        aria-label="Total round score"
        aria-valuemin={0}
        aria-valuemax={view.max}
        aria-valuenow={view.total}
      >
        <span data-score-progress style={{ transform: `scaleX(${view.total / view.max})` }} />
      </div>
      {distribution && <div className={styles.distribution}>
        <h3 className={styles.distributionTitle}>Score distribution</h3>
        {distribution}
      </div>}
      <ol className={styles.rows}>
        {view.rows.map((row) => (
          <Row key={row.index} row={row} open={open === row.index} onToggle={() => setOpen(open === row.index ? null : row.index)} />
        ))}
      </ol>
    </div>
  );
}

function Row({ row, open, onToggle }: { row: ResultsRow; open: boolean; onToggle: () => void }) {
  const detailId = `result-detail-${row.index}`;
  return (
    <li className={styles.item} data-result-row={row.index + 1}>
      <button
        type="button"
        className={cx(styles.row, open && styles.open)}
        aria-expanded={open}
        aria-controls={detailId}
        onClick={onToggle}
      >
        <span className={styles.number}>{row.index + 1}</span>
        <span className={styles.kind}>{row.kind}</span>
        <span className={styles.question}>{row.question}</span>
        <span className={styles.points} data-result-value>{row.points.toLocaleString('en-US')}</span>
        <span className={cx(styles.chevron, open && styles.chevronOpen)} aria-hidden="true" />
      </button>
      {open && (
        <div id={detailId} className={styles.detail}>
          {row.detail.kind === 'rank' ? (
            <table className={styles.pairs}>
              <thead>
                <tr>
                  <th scope="col" className={styles.pairHead}>#</th>
                  <th scope="col" className={styles.pairHead}>You</th>
                  <th scope="col" className={styles.pairHead}>True</th>
                </tr>
              </thead>
              <tbody>
                {row.detail.pairs.map((p) => (
                  <tr key={p.rank} className={p.yours ? styles.hit : undefined}>
                    <td>{p.rank}</td>
                    <td>{p.yours ?? '--'}</td>
                    <td>
                      {p.truth}
                      {p.value && <span className={styles.value}>{p.value}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <dl className={styles.facts}>
              <div>
                <dt className={styles.factLabel}>You</dt>
                <dd>
                  {row.detail.guess}
                  {row.detail.hasGuess ? ` ${row.detail.unit}` : ''}
                </dd>
              </div>
              <div>
                <dt className={styles.factLabel}>Answer</dt>
                <dd>
                  {row.detail.truth} {row.detail.unit}
                </dd>
              </div>
              <div>
                <dt className={styles.factLabel}>How far</dt>
                <dd>{row.detail.closeness}</dd>
              </div>
            </dl>
          )}
        </div>
      )}
    </li>
  );
}

export interface ResultsDockProps {
  /** Midnight in New York has passed since the page opened: today's round is waiting. */
  rolled: boolean;
  onShare: () => void;
  onNewDay: () => void;
}

/** The finished day: how long until the next round, and the share key. */
export function ResultsDock({ rolled, onShare, onNewDay }: ResultsDockProps) {
  return (
    <div className={styles.dock}>
      {rolled ? (
        <p className={styles.next} data-next-probe>
          <span className={styles.nextLabel}>{NEXT_DAY.ready}</span>
        </p>
      ) : (
        <Countdown />
      )}
      <div className={styles.keys}>
        <Button tone={rolled ? undefined : 'phos'} glyph="share" onClick={onShare} data-share>
          {NEXT_DAY.share}
        </Button>
        {rolled && (
          <Button tone="phos" onClick={onNewDay} data-new-day>
            {NEXT_DAY.begin}
          </Button>
        )}
      </div>
    </div>
  );
}

/** Hours, minutes and seconds to midnight in New York, ticking on the second. */
function Countdown() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setTimeout(() => setNow(Date.now()), 1000 - (now % 1000) || 1000);
    return () => window.clearTimeout(id);
  }, [now]);
  const left = formatCountdown(msUntilMidnight(new Date(now)));
  return (
    <p className={styles.next} data-next-probe>
      <span className={styles.nextLabel}>{NEXT_DAY.waiting}</span>
      <span className={styles.countdown} role="timer" aria-label={`Next probe in ${left}`}>
        {left}
      </span>
    </p>
  );
}
