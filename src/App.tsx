import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, type ReactNode } from 'react';
import { keyAction } from './app/keys';
import { currentPrompt, initialState, reducer, type AppState, type Phase } from './app/reducer';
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
import { OpeningDialog, ReadyDock, ReadyGlass } from './components/Opening';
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
import { newRoundId, newSeed } from './game/random';
import { formatNumber, niceNumber, roundTotal, secondsFor, sliderValue, ROUND_SIZE } from './game/round';
import { dayNumber } from './game/schedule';
import type { Scene } from './motion/scene';
import { Button } from './ui/Button';
import { Lamp } from './ui/Lamp';
import styles from './App.module.css';

function boot(): AppState {
  return initialState({ day: dayNumber(new Date()), seed: newSeed(), roundId: newRoundId() });
}

/** Phases before the round starts: no prompt label, no clock. */
const OPENING_PHASES: ReadonlySet<Phase> = new Set(['welcome', 'arrival', 'ready']);

const STATUS: Partial<Record<Phase, string>> = {
  intro: 'Receiving prompt',
  prompt: 'Link established',
  ending: 'Transmitting',
  score: 'Prompt filed',
  results: 'Round complete',
};

export function App() {
  const [state, dispatch] = useReducer(reducer, undefined, boot);
  const appRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const padRef = useRef<HTMLElement>(null);
  const fxRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<Scene | null>(null);

  useMotion(state, dispatch, { pad: padRef, fx: fxRef, scene: sceneRef });
  const completed = useMemo(() => state.results.length === ROUND_SIZE
    ? { id: state.roundId, score: roundTotal(state.results) } : null, [state.roundId, state.results]);
  const shared = useRoundScores(completed, state.dialog === 'stats' || state.phase === 'results');

  const spec = currentPrompt(state);
  const isRank = spec.kind === 'rank';
  const live = state.phase === 'prompt';
  const seconds = usePromptClock(state.deadline, secondsFor(spec.kind), state.seed * ROUND_SIZE + state.index, () =>
    dispatch({ type: 'timeUp' }),
  );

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
    if (state.phase === 'results') pad.querySelector<HTMLElement>('[data-play-again]')?.focus();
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
  const onSubmit = useCallback(() => {
    // Preserve the visible letter positions before React clears a submitted field.
    if (inputRef.current) {
      inputRef.current.dataset.probeScroll = String(inputRef.current.scrollLeft);
      inputRef.current.focus({ preventScroll: true });
    }
    dispatch({ type: 'submit' });
  }, []);

  const header = selectHeader(state);
  const estimate = selectEstimate(state);
  const card = selectScoreCard(state);
  const hint = selectHint(state);
  const hintSeq = isRank ? (state.last?.seq ?? 0) : state.refused;

  let glass: ReactNode = null;
  let dock: ReactNode = null;
  if (opening) {
    glass = <ReadyGlass />;
    dock = <ReadyDock enabled={state.phase === 'ready'} onBegin={() => dispatch({ type: 'begin' })} />;
  } else if (state.phase === 'results') {
    glass = <RoundResults view={selectRoundResults(state)} distribution={<ScoreDistribution scores={shared.scores} mine={shared.mine} onRetry={shared.retry} />} />;
    dock = <ResultsDock onPlayAgain={() => dispatch({ type: 'playAgain', seed: newSeed(), roundId: newRoundId() })} />;
  } else if ((state.phase === 'score' || state.phase === 'finish') && card) {
    glass = <ScoreCard view={card} />;
    dock = <ScoreDock last={card.last} onContinue={() => dispatch({ type: 'continue' })} />;
  } else if (estimate) {
    glass = (
      <EstimateGlass
        view={estimate}
        onSlide={(t) => onDraft(formatNumber(niceNumber(sliderValue(t, estimate.min, estimate.max))))}
      />
    );
    dock = (
      <EstimateDock ref={inputRef} view={estimate} draft={state.draft} hint={hint} seq={hintSeq} onDraft={onDraft} onSubmit={onSubmit} />
    );
  } else if (spec.kind === 'rank') {
    glass = (
      <>
        <QuestionHead question={spec.survey.question} qualifier={spec.survey.qualifier} />
        <ol className={styles.slots} aria-label="Survey slots">
          {selectSlots(state).map((view) => (
            <SlotRow key={view.rank} view={view} />
          ))}
        </ol>
      </>
    );
    dock = (
      <>
        <StrikeLamps view={selectStrikes(state)} />
        <GuessField ref={inputRef} view={selectGuessField(state)} draft={state.draft} onDraft={onDraft} onSubmit={onSubmit} />
        <div className={styles.rankFooter}>
          <HintLine view={hint} seq={hintSeq} />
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
            label={
              opening ? undefined : state.phase === 'results' || cinematic ? { kind: 'Round', position: `${ROUND_SIZE} / ${ROUND_SIZE}` } : header
            }
            progress={opening ? undefined : { current: state.index + 1, total: ROUND_SIZE, complete: state.phase === 'results' || cinematic }}
            onHowTo={() => dispatch({ type: 'openDialog', dialog: 'howto' })}
            onStats={cinematic ? undefined : () => dispatch({ type: 'openDialog', dialog: 'stats' })}
          />

          <main className={state.phase === 'welcome' ? `${styles.main} ${styles.waiting}` : styles.main}>
            <Datapad
              ref={padRef}
              lamps={live ? ['lit', 'dim', 'lit'] : ['dim', 'dim', 'dim']}
              meta={state.phase === 'score' || state.phase === 'results' || cinematic ? undefined : `${header.total.toLocaleString('en-US')} pts`}
              screenKey={opening ? 'ready' : state.phase === 'results' ? 'results' : `${state.index}:${state.phase === 'score' || cinematic ? 'score' : 'prompt'}`}
              glass={glass}
              dock={dock}
            />
          </main>

          <footer className={styles.status}>
            {!opening && !cinematic && (
              <>
                <Lamp tone="scan" size="sm" state={live ? 'lit' : 'dim'} />
                <span>{STATUS[state.phase]}</span>
              </>
            )}
            {live && <PromptClock seconds={seconds} live />}
          </footer>
        </div>
        {cinematic && <EndingFrame onSkip={() => dispatch({ type: 'finishDone' })} />}
      </div>

      <div ref={fxRef} className="fx-layer" aria-hidden="true" />
      <Toast toast={state.toast} onDone={onToastDone} />
      {state.phase === 'welcome' && <OpeningDialog onOk={() => dispatch({ type: 'welcomeDone' })} />}
      {state.dialog === 'howto' && <HowToPlay onClose={closeDialog} />}
      {state.dialog === 'stats' && <StatsPanel scores={shared.scores} mine={shared.mine} onClose={closeDialog} onRetry={shared.retry} />}
    </>
  );
}
