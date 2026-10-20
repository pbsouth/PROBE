/**
 * Turns state changes into staged motion. React renders the new state
 * immediately; this hook then plays the matching sequence over it, in a
 * layout effect so the first painted frame is already the sequence's first.
 */
import { useEffect, useLayoutEffect, useRef, type Dispatch, type MutableRefObject, type RefObject } from 'react';
import { remainingStrikes } from '../game/engine';
import type { GameStatus, Rank } from '../game/types';
import { useReducedMotion } from '../motion/reducedMotion';
import type { Scene } from '../motion/scene';
import {
  playArrival,
  playEnding,
  playHandoff,
  playHint,
  playLock,
  playMiss,
  playMisplaced,
  playNudge,
  playSelect,
  type Stage,
} from '../motion/sequences';
import type { Action, AppState } from './reducer';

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

  // First frame: play the arrival, or put the world straight into today's state.
  useLayoutEffect(() => {
    const s = stage();
    s?.scene?.setReduced(reduced);
    s?.scene?.setLamps(remainingStrikes(state.game));
    if (!s || state.phase !== 'arrival') {
      s?.scene?.settle(state.game.status === 'lost');
      return;
    }
    const scope = playArrival(s, { onDone: () => dispatch({ type: 'arrivalDone' }) });
    return () => {
      scope.cancelAll();
      s.scene?.settle();
    };
    // Mount only: the arrival happens once per load.
  }, []);

  // Each judged guess.
  const seen = useRef(state.last?.seq ?? 0);
  const guessDone = useRef<Promise<void>>(Promise.resolve());
  const lockAdvanced = useRef(false);
  useLayoutEffect(() => {
    const last = state.last;
    if (!last || last.seq === seen.current) return;
    seen.current = last.seq;
    const s = stage();
    if (!s) return;
    const o = last.outcome;
    const lamp = state.game.strikes.length - 1;
    switch (o.kind) {
      case 'locked':
        lockAdvanced.current = true;
        guessDone.current = playLock(s, { rank: o.rank, typed: last.typed, name: o.text, next: state.game.selectedRank });
        break;
      case 'miss':
        guessDone.current = playMiss(s, { typed: last.typed, lamp });
        break;
      case 'misplaced':
        guessDone.current = playMisplaced(s, { typed: last.typed, lamp, rank: o.rank, direction: o.direction });
        break;
      case 'duplicate':
        guessDone.current = playNudge(s, 'duplicate');
        break;
      case 'ignored':
        guessDone.current = o.reason === 'ambiguous' ? playNudge(s, 'ambiguous') : playHint(s);
        break;
    }
  }, [state.last]);

  // The player choosing a slot (a lock moving the selection on is staged by the lock itself).
  const prevRank = useRef<Rank | null>(state.game.selectedRank);
  useLayoutEffect(() => {
    const prev = prevRank.current;
    const rank = state.game.selectedRank;
    prevRank.current = rank;
    const advanced = lockAdvanced.current;
    lockAdvanced.current = false;
    if (rank === null || rank === prev || advanced || state.phase !== 'playing') return;
    const s = stage();
    if (s) playSelect(s, rank, prev);
  }, [state.game.selectedRank]);

  // The ending, after the last guess's own beat; then the hand-off to the result panel.
  const prevPhase = useRef(state.phase);
  useLayoutEffect(() => {
    const from = prevPhase.current;
    prevPhase.current = state.phase;
    const status = state.game.status as Exclude<GameStatus, 'playing'>;
    const s = stage();
    if (state.phase === 'ending') {
      if (!s) {
        dispatch({ type: 'endingDone' });
        return;
      }
      let live = true;
      void guessDone.current
        .then(() => (live ? playEnding(s, status) : undefined))
        .then(() => {
          if (live) dispatch({ type: 'endingDone' });
        });
      return () => {
        live = false;
      };
    }
    if (state.phase === 'result' && from === 'ending' && s) playHandoff(s, status);
    return undefined;
  }, [state.phase]);
}
