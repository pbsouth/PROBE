import { forwardRef } from 'react';
import type { EstimateView, HintView } from '../app/selectors';
import { formatNumber } from '../game/round';
import { Button } from '../ui/Button';
import { Field } from '../ui/Field';
import { Slider } from '../ui/Slider';
import { HintLine } from './HintLine';
import styles from './EstimatePanel.module.css';
import { QuestionHead } from './QuestionHead';

export interface EstimateGlassProps {
  view: EstimateView;
  /** The slider moved to `t` (0-1). */
  onSlide: (t: number) => void;
}

/** On the glass: the question, its unit, a big readout and the log-scale slider. */
export function EstimateGlass({ view, onSlide }: EstimateGlassProps) {
  const readout = view.value === null ? '--' : formatNumber(view.value);
  return (
    <div className={styles.estimate} data-estimate>
      <QuestionHead question={view.question} qualifier={view.qualifier} />
      <p className={styles.unit}>In {view.unit}</p>
      <p className={styles.readout} aria-hidden="true" data-estimate-readout>
        {readout}
      </p>
      <Slider
        value={view.position}
        onChange={onSlide}
        label={`Estimate, in ${view.unit}`}
        valueText={view.value === null ? 'No estimate yet' : `${readout} ${view.unit}`}
        disabled={!view.enabled}
        marks={view.marks}
      />
      <p className={styles.ends} aria-hidden="true">
        <span>{view.minLabel}</span>
        <span>{view.maxLabel}</span>
      </p>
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
          if (view.enabled) onSubmit();
        }}
        data-guess
      >
        <Field
          ref={ref}
          label={`Estimate, in ${view.unit}`}
          value={draft}
          onChange={(e) => onDraft(e.target.value)}
          placeholder="Your estimate"
          inputMode="decimal"
          enterKeyHint="go"
          maxLength={24}
          disabled={!view.enabled}
          reason={view.reason ?? undefined}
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
