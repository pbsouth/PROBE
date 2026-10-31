import { OPENING } from '../app/copy';
import { Button } from '../ui/Button';
import styles from './Dialogs.module.css';
import { Modal } from './Modal';
import { QuestionHead } from './QuestionHead';
import readyStyles from './Opening.module.css';

/** Shown on every load, over an empty night. OK lets the saucer land. */
export function OpeningDialog({ onOk, resuming = false }: { onOk: () => void; resuming?: boolean }) {
  return (
    <Modal
      title={resuming ? OPENING.resumeTitle : OPENING.title}
      onClose={onOk}
      withPage
      actions={
        <Button tone="phos" onClick={onOk} data-autofocus>
          {OPENING.ok}
        </Button>
      }
    >
      <div className={styles.text}>
        <p className={styles.lead}>{resuming ? OPENING.resumeBody : OPENING.body}</p>
      </div>
    </Modal>
  );
}

/** The pad as it arrives: what the round holds, and nothing timed yet. */
export function ReadyGlass({ resumeAt }: { resumeAt?: string }) {
  return (
    <div className={readyStyles.ready} data-ready>
      <QuestionHead question={resumeAt ? `Resume at ${resumeAt}` : OPENING.readyTitle} />
      <div className={readyStyles.protocols}>
        <div data-protocol><span className={readyStyles.count}>03</span><b className={readyStyles.kind}>Rank</b><span className={readyStyles.time}>60s</span></div>
        <div data-protocol><span className={readyStyles.count}>04</span><b className={readyStyles.kind}>Estimate</b><span className={readyStyles.time}>30s</span></div>
      </div>
    </div>
  );
}

/** The key that starts the next prompt and its clock. Live once the pad is in hand. */
export function ReadyDock({ enabled, resuming = false, onBegin }: { enabled: boolean; resuming?: boolean; onBegin: () => void }) {
  return (
    <div className={readyStyles.dock}>
      <Button tone="phos" disabled={!enabled} onClick={onBegin} data-begin>
        {resuming ? OPENING.resume : OPENING.begin}
      </Button>
    </div>
  );
}
