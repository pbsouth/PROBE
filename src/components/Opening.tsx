import { OPENING } from '../app/copy';
import { Button } from '../ui/Button';
import styles from './Dialogs.module.css';
import { Modal } from './Modal';
import { QuestionHead } from './QuestionHead';
import readyStyles from './Opening.module.css';

/** Shown on every load, over an empty night. OK lets the saucer land. */
export function OpeningDialog({ onOk }: { onOk: () => void }) {
  return (
    <Modal
      title={OPENING.title}
      onClose={onOk}
      actions={
        <Button tone="phos" onClick={onOk} data-autofocus>
          {OPENING.ok}
        </Button>
      }
    >
      <div className={styles.text}>
        <p className={styles.lead}>{OPENING.body}</p>
      </div>
    </Modal>
  );
}

/** The pad as it arrives: what the round holds, and nothing timed yet. */
export function ReadyGlass() {
  return (
    <div className={readyStyles.ready} data-ready>
      <QuestionHead question={OPENING.readyTitle} />
      <div className={readyStyles.protocols}>
        <div><span className={readyStyles.count}>03</span><b>Rank</b><span className={readyStyles.time}>60s</span></div>
        <div><span className={readyStyles.count}>04</span><b>Estimate</b><span className={readyStyles.time}>30s</span></div>
      </div>
      <p className={readyStyles.hint}>{OPENING.readyHint}</p>
    </div>
  );
}

/** The key that starts prompt 1 and its clock. Live once the pad is in hand. */
export function ReadyDock({ enabled, onBegin }: { enabled: boolean; onBegin: () => void }) {
  return (
    <div className={readyStyles.dock}>
      <Button tone="phos" disabled={!enabled} onClick={onBegin} data-begin>
        {OPENING.begin}
      </Button>
    </div>
  );
}
