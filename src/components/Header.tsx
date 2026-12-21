import { useLayoutEffect, useRef } from 'react';
import { Button } from '../ui/Button';
import { cx } from '../ui/cx';
import { Logotype, PixelIcon } from '../ui/PixelArt';
import type { IconName } from '../ui/icons';
import styles from './Header.module.css';

export interface HeaderProps {
  /** Set dressing: the day mark beside the wordmark. */
  day: number;
  progress?: { current: number; total: number; complete: boolean } | undefined;
  onHowTo: () => void;
  /** Keys shown only when given. */
  onStats?: () => void;
  onTip?: () => void;
  tipIcon?: IconName;
  onShare?: () => void;
  /** Set while the header is faded out: an invisible key must not take focus or a tap. */
  inert?: boolean;
}

export function Header({ day, progress, onHowTo, onStats, onTip, tipIcon = 'gift', onShare, inert = false }: HeaderProps) {
  const ref = useRef<HTMLElement>(null);
  // A layout effect, so the header is live again before focus moves to the next screen.
  useLayoutEffect(() => {
    if (ref.current) ref.current.inert = inert;
  }, [inert]);

  return (
    <header ref={ref} className={styles.header}>
      <div className={styles.bar}>
        <h1 className={styles.wordmark}>
          <Logotype scale={2} className={styles.logo} />
          <Logotype scale={3} className={styles.logoLarge} />
        </h1>
        <span className={styles.day}>
          <span className="visually-hidden">Day </span>#{day}
        </span>
        <nav className={styles.actions} aria-label="Game menu">
          {onShare && (
            <Button icon aria-label="Share result" onClick={onShare}>
              <PixelIcon name="share" />
            </Button>
          )}
          <Button icon aria-label="How to play" onClick={onHowTo}>
            <PixelIcon name="help" />
          </Button>
          {onStats && (
            <Button icon aria-label="Statistics" onClick={onStats}>
              <PixelIcon name="stats" />
            </Button>
          )}
          {onTip && (
            <Button icon aria-label="Support PROBE" aria-haspopup="dialog" onClick={onTip}>
              <PixelIcon name={tipIcon} className={styles.tipIcon} />
            </Button>
          )}
        </nav>
      </div>
      {/* Always laid out, so the header (and the sky arranged under it) never shifts when a round begins. */}
      <div className={progress ? styles.mission : `${styles.mission} ${styles.idle}`} aria-hidden="true">
        <div className={styles.progress}>
          {Array.from({ length: progress?.total ?? 0 }, (_, i) => {
            const filed = progress && (i < progress.current - 1 || progress.complete);
            return <span key={i} className={filed ? styles.filed : progress && i === progress.current - 1 ? cx(styles.current, 'blink') : undefined} />;
          })}
        </div>
      </div>
    </header>
  );
}
