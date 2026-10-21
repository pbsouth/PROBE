import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '../ui/Button';
import { Panel } from '../ui/Panel';
import { PixelIcon } from '../ui/PixelArt';
import styles from './Modal.module.css';

export interface ModalProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  /** Keys under the glass. Mark the one to focus first with data-autofocus. */
  actions?: ReactNode;
  /** Open with the page: the veil is already down on the first frame, so the world never shows through first. */
  veiled?: boolean;
}

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * A second datapad over the first. Focus moves in on open, is trapped while
 * open, and returns to where it was on close. Escape and the backdrop close
 * it. The app behind is made inert by the caller.
 */
export function Modal({ title, onClose, children, actions, veiled = false }: ModalProps) {
  const id = useId();
  const ref = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  // Captured while rendering: by the time effects run, making the app inert has already blurred it.
  const [previous] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null));

  useEffect(() => {
    const dialog = ref.current;
    const first = dialog?.querySelector<HTMLElement>('[data-autofocus]') ?? dialog?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? dialog)?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close.current();
        return;
      }
      if (e.key !== 'Tab' || !dialog) return;
      const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)];
      const head = items[0];
      const tail = items[items.length - 1];
      if (!head || !tail) {
        e.preventDefault();
        return;
      }
      if (e.shiftKey && (document.activeElement === head || document.activeElement === dialog)) {
        e.preventDefault();
        tail.focus();
      } else if (!e.shiftKey && document.activeElement === tail) {
        e.preventDefault();
        head.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (previous?.isConnected) previous.focus();
    };
  }, [previous]);

  return createPortal(
    <div
      className={veiled ? `${styles.backdrop} ${styles.veiled}` : styles.backdrop}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <Panel
        ref={ref}
        tone="casing"
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
        tabIndex={-1}
        className={styles.dialog}
      >
        <div className={styles.strip}>
          <h2 id={id} className={styles.title}>
            {title}
          </h2>
          <Button icon aria-label="Close" onClick={onClose}>
            <PixelIcon name="close" />
          </Button>
        </div>
        <Panel tone="sunken" className={styles.glass}>
          <div className={styles.scroll}>{children}</div>
        </Panel>
        {actions && <div className={styles.actions}>{actions}</div>}
      </Panel>
    </div>,
    document.body,
  );
}
