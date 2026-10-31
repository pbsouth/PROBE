import type { CSSProperties } from 'react';
import { FANFARE_LABEL } from '../app/copy';
import type { ScoreCardView } from '../app/selectors';
import type { RankEnding } from '../game/round';
import { Button } from '../ui/Button';
import { cx } from '../ui/cx';
import { PixelIcon, PixelText } from '../ui/PixelArt';
import { Stamp, type StampTone } from '../ui/Stamp';
import { QuestionHead } from './QuestionHead';
import styles from './ScoreCard.module.css';

/** One prompt's verdict on the glass: its points, the round so far, then what was right. */
export function ScoreCard({ view }: { view: ScoreCardView }) {
  return (
    <div className={styles.card} data-score data-score-tier={view.tier} data-fanfare={view.fanfare ?? undefined}>
      <div className={styles.head}>
        <p className={styles.points} data-score-points>
          <span className={styles.amount} data-score-amount>+{view.points.toLocaleString('en-US')}</span>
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

const ENDING_TONE: Readonly<Record<RankEnding, StampTone>> = {
  complete: 'ok',
  'struck-out': 'warn',
  time: 'ink',
  skipped: 'ink',
};

function RankDetail({ view }: { view: Extract<ScoreCardView, { kind: 'rank' }> }) {
  return (
    <>
      <div className={styles.verdict}>
        <Stamp text={view.ending} tone={ENDING_TONE[view.ended]} slashed={view.ended === 'struck-out'} angle={-2} data-score-stamp />
        {view.locked !== '5 / 5' && <span>{view.locked} found</span>}
      </div>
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
                <span className={cx(styles.mark, row.found && styles.verified)}>
                  <PixelIcon name={row.found ? 'check' : 'miss'} />
                  <span className="visually-hidden">{row.found ? 'Verified' : 'Not found'}</span>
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
      {view.answerAt !== null && (
        <div className={styles.echo} aria-hidden="true">
          {view.guessAt !== null && <i className={styles.echoGuess} style={{ '--at': view.guessAt } as CSSProperties} />}
          <i className={styles.echoTruth} style={{ '--at': view.answerAt } as CSSProperties} />
        </div>
      )}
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
