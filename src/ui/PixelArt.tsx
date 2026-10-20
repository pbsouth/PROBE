import { useMemo, type CSSProperties } from 'react';
import { bitmapFromRows, bitmapToPath, renderText, type Bitmap } from './bitmap';
import { cx } from './cx';
import styles from './PixelArt.module.css';
import { ICONS, type IconName } from './icons';

interface BitmapSvgProps {
  bitmap: Bitmap;
  /** Units per bitmap pixel. */
  scale: number;
  /** Draw a one-pixel drop shadow down and right, in --shadow. */
  shadow?: boolean;
  className?: string;
  label?: string;
}

/** Renders a bitmap as crisp SVG runs, one bitmap pixel to `scale` units. Fills with currentColor. */
function BitmapSvg({ bitmap, scale, shadow = false, className, label }: BitmapSvgProps) {
  const d = useMemo(() => bitmapToPath(bitmap), [bitmap]);
  const w = bitmap.w + (shadow ? 1 : 0);
  const h = bitmap.h + (shadow ? 1 : 0);
  const size = { '--w': w, '--h': h, '--scale': scale } as CSSProperties;
  return (
    <svg
      className={cx(styles.art, className)}
      style={size}
      viewBox={`0 0 ${w} ${h}`}
      shapeRendering="crispEdges"
      {...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true })}
    >
      {shadow && <path d={d} transform="translate(1 1)" className={styles.shadow} />}
      <path d={d} fill="currentColor" />
    </svg>
  );
}

export interface PixelTextProps {
  text: string;
  scale?: number;
  shadow?: boolean;
  className?: string;
}

/** Text in the hand-drawn 5x7 face, for the wordmark and other display lettering. */
export function PixelText({ text, scale = 1, shadow = false, className }: PixelTextProps) {
  const bitmap = useMemo(() => renderText(text, 1), [text]);
  return <BitmapSvg bitmap={bitmap} scale={scale} shadow={shadow} className={className} label={text} />;
}

export interface PixelIconProps {
  name: IconName;
  scale?: number;
  className?: string;
}

/** A pixel icon. Decorative; label the control that holds it. */
export function PixelIcon({ name, scale = 1, className }: PixelIconProps) {
  const bitmap = useMemo(() => bitmapFromRows(ICONS[name]), [name]);
  return <BitmapSvg bitmap={bitmap} scale={scale} className={className} />;
}
