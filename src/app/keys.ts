/**
 * Game keys, decided purely so they can be tested:
 *   Escape  clear the field
 * Enter needs no handling here: the guess form submits on its own.
 */

export interface KeyContext {
  readonly key: string;
  readonly modified: boolean;
  /** Focus is in the guess field. */
  readonly inField: boolean;
  readonly fieldText: string;
  readonly dialogOpen: boolean;
}

export type KeyAction = { readonly type: 'clear' } | null;

export function keyAction(k: KeyContext): KeyAction {
  if (k.dialogOpen || k.modified) return null;
  if (k.key === 'Escape' && (k.inField || k.fieldText !== '')) return { type: 'clear' };
  return null;
}
