import { useLayoutEffect, useRef, useState } from 'react';
import type { EstimateView, GuessFieldView, HintView, SlotView, StrikesView } from '../app/selectors';
import { Datapad } from '../components/Datapad';
import { EstimateDock, EstimateGlass } from '../components/EstimatePanel';
import { GuessField } from '../components/GuessField';
import { Header } from '../components/Header';
import { HintLine } from '../components/HintLine';
import { QuestionHead } from '../components/QuestionHead';
import { SceneLayer } from '../components/SceneLayer';
import { SlotRow } from '../components/SlotRow';
import { StrikeLamps } from '../components/StrikeLamps';
import { formatNumber, niceNumber, sliderValue } from '../game/round';
import { CHEERS, GROANS, PICKS, type Flourish } from '../motion/flourishes';
import { finishAll } from '../motion/registry';
import type { Scene } from '../motion/scene';
import { playEstimate, playLock, playMiss, type Stage } from '../motion/sequences';
import { Button } from '../ui/Button';
import { Panel } from '../ui/Panel';
import { PixelText } from '../ui/PixelArt';
import app from '../App.module.css';
import styles from './FlourishPreview.module.css';

type Host = 'rank' | 'estimate';

interface Take {
  readonly flourish: Flourish;
  readonly host: Host;
  /** Bumped on every press, so the same flourish can play again. */
  readonly n: number;
  /** The run this take belongs to (just itself for a single key), and its place in it. */
  readonly run: readonly Flourish[];
  readonly at: number;
}

/** A breath between takes, so each one reads on its own. */
const BETWEEN = 700;

const NAMES = ['Russia', 'Canada', 'China', 'United States', 'Brazil'];
const GUESS = { win: NAMES[1] ?? '', miss: 'Peru' };
const FIELD: GuessFieldView = { enabled: false, submitLabel: 'Probe', fieldLabel: 'Search the top five' };
const ESTIMATE = { question: 'How tall is Mount Everest?', unit: 'metres', min: 400, max: 40_000, answer: 8849 };
const VALUES = { win: 8800, miss: 1200 };

function slots(take: Take | null): SlotView[] {
  const locked = (rank: number) => rank === 1 || (rank === 2 && take?.host === 'rank' && take.flourish.mood === 'win');
  return NAMES.map((name, i) => {
    const rank = (i + 1) as SlotView['rank'];
    const on = locked(rank);
    return { rank, name: on ? name : null, locked: on, rare: rank === 1, label: `Rank ${rank}` };
  });
}

function strikes(take: Take | null): StrikesView {
  const spent = take?.host === 'rank' && take.flourish.mood === 'miss' ? 1 : 0;
  return { lamps: [0, 1, 2].map((i) => (i < spent ? 'dead' : 'lit')), left: 3 - spent, label: `${3 - spent} of 3 strikes left` };
}

function estimate(take: Take | null): EstimateView {
  const value = take?.host === 'estimate' ? VALUES[take.flourish.mood] : null;
  const t = (v: number) => Math.log(v / ESTIMATE.min) / Math.log(ESTIMATE.max / ESTIMATE.min);
  return {
    question: ESTIMATE.question,
    unit: ESTIMATE.unit,
    min: ESTIMATE.min,
    max: ESTIMATE.max,
    minLabel: formatNumber(ESTIMATE.min),
    maxLabel: formatNumber(ESTIMATE.max),
    value,
    position: value === null ? 0.5 : t(value),
    marks: [t(1000), t(10_000)],
    decimals: 0,
    enabled: false,
    reveal: take?.host === 'estimate' ? { at: t(ESTIMATE.answer), answer: formatNumber(ESTIMATE.answer), near: take.flourish.mood === 'win' } : null,
  };
}

/** What the answer's tag reads as it rolls past slider position `t`. */
const count = (t: number) => formatNumber(niceNumber(sliderValue(t, ESTIMATE.min, ESTIMATE.max), 0));

function hint(take: Take | null): HintView {
  if (take?.host !== 'rank') return { text: '', tone: 'idle' };
  return take.flourish.mood === 'win' ? { text: 'Verified.', tone: 'ok' } : { text: 'Strike.', tone: 'warn' };
}

