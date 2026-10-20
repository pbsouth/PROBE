import type { HintView } from '../app/selectors';
import { cx } from '../ui/cx';
import styles from './HintLine.module.css';

export interface HintLineProps {
  view: HintView;
  /** Changes with every guess, so a repeated message is announced again. */
  seq: number;
}

/**
 * What the alien said about the last probe. A polite live region: screen
 * readers announce each change. Identical consecutive messages differ by a
 * trailing no-break space so they are announced too.
 */
export function HintLine({ view, seq }: HintLineProps) {
  return (
    <p className={cx(styles.hint, styles[view.tone])} aria-live="polite" aria-atomic="true" data-hint data-empty={!view.text || undefined}>
      {view.text}
      {view.text && seq % 2 ? ' ' : ''}
    </p>
  );
}
