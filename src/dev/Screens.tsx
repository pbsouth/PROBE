import { useLayoutEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { RANK_ENDING } from '../app/copy';
import type { Dialog } from '../app/reducer';
import type { ResultsRow, RoundResultsView, ScoreCardView } from '../app/selectors';
import { fanfareFor, resultsTier, scoreTier } from '../app/selectors';
import { Datapad } from '../components/Datapad';
import { HowToPlay } from '../components/HowToPlay';
import { OpeningDialog, ReadyDock, ReadyGlass } from '../components/Opening';
import { ResultsDock, RoundResults } from '../components/RoundResults';
import { ScoreCard, ScoreDock } from '../components/ScoreCard';
import { ScoreDistribution } from '../components/ScoreDistribution';
import { StatsPanel } from '../components/StatsPanel';
import { TipDialog } from '../components/TipSupport';
import { dailyPrompts } from '../data/daily';
import { closeness, estimateScore, formatNumber, PROMPT_MAX, ROUND_MAX, ROUND_SIZE, sliderPosition, type PromptSpec } from '../game/round';
import type { Rank, Survey } from '../game/types';
import { Button } from '../ui/Button';
import { SAMPLE_COUNTS } from './Kit';
import styles from './Screens.module.css';

type ScreenDialog = Dialog | 'opening';

/** Each unit with the pad width (in units) a real screen gives it. */
const UNITS = [
  { px: 1.5, cols: 250 },
  { px: 1.6667, cols: 226 },
  { px: 2, cols: 238 },
  { px: 3, cols: 190 },
  { px: 4, cols: 190 },
] as const;

const DIALOGS: Array<[ScreenDialog, string]> = [
  ['opening', 'Opening'],
  ['howto', 'How to play'],
  ['stats', 'Statistics'],
  ['tip', 'Support'],
];

// Example rounds remain in memory: this page never loads or saves a played round.
const PROMPTS = dailyPrompts('2026-10-20')!;
const isRank = (p: PromptSpec): p is Extract<PromptSpec, { kind: 'rank' }> => p.kind === 'rank';
const isEstimate = (p: PromptSpec): p is Extract<PromptSpec, { kind: 'estimate' }> => p.kind === 'estimate';
const SURVEY = PROMPTS.find(isRank)?.survey as Survey;
const ESTIMATE = (PROMPTS.find(isEstimate) as Extract<PromptSpec, { kind: 'estimate' }>).estimate;

const base = (question: string, points: number, total: number, fanfare: ScoreCardView['fanfare']) => ({
  question,
  points,
  max: PROMPT_MAX,
  total,
  totalMax: ROUND_MAX,
  position: `3 / ${ROUND_SIZE}`,
  last: false,
  fanfare,
  tier: scoreTier(points, PROMPT_MAX),
});

function rankCard(found: number, ending: keyof typeof RANK_ENDING): ScoreCardView {
  const points = found * 200;
  return {
    ...base(SURVEY.question, points, 1400 + points, points === PROMPT_MAX ? 'max' : null),
    kind: 'rank',
    locked: `${found} / 5`,
    ending: RANK_ENDING[ending],
    ended: ending,
    unit: SURVEY.unit ?? null,
    rows: SURVEY.items.map((item, i) => ({ rank: (i + 1) as Rank, name: item.name, value: item.value ?? null, found: i < found })),
  };
}

function estimateCard(guess: number | null): ScoreCardView {
  const points = estimateScore(guess, ESTIMATE.answer);
  const ratio = guess === null ? null : Math.max(guess, ESTIMATE.answer) / Math.min(guess, ESTIMATE.answer);
  return {
    ...base(ESTIMATE.question, points, 1400 + points, fanfareFor({ kind: 'estimate', estimateId: ESTIMATE.id, guess, answer: ESTIMATE.answer, ratio, points })),
    kind: 'estimate',
    guess: guess === null ? 'No estimate' : formatNumber(guess),
    answer: formatNumber(ESTIMATE.answer),
    unit: ESTIMATE.unit,
    closeness: closeness(guess, ESTIMATE.answer),
    hasGuess: guess !== null,
    guessAt: guess === null ? null : sliderPosition(guess, ESTIMATE.min, ESTIMATE.max),
    answerAt: sliderPosition(ESTIMATE.answer, ESTIMATE.min, ESTIMATE.max),
  };
}

const CARDS: Array<[string, ScoreCardView]> = [
  ['zero, rank', rankCard(0, 'struck-out')],
  ['zero, estimate', estimateCard(null)],
  ['low, rank', rankCard(2, 'time')],
  ['low, estimate', estimateCard(ESTIMATE.answer * 3)],
  ['mid, rank', rankCard(3, 'skipped')],
  ['mid, estimate', estimateCard(ESTIMATE.answer * 1.2)],
  ['max, rank', rankCard(5, 'complete')],
  ['max, estimate', estimateCard(ESTIMATE.answer)],
];

function resultRows(points: readonly number[]): ResultsRow[] {
  return PROMPTS.map((prompt, index): ResultsRow => {
    const scored = points[index] ?? 0;
    if (prompt.kind === 'rank') {
      const found = scored / 200;
      return {
        index, kind: 'Rank', question: prompt.survey.question, points: scored,
        detail: { kind: 'rank', pairs: prompt.survey.items.map((item, i) => ({ rank: (i + 1) as Rank, yours: i < found ? item.name : null, truth: item.name, value: item.value ?? null })) },
      };
    }
    const { answer, question, unit } = prompt.estimate;
    const guess = answer * 1.8;
    return {
      index, kind: 'Estimate', question, points: scored,
      detail: { kind: 'estimate', guess: formatNumber(guess), hasGuess: true, truth: formatNumber(answer), unit, closeness: closeness(guess, answer) },
    };
  });
}

function resultsView(points: readonly number[]): RoundResultsView {
  const rows = resultRows(points);
  const total = rows.reduce((sum, row) => sum + row.points, 0);
  return { rows, total, max: ROUND_MAX, stamp: 'PROBE #1', tier: resultsTier(total) };
}

/** Scores fall on the prompt's kind, so each list follows the lineup's order. */
const scoresFor = (rank: number, estimate: number) => PROMPTS.map((p) => (p.kind === 'rank' ? rank : estimate));
const RESULTS: Array<[string, RoundResultsView]> = [
  ['low', resultsView(scoresFor(200, 134))],
  ['mid', resultsView(scoresFor(600, 700))],
  ['high', resultsView(scoresFor(1000, 800))],
];

const NOTHING = () => {};

/**
 * Dev-only review sheet: the screens the game reaches, at every unit, still.
 * ?unit=2 keeps one unit; ?dialog=howto opens a dialog, pinned to ?unit.
 */
export function Screens() {
  const [params] = useState(() => new URLSearchParams(location.search));
  const only = Number(params.get('unit')) || null;
  const [dialog, setDialog] = useState(() => {
    const name = params.get('dialog');
    return DIALOGS.find(([key]) => key === name) ? { name: name as ScreenDialog, px: only ?? 2 } : null;
  });

  // Dialogs portal to the body, so the body carries the unit while one is open.
  useLayoutEffect(() => {
    if (!dialog) return;
    document.body.dataset.px = String(dialog.px);
    return () => {
      delete document.body.dataset.px;
    };
  }, [dialog]);

  const close = () => setDialog(null);
  return (
    <div className={styles.screens}>
      <style>{'*, *::before, *::after { animation: none !important; transition: none !important; }'}</style>
      {UNITS.filter(({ px }) => !only || px === only).map(({ px, cols }) => (
        <section key={px} data-px={px} className={styles.unit} style={{ '--cols': cols } as CSSProperties}>
          <h2 className={styles.unitTitle}>Unit {px}px</h2>

          <Group title="Ready">
            <Screen label="ready">
              <Datapad live={false} bank={{ shown: 0, to: 0 }} glass={<ReadyGlass />} dock={<ReadyDock enabled onBegin={NOTHING} />} />
            </Screen>
          </Group>

          <Group title="Score card">
            {CARDS.map(([label, view]) => (
              <Screen key={label} label={label}>
                <Datapad live={false} glass={<ScoreCard view={view} />} dock={<ScoreDock last={false} onContinue={NOTHING} />} />
              </Screen>
            ))}
          </Group>

          <Group title="Round results">
            {RESULTS.map(([label, view]) => (
              <Screen key={label} label={`${label}: ${view.total}`}>
                <Datapad
                  live={false}
                  glass={<RoundResults view={view} distribution={<ScoreDistribution scores={{ status: 'ready', counts: SAMPLE_COUNTS }} mine={view.total} animate={false} />} />}
                  dock={<ResultsDock rolled={false} onShare={NOTHING} onNewDay={NOTHING} />}
                />
              </Screen>
            ))}
          </Group>

          <Group title="Dialogs">
            {DIALOGS.map(([name, label]) => (
              <Button key={name} small onClick={() => setDialog({ name, px })}>
                {label}
              </Button>
            ))}
          </Group>
        </section>
      ))}
      {dialog?.name === 'opening' && <OpeningDialog onOk={close} />}
      {dialog?.name === 'howto' && <HowToPlay onClose={close} />}
      {dialog?.name === 'stats' && <StatsPanel scores={{ status: 'ready', counts: SAMPLE_COUNTS }} mine={2800} onClose={close} />}
      {dialog?.name === 'tip' && <TipDialog onClose={close} />}
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className={styles.group}>
      <h3 className={styles.groupTitle}>{title}</h3>
      <div className={styles.row}>{children}</div>
    </div>
  );
}

function Screen({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={styles.screen}>
      {children}
      <span className={styles.caption}>{label}</span>
    </div>
  );
}
