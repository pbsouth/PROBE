import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type ReactNode } from 'react';
import { keyAction } from './app/keys';
import { currentPrompt, initialState, reducer, savedProgress, type AppState, type Phase } from './app/reducer';
import {
  selectEstimate,
  selectGuessField,
  selectHeader,
  selectHint,
  selectRoundResults,
  selectScoreCard,
  selectSlots,
  selectStrikes,
} from './app/selectors';
import { SHARE_TOAST, shareResult } from './app/shareResult';
import { useClockBeat } from './app/useClockBeat';
import { useDayRollover } from './app/useDayRollover';
import { useKeyboardViewport } from './app/useKeyboardViewport';
import { useMotion } from './app/useMotion';
import { usePromptClock } from './app/usePromptClock';
import { useRoundScores } from './app/useRoundScores';
import { Datapad } from './components/Datapad';
import { EndingFrame } from './components/EndingFrame';
import { EstimateDock, EstimateGlass } from './components/EstimatePanel';
import { GuessField } from './components/GuessField';
import { Header } from './components/Header';
import { HintLine } from './components/HintLine';
import { HowToPlay } from './components/HowToPlay';
import { ClosedDialog, ClosedGlass, OpeningDialog, ReadyDock, ReadyGlass } from './components/Opening';
import { PromptClock } from './components/PromptClock';
import { QuestionHead } from './components/QuestionHead';
import { ResultsDock, RoundResults } from './components/RoundResults';
import { SceneLayer } from './components/SceneLayer';
import { ScoreCard, ScoreDock } from './components/ScoreCard';
import { ScoreDistribution } from './components/ScoreDistribution';
import { SlotRow } from './components/SlotRow';
import { StrikeLamps } from './components/StrikeLamps';
import { StatsPanel } from './components/StatsPanel';
import { Toast } from './components/Toast';
import { TipDialog } from './components/TipSupport';
import { dailyPrompts, dateSeed, lineupKey } from './data/daily';
import { newRoundId } from './game/random';
import { formatNumber, roundTotal, secondsFor, ROUND_SIZE, type PromptSpec } from './game/round';
import { dateFromKey, dateKey, dayNumber, isDateKey } from './game/schedule';
import { shareText } from './game/share';
import type { Scene } from './motion/scene';
import { loadDay, saveDay } from './storage';
import { Button } from './ui/Button';
import styles from './App.module.css';

/** Development only: /?day=2026-10-21 previews that date's round. Production always plays today. */
function previewDate(): string | null {
  if (!import.meta.env.DEV) return null;
  const day = new URLSearchParams(window.location.search).get('day');
  return isDateKey(day) ? day : null;
}

/** Today's round: the date's seven prompts, resumed from today's save when there is one. */
function boot({ date, prompts }: { date: string; prompts: PromptSpec[] }): AppState {
  const now = new Date();
  // A save made for different prompts (the day's lineup changed since) starts over as a new round.
  const found = loadDay(date);
  const saved = found?.lineup === lineupKey(prompts) ? found : null;
  return initialState({
    day: dayNumber(dateFromKey(date)),
    seed: dateSeed(date),
    roundId: saved?.roundId ?? newRoundId(),
    prompts,
    saved,
    now: now.getTime(),
  });
}

/** Phases before the round starts: no prompt label, no clock. */
const OPENING_PHASES: ReadonlySet<Phase> = new Set(['welcome', 'arrival', 'ready']);

export function App() {
  // One page, one day: at midnight the page reloads into the next round.
  const [preview] = useState(previewDate);
  const [today] = useState(() => preview ?? dateKey(new Date()));
  const [prompts] = useState(() => dailyPrompts(today));
  return prompts ? <Round today={today} prompts={prompts} preview={preview} /> : <Closed today={today} preview={preview} />;
}

