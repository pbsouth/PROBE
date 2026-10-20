import { useEffect, useRef } from 'react';
import styles from './SceneLayer.module.css';

/**
 * The full-viewport world behind the datapad. One world pixel is drawn as an
 * integer number of device pixels (--px times the device pixel ratio,
 * rounded), so the scene's grid matches the DOM's. It redraws only when the
 * viewport changes.
 *
 * Phase 0 draws a placeholder banded sky; the scene renderer replaces it.
 */
export function SceneLayer() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    let frame = 0;

    const draw = () => {
      const root = getComputedStyle(document.documentElement);
      const unit = parseFloat(root.getPropertyValue('--px')) || 2;
      const dpr = window.devicePixelRatio || 1;
      const scale = Math.max(1, Math.round(unit * dpr));
      const w = Math.ceil((window.innerWidth * dpr) / scale);
      const h = Math.ceil((window.innerHeight * dpr) / scale);

      canvas.width = w * scale;
      canvas.height = h * scale;
      canvas.style.width = `${(w * scale) / dpr}px`;
      canvas.style.height = `${(h * scale) / dpr}px`;

      const bands = ['--void-0', '--void-1', '--void-2', '--void-3'].map((name) => root.getPropertyValue(name).trim());
      drawSky(ctx, w, h, scale, bands);
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(draw);
    };

    draw();
    window.addEventListener('resize', schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedule);
    };
  }, []);

  return (
    <div className={styles.layer} aria-hidden="true">
      <canvas ref={ref} className={styles.canvas} />
    </div>
  );
}

/** Where each band of sky starts, as a share of the height, from the top. */
const BAND_STARTS = [0, 0.45, 0.7, 0.88];

/** Flat bands of night, each joined to the next by two rows of checker dither. */
function drawSky(ctx: CanvasRenderingContext2D, w: number, h: number, scale: number, colors: string[]) {
  ctx.imageSmoothingEnabled = false;
  BAND_STARTS.forEach((start, i) => {
    const top = Math.round(start * h);
    const bottom = Math.round((BAND_STARTS[i + 1] ?? 1) * h);
    ctx.fillStyle = colors[i] ?? '#000';
    ctx.fillRect(0, top * scale, w * scale, (bottom - top) * scale);
    if (i === 0) return;
    ctx.fillStyle = colors[i - 1] ?? '#000';
    for (let row = 0; row < 2; row++) {
      for (let x = (row + top) % 2; x < w; x += 2) ctx.fillRect(x * scale, (top + row) * scale, scale, scale);
    }
  });
}
