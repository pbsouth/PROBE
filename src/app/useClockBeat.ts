/**
 * The final seconds, felt on the pad and in the world. It reads the second the
 * clock is showing and never touches the clock: the beat runs in a channel of
 * its own, and leaving the live prompt puts the ship and the stars back.
 */
import { useEffect, useLayoutEffect, type RefObject } from 'react';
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
      scene?.rimMode('progress');
      scene?.dimStars(false);
    };
  }, [urgent, refs]);

  // The alien watches the clock, tapping its foot. A layout effect on the
  // scene's own ref (not the refs object, which is new each render), so it
  // runs only as the last seconds start and end, and lets go before the
  // verdict that ends the prompt plays its own reaction.
  const sceneRef = refs.scene;
  useLayoutEffect(() => {
    const scene = sceneRef.current;
    if (!urgent || prefersReducedMotion()) return;
    scene?.tapFoot(true);
    return () => scene?.tapFoot(false);
  }, [urgent, sceneRef]);
}
