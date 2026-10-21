import { Button } from '../ui/Button';
import { PixelIcon, PixelText } from '../ui/PixelArt';
import type { IconName } from '../ui/icons';
import styles from './Header.module.css';

export interface HeaderProps {
  /** Set dressing: the day mark beside the wordmark. */
  day: number;
  /** "RANK" or "ESTIMATE", and where this prompt is in the round ("3 / 7"). */
  label?: { kind: string; position: string };
  progress?: { current: number; total: number; complete: boolean } | undefined;
  onHowTo: () => void;
  /** Keys shown only when given. */
  onStats?: () => void;
  onTip?: () => void;
  tipIcon?: IconName;
  onShare?: () => void;
}

export function Header({ day, label, progress, onHowTo, onStats, onTip, tipIcon = 'gift', onShare }: HeaderProps) {
  return (
    <header className={styles.header}>
      <div className={styles.bar}>
        <h1 className={styles.wordmark}>
          <PixelText text="PROBE" scale={2} shadow />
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
      <div className={label ? styles.mission : `${styles.mission} ${styles.idle}`} aria-hidden={label ? undefined : true}>
        <p className={styles.label} data-prompt-label>
          <span className={styles.kind}>{label?.kind ?? '\u00a0'}</span>
          {label && (
            <span className={styles.position}>
              <span className="visually-hidden">Prompt </span>
              {label.position}
            </span>
          )}
        </p>
        {label && progress && (
          <div className={styles.progress} aria-hidden="true">
            {Array.from({ length: progress.total }, (_, i) => (
              <span
                key={i}
                className={i < progress.current - 1 || progress.complete ? styles.filed : i === progress.current - 1 ? styles.current : undefined}
              />
            ))}
          </div>
        )}
      </div>
    </header>
  );
}
