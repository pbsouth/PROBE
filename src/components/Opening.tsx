import { OPENING } from '../app/copy';
import { ESTIMATE_PROMPTS, ESTIMATE_SECONDS, RANK_PROMPTS, RANK_SECONDS } from '../game/round';
import { Button } from '../ui/Button';
import { Lamp } from '../ui/Lamp';
import { PixelIcon } from '../ui/PixelArt';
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
      <div className={styles.transmission}>
        <PixelIcon name="saucer" scale={2} className={styles.saucer} />
        <p className={styles.incoming}>{resuming ? OPENING.resumeBody : OPENING.body}</p>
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
        <Protocol count={RANK_PROMPTS} kind="Rank" seconds={RANK_SECONDS} />
        <Protocol count={ESTIMATE_PROMPTS} kind="Estimate" seconds={ESTIMATE_SECONDS} />
      </div>
    </div>
  );
}

/** Seconds on the ready card's time bars, per cell. */
const SECONDS_PER_CELL = 5;

/** One kind of prompt on the mission card: how many, and how long each one gets. */
function Protocol({ count, kind, seconds }: { count: number; kind: string; seconds: number }) {
  return (
    <div data-protocol>
      <Lamp tone="phos" state="dim" />
      <span className={readyStyles.count}>{String(count).padStart(2, '0')}</span>
      <b className={readyStyles.kind}>{kind}</b>
      <span className={readyStyles.time}>
        <span className="visually-hidden">{seconds}s</span>
        {Array.from({ length: seconds / SECONDS_PER_CELL }, (_, i) => <i key={i} aria-hidden="true" />)}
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
