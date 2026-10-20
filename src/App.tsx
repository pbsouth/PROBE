import { useCallback, useEffect, useLayoutEffect, useReducer, useRef } from 'react';
import { keyAction } from './app/keys';
import { initialState, reducer, type AppState } from './app/reducer';
import { useMotion } from './app/useMotion';
import {
  selectGuessField,
  selectHint,
  selectResult,
  selectShareText,
  selectSlots,
  selectStatsSummary,
  selectStrikes,
} from './app/selectors';
import { SHARE_TOAST, shareResult } from './app/shareResult';
import { ConfirmDialog } from './components/ConfirmDialog';
import { Countdown } from './components/Countdown';
import { Datapad } from './components/Datapad';
import { GuessField } from './components/GuessField';
import { Header } from './components/Header';
import { HintLine } from './components/HintLine';
import { HowToPlay } from './components/HowToPlay';
import { QuestionHead } from './components/QuestionHead';
import { ResultDock, ResultPanel } from './components/ResultPanel';
import { SceneLayer } from './components/SceneLayer';
import { SlotRow } from './components/SlotRow';
import { StatsPanel } from './components/StatsPanel';
import { StrikeLamps } from './components/StrikeLamps';
import { Toast } from './components/Toast';
import { SURVEYS } from './data/surveys';
import { createGame, isFinished } from './game/engine';
import { dayNumber, todaySlot } from './game/schedule';
import { EMPTY_STATS } from './game/stats';
import type { Rank, Survey } from './game/types';
import type { Scene } from './motion/scene';
import { Stamp } from './ui/Stamp';
import { Button } from './ui/Button';
import { Lamp } from './ui/Lamp';
import styles from './App.module.css';

function boot(): AppState {
  const now = new Date();
  const survey = SURVEYS[todaySlot(now, SURVEYS.length)] as Survey;
  return initialState({ day: dayNumber(now), survey, game: createGame(survey), stats: EMPTY_STATS });
}

const STATUS: Record<AppState['phase'], string> = {
  arrival: 'Signal incoming',
  playing: 'Link established',
  ending: 'Transmitting',
  result: 'Survey filed',
};

export function App() {
  const [state, dispatch] = useReducer(reducer, undefined, boot);
  const appRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const padRef = useRef<HTMLElement>(null);
  const fxRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<Scene | null>(null);

  useMotion(state, dispatch, { pad: padRef, fx: fxRef, scene: sceneRef });

  // Everything behind an open dialog is inert: unfocusable and unclickable. A layout effect, so the
  // app is live again before the closing dialog hands focus back to it.
  useLayoutEffect(() => {
    if (appRef.current) appRef.current.inert = state.dialog !== null;
  }, [state.dialog]);

  const select = useCallback((rank: Rank) => {
    dispatch({ type: 'select', rank });
    inputRef.current?.focus();
  }, []);

  const keyState = useRef({ draft: state.draft, dialogOpen: state.dialog !== null });
  keyState.current = { draft: state.draft, dialogOpen: state.dialog !== null };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target;
      const inField = target === inputRef.current;
      const action = keyAction({
        key: e.key,
        modified: e.altKey || e.ctrlKey || e.metaKey,
        inField,
        inOtherInput: !inField && (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement),
        fieldText: keyState.current.draft,
        dialogOpen: keyState.current.dialogOpen,
      });
      if (!action) return;
      e.preventDefault();
      if (action.type === 'select') select(action.rank);
      else dispatch({ type: 'draft', text: '' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [select]);

  const share = useCallback(async () => {
    const text = selectShareText(state);
    if (!text) return;
    const message = SHARE_TOAST[await shareResult(text)];
    if (message) dispatch({ type: 'toast', message });
  }, [state]);

  const onToastDone = useCallback((seq: number) => dispatch({ type: 'toastDone', seq }), []);
  const closeDialog = useCallback(() => dispatch({ type: 'closeDialog' }), []);

  const finished = isFinished(state.game);
  const result = state.phase === 'result' ? selectResult(state) : null;
  const strikes = selectStrikes(state);

  return (
    <>
      <div ref={appRef} className={styles.app}>
        <SceneLayer seed={state.day} sceneRef={sceneRef} padRef={padRef} />
        <div className={styles.column}>
          <Header
            day={state.day}
            canShare={finished}
            onHowTo={() => dispatch({ type: 'openDialog', dialog: 'howto' })}
            onStats={() => dispatch({ type: 'openDialog', dialog: 'stats' })}
            onShare={share}
          />

          <main className={styles.main}>
            <Datapad
              ref={padRef}
              lamps={finished ? ['dim', 'dim', 'dim'] : ['lit', 'dim', 'lit']}
              glass={
                result ? (
                  <ResultPanel view={result} question={state.survey.question} qualifier={state.survey.qualifier} />
                ) : (
                  <>
                    <QuestionHead question={state.survey.question} qualifier={state.survey.qualifier} />
                    <ol className={styles.slots} aria-label="Survey slots">
                      {selectSlots(state).map((view) => (
                        <SlotRow key={view.rank} view={view} onSelect={select} />
                      ))}
                    </ol>
                    {state.phase === 'ending' && state.game.status === 'won' && (
                      <div className={styles.endingStamp} data-ending-stamp>
                        <Stamp text={'Survey\ncomplete'} tone="ok" size={2} angle={-8} />
                      </div>
                    )}
                  </>
                )
              }
              dock={
                result ? (
                  <ResultDock stats={selectStatsSummary(state)} onShare={share} />
                ) : (
                  <>
                    <div className={styles.dockTop}>
                      <StrikeLamps view={strikes} />
                      <Button
                        small
                        disabled={state.phase !== 'playing'}
                        onClick={() => dispatch({ type: 'openDialog', dialog: 'abandon' })}
                      >
                        Abandon
                      </Button>
                    </div>
                    <GuessField
                      ref={inputRef}
                      view={selectGuessField(state)}
                      draft={state.draft}
                      onDraft={(text) => dispatch({ type: 'draft', text })}
                      onSubmit={() => dispatch({ type: 'submit' })}
                    />
                    <HintLine view={selectHint(state)} seq={state.last?.seq ?? 0} />
                  </>
                )
              }
            />
          </main>

          <footer className={styles.status}>
            <Lamp tone="scan" size="sm" state={state.phase === 'playing' ? 'lit' : 'dim'} />
            <span>{STATUS[state.phase]}</span>
            <span className={styles.next}>
              Next <Countdown />
            </span>
          </footer>
        </div>
      </div>

      <div ref={fxRef} className="fx-layer" aria-hidden="true" />
      <Toast toast={state.toast} onDone={onToastDone} />

      {state.dialog === 'howto' && <HowToPlay onClose={closeDialog} />}
      {state.dialog === 'stats' && (
        <StatsPanel stats={state.stats} today={finished ? state.game : null} onClose={closeDialog} />
      )}
      {state.dialog === 'abandon' && (
        <ConfirmDialog
          title="Abandon survey?"
          body="The alien takes the pad back and shows you the answers. It counts as a loss and ends your streak."
          confirm="Abandon"
          cancel="Keep probing"
          onConfirm={() => dispatch({ type: 'abandon' })}
          onCancel={closeDialog}
        />
      )}
    </>
  );
}
