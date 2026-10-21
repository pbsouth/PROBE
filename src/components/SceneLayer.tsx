import { useLayoutEffect, useRef, type MutableRefObject, type RefObject } from 'react';
import { CanvasUnavailableError, Scene } from '../motion/scene';
import styles from './SceneLayer.module.css';

export interface SceneLayerProps {
  /** Seeds the day's landing site. */
  seed: number;
  /** Receives the live scene, for the motion sequences. */
  sceneRef: MutableRefObject<Scene | null>;
  /** The datapad, which the landing site arranges itself around. */
  padRef: RefObject<HTMLElement | null>;
}

/**
 * The world: a back canvas behind everything and a front canvas over the pad
 * for the beam and sparks. Created in a layout effect so the scene exists
 * before the app's first motion sequence asks for it.
 */
export function SceneLayer({ seed, sceneRef, padRef }: SceneLayerProps) {
  const back = useRef<HTMLCanvasElement>(null);
  const front = useRef<HTMLCanvasElement>(null);

  useLayoutEffect(() => {
    if (!back.current || !front.current) return;
    let scene: Scene;
    try {
      scene = new Scene(back.current, front.current, seed);
    } catch (error) {
      if (!(error instanceof CanvasUnavailableError)) throw error;
      sceneRef.current = null;
      return;
    }
    sceneRef.current = scene;
    if (import.meta.env.DEV) Object.assign(window, { probeScene: scene });
    const header = padRef.current?.closest('main')?.querySelector('header') ?? document.querySelector('header');

    // The keyboard's compact layout is brief: the world keeps its place behind it.
    const typing = () => document.documentElement.hasAttribute('data-keyboard');
    const measure = () => {
      const pad = padRef.current;
      if (!pad || typing()) return;
      scene.setLayout(untransformedRect(pad), header?.getBoundingClientRect() ?? null);
    };
    let frame = 0;
    const onResize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (typing()) return;
        scene.resize();
        measure();
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (padRef.current) observer.observe(padRef.current);
    if (header) observer.observe(header);
    window.addEventListener('resize', onResize);
    window.visualViewport?.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', onResize);
      window.visualViewport?.removeEventListener('resize', onResize);
      scene.destroy();
      if (sceneRef.current === scene) sceneRef.current = null;
    };
  }, [seed, sceneRef, padRef]);

  return (
    <>
      <div className={styles.layer} aria-hidden="true">
        <canvas ref={back} className={styles.canvas} />
      </div>
      <div className={styles.front} aria-hidden="true">
        <canvas ref={front} className={styles.canvas} />
      </div>
    </>
  );
}

/** The element's layout box, ignoring any transform an animation has on it right now. */
function untransformedRect(el: HTMLElement): DOMRect {
  let x = 0;
  let y = 0;
  for (let node: HTMLElement | null = el; node; node = node.offsetParent as HTMLElement | null) {
    x += node.offsetLeft;
    y += node.offsetTop;
  }
  return new DOMRect(x, y, el.offsetWidth, el.offsetHeight);
}
