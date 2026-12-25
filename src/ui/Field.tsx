import { forwardRef, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type InputHTMLAttributes, type ReactNode, type RefObject } from 'react';
import { cx } from './cx';
import styles from './Field.module.css';

export interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> {
  /** Accessible name. Not shown; the datapad prints its own labels. */
  label: string;
  /** Printed in the empty field while disabled, saying why. */
  reason?: string;
  /** A pixel icon set into the glass before the text, e.g. a magnifier for a search bar. */
  icon?: ReactNode;
  /** Printed at the field's right edge, after whatever is typed: "million". */
  suffix?: string | null;
}

/** Sunken single-line text input with a pixel caret. Autocorrect and friends are off. */
export const Field = forwardRef<HTMLInputElement, FieldProps>(function Field(
  { label, reason, disabled, placeholder, className, icon, suffix, ...rest },
  forwarded,
) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const caret = usePixelCaret(inputRef, rest.value, disabled);
  const reasonId = useId();
  const showReason = Boolean(disabled && reason);
  const setRef = useCallback(
    (node: HTMLInputElement | null) => {
      inputRef.current = node;
      if (typeof forwarded === 'function') forwarded(node);
      else if (forwarded) forwarded.current = node;
    },
    [forwarded],
  );

  return (
    <label className={cx(styles.field, disabled && styles.disabled, className)}>
      <span className="visually-hidden">{label}</span>
      {icon && (
        <span className={styles.icon} aria-hidden="true">
          {icon}
        </span>
      )}
      <input
        ref={setRef}
        type="text"
        className={styles.input}
        disabled={disabled}
        placeholder={showReason ? undefined : placeholder}
        aria-describedby={showReason ? reasonId : undefined}
        autoCapitalize="off"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
        {...rest}
      />
      {suffix && (
        <span className={styles.suffix} aria-hidden="true">
          {suffix}
        </span>
      )}
      {showReason && (
        <span id={reasonId} className={styles.reason}>
          {reason}
        </span>
      )}
      {caret !== null && !disabled && (
        <span className={`${styles.caret} blink`} style={{ transform: `translateX(${caret}px)` }} aria-hidden="true" />
      )}
    </label>
  );
});

/**
 * Tracks where the caret should sit, in CSS px from the field's left edge,
 * snapped to the pixel unit. Null when the input is unfocused or has a
 * selection range (the native selection highlight shows instead).
 */
function usePixelCaret(
  ref: RefObject<HTMLInputElement | null>,
  value: InputHTMLAttributes<HTMLInputElement>['value'],
  disabled: boolean | undefined,
): number | null {
  const [x, setX] = useState<number | null>(null);
  const context = useRef<CanvasRenderingContext2D | null>(null);

  const measure = useCallback(() => {
    const input = ref.current;
    if (!input) return;
    const { selectionStart: start, selectionEnd: end } = input;
    if (document.activeElement !== input || start === null || start !== end) {
      setX(null);
      return;
    }
    const ctx = context.current ??= document.createElement('canvas').getContext('2d');
    if (!ctx) return;
    const style = getComputedStyle(input);
    const unit = parseFloat(style.getPropertyValue('--px')) || 1;
    ctx.font = `${style.fontSize} ${style.fontFamily}`;
    const textWidth = ctx.measureText(input.value.slice(0, start)).width;
    const snap = (v: number) => Math.round(v / unit) * unit;
    const left = input.offsetLeft;
    const right = left + Math.max(0, input.clientWidth - unit);
    const raw = left + snap(textWidth) - snap(input.scrollLeft);
    setX(Math.max(left, Math.min(raw, right)));
  }, [ref]);

  // Clearing a controlled field changes its value without a native input event.
  // Measure that committed value before paint so its caret cannot linger on the old answer.
  useLayoutEffect(measure, [measure, value, disabled]);

  useEffect(() => {
    const input = ref.current;
    if (!input) return;
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };

    const events = ['input', 'focus', 'blur', 'keydown', 'keyup', 'pointerup', 'select', 'scroll'] as const;
    for (const name of events) input.addEventListener(name, schedule);
    document.addEventListener('selectionchange', schedule);
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      for (const name of events) input.removeEventListener(name, schedule);
      document.removeEventListener('selectionchange', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [ref, measure]);

  return x;
}