/**
 * Dev-only review sheet for the flourishes: the real landing site and
 * datapad, and a key for every cheer and groan. Each plays over the verdict
 * it rides on in the game: a lock or a strike on a rank prompt, or a strong
 * or weak estimate filing away.
 */
export function FlourishPreview() {
  const padRef = useRef<HTMLElement>(null);
  const fxRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<Scene | null>(null);
  const [host, setHost] = useState<Host>('rank');
  const [take, setTake] = useState<Take | null>(null);
  /** A take waiting one commit for its fresh screen to be measured. */
  const [queued, setQueued] = useState<Take | null>(null);
  /** The take on the keys' readout: it stays through the pause between takes of a run. */
  const [current, setCurrent] = useState<Take | null>(null);
  const [screen, setScreen] = useState(0);
  const [open, setOpen] = useState(true);
  const presses = useRef(0);
  const timer = useRef(0);
  /** A run folded the keys away to show the pad on a narrow screen; it opens them again at the end. */
  const folded = useRef(false);

  const unfold = () => {
    setCurrent(null);
    if (folded.current) setOpen(true);
    folded.current = false;
  };

  const play = (run: readonly Flourish[], at = 0, over: Host = host) => {
    const flourish = run[at];
    if (!flourish) return;
    window.clearTimeout(timer.current);
    presses.current += 1;
    if (at === 0 && run.length > 1 && open && window.matchMedia('(max-width: 719px)').matches) {
      folded.current = true;
      setOpen(false);
    }
    // A fresh screen: one an interrupted estimate filed away stays dark.
    setScreen((k) => k + 1);
    const next = { flourish, host: over, n: presses.current, run, at };
    setTake(null);
    setQueued(next);
    setCurrent(next);
  };

  const stop = () => {
    window.clearTimeout(timer.current);
    presses.current += 1;
    for (const channel of ['pad', 'ending']) finishAll(channel);
    sceneRef.current?.finish();
    sceneRef.current?.setLamps(3);
    sceneRef.current?.calm();
    setTake(null);
    setQueued(null);
    setScreen((k) => k + 1);
    unfold();
  };

  // The visitor has already landed: the world opens in its resting state, as a resumed round does.
  useLayoutEffect(() => {
    sceneRef.current?.settle();
    sceneRef.current?.paint();
  }, []);

  // The take starts once its fresh screen is up: a slider measures its track in
  // its first commit, and the answer can only roll from where the thumb rests.
  useLayoutEffect(() => {
    if (!queued) return;
    setQueued(null);
    setTake(queued);
  }, [queued]);

  // React has drawn the verdict; now stage it, then put the pad back for the next take.
  useLayoutEffect(() => {
    if (!take || !padRef.current || !fxRef.current) return;
    const stage: Stage = { pad: padRef.current, fx: fxRef.current, scene: sceneRef.current };
    const mine = take.n;
    const { flourish } = take;
    const run =
      take.host === 'estimate'
        ? playEstimate(stage, { flourish, count })
        : flourish.mood === 'win'
          ? playLock(stage, { rank: 2, typed: GUESS.win, name: GUESS.win, next: 3, flourish })
          : playMiss(stage, { typed: GUESS.miss, lamp: 0, flourish });
    void run.then(() => {
      timer.current = window.setTimeout(() => {
        if (presses.current !== mine) return;
        sceneRef.current?.setLamps(3);
        sceneRef.current?.calm();
        setTake(null);
        setScreen((k) => k + 1);
        if (take.at + 1 < take.run.length) timer.current = window.setTimeout(() => play(take.run, take.at + 1, take.host), BETWEEN / 2);
        else unfold();
      }, BETWEEN);
    });
  }, [take]);

  const shown = queued?.host ?? take?.host ?? host;
  const glass =
    shown === 'estimate' ? (
      <EstimateGlass view={estimate(take)} onSlide={() => undefined} />
    ) : (
      <>
        <QuestionHead question="Biggest countries by land area" />
        <ol className={app.slots} aria-label="Survey slots">
          {slots(take).map((view) => (
            <SlotRow key={view.rank} view={view} />
          ))}
        </ol>
      </>
    );
  const dock =
    shown === 'estimate' ? (
      <EstimateDock
        view={estimate(take)}
        draft={take?.host === 'estimate' ? formatNumber(VALUES[take.flourish.mood]) : ''}
        hint={hint(take)}
        seq={0}
        onDraft={() => undefined}
        onSubmit={() => undefined}
      />
    ) : (
      <>
        <StrikeLamps view={strikes(take)} />
        <GuessField view={FIELD} draft="" onDraft={() => undefined} onSubmit={() => undefined} />
        <div className={app.rankFooter}>
          <HintLine view={hint(take)} seq={0} />
        </div>
      </>
    );

  const set = (title: string, list: readonly Flourish[]) => (
    <section className={styles.set}>
      <div className={styles.setHead}>
        <h2>
          {title} <span>{list.length}</span>
        </h2>
        <Button small onClick={() => play(list)}>
          Play all
        </Button>
      </div>
      <div className={styles.keys}>
        {list.map((f, i) => (
          <Button key={f.name} small tone={take?.flourish === f ? 'phos' : 'pad'} className={styles.key} onClick={() => play([f])}>
            <span className={styles.index}>{String(i + 1).padStart(2, '0')}</span> {f.label}
            {PICKS[host][f.mood] === f.name && <span className={styles.pick} title={`Plays on ${host === 'rank' ? 'rank answers' : 'estimates'}`} />}
          </Button>
        ))}
      </div>
    </section>
  );

  return (
    <>
      <div className={open ? `${app.app} ${styles.beside}` : app.app}>
        <SceneLayer seed={3} sceneRef={sceneRef} padRef={padRef} />
        <div className={app.column}>
          <Header day={3} label={{ kind: shown === 'estimate' ? 'Estimate' : 'Rank', position: 'preview' }} onHowTo={() => setOpen(true)} />
          <main className={app.main}>
            <Datapad
              ref={padRef}
              lamps={['lit', 'dim', 'lit']}
              meta={take ? take.flourish.label : 'Flourishes'}
              screenKey={`${shown}:${screen}`}
              glass={glass}
              dock={dock}
            />
          </main>
          <footer />
        </div>
      </div>
      <div ref={fxRef} className="fx-layer" aria-hidden="true" />

      <Panel tone="casing" className={open ? styles.panel : `${styles.panel} ${styles.closed}`} aria-label="Flourish keys">
        <div className={styles.top}>
          <PixelText text="FLOURISHES" shadow className={styles.mark} />
          <Button small onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            {open ? 'Hide' : 'Keys'}
          </Button>
        </div>
        {open && (
          <>
            <p className={styles.note}>
              The game plays the marked pair over the chosen prompt: on rank, a cheer when verified and a groan on a strike; on an estimate, a cheer at 500 points or more and a groan below.
            </p>
            <div className={styles.hosts} role="group" aria-label="Play over">
              {(['rank', 'estimate'] as const).map((h) => (
                <Button
                  key={h}
                  small
                  tone={host === h ? 'phos' : 'pad'}
                  aria-pressed={host === h}
                  onClick={() => {
                    stop();
                    setHost(h);
                  }}
                >
                  {h === 'rank' ? 'Rank guess' : 'Estimate'}
                </Button>
              ))}
            </div>
            {set('Cheers', CHEERS)}
            {set('Groans', GROANS)}
          </>
        )}
        <div className={styles.foot}>
          <p className={styles.now} aria-live="polite">
            {current
              ? `${current.flourish.mood === 'win' ? 'Cheer' : 'Groan'}: ${current.flourish.label}${current.run.length > 1 ? ` (${current.at + 1} / ${current.run.length})` : ''}`
              : 'Pick a key.'}
          </p>
          {current ? (
            <Button small onClick={stop}>
              Stop
            </Button>
          ) : (
            <Button small tone="phos" onClick={() => play([...CHEERS, ...GROANS])}>
              Play all {CHEERS.length + GROANS.length}
            </Button>
          )}
        </div>
      </Panel>
    </>
  );
}
