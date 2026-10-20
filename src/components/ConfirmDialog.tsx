import { Button } from '../ui/Button';
import styles from './Dialogs.module.css';
import { Modal } from './Modal';

export interface ConfirmDialogProps {
  title: string;
  body: string;
  confirm: string;
  cancel: string;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Asks before something that cannot be undone. Focus starts on the safe choice. */
export function ConfirmDialog({ title, body, confirm, cancel, onConfirm, onCancel }: ConfirmDialogProps) {
  return (
    <Modal
      title={title}
      onClose={onCancel}
      actions={
        <>
          <Button onClick={onCancel} data-autofocus>
            {cancel}
          </Button>
          <Button tone="warn" onClick={onConfirm}>
            {confirm}
          </Button>
        </>
      }
    >
      <div className={styles.text}>
        <p>{body}</p>
      </div>
    </Modal>
  );
}
