import { forwardRef, type ReactNode } from 'react';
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
  return (
    <Panel ref={ref} as="section" tone="casing" className={styles.pad} aria-label="Survey datapad" data-pad>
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
        <div key={screenKey} className={styles.scroll}>{glass}</div>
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
