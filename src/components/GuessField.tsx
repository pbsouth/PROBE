import { forwardRef } from 'react';
import type { GuessFieldView } from '../app/selectors';
import { Button } from '../ui/Button';
import { Field } from '../ui/Field';
import styles from './GuessField.module.css';

export interface GuessFieldProps {
  view: GuessFieldView;
  draft: string;
  onDraft: (text: string) => void;
  onSubmit: () => void;
}

/** The input and the key that sends the probe for the selected rank. Enter submits. */
export const GuessField = forwardRef<HTMLInputElement, GuessFieldProps>(function GuessField(
  { view, draft, onDraft, onSubmit },
  ref,
) {
  return (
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
        label={view.fieldLabel}
        value={draft}
        onChange={(e) => onDraft(e.target.value)}
        placeholder={view.placeholder}
        disabled={!view.enabled}
        reason={view.reason ?? undefined}
        enterKeyHint="go"
        maxLength={60}
        data-field
      />
      <Button tone="phos" type="submit" disabled={!view.enabled} aria-label={view.submitName} data-submit>
        {view.submitLabel}
      </Button>
    </form>
  );
});
