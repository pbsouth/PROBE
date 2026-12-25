import { forwardRef, useState } from 'react';
import { decadeLabel } from '../app/copy';
import type { EstimateView, HintView } from '../app/selectors';
import { niceNumber, sliderValue } from '../game/round';
import { Button, pressKey } from '../ui/Button';
import { cx } from '../ui/cx';
import { Field } from '../ui/Field';
import { Slider } from '../ui/Slider';
import { HintLine } from './HintLine';
import styles from './EstimatePanel.module.css';
import { QuestionHead } from './QuestionHead';

/** The most characters the big readout fits on a small phone: "2,500,000,000". */
const READOUT_FITS = 13;

export interface EstimateGlassProps {
  view: EstimateView;
  eyebrow?: string;
  /** The slider offered this value: a tidy number, never more precise than the question allows. */
  onSlide: (value: number) => void;
}

/** On the glass: the question, its unit, a big readout and the log-scale slider. */
export function EstimateGlass({ view, eyebrow, onSlide }: EstimateGlassProps) {
  const readout = view.readout ?? '--';
  // Sized by the scale's top end too, so the number does not change size mid-drag.
  const long = Math.max(readout.length, view.maxLabel.length) > READOUT_FITS;
  const valueAt = (t: number) => niceNumber(sliderValue(t, view.min, view.max), view.decimals);
  // The thumb keeps its own place while it is what set the number. Several
  // positions round to one whole number, and an arrow key must still be able
  // to walk past them; typing a number moves the thumb to that number instead.
  const [thumb, setThumb] = useState<number | null>(null);
  const position = thumb !== null && view.value !== null && valueAt(thumb) === view.value ? thumb : view.position;
  return (
    <div className={styles.estimate} data-estimate>
      <QuestionHead question={view.question} eyebrow={eyebrow} />
      <p className={styles.unit}>In {view.unit}</p>
      <p className={cx(styles.readout, long && styles.long)} aria-hidden="true" data-estimate-readout>
        {readout}
      </p>
      <Slider
        value={position}
        onChange={(t) => {
          setThumb(t);
          onSlide(valueAt(t));
        }}
        label={`Estimate, in ${view.unit}`}
        valueText={view.value === null ? 'No estimate yet' : `${readout} ${view.unit}`}
        disabled={!view.enabled}
        marks={view.marks}
        scale={{
          marks: view.marks.map((t) => decadeLabel(10 ** Math.round(Math.log10(sliderValue(t, view.min, view.max))) * view.factor)),
          min: view.minLabel,
          max: view.maxLabel,
          minShort: decadeLabel(view.min * view.factor),
          maxShort: decadeLabel(view.max * view.factor),
        }}
        reveal={view.reveal && { at: view.reveal.at, label: view.reveal.answer, near: view.reveal.near }}
      />
    </div>
  );
}

export interface EstimateDockProps {
  view: EstimateView;
  draft: string;
  hint: HintView;
  seq: number;
  onDraft: (text: string) => void;
  onSubmit: () => void;
}

/** Under the glass: the number field and the key that sends it early. */
export const EstimateDock = forwardRef<HTMLInputElement, EstimateDockProps>(function EstimateDock(
  { view, draft, hint, seq, onDraft, onSubmit },
  ref,
) {
  return (
    <>
      <form
        className={styles.form}
        onSubmit={(e) => {
          e.preventDefault();
          if (!view.enabled) return;
          pressKey(e.currentTarget.querySelector<HTMLElement>('[data-submit]'));
          onSubmit();
        }}
        data-guess
      >
        <Field
          ref={ref}
          label={`Estimate, in ${view.magnitude ? `${view.magnitude} ` : ''}${view.unit}`}
          suffix={view.magnitude}
          value={draft}
          onChange={(e) => onDraft(e.target.value)}
          inputMode={view.decimals === 0 ? 'numeric' : 'decimal'}
          enterKeyHint="go"
          maxLength={24}
          disabled={!view.enabled}
          data-field
        />
        <Button tone="phos" type="submit" disabled={!view.enabled} data-submit>
          Probe
        </Button>
      </form>
      <HintLine view={hint} seq={seq} />
    </>
  );
});
