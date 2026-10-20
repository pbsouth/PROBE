import { Datapad } from './components/Datapad';
import { SceneLayer } from './components/SceneLayer';
import { Button } from './ui/Button';
import { Field } from './ui/Field';
import { Lamp } from './ui/Lamp';
import { PixelIcon, PixelText } from './ui/PixelArt';
import styles from './App.module.css';

/** Phase 0 shell: the scene, the column and an empty datapad on standby. */
export function App() {
  return (
    <div className={styles.app}>
      <SceneLayer />
      <div className={styles.column}>
        <header className={styles.header}>
          <h1 className={styles.wordmark}>
            <PixelText text="PROBE" scale={2} shadow />
          </h1>
          <span className={styles.day}>#---</span>
          <nav className={styles.actions} aria-label="Game">
            <Button icon aria-label="How to play">
              <PixelIcon name="help" />
            </Button>
            <Button icon aria-label="Statistics">
              <PixelIcon name="stats" />
            </Button>
          </nav>
        </header>

        <main className={styles.main}>
          <Datapad
            lamps={['dim', 'dim', 'dead']}
            dock={
              <>
                <Field label="Guess" disabled reason="No survey loaded" />
                <Button tone="phos" disabled>
                  Probe
                </Button>
              </>
            }
          >
            <p className={styles.question}>Awaiting survey</p>
            <p className={styles.qualifier}>No transmission received</p>
            <div className={styles.rule} />
            <p className={styles.standby}>Standby</p>
          </Datapad>
        </main>

        <footer className={styles.status}>
          <Lamp tone="scan" size="sm" state="dim" />
          <span>Signal standby</span>
          <span className={styles.build}>Unit 0</span>
        </footer>
      </div>
    </div>
  );
}
