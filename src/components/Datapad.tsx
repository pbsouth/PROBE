import { forwardRef, useCallback, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';
import { playResize } from '../motion/sequences';
import { Lamp, type LampTone } from '../ui/Lamp';
import { Panel } from '../ui/Panel';
import styles from './Datapad.module.css';

/** The strip's lamps, left to right: the pad is live, a beam is verifying, the clock is running out. */
const LAMPS: ReadonlyArray<{ name: string; tone: LampTone }> = [
  { name: 'power', tone: 'phos' },
  { name: 'scan', tone: 'scan' },
  { name: 'clock', tone: 'warn' },
];

export interface DatapadProps {
  /** A prompt is live on the glass. Off, the pad idles: a quieter raster, and the power lamp down. */
  live: boolean;
  /** The display glass. This is the only part of the page that scrolls. */
  glass: ReactNode;
  /** Controls set into the casing below the glass. */
  dock: ReactNode;
  /** The bank readout: the round's running total as shown now, and what it will count up to. */
  bank?: { readonly shown: number; readonly to: number } | undefined;
  /** The prompt clock's readout, set into the strip. It alone stays up with the keyboard. */
  clock?: ReactNode;
  /** New reports and prompts start at the top of the display. */
  screenKey?: string;
}

/** The survey device the alien hands over: casing, strip, glass and dock. */
export const Datapad = forwardRef<HTMLElement, DatapadProps>(function Datapad({ live, glass, dock, bank, clock, screenKey }, ref) {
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
      <Panel tone="plate" className={styles.strip}>
        <span className={styles.title}>Earth survey</span>
        {bank && (
          <span className={styles.bank} data-pad-meta>
            <span className={styles.total} data-pad-total data-total-to={bank.to}>
              {bank.shown.toLocaleString('en-US')}
            </span>
            <span className={styles.unit}>pts</span>
          </span>
        )}
        {clock}
        <span className={styles.lamps} data-pad-lamps>
          {LAMPS.map(({ name, tone }) => (
            <Lamp key={name} tone={tone} state={name === 'power' && live ? 'lit' : 'dim'} data-pad-lamp={name} />
          ))}
        </span>
      </Panel>
      <Panel tone="sunken" className={styles.glass} data-glass data-live={live || undefined}>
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
