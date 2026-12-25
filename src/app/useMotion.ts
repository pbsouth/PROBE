/**
 * Turns round state changes into staged motion. React renders the new state
 * immediately; this hook then plays the matching sequence over it, in a
 * layout effect so the first painted frame is already the sequence's first.
 *
 * On a rank prompt a misplaced guess plays exactly as a miss: the shake and
 * a dead lamp, never the flag beam or the arrow.
 *
 * Every lock, strike and estimate may also earn a flourish on top of its verdict:
 * the cheer or groan PICKS chooses for its kind of prompt. An estimate cheers
 * from ESTIMATE_CHEER_FROM up and groans below it, once its answer has rolled
 * along the slider counting the values it passes.
 */
import { useEffect, useLayoutEffect, useRef, type Dispatch, type MutableRefObject, type RefObject } from 'react';
import { remainingStrikes } from '../game/engine';
import { niceNumber, roundTotal, sliderValue } from '../game/round';
import { fullNumber, readUnit } from './magnitude';
import { MAX_STRIKES, type Rank } from '../game/types';
import { estimateMood, pickedFlourish } from '../motion/flourishes';
import { useReducedMotion } from '../motion/reducedMotion';
import type { Scene } from '../motion/scene';
import { lightPhase } from '../motion/site/light';
import {
  playArrival,
  playCompletion,
  playEstimate,
  playFullScan,
  playHint,
  playLock,
  playMiss,
  playNudge,
  playPromptIn,
  playPromptOut,
  playResults,
  playScore,
  playSelect,
  playTimeUp,
  type Stage,
} from '../motion/sequences';
import { finishAll } from '../motion/registry';
import { SALUTE_ABOVE } from '../motion/tokens';
import { currentPrompt, type Action, type AppState } from './reducer';
import { selectProgressLamps } from './selectors';

export interface MotionRefs {
  readonly pad: RefObject<HTMLElement | null>;
  readonly fx: RefObject<HTMLElement | null>;
  readonly scene: MutableRefObject<Scene | null>;
}

