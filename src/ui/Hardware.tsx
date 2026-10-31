import { cx } from './cx';
import styles from './Hardware.module.css';

/** The bottom edge of a casing: two screws and a vent. */
export function Hardware({ className }: { className?: string }) {
  return (
    <div className={cx(styles.hardware, className)} aria-hidden="true">
      <span className={styles.screw} />
      <span className={styles.vents}><i /><i /><i /><i /><i /></span>
      <span className={styles.screw} />
    </div>
  );
}
