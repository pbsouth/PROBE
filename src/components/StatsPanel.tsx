import type { ScoresState } from '../app/useRoundScores';
import { Modal } from './Modal';
import { ScoreDistribution } from './ScoreDistribution';
import styles from './StatsPanel.module.css';

export interface StatsPanelProps {
  scores: ScoresState;
  mine: number | null;
  onClose: () => void;
  onRetry?: () => void;
}

export function StatsPanel({ scores, mine, onClose, onRetry }: StatsPanelProps) {
  return (
    <Modal title="Statistics" onClose={onClose}>
      <div className={styles.content}>
        <ScoreDistribution scores={scores} mine={mine} onRetry={onRetry} />
      </div>
    </Modal>
  );
}