export function useMotion(state: AppState, dispatch: Dispatch<Action>, refs: MotionRefs): void {
  const reduced = useReducedMotion();
  const stage = (): Stage | null =>
    refs.pad.current && refs.fx.current ? { pad: refs.pad.current, fx: refs.fx.current, scene: refs.scene.current } : null;

  useEffect(() => {
    refs.scene.current?.setReduced(reduced);
  }, [reduced, refs.scene]);

  // First frame: an empty night behind the opening popup, or the world in its resting state.
  useLayoutEffect(() => {
    const s = stage();
    s?.scene?.setReduced(reduced);
    // A rank prompt resumed after a reload keeps the strikes it already spent.
    s?.scene?.setLamps(state.game ? remainingStrikes(state.game) : MAX_STRIKES);
    if (state.phase === 'welcome') s?.scene?.prepareArrival();
    // A finished day reopens on its results: the visitor has already gone.
    else if (state.phase === 'results') s?.scene?.settleCompletion();
    else s?.scene?.settle();
    // The evening as far on as the round is: settling never touches the light.
    s?.scene?.setPhase(lightPhase(state.index, state.phase), { cut: true });
    s?.scene?.setProgress(selectProgressLamps(state));
    // Before the browser's first paint: never a frame of the unplaced default world.
    s?.scene?.paint();
    // Mount only.
  }, []);

  // The saucer lands once the popup is closed.
  useLayoutEffect(() => {
    if (state.phase !== 'arrival') return;
    const s = stage();
    if (!s) {
      dispatch({ type: 'arrivalDone' });
      return;
    }
    const scope = playArrival(s, { onDone: () => dispatch({ type: 'arrivalDone' }) });
    return () => {
      // Interrupted (not finished): leave the world landed rather than half-way.
      if (!scope.finished) {
        scope.cancelAll();
        s.scene?.settle();
      }
    };
  }, [state.phase === 'arrival']);

  // Each judged rank guess.
  const seen = useRef(state.last?.seq ?? 0);
  const guessDone = useRef<Promise<void>>(Promise.resolve());
  const lockAdvanced = useRef(false);
  useLayoutEffect(() => {
    const last = state.last;
    if (!last || last.seq === seen.current) return;
    seen.current = last.seq;
    const s = stage();
    if (!s || !state.game) return;
    const o = last.outcome;
    switch (o.kind) {
      case 'locked':
        lockAdvanced.current = true;
        guessDone.current = playLock(s, { rank: o.rank, typed: last.typed, name: o.text, next: state.game.selectedRank, flourish: pickedFlourish('rank', 'win') });
        break;
      case 'miss':
      case 'misplaced':
        guessDone.current = playMiss(s, { typed: last.typed, lamp: state.game.strikes.length - 1, flourish: pickedFlourish('rank', 'miss') });
        break;
      case 'duplicate':
        guessDone.current = playNudge(s, 'duplicate');
        break;
      case 'ignored':
        guessDone.current = o.reason === 'ambiguous' ? playNudge(s, 'ambiguous') : playHint(s);
        break;
    }
  }, [state.last]);

  // An early estimate probe that was not a number.
  const refused = useRef(state.refused);
  useLayoutEffect(() => {
    if (state.refused === refused.current) return;
    refused.current = state.refused;
    const s = stage();
    if (s && state.refused > 0) void playHint(s);
  }, [state.refused]);

  // The player choosing a slot (a lock moving the selection on is staged by the lock itself).
  const prevRank = useRef<Rank | null>(state.game?.selectedRank ?? null);
  useLayoutEffect(() => {
    const prev = prevRank.current;
    const rank = state.game?.selectedRank ?? null;
    prevRank.current = rank;
    const advanced = lockAdvanced.current;
    lockAdvanced.current = false;
    if (rank === null || rank === prev || advanced || state.phase !== 'prompt') return;
    const s = stage();
    if (s) playSelect(s, rank, prev);
  }, [state.game?.selectedRank]);

  // The round's phases.
  useLayoutEffect(() => {
    const s = stage();
    let live = true;

    if (state.phase === 'intro') {
      if (state.game) s?.scene?.setLamps(remainingStrikes(state.game));
      if (!s) {
        dispatch({ type: 'introDone', now: Date.now() });
        return;
      }
      void playPromptIn(s, { phase: lightPhase(state.index, 'intro') }).then(() => {
        if (live) dispatch({ type: 'introDone', now: Date.now() });
      });
    }

    if (state.phase === 'ending') {
      const result = state.results[state.index];
      if (!s || !result) {
        dispatch({ type: 'endingDone' });
        return;
      }
      const spec = currentPrompt(state);
      const run = (): Promise<void> => {
        if (result.kind === 'estimate') {
          const e = spec.kind === 'estimate' ? spec.estimate : null;
          const factor = e ? readUnit(e.unit).factor : 1;
          return playEstimate(s, {
            flourish: pickedFlourish('estimate', estimateMood(result.points)),
            // The tag reads what the slider would offer at each place it passes.
            count: e && ((t) => fullNumber(niceNumber(sliderValue(t, e.min, e.max), e.decimals), factor)),
          });
        }
        if (result.ended === 'time') return playTimeUp(s);
        // All five verified: the ship re-reads the whole form before it files.
        if (result.ended === 'complete') return playFullScan(s).then(() => (live ? playPromptOut(s) : undefined));
        return playPromptOut(s);
      };
      void guessDone.current
        .then(() => (live ? run() : undefined))
        .then(() => {
          if (live) dispatch({ type: 'endingDone' });
        });
    }

    // The ship leaves, and the results stand, under the night.
    if (state.phase === 'finish' || state.phase === 'results') s?.scene?.setPhase('night', { cut: true });

    if (state.phase === 'finish') {
      if (!s) {
        dispatch({ type: 'finishDone' });
        return;
      }
      void playCompletion(s, { salute: roundTotal(state.results) > SALUTE_ABOVE }).then(() => {
        if (live) dispatch({ type: 'finishDone' });
      });
    }

    if (state.phase === 'score' && s) void playScore(s);
    if (state.phase === 'results' && s) void playResults(s);

    return () => {
      live = false;
      if (state.phase === 'ending') {
        finishAll('pad');
        finishAll('ending');
        s?.scene?.finish();
      }
      if (state.phase === 'finish') {
        finishAll('completion');
        s?.scene?.finish();
        s?.scene?.settleCompletion();
      }
      if (state.phase === 'intro') finishAll('intro');
      if (state.phase === 'score' || state.phase === 'results') finishAll('handoff');
    };
    // Keyed on the phase and the prompt: the same phase on the next prompt is a new beat.
  }, [state.phase, state.index]);

  // The ship's rim keeps the round's score.
  useEffect(() => {
    refs.scene.current?.setProgress(selectProgressLamps(state));
  }, [state.results.length, state.index, state.phase]);

  // Keep the saucer's lamps true to the pad's on a new rank prompt.
  useEffect(() => {
    const kind = currentPrompt(state).kind;
    if (kind === 'rank' && state.phase === 'intro') refs.scene.current?.setLamps(MAX_STRIKES);
  }, [state.index, state.phase]);
}
