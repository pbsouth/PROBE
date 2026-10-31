import { useEffect, useLayoutEffect, useState, type CSSProperties } from 'react';
import type { Toast as ToastState } from '../app/reducer';
import { HOLD } from '../motion/tokens';
import { cx } from '../ui/cx';
import { Lamp } from '../ui/Lamp';
import { Panel } from '../ui/Panel';
import styles from './Toast.module.css';

export interface ToastProps {
  toast: ToastState | null;
  /** A failed action wears the warning colour. */
  tone?: 'ok' | 'warn';
  onDone: (seq: number) => void;
}

/** A short confirmation plate just above the pad. The region is always present so screen readers hear each message. */
export function Toast({ toast, tone = 'ok', onDone }: ToastProps) {
  const [padTop, setPadTop] = useState<number | null>(null);

  useLayoutEffect(() => {
    const pad = toast && document.querySelector('[data-pad]');
    if (pad) setPadTop(pad.getBoundingClientRect().top);
  }, [toast]);

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => onDone(toast.seq), HOLD.toast);
    return () => window.clearTimeout(id);
  }, [toast, onDone]);

  return (
    <div className={styles.region} role="status" aria-live="polite" style={padTop === null ? undefined : ({ '--pad-top': `${padTop}px` } as CSSProperties)}>
      {toast && (
        <Panel key={toast.seq} tone="raised" className={cx(styles.toast, tone === 'warn' && styles.warn)} style={{ '--hold': `${HOLD.toast}ms` } as CSSProperties} data-toast>
          <Lamp tone={tone === 'warn' ? 'warn' : 'phos'} />
          {toast.message}
        </Panel>
      )}
    </div>
  );
}
