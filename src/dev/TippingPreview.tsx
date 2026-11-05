import { useLayoutEffect, useRef, useState } from 'react';
import type { Dialog } from '../app/reducer';
import { resultsTier, type ResultsRow, type RoundResultsView } from '../app/selectors';
import { Datapad } from '../components/Datapad';
import { Header } from '../components/Header';
import { HowToPlay } from '../components/HowToPlay';
import { RoundResults } from '../components/RoundResults';
import { SceneLayer } from '../components/SceneLayer';
import { StatsPanel } from '../components/StatsPanel';
import { TipDialog } from '../components/TipSupport';
import { dailyPrompts } from '../data/daily';
import { closeness, estimateScore, formatNumber, ROUND_MAX, ROUND_SIZE } from '../game/round';
import type { Rank } from '../game/types';
import type { Scene } from '../motion/scene';
import { Button } from '../ui/Button';
import styles from '../App.module.css';

// Example results remain in memory: this page never loads or saves a played round.
const rows: ResultsRow[] = dailyPrompts('2026-10-20')!.map((prompt, index) => {
  if (prompt.kind === 'rank') {
    return {
      index, kind: 'Rank', question: prompt.survey.question, points: 600,
      detail: { kind: 'rank', pairs: prompt.survey.items.map((item, i) => ({
        rank: (i + 1) as Rank, yours: i < 3 ? item.name : null, truth: item.name, value: item.value ?? null,
      })) },
    };
  }
  const { answer, question, unit } = prompt.estimate;
  const guess = answer * 1.1;
  return {
    index, kind: 'Estimate', question, points: estimateScore(guess, answer),
    detail: { kind: 'estimate', guess: formatNumber(guess), hasGuess: true,
      truth: formatNumber(answer), unit, closeness: closeness(guess, answer) },
  };
});
const total = rows.reduce((sum, row) => sum + row.points, 0);
const view: RoundResultsView = { rows, total, max: ROUND_MAX, stamp: 'PROBE #1', tier: resultsTier(total) };

/** An isolated local preview of the production results and Stripe tip link. */
export function TippingPreview() {
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const appRef = useRef<HTMLDivElement>(null);
  const padRef = useRef<HTMLElement>(null);
  const sceneRef = useRef<Scene | null>(null);

  useLayoutEffect(() => {
    sceneRef.current?.settleCompletion();
    const frame = requestAnimationFrame(() => {
      const scroll = padRef.current?.querySelector('[data-glass]')?.firstElementChild;
      if (scroll instanceof HTMLElement) scroll.scrollTop = scroll.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  useLayoutEffect(() => {
    if (appRef.current) appRef.current.inert = dialog !== null;
  }, [dialog]);

  return (
    <>
      <div ref={appRef} className={styles.app}>
        <SceneLayer seed={1} sceneRef={sceneRef} padRef={padRef} />
        <div className={styles.column}>
          <Header day={1}
            progress={{ current: ROUND_SIZE, total: ROUND_SIZE, complete: true }}
            onHowTo={() => setDialog('howto')} onStats={() => setDialog('stats')} onTip={() => setDialog('tip')} />
          <main className={styles.main}>
            <Datapad ref={padRef} live={false} screenKey="tipping-preview"
              glass={<RoundResults view={view} />}
              dock={<Button disabled aria-label="Example results cannot be shared">Share result</Button>} />
          </main>
          <footer className={styles.footer} style={{ whiteSpace: 'normal', textAlign: 'right' }}>
            Local preview · Example results
          </footer>
        </div>
      </div>
      {dialog === 'howto' && <HowToPlay onClose={() => setDialog(null)} />}
      {dialog === 'stats' && <StatsPanel scores={{ status: 'ready', counts: {} }} mine={null} onClose={() => setDialog(null)} />}
      {dialog === 'tip' && <TipDialog onClose={() => setDialog(null)} />}
    </>
  );
}