function Round({ today, prompts, preview }: { today: string; prompts: PromptSpec[]; preview: string | null }) {
  const [state, dispatch] = useReducer(reducer, { date: today, prompts }, boot);
  const appRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const padRef = useRef<HTMLElement>(null);
  const fxRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<Scene | null>(null);

  useMotion(state, dispatch, { pad: padRef, fx: fxRef, scene: sceneRef });
  useKeyboardViewport();
  const completed = useMemo(() => state.results.length === ROUND_SIZE
    ? { id: state.roundId, date: today, score: roundTotal(state.results) } : null, [state.roundId, state.results, today]);
  const shared = useRoundScores(today, completed, state.dialog === 'stats' || state.phase === 'results');

  // Every finished prompt, and the live one's guesses and clock, survive a reload.
  useEffect(() => {
    const { results, live } = savedProgress(state);
    saveDay({ date: today, lineup: lineupKey(state.prompts), roundId: state.roundId, results, live });
  }, [today, state.prompts, state.roundId, state.results, state.phase, state.deadline, state.draft, state.game]);

  // Midnight: a round not yet begun is swapped for the new day's straight away;
  // one in play is finished first, and its results then offer the new round.
  const rolled = useDayRollover(today) && !preview;
  useEffect(() => {
    if (rolled && OPENING_PHASES.has(state.phase)) window.location.reload();
  }, [rolled, state.phase]);

  const spec = currentPrompt(state);
  const isRank = spec.kind === 'rank';
  const live = state.phase === 'prompt';
  const seconds = usePromptClock(state.deadline, secondsFor(spec.kind), state.seed * ROUND_SIZE + state.index, () =>
    dispatch({ type: 'timeUp' }),
  );
  useClockBeat(seconds, live, { pad: padRef, scene: sceneRef });

  const opening = OPENING_PHASES.has(state.phase);
  const cinematic = state.phase === 'finish';
  const blocked = state.dialog !== null || state.phase === 'welcome';

  // Everything behind an open dialog (or the opening popup) is inert. A layout effect, so the
  // app is live again before the closing dialog hands focus back to it.
  useLayoutEffect(() => {
    if (appRef.current) appRef.current.inert = blocked;
  }, [blocked]);

  useLayoutEffect(() => {
    if (padRef.current) padRef.current.inert = cinematic;
  }, [cinematic]);

  // Focus follows the round: Begin, the field when a prompt goes live, the one key on a card.
  useEffect(() => {
    const pad = padRef.current;
    if (!pad || state.dialog) return;
    if (state.phase === 'ready') pad.querySelector<HTMLElement>('[data-begin]')?.focus();
    if (state.phase === 'prompt') inputRef.current?.focus();
    if (state.phase === 'score') pad.querySelector<HTMLElement>('[data-continue]')?.focus();
    if (state.phase === 'results') pad.querySelector<HTMLElement>('[data-share]')?.focus({ preventScroll: true });
    if (state.phase === 'finish') appRef.current?.querySelector<HTMLElement>('[data-ending-skip]')?.focus({ preventScroll: true });
    // Dialogs restore their own focus. Only a new prompt or report moves it here.
  }, [state.phase, state.index]);

  const keyState = useRef({ draft: state.draft, dialogOpen: false });
  keyState.current = { draft: state.draft, dialogOpen: blocked };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const action = keyAction({
        key: e.key,
        modified: e.altKey || e.ctrlKey || e.metaKey,
        inField: e.target === inputRef.current,
        fieldText: keyState.current.draft,
        dialogOpen: keyState.current.dialogOpen,
      });
      if (!action) return;
      e.preventDefault();
      dispatch({ type: 'draft', text: '' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const onToastDone = useCallback((seq: number) => dispatch({ type: 'toastDone', seq }), []);
  const closeDialog = useCallback(() => dispatch({ type: 'closeDialog' }), []);
  const onDraft = useCallback((text: string) => dispatch({ type: 'draft', text }), []);
  const onShare = useCallback(async () => {
    const message = SHARE_TOAST[await shareResult(shareText({ day: state.day, results: state.results }))];
    if (message) dispatch({ type: 'toast', message });
  }, [state.day, state.results]);
  const onSubmit = useCallback(() => {
    // Preserve the visible letter positions before React clears a submitted field.
    if (inputRef.current) {
      inputRef.current.focus({ preventScroll: true });
      inputRef.current.dataset.probeScroll = String(inputRef.current.scrollLeft);
    }
    dispatch({ type: 'submit' });
  }, []);

  const header = selectHeader(state);
  const estimate = selectEstimate(state);
  const card = selectScoreCard(state);
  const hint = selectHint(state);
  // The result is recorded as the ending starts: the bank holds its old figure until the reveal lands.
  const bankShown = state.phase === 'ending' ? header.total - (state.results[state.index]?.points ?? 0) : header.total;
  const clocked = state.phase === 'intro' || live || state.phase === 'ending';
  const hintSeq = isRank ? (state.last?.seq ?? 0) : state.refused;

  let glass: ReactNode = null;
  let dock: ReactNode = null;
  const resuming = state.results.length > 0;
  if (opening) {
    glass = <ReadyGlass {...(resuming ? { resumeAt: `${state.index + 1} / ${ROUND_SIZE}` } : {})} />;
    dock = <ReadyDock enabled={state.phase === 'ready'} resuming={resuming} onBegin={() => dispatch({ type: 'begin' })} />;
  } else if (state.phase === 'results') {
    glass = <RoundResults view={selectRoundResults(state)} distribution={<ScoreDistribution scores={shared.scores} mine={shared.mine} onRetry={shared.retry} animate={false} />} />;
    dock = <ResultsDock rolled={rolled} onShare={() => void onShare()} onNewDay={() => window.location.reload()} />;
  } else if ((state.phase === 'score' || state.phase === 'finish') && card) {
    glass = <ScoreCard view={card} />;
    dock = <ScoreDock last={card.last} onContinue={() => dispatch({ type: 'continue' })} />;
  } else if (estimate) {
    glass = (
      <EstimateGlass
        view={estimate}
        eyebrow={`${header.kind} ${header.position}`}
        onSlide={(value) => onDraft(formatNumber(value))}
      />
    );
    dock = (
      <EstimateDock ref={inputRef} view={estimate} draft={state.draft} hint={hint} seq={hintSeq} onDraft={onDraft} onSubmit={onSubmit} />
    );
  } else if (spec.kind === 'rank') {
    glass = (
      <>
        <QuestionHead question={spec.survey.question} eyebrow={`${header.kind} ${header.position}`} />
        <ol className={styles.slots} aria-label="Survey slots">
          {selectSlots(state).map((view) => (
            <SlotRow key={view.rank} view={view} />
          ))}
        </ol>
      </>
    );
    dock = (
      <>
        <GuessField ref={inputRef} view={selectGuessField(state)} draft={state.draft} onDraft={onDraft} onSubmit={onSubmit} />
        <div className={styles.rankFooter}>
          <HintLine view={hint} seq={hintSeq} />
          <StrikeLamps view={selectStrikes(state)} />
          <Button small disabled={!live} aria-label="Skip rank prompt" onClick={() => dispatch({ type: 'skipRank', now: Date.now() })} data-rank-skip>
            Skip
          </Button>
        </div>
      </>
    );
  }

  return (
    <>
      <div ref={appRef} className={cinematic ? `${styles.app} ${styles.cinematic}` : styles.app}>
        <SceneLayer seed={state.day} sceneRef={sceneRef} padRef={padRef} />
        <div className={styles.column}>
          <Header
            day={state.day}
            progress={opening ? undefined : { current: state.index + 1, total: ROUND_SIZE, complete: state.phase === 'results' || cinematic }}
            onHowTo={() => dispatch({ type: 'openDialog', dialog: 'howto' })}
            onStats={cinematic ? undefined : () => dispatch({ type: 'openDialog', dialog: 'stats' })}
            onTip={cinematic ? undefined : () => dispatch({ type: 'openDialog', dialog: 'tip' })}
          />

          <main className={state.phase === 'welcome' ? `${styles.main} ${styles.waiting}` : styles.main}>
            <Datapad
              ref={padRef}
              live={live}
              bank={state.phase === 'score' || state.phase === 'results' || cinematic ? undefined : { shown: bankShown, to: header.total }}
              clock={clocked ? <PromptClock seconds={seconds} total={secondsFor(spec.kind)} live={live} armed={state.phase === 'intro'} /> : undefined}
              screenKey={opening ? 'ready' : state.phase === 'results' ? 'results' : `${state.index}:${state.phase === 'score' || cinematic ? 'score' : 'prompt'}`}
              glass={glass}
              dock={dock}
            />
          </main>

          <footer className={styles.footer} />
        </div>
        {cinematic && <EndingFrame onSkip={() => dispatch({ type: 'finishDone' })} />}
      </div>

      <div ref={fxRef} className="fx-layer" aria-hidden="true" />
      <Toast toast={state.toast} tone={state.toast?.message === SHARE_TOAST.failed ? 'warn' : 'ok'} onDone={onToastDone} />
      {state.phase === 'welcome' && <OpeningDialog resuming={resuming} onOk={() => dispatch({ type: 'welcomeDone' })} />}
      {state.dialog === 'howto' && <HowToPlay onClose={closeDialog} />}
      {state.dialog === 'stats' && <StatsPanel scores={shared.scores} mine={shared.mine} onClose={closeDialog} onRetry={shared.retry} />}
      {state.dialog === 'tip' && <TipDialog onClose={closeDialog} />}
    </>
  );
}

/**
 * A date with nothing scheduled: the pad says the probe is closed for
 * maintenance, and the page reloads at midnight in case the next day is open.
 */
function Closed({ today, preview }: { today: string; preview: string | null }) {
  const [notice, setNotice] = useState(true);
  const [dialog, setDialog] = useState<'howto' | 'tip' | null>(null);
  const appRef = useRef<HTMLDivElement>(null);
  const padRef = useRef<HTMLElement>(null);
  const sceneRef = useRef<Scene | null>(null);
  const day = dayNumber(dateFromKey(today));
  const rolled = useDayRollover(today) && !preview;
  useEffect(() => {
    if (rolled) window.location.reload();
  }, [rolled]);
  const blocked = notice || dialog !== null;
  useLayoutEffect(() => {
    if (appRef.current) appRef.current.inert = blocked;
  }, [blocked]);
  return (
    <>
      <div ref={appRef} className={styles.app} data-closed>
        <SceneLayer seed={day} sceneRef={sceneRef} padRef={padRef} />
        <div className={styles.column}>
          <Header day={day} onHowTo={() => setDialog('howto')} onTip={() => setDialog('tip')} />
          <main className={styles.main}>
            <Datapad ref={padRef} live={false} screenKey="closed" glass={<ClosedGlass />} dock={null} />
          </main>
          <footer className={styles.footer} />
        </div>
      </div>
      {notice && <ClosedDialog onOk={() => setNotice(false)} />}
      {dialog === 'howto' && <HowToPlay onClose={() => setDialog(null)} />}
      {dialog === 'tip' && <TipDialog onClose={() => setDialog(null)} />}
    </>
  );
}
