import type { StrikesView } from '../app/selectors';
import { Lamp } from '../ui/Lamp';
import styles from './StrikeLamps.module.css';

/** Three lamps on a small plate, lit while the strike is still yours. Their twins hang under the saucer. */
export function StrikeLamps({ view }: { view: StrikesView }) {
  return (
    <div className={styles.strikes} data-strikes>
      {view.lamps.map((state, i) => (
        <Lamp key={i} tone="phos" size="xl" state={state} data-lamp={i} />
      ))}
      <span className="visually-hidden">{view.label}</span>
    </div>
  );
}
