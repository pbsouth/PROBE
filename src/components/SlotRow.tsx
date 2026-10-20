import type { SlotView } from '../app/selectors';
import type { Rank } from '../game/types';
import { cx } from '../ui/cx';
import { PixelText } from '../ui/PixelArt';
import { Stamp } from '../ui/Stamp';
import styles from './SlotRow.module.css';

export interface SlotRowProps {
  view: SlotView;
  onSelect: (rank: Rank) => void;
}

/** One line of the form: the rank cell, the dotted fill line, and the verified answer once locked. */
export function SlotRow({ view, onSelect }: SlotRowProps) {
  return (
    <li className={styles.item}>
      <button
        type="button"
        className={cx(
          styles.row,
          view.selected && styles.selected,
          view.locked && styles.locked,
          view.rare && styles.rare,
        )}
        aria-pressed={view.selected}
        aria-disabled={view.selectable ? undefined : true}
        aria-label={view.label}
        data-slot={view.rank}
        onClick={() => {
          if (view.selectable) onSelect(view.rank);
        }}
      >
        <span className={styles.cell} data-slot-cell>
          <PixelText text={String(view.rank)} />
        </span>
        <span className={styles.fill} data-slot-fill>
          {view.name !== null ? (
            <span className={styles.name} data-slot-name>
              {view.name}
            </span>
          ) : (
            view.selected && <span className={`${styles.caret} blink`} data-slot-caret />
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
      </button>
    </li>
  );
}
