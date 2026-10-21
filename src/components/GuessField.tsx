import { forwardRef } from 'react';
import type { GuessFieldView } from '../app/selectors';
import { Button, pressKey } from '../ui/Button';
import { Field } from '../ui/Field';
import { PixelIcon } from '../ui/PixelArt';
import styles from './GuessField.module.css';

export interface GuessFieldProps {
  view: GuessFieldView;
  draft: string;
  onDraft: (text: string) => void;
  onSubmit: () => void;
}

/** The rank prompt's one search bar and the key that sends the probe. Enter submits. */
export const GuessField = forwardRef<HTMLInputElement, GuessFieldProps>(function GuessField(
  { view, draft, onDraft, onSubmit },
  ref,
) {
  return (
    <form
      className={styles.form}
      role="search"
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
        label={view.fieldLabel}
        icon={<PixelIcon name="search" />}
        value={draft}
        onChange={(e) => onDraft(e.target.value)}
        disabled={!view.enabled}
        enterKeyHint="search"
        maxLength={60}
        data-field
      />
      <Button tone="phos" type="submit" disabled={!view.enabled} data-submit>
        {view.submitLabel}
      </Button>
    </form>
  );
});
