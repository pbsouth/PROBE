import type { SlotView } from '../app/selectors';
import { cx } from '../ui/cx';
import { PixelText } from '../ui/PixelArt';
import { Stamp } from '../ui/Stamp';
import styles from './SlotRow.module.css';

/**
 * One line of the form: the rank cell, the dotted fill line, and the verified
 * answer once it lands. Display only: a guess finds its own slot.
 */
export function SlotRow({ view }: { view: SlotView }) {
  return (
    <li className={styles.item}>
      <span className="visually-hidden">{view.label}</span>
      <div className={cx(styles.row, view.locked && styles.locked, view.rare && styles.rare)} aria-hidden="true" data-slot={view.rank}>
        <span className={styles.cell} data-slot-cell>
          <PixelText text={String(view.rank)} />
        </span>
        <span className={styles.fill} data-slot-fill>
          {view.name !== null && (
            <span className={styles.name} data-slot-name>
              {view.name}
            </span>
          )}
        </span>
        {view.locked && (
          <Stamp
            text="Verified"
            tone={view.rare ? 'rare' : 'ok'}
            angle={-4}
            seed={view.rank}
            className={styles.stamp}
            data-slot-stamp
          />
        )}
      </div>
    </li>
  );
}
