import { HOW_TO } from '../app/copy';
import styles from './Dialogs.module.css';
import { Modal } from './Modal';

export function HowToPlay({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="How to play" onClose={onClose}>
      <div className={styles.text}>
        <p className={styles.lead}>{HOW_TO.lead}</p>
        <ul className={styles.rules}>
          {HOW_TO.rules.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ul>
        <h3 className={styles.heading}>Keys</h3>
        <p className={styles.keys}>
          {HOW_TO.keys.map(([key, does]) => (
            <span key={key}>
              <span className={styles.kbd}>{key}</span> {does}{' '}
            </span>
          ))}
        </p>
      </div>
    </Modal>
  );
}
