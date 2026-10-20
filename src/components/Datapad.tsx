import type { ReactNode } from 'react';
import { Lamp, type LampState } from '../ui/Lamp';
import { Panel } from '../ui/Panel';
import styles from './Datapad.module.css';

export interface DatapadProps {
  /** The three status lamps on the strip, left to right. */
  lamps: readonly [LampState, LampState, LampState];
  /** The display glass. This is the only part of the page that scrolls. */
  children: ReactNode;
  /** Controls set into the casing below the glass. */
  dock: ReactNode;
}

/** The survey device the alien hands over: casing, strip, glass and dock. */
export function Datapad({ lamps, children, dock }: DatapadProps) {
  return (
    <Panel as="section" tone="casing" className={styles.pad} aria-label="Survey datapad">
      <div className={styles.strip}>
        <span className={styles.title}>Earth survey</span>
        <span className={styles.lamps}>
          {lamps.map((state, i) => (
            <Lamp key={i} tone="scan" size="sm" state={state} />
          ))}
        </span>
      </div>
      <Panel tone="sunken" className={styles.glass}>
        <div className={styles.scroll}>{children}</div>
      </Panel>
      <div className={styles.dock}>{dock}</div>
    </Panel>
  );
}
