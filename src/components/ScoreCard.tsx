import { FANFARE_LABEL } from '../app/copy';
import type { ScoreCardView } from '../app/selectors';
import { Button } from '../ui/Button';
import { cx } from '../ui/cx';
import { PixelText } from '../ui/PixelArt';
import { QuestionHead } from './QuestionHead';
import styles from './ScoreCard.module.css';

/** One prompt's verdict on the glass: its points, the round so far, then what was right. */
export function ScoreCard({ view }: { view: ScoreCardView }) {
  return (
    <div className={styles.card} data-score data-fanfare={view.fanfare ?? undefined}>
      <div className={styles.head}>
        <p className={styles.points} data-score-points>
          <span data-score-amount>+{view.points.toLocaleString('en-US')}</span>
          <span className={styles.of}> / {view.max.toLocaleString('en-US')}</span>
          {view.fanfare && (
            <span className={cx(styles.badge, styles[view.fanfare])} data-score-badge>
              {FANFARE_LABEL[view.fanfare]}
            </span>
          )}
        </p>
        <p className={styles.total} data-score-total>
          <span>Round total</span>
          <span>{view.total.toLocaleString('en-US')} <span className={styles.totalMax}>/ {view.totalMax.toLocaleString('en-US')}</span></span>
        </p>
        <div
          className={styles.progress}
          role="progressbar"
          aria-label="Round score"
          aria-valuemin={0}
          aria-valuemax={view.totalMax}
          aria-valuenow={view.total}
        >
          <span
            data-score-progress
            data-score-from={(view.total - view.points) / view.totalMax}
            style={{ transform: `scaleX(${view.total / view.totalMax})` }}
          />
        </div>
      </div>
      <QuestionHead question={view.question} />
      {view.kind === 'rank' ? <RankDetail view={view} /> : <EstimateDetail view={view} />}
    </div>
  );
}

function RankDetail({ view }: { view: Extract<ScoreCardView, { kind: 'rank' }> }) {
  return (
    <>
      <p className={styles.verdict}>
        {view.ending}{view.locked !== '5 / 5' && <> <span className={styles.sep}>/</span> {view.locked} found</>}
      </p>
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
              <span className={styles.rowMeta}>
                {row.value && (
                  <span className={styles.value} data-result-value>
                    {row.value}
                    {view.unit ? ` ${view.unit}` : ''}
                  </span>
                )}
                <span className={cx(styles.status, row.found && styles.verified)}>
                  {row.found ? 'Verified' : 'Not found'}
                </span>
              </span>
            </span>
          </li>
        ))}
      </ol>
    </>
  );
}

function EstimateDetail({ view }: { view: Extract<ScoreCardView, { kind: 'estimate' }> }) {
  return (
    <>
      <dl className={styles.facts}>
        <div>
          <dt className={styles.factLabel}>You</dt>
          <dd data-estimate-guess>
            {view.guess}
            {view.hasGuess && <span className={styles.unitText}> {view.unit}</span>}
          </dd>
        </div>
        <div>
          <dt className={styles.factLabel}>Answer</dt>
          <dd data-estimate-answer>
            {view.answer}
            <span className={styles.unitText}> {view.unit}</span>
          </dd>
        </div>
        <div>
          <dt className={styles.factLabel}>How far</dt>
          <dd data-estimate-closeness>{view.closeness}</dd>
        </div>
      </dl>
    </>
  );
}

export interface ScoreDockProps {
  /** After the seventh prompt the key finishes the visit and reveals the total. */
  last: boolean;
  onContinue: () => void;
}

export function ScoreDock({ last, onContinue }: ScoreDockProps) {
  return (
    <div className={styles.dock}>
      <Button tone="phos" onClick={onContinue} data-continue>
        {last ? 'Finish' : 'Continue'}
      </Button>
    </div>
  );
}
