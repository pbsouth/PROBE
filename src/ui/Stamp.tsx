import { useLayoutEffect, useMemo, useRef, type CSSProperties, type HTMLAttributes } from 'react';
import { cx } from './cx';
import { rasterizeStamp } from './stampRaster';
import styles from './Stamp.module.css';

export type StampTone = 'ok' | 'warn' | 'rare' | 'scan' | 'ink';

export interface StampProps extends Omit<HTMLAttributes<HTMLCanvasElement>, 'role'> {
  text: string;
  tone?: StampTone;
  /** Degrees, clockwise. Rotation happens in pixel space, never on the element. */
  angle?: number;
  slashed?: boolean;
  /** 1 for row stamps, 2 for the big outcome stamp (doubled, over-inked lettering). */
  size?: 1 | 2;
  /** Solid ink with no wear. */
  clean?: boolean;
  seed?: number;
  className?: string;
}

/** Light ink is printed at this share of full opacity. */
const WORN_ALPHA = 140;

/**
 * An over-inked rubber stamp drawn into a canvas at one canvas pixel per unit
 * and scaled up by CSS with nearest-neighbour sampling.
 */
export function Stamp({ text, tone = 'ok', angle = -6, slashed = false, size = 1, clean = false, seed = 0, className, style, ...rest }: StampProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const bitmap = useMemo(() => rasterizeStamp({ text, angle, slashed, seed, size, clean }), [text, angle, slashed, seed, size, clean]);

  useLayoutEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    canvas.width = bitmap.w;
    canvas.height = bitmap.h;
    const [r, g, b] = parseRgb(getComputedStyle(canvas).color);
    const image = ctx.createImageData(bitmap.w, bitmap.h);
    bitmap.data.forEach((v, i) => {
      if (!v) return;
      image.data[i * 4] = r;
      image.data[i * 4 + 1] = g;
      image.data[i * 4 + 2] = b;
      image.data[i * 4 + 3] = v === 1 ? 255 : WORN_ALPHA;
    });
    ctx.putImageData(image, 0, 0);
  }, [bitmap, tone]);

  const box = { ...style, '--w': bitmap.w, '--h': bitmap.h } as CSSProperties;
  return (
    <canvas
      {...rest}
      ref={ref}
      role="img"
      aria-label={text.replace(/\n/g, ' ')}
      className={cx(styles.stamp, styles[tone], className)}
      style={box}
    />
  );
}

function parseRgb(color: string): [number, number, number] {
  const [r = 255, g = 255, b = 255] = (color.match(/\d+(\.\d+)?/g) ?? []).map(Number);
  return [r, g, b];
}
