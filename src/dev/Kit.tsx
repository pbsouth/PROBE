import { useState, type ReactNode } from 'react';
import { ScoreDistribution } from '../components/ScoreDistribution';
import { Button } from '../ui/Button';
import { Field } from '../ui/Field';
import { Lamp, type LampState, type LampTone } from '../ui/Lamp';
import { Panel, type PanelTone } from '../ui/Panel';
import { PixelIcon, PixelText } from '../ui/PixelArt';
import { Stamp } from '../ui/Stamp';
import { ICONS, type IconName } from '../ui/icons';
import styles from './Kit.module.css';

const UNITS = [2, 3, 4] as const;
const PANEL_TONES: PanelTone[] = ['raised', 'casing', 'sunken', 'plate'];
const LAMP_TONES: LampTone[] = ['phos', 'scan', 'warn', 'ok', 'rare'];
const LAMP_STATES: LampState[] = ['lit', 'dim', 'dead'];
const FORCED = ['idle', 'hover', 'focus', 'pressed'] as const;
const SWATCHES = [
  'void-0', 'void-1', 'void-2', 'void-3',
  'pad-edge', 'pad-lo', 'pad', 'pad-hi', 'pad-hi-2', 'pad-hi-3',
  'screen-lo', 'screen', 'screen-hi',
  'ink-bright', 'ink', 'ink-dim', 'ink-faint',
  'phos', 'phos-soft', 'scan', 'scan-soft', 'warn', 'warn-soft', 'ok', 'ok-soft', 'rare', 'rare-soft',
];

/** A review fixture for the chart's drawing only; the game shows recorded rounds. */
const SAMPLE_COUNTS = { 400: 2, 1250: 5, 1900: 9, 2350: 14, 2800: 21, 3300: 17, 3700: 12, 4100: 8, 4650: 4, 5200: 2, 6900: 1 };

/** Dev-only review sheet: every primitive, in every state, at every unit. */
export function Kit() {
  const [live, setLive] = useState('');
  return (
    <div className={styles.kit}>
      <header className={styles.top}>
        <PixelText text="PROBE KIT" scale={2} shadow className={styles.mark} />
        <p>Every primitive in every state, pinned to each pixel unit. The live unit at this width is marked.</p>
      </header>

      <Group title="Palette">
        <div className={styles.swatches}>
          {SWATCHES.map((name) => (
            <div key={name} className={styles.swatch}>
              <span style={{ background: `var(--${name})` }} />
              {name}
            </div>
          ))}
        </div>
      </Group>

      {UNITS.map((unit) => (
        <section key={unit} data-px={unit} className={styles.unit}>
          <h2 className={styles.unitTitle}>
            Unit {unit}px <span className={styles.liveMark} data-unit={unit}>live</span>
          </h2>

          <Group title="Type">
            <p className={styles.uiSample}>Earth survey // form 0012 // strikes 2 of 3</p>
            <p className={styles.uiSample}>Tiny5 lower case for odd jobs: km2, 1,104,300</p>
            <p className={styles.textSample}>Biggest countries</p>
            <p className={styles.textSample}>Democratic Republic of the Congo</p>
            <p className={styles.textSample}>0123456789 Sao Paulo, Cote d'Ivoire</p>
          </Group>

          <Group title="Panel">
            {PANEL_TONES.map((tone) => (
              <Sample key={tone} label={tone}>
                <Panel tone={tone} className={styles.panelSample} />
              </Sample>
            ))}
          </Group>

          {(['pad', 'phos'] as const).map((tone) => (
            <Group key={tone} title={`Button ${tone}`}>
              {FORCED.map((state) => (
                <Sample key={state} label={state} force={state}>
                  <Button tone={tone}>Probe #3</Button>
                </Sample>
              ))}
              <Sample label="disabled">
                <Button tone={tone} disabled>
                  Probe #3
                </Button>
              </Sample>
            </Group>
          ))}

          <Group title="Button icon">
            {(Object.keys(ICONS) as IconName[]).map((name) => (
              <Sample key={name} label={name}>
                <Button icon aria-label={name}>
                  <PixelIcon name={name} />
                </Button>
              </Sample>
            ))}
            <Sample label="pressed" force="pressed">
              <Button icon aria-label="help">
                <PixelIcon name="help" />
              </Button>
            </Sample>
          </Group>

          <Group title="Field">
            <Sample label="empty" wide>
              <Field label="Empty" placeholder="Type a guess" />
            </Sample>
            <Sample label="filled" wide>
              <Field label="Filled" defaultValue="United Kingdom" />
            </Sample>
            <Sample label="focus" wide force="focus">
              <Field label="Focus" defaultValue="Austr" />
            </Sample>
            <Sample label="disabled + reason" wide>
              <Field label="Disabled" disabled reason="Pick a slot first" />
            </Sample>
            <Sample label="live: type here" wide>
              <Field label="Live" value={live} onChange={(e) => setLive(e.target.value)} placeholder="Caret test" />
            </Sample>
          </Group>

          <Group title="Lamp">
            <div className={styles.lampGrid}>
              {LAMP_TONES.map((tone) => (
                <div key={tone} className={styles.lampRow}>
                  <span className={styles.caption}>{tone}</span>
                  {LAMP_STATES.map((state) => (
                    <Lamp key={state} tone={tone} state={state} label={`${tone} ${state}`} />
                  ))}
                  {LAMP_STATES.map((state) => (
                    <Lamp key={`sm-${state}`} tone={tone} state={state} size="sm" />
                  ))}
                </div>
              ))}
            </div>
          </Group>

          <Group title="Stamp">
            <Sample label="locked">
              <Stamp text="Locked" tone="ok" />
            </Sample>
            <Sample label="rank 1">
              <Stamp text="Verified" tone="rare" angle={-4} />
            </Sample>
            <Sample label="scan">
              <Stamp text="Scanning" tone="scan" angle={3} />
            </Sample>
            <Sample label="slashed">
              <Stamp text="Unverified" tone="warn" angle={-5} slashed />
            </Sample>
            <Sample label="outcome x2" wide>
              <Stamp text={"Survey\ncomplete"} tone="ok" angle={-7} size={2} />
            </Sample>
            <Sample label="outcome x2" wide>
              <Stamp text={"Survey\nterminated"} tone="warn" angle={-7} size={2} />
            </Sample>
            <Sample label="outcome x2" wide>
              <Stamp text={"Survey\nabandoned"} tone="ink" angle={-7} size={2} />
            </Sample>
          </Group>

          <Group title="Score chart">
            {[2800, 6900, 400].map((mine) => (
              <Sample key={mine} label={`you ${mine}`} wide>
                <ScoreDistribution scores={{ status: 'ready', counts: SAMPLE_COUNTS }} mine={mine} animate={false} />
              </Sample>
            ))}
          </Group>

          <Group title="Pixel text">
            {[1, 2].map((scale) => (
              <Sample key={scale} label={`x${scale}`}>
                <span className={styles.mark}>
                  <PixelText text="PROBE" scale={scale} shadow />
                </span>
              </Sample>
            ))}
          </Group>
        </section>
      ))}
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className={styles.group}>
      <h3 className={styles.groupTitle}>{title}</h3>
      <div className={styles.row}>{children}</div>
    </div>
  );
}

function Sample({ label, force, wide, children }: { label: string; force?: string; wide?: boolean; children: ReactNode }) {
  return (
    <div className={wide ? styles.sampleWide : styles.sample} data-force={force === 'idle' ? undefined : force}>
      {children}
      <span className={styles.caption}>{label}</span>
    </div>
  );
}
