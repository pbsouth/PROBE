import { useLayoutEffect, useRef, useState } from 'react';
import type { Dialog } from '../app/reducer';
import { Header } from '../components/Header';
import { HowToPlay } from '../components/HowToPlay';
import { StatsPanel } from '../components/StatsPanel';
import { TipDialog } from '../components/TipSupport';
import { Button } from '../ui/Button';
import { Panel } from '../ui/Panel';
import { PixelIcon } from '../ui/PixelArt';
import { cx } from '../ui/cx';
import type { IconName } from '../ui/icons';
import styles from './TipIcons.module.css';

const OPTIONS: { name: IconName; label: string; caption: string }[] = [
  { name: 'leaf', label: 'Leaf', caption: 'For the Amazon' },
  { name: 'coin', label: 'Coin', caption: 'A classic tip' },
  { name: 'tipJar', label: 'Tip jar', caption: 'Collect a little support' },
  { name: 'coffee', label: 'Coffee', caption: 'Buy the creator a coffee' },
  { name: 'gift', label: 'Gift', caption: 'The chosen icon' },
  { name: 'sprout', label: 'Sprout', caption: 'Help something grow' },
  { name: 'heart', label: 'Heart', caption: 'A little appreciation' },
];

/** Local comparison of native pixel icons; no selection is saved or published. */
export function TipIcons() {
  const [selected, setSelected] = useState<IconName>('gift');
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const pageRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (pageRef.current) pageRef.current.inert = dialog !== null;
  }, [dialog]);

  return (
    <>
      <div ref={pageRef} className={styles.page}>
        <div className={styles.sheet}>
          <div className={styles.intro}>
            <p className={styles.eyebrow}>PROBE / ICON OPTIONS</p>
            <h1 className={styles.title}>Tipping icons</h1>
            <p>Choose an icon to try it beside Help and Statistics.</p>
          </div>
          <Panel tone="casing" className={styles.preview}>
            <Header day={1} tipIcon={selected}
              onHowTo={() => setDialog('howto')} onStats={() => setDialog('stats')} onTip={() => setDialog('tip')} />
          </Panel>
          <div className={styles.options} role="group" aria-label="Tipping icon options">
            {OPTIONS.map(({ name, label, caption }) => (
              <button key={name} type="button" aria-pressed={selected === name}
                className={cx(styles.option, selected === name && styles.selected)} onClick={() => setSelected(name)}>
                <span className={styles.icon}><PixelIcon name={name} scale={3} /></span>
                <span className={styles.name}>{label}{name === 'gift' && <span className={styles.badge}>Chosen</span>}</span>
                <span className={styles.caption}>{caption}</span>
              </button>
            ))}
          </div>
          <div className={styles.actions}>
            <Button small onClick={() => setDialog('tip')}>Preview popup</Button>
            <p>Local icon preview</p>
          </div>
        </div>
      </div>
      {dialog === 'howto' && <HowToPlay onClose={() => setDialog(null)} />}
      {dialog === 'stats' && <StatsPanel scores={{ status: 'ready', counts: {} }} mine={null} onClose={() => setDialog(null)} />}
      {dialog === 'tip' && <TipDialog onClose={() => setDialog(null)} />}
    </>
  );
}
