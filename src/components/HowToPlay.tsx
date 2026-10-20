import styles from './Dialogs.module.css';
import { Modal } from './Modal';

export function HowToPlay({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="How to play" onClose={onClose}>
      <div className={styles.text}>
        <p className={styles.lead}>A visiting alien is surveying Earth. Fill in the top five, in order.</p>
        <ul className={styles.rules}>
          <li>Pick a slot from 1 to 5, type a guess, and probe.</li>
          <li>Right answer in the right slot: it locks.</li>
          <li>On the list but in the wrong slot: a strike, and the alien says whether it ranks higher or lower.</li>
          <li>Not on the list: a strike.</li>
          <li>Three strikes and the survey is terminated.</li>
          <li>Spelling is forgiving. Order is not. Repeating yourself is free.</li>
          <li>One survey a day, the same for everyone. A new one lands at midnight.</li>
        </ul>
        <h3 className={styles.heading}>Keys</h3>
        <p className={styles.keys}>
          <span className={styles.kbd}>1-5</span> pick a slot. <span className={styles.kbd}>Enter</span> probes.{' '}
          <span className={styles.kbd}>Esc</span> clears.
        </p>
      </div>
    </Modal>
  );
}
