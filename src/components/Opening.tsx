import { CLOSED, OPENING } from '../app/copy';
import { ESTIMATE_PROMPTS, RANK_PROMPTS } from '../game/round';
import { Button } from '../ui/Button';
import { Lamp } from '../ui/Lamp';
import styles from './Dialogs.module.css';
import { Modal } from './Modal';
import { QuestionHead } from './QuestionHead';
import readyStyles from './Opening.module.css';

/** Shown on every load, over an empty night. OK lets the saucer land. */
export function OpeningDialog({ onOk, resuming = false }: { onOk: () => void; resuming?: boolean }) {
  return (
    <Modal
      title={resuming ? OPENING.resumeTitle : OPENING.title}
      titleClassName={styles.stamped}
      onClose={onOk}
      withPage
      actions={
        <Button tone="phos" onClick={onOk} data-autofocus>
          {OPENING.ok}
        </Button>
      }
    >
      <p className={styles.incoming}>{resuming ? OPENING.resumeBody : OPENING.body}</p>
    </Modal>
  );
}

/** The pad as it arrives: what the round holds, and nothing timed yet. */
export function ReadyGlass({ resumeAt }: { resumeAt?: string }) {
  return (
    <div className={readyStyles.ready} data-ready>
      <QuestionHead question={resumeAt ? `Resume at ${resumeAt}` : OPENING.readyTitle} />
      <div className={readyStyles.protocols}>
        <Protocol count={RANK_PROMPTS} kind="Rank" />
        <Protocol count={ESTIMATE_PROMPTS} kind="Estimate" />
      </div>
    </div>
  );
}

/** One kind of prompt on the mission card: how many, as a figure and as a row of cells. */
function Protocol({ count, kind }: { count: number; kind: string }) {
  return (
    <div data-protocol>
      <Lamp tone="phos" state="dim" />
      <span className={readyStyles.count}>{String(count).padStart(2, '0')}</span>
      <b className={readyStyles.kind}>{kind}</b>
      <span className={readyStyles.cells} aria-hidden="true">
        {Array.from({ length: count }, (_, i) => <i key={i} />)}
      </span>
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

/** In place of the opening popup on a closed day. */
export function ClosedDialog({ onOk }: { onOk: () => void }) {
  return (
    <Modal
      title={CLOSED.title}
      titleClassName={styles.stamped}
      onClose={onOk}
      withPage
      actions={
        <Button tone="phos" onClick={onOk} data-autofocus>
          {CLOSED.ok}
        </Button>
      }
    >
      <p className={styles.incoming}>{CLOSED.body}</p>
    </Modal>
  );
}

/** The pad on a closed day: no round, no clock. */
export function ClosedGlass() {
  return (
    <div className={readyStyles.ready} data-closed-pad>
      <QuestionHead question={CLOSED.padTitle} />
      <p className={readyStyles.closedNote}>{CLOSED.padBody}</p>
    </div>
  );
}
