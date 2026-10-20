import { useState, type ReactNode } from 'react';
import type { ResultsRow, RoundResultsView } from '../app/selectors';
import { Button } from '../ui/Button';
import { cx } from '../ui/cx';
import styles from './RoundResults.module.css';

/** The whole round, in the order played: each prompt's points, opening to its detail; then the total. */
export function RoundResults({ view, distribution }: { view: RoundResultsView; distribution?: ReactNode }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <div className={styles.results} data-results>
      <h2 className={styles.title}>Round results</h2>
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
      <ul className={styles.summary}>
        {view.summary.slice(1).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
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
        <span className={styles.points}>{row.points.toLocaleString('en-US')}</span>
        <span className={cx(styles.chevron, open && styles.chevronOpen)} aria-hidden="true" />
      </button>
      {open && (
        <div id={detailId} className={styles.detail}>
          {row.detail.kind === 'rank' ? (
            <table className={styles.pairs}>
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">You</th>
                  <th scope="col">True</th>
                </tr>
              </thead>
              <tbody>
                {row.detail.pairs.map((p) => (
                  <tr key={p.rank} className={p.yours ? styles.hit : undefined}>
                    <td>{p.rank}</td>
                    <td>{p.yours ?? '--'}</td>
                    <td>{p.truth}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <dl className={styles.facts}>
              <div>
                <dt>You</dt>
                <dd>
                  {row.detail.guess}
                  {row.detail.hasGuess ? ` ${row.detail.unit}` : ''}
                </dd>
              </div>
              <div>
                <dt>Answer</dt>
                <dd>
                  {row.detail.truth} {row.detail.unit}
                </dd>
              </div>
              <div>
                <dt>How far</dt>
                <dd>{row.detail.closeness}</dd>
              </div>
            </dl>
          )}
        </div>
      )}
    </li>
  );
}

export function ResultsDock({ onPlayAgain }: { onPlayAgain: () => void }) {
  return (
    <div className={styles.dock}>
      <Button tone="phos" onClick={onPlayAgain} data-play-again>
        Play again
      </Button>
    </div>
  );
}
