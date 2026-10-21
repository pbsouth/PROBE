import { useEffect, type CSSProperties } from 'react';
import type { Toast as ToastState } from '../app/reducer';
import { HOLD } from '../motion/tokens';
import { Panel } from '../ui/Panel';
import styles from './Toast.module.css';

export interface ToastProps {
  toast: ToastState | null;
  onDone: (seq: number) => void;
}

/** A short confirmation plate. The region is always present so screen readers hear each message. */
export function Toast({ toast, onDone }: ToastProps) {
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => onDone(toast.seq), HOLD.toast);
    return () => window.clearTimeout(id);
  }, [toast, onDone]);

  return (
    <div className={styles.region} role="status" aria-live="polite">
      {toast && (
        <Panel key={toast.seq} tone="raised" className={styles.toast} style={{ '--hold': `${HOLD.toast}ms` } as CSSProperties} data-toast>
          {toast.message}
        </Panel>
      )}
    </div>
  );
}
