/**
 * The final seconds, felt on the pad and in the world. It reads the second the
 * clock is showing and never touches the clock: the beat runs in a channel of
 * its own, and leaving the live prompt puts the ship and the stars back.
 */
import { useEffect, type RefObject } from 'react';
import { isUrgent } from '../game/clock';
import { prefersReducedMotion } from '../motion/reducedMotion';
import { finishAll } from '../motion/registry';
import type { Scene } from '../motion/scene';
import { playClockBeat } from '../motion/sequences';

export interface ClockBeatRefs {
  readonly pad: RefObject<HTMLElement | null>;
  readonly scene: RefObject<Scene | null>;
}

export function useClockBeat(seconds: number, live: boolean, refs: ClockBeatRefs): void {
  const urgent = live && seconds > 0 && isUrgent(seconds);

  useEffect(() => {
    const pad = refs.pad.current;
    if (urgent && pad) playClockBeat(pad, refs.scene.current, seconds);
  }, [urgent, seconds, refs]);

  useEffect(() => {
    const scene = refs.scene.current;
    if (!urgent || prefersReducedMotion()) return;
    scene?.rimMode('flicker');
    scene?.dimStars(true);
    return () => {
      finishAll('clock');
      scene?.rimMode('chase');
      scene?.dimStars(false);
    };
  }, [urgent, refs]);
}
