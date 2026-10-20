import type { StrikesView } from '../app/selectors';
import { Lamp } from '../ui/Lamp';
import styles from './StrikeLamps.module.css';

/** Three lamps, lit while the strike is still yours. Their twins hang under the saucer. */
export function StrikeLamps({ view }: { view: StrikesView }) {
  return (
    <div className={styles.strikes} data-strikes>
      <span className={styles.label} aria-hidden="true">
        Strikes left
      </span>
      <span className={styles.lamps}>
        {view.lamps.map((state, i) => (
          <Lamp key={i} tone="phos" size="lg" state={state} data-lamp={i} />
        ))}
      </span>
      <span className="visually-hidden">{view.label}</span>
    </div>
  );
}
