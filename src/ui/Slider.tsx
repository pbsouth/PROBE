import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { cx } from './cx';
import styles from './Slider.module.css';

export interface SliderProps {
  /** Position along the track, 0-1. */
  value: number;
  onChange: (value: number) => void;
  /** Accessible name. */
  label: string;
  /** What the position means, read out by screen readers ("714 million km3"). */
  valueText: string;
  disabled?: boolean;
  /** Positions (0-1) for small tick marks under the track, e.g. each power of ten. */
  marks?: readonly number[];
  /** Printed under the ticks: one short label per mark, and each end of the scale. */
  scale?: SliderScale | null;
  /** Distinct positions the track snaps to. Arrow keys move one, Page keys ten. */
  steps?: number;
  /** Once the value is locked in: where the truth sits, its label, and whether the value was near it. */
  reveal?: SliderReveal | null;
  className?: string;
}

export interface SliderScale {
  readonly marks: readonly string[];
  readonly min: string;
  readonly max: string;
  /** Printed instead when the full ends would run into each other. */
  readonly minShort?: string;
  readonly maxShort?: string;
}

export interface SliderReveal {
  /** Position along the track, 0-1. */
  readonly at: number;
  /** Printed on the tag under the pin ("8,849"). */
  readonly label: string;
  /** Glows green when near, red when far. */
  readonly near: boolean;
}

/** Thumb width in units; the track's travel is its width less this. */
const THUMB = 6;
/** The cursor band around the thumb, in units. The track carries no fill: position on a log scale is not a quantity. */
const CURSOR = 12;
/** A Tiny5 label's advance per letter, in units, near enough to keep labels apart. */
const LABEL_CHAR = 6;

/**
 * A pixel slider. Not a native range input, so the thumb lands on whole
 * units at every position and the parts are drawn like the rest of the pad.
 * It is a focusable ARIA slider with the usual keys.
 *
 * Given a reveal, it also shows the truth: a pin on the track with its value
 * on a tag hanging under it, and a trail lit between the thumb and the pin,
 * all green when the thumb was near and red when it was far.
 */
export function Slider({ value, onChange, label, valueText, disabled = false, marks = [], scale = null, steps = 200, reveal = null, className }: SliderProps) {
  const ref = useRef<HTMLDivElement>(null);
  const tag = useRef<HTMLSpanElement>(null);
  const [box, setBox] = useState({ width: 0, unit: 2 });
  const dragging = useRef(false);

  useLayoutEffect(() => {
    if (disabled) dragging.current = false;
  }, [disabled]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const unit = parseFloat(getComputedStyle(el).getPropertyValue('--px')) || 2;
      setBox({ width: el.clientWidth, unit });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const quantise = useCallback((t: number) => Math.round(Math.min(1, Math.max(0, t)) * steps) / steps, [steps]);
  const travel = Math.max(0, box.width - THUMB * box.unit);
  const snap = (px: number) => Math.round(px / box.unit) * box.unit;
  const left = snap(value * travel);
  const pin = reveal ? snap(reveal.at * travel) : 0;
  const tickAt = (m: number) => snap(m * travel) + snap((THUMB * box.unit) / 2);
  const wide = (text: string) => (text.length + 1) * LABEL_CHAR * box.unit;
  const cramped = scale !== null && box.width > 0 && wide(scale.min) + wide(scale.max) > box.width;
  const low = (cramped && scale?.minShort) || scale?.min || '';
  const high = (cramped && scale?.maxShort) || scale?.max || '';
  // A decade prints only where it clears both ends of the scale.
  const decades = marks.flatMap((m, i) => {
    const text = scale?.marks[i];
    if (!scale || !text) return [];
    const half = (text.length * LABEL_CHAR * box.unit) / 2;
    const x = tickAt(m);
    const clear = x - half > wide(low) && x + half < box.width - wide(high);
    return clear ? [{ text, left: snap(x - half) }] : [];
  });

  // The tag centres under the pin but never leaves the track's span. Set here
  // rather than rendered: a child's layout effect runs before the pad's
  // motion reads the tag's resting place, and it needs the tag's own width.
  useLayoutEffect(() => {
    const el = tag.current;
    if (!el) return;
    const width = el.offsetWidth;
    const centre = pin + (THUMB * box.unit) / 2;
    el.style.left = `${snap(Math.max(0, Math.min(centre - width / 2, box.width - width)))}px`;
  }, [pin, reveal?.label, box.width, box.unit]);

  const fromPointer = (e: PointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left - (THUMB * box.unit) / 2;
    onChange(quantise(travel ? x / travel : 0));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const step = 1 / steps;
    const moves: Record<string, number> = {
      ArrowRight: value + step,
      ArrowUp: value + step,
      ArrowLeft: value - step,
      ArrowDown: value - step,
      PageUp: value + step * 10,
      PageDown: value - step * 10,
      Home: 0,
      End: 1,
    };
    const next = moves[e.key];
    if (next === undefined) return;
    e.preventDefault();
    onChange(quantise(next));
  };

  return (
    <div
      ref={ref}
      className={cx(styles.slider, scale && styles.scaled, disabled && styles.disabled, reveal && (reveal.near ? styles.near : styles.far), className)}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={steps}
      aria-valuenow={Math.round(value * steps)}
      aria-valuetext={valueText}
      aria-disabled={disabled || undefined}
      onKeyDown={onKeyDown}
      onPointerDown={(e) => {
        if (disabled) return;
        dragging.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        e.currentTarget.focus();
        fromPointer(e);
      }}
      onPointerMove={(e) => {
        if (!disabled && dragging.current) fromPointer(e);
      }}
      onPointerUp={() => (dragging.current = false)}
      onPointerCancel={() => (dragging.current = false)}
      onLostPointerCapture={() => (dragging.current = false)}
      data-slider
    >
      <span className={styles.track}>
        <span className={styles.fill} style={{ left: `${snap(left + ((THUMB - CURSOR) * box.unit) / 2)}px`, width: `${CURSOR * box.unit}px` }} />
        {reveal && (
          <span
            className={styles.trail}
            style={{ left: `${Math.min(left, pin) + (THUMB * box.unit) / 2}px`, width: `${Math.abs(pin - left)}px` }}
            data-slider-trail
          />
        )}
      </span>
      {marks.map((m) => (
        <span key={m} className={styles.mark} style={{ '--x': `${tickAt(m)}px` } as CSSProperties} />
      ))}
      {scale && (
        <>
          <span className={cx(styles.mark, styles.end)} style={{ '--x': '0px' } as CSSProperties} />
          <span className={cx(styles.mark, styles.end)} style={{ '--x': `${Math.max(0, box.width - box.unit)}px` } as CSSProperties} />
          <span className={styles.scaleLabels} aria-hidden="true">
            <span data-slider-end>{low}</span>
            {decades.map(({ text, left: x }) => (
              <span key={text} className={styles.decade} style={{ left: `${x}px` }}>{text}</span>
            ))}
            <span data-slider-end>{high}</span>
          </span>
        </>
      )}
      <span className={styles.thumb} style={{ transform: `translateX(${left}px)` }} data-slider-thumb />
      {reveal && (
        <>
          <span className={styles.pin} style={{ transform: `translateX(${pin}px)` }} data-slider-pin={reveal.near ? 'near' : 'far'} />
          <span ref={tag} className={styles.tag} aria-hidden="true" data-slider-tag>
            {reveal.label}
          </span>
        </>
      )}
    </div>
  );
}
