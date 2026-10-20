import { Button } from '../ui/Button';
import { PixelIcon, PixelText } from '../ui/PixelArt';
import styles from './Header.module.css';

export interface HeaderProps {
  day: number;
  /** Shows a share key once today's survey is over. */
  canShare: boolean;
  onHowTo: () => void;
  onStats: () => void;
  onShare: () => void;
}

export function Header({ day, canShare, onHowTo, onStats, onShare }: HeaderProps) {
  return (
    <header className={styles.header}>
      <h1 className={styles.wordmark}>
        <PixelText text="PROBE" scale={2} shadow />
      </h1>
      <span className={styles.day}>
        <span className="visually-hidden">Survey number </span>#{day}
      </span>
      <nav className={styles.actions} aria-label="Game menu">
        {canShare && (
          <Button icon aria-label="Share result" onClick={onShare}>
            <PixelIcon name="share" />
          </Button>
        )}
        <Button icon aria-label="How to play" onClick={onHowTo}>
          <PixelIcon name="help" />
        </Button>
        <Button icon aria-label="Statistics" onClick={onStats}>
          <PixelIcon name="stats" />
        </Button>
      </nav>
    </header>
  );
}
