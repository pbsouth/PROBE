import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '../ui/Button';
import { cx } from '../ui/cx';
import { Hardware } from '../ui/Hardware';
import { Lamp } from '../ui/Lamp';
import { Panel } from '../ui/Panel';
import { PixelIcon } from '../ui/PixelArt';
import styles from './Modal.module.css';

export interface ModalProps {
  title: string;
  /** Keep the dialog name available to assistive technology without a visible heading. */
  hideTitle?: boolean;
  /** Dresses the title, for a dialog with a voice of its own. */
  titleClassName?: string;
  onClose: () => void;
  children: ReactNode;
  /** Keys under the glass. Mark the one to focus first with data-autofocus. */
  actions?: ReactNode;
  /**
   * Opens with the page, before the player has done anything: the veil is
   * already down on the first frame, and the first key waits for Enter
   * without lighting its focus ring until a key is actually used.
   */
  withPage?: boolean;
}

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * A second datapad over the first. Focus moves in on open, is trapped while
 * open, and returns to where it was on close. Escape and the backdrop close
 * it. The app behind is made inert by the caller.
 */
export function Modal({ title, hideTitle = false, titleClassName, onClose, children, actions, withPage = false }: ModalProps) {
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
    // Some browsers (Safari) count focus given on page load as keyboard focus and ring it.
    // Hold the ring back until the player uses a key, other than the one that presses this.
    const quiet = withPage ? first : null;
    const wake = () => {
      if (quiet) delete quiet.dataset.quietFocus;
    };
    if (quiet) {
      quiet.dataset.quietFocus = '';
      quiet.addEventListener('blur', wake, { once: true });
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== ' ') wake();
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
      quiet?.removeEventListener('blur', wake);
      wake();
      if (previous?.isConnected) previous.focus();
    };
  }, [previous, withPage]);

  return createPortal(
    <div
      className={withPage ? `${styles.backdrop} ${styles.veiled}` : styles.backdrop}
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
        <Panel tone="plate" className={styles.strip}>
          <h2 id={id} className={hideTitle ? 'visually-hidden' : cx(styles.title, titleClassName)}>
            {title}
          </h2>
          <Lamp tone="scan" state="lit" className={styles.lamp} />
          <Button icon aria-label="Close" onClick={onClose}>
            <PixelIcon name="close" />
          </Button>
        </Panel>
        <Panel tone="sunken" className={styles.glass}>
          <div className={styles.scroll}>{children}</div>
        </Panel>
        {actions && <div className={styles.actions}>{actions}</div>}
        <Hardware />
      </Panel>
    </div>,
    document.body,
  );
}
