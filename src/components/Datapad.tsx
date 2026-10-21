import { forwardRef, useCallback, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { playResize } from '../motion/sequences';
import { Lamp, type LampState } from '../ui/Lamp';
import { Panel } from '../ui/Panel';
import styles from './Datapad.module.css';

export interface DatapadProps {
  /** The three activity lamps on the casing strip. */
  lamps: readonly [LampState, LampState, LampState];
  /** The display glass. This is the only part of the page that scrolls. */
  glass: ReactNode;
  /** Controls set into the casing below the glass. */
  dock: ReactNode;
  /** Printed on the strip before the lamps: the round's running total. */
  meta?: ReactNode;
  /** New reports and prompts start at the top of the display. */
  screenKey?: string;
}

/** The survey device the alien hands over: casing, strip, glass and dock. */
export const Datapad = forwardRef<HTMLElement, DatapadProps>(function Datapad({ lamps, glass, dock, meta, screenKey }, ref) {
  const casing = useRef<HTMLElement | null>(null);
  const setRef = useCallback(
    (node: HTMLElement | null) => {
      casing.current = node;
      if (typeof ref === 'function') ref(node);
      else if (ref) ref.current = node;
    },
    [ref],
  );
  useCasingFit(casing, screenKey);

  return (
    <Panel ref={setRef} as="section" tone="casing" className={styles.pad} aria-label="Survey datapad" data-pad>
      <div className={styles.strip}>
        <span className={styles.title}>Earth survey</span>
        {meta && (
          <span className={styles.meta} data-pad-meta>
            {meta}
          </span>
        )}
        <span className={styles.lamps} data-pad-lamps>
          {lamps.map((state, i) => (
            <Lamp key={i} tone="scan" size="sm" state={state} />
          ))}
        </span>
      </div>
      <Panel tone="sunken" className={styles.glass} data-glass>
        <div key={screenKey} className={styles.scroll} data-screen>{glass}</div>
      </Panel>
      <div className={styles.dock} data-dock>
        {dock}
      </div>
      <div className={styles.hardware} aria-hidden="true">
        <span className={styles.screw} />
        <span className={styles.vents}><i /><i /><i /><i /><i /></span>
        <span className={styles.screw} />
      </div>
    </Panel>
  );
});

/**
 * Keeps the casing's last height, so each new screen can grow or shrink it
 * from there. Changes within a screen (a hint, an opened row, the window)
 * only update the record; the casing simply follows those.
 */
function useCasingFit(ref: RefObject<HTMLElement | null>, screenKey: string | undefined): void {
  const height = useRef<number | null>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    height.current = el.offsetHeight;
    const observer = new ResizeObserver(() => {
      height.current = el.offsetHeight;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);

  // Runs after the new screen is committed, before it is painted: the old height is still on record.
  useLayoutEffect(() => {
    const el = ref.current;
    const from = height.current;
    if (el && from !== null) playResize(el, from);
  }, [ref, screenKey]);
}
