import { useEffect, useState } from 'react';
import { Button } from '../ui/Button';
import styles from './EndingFrame.module.css';

/** Quiet letterboxing and a keyboard-accessible way to skip the closing shot. */
export function EndingFrame({ onSkip }: { onSkip: () => void }) {
  // The live region mounts empty and is filled after: a region inserted with its text is often not announced.
  const [spoken, setSpoken] = useState('');
  useEffect(() => setSpoken('Alien: Thanks!'), []);

  return (
    <div className={styles.frame}>
      <i className={styles.top} data-matte="top" />
      <i className={styles.bottom} data-matte="bottom" />
      <p className="visually-hidden" role="status">{spoken}</p>
      <Button
        small
        className={styles.skip}
        aria-label="Skip departure animation"
        data-ending-skip
        onClick={onSkip}
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return;
          e.preventDefault();
          e.stopPropagation();
          onSkip();
        }}
      >
        Skip
      </Button>
    </div>
  );
}
