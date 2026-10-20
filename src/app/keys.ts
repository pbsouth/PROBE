/**
 * Game keys, decided purely so they can be tested:
 *   1-5     select a slot (unless the player is typing digits into a guess)
 *   Escape  clear the guess field
 * Enter needs no handling here: the guess form submits on its own.
 */
import type { Rank } from '../game/types';

export interface KeyContext {
  readonly key: string;
  readonly modified: boolean;
  /** Focus is in the guess field. */
  readonly inField: boolean;
  /** Focus is in some other text input. */
  readonly inOtherInput: boolean;
  readonly fieldText: string;
  readonly dialogOpen: boolean;
}

export type KeyAction = { readonly type: 'select'; readonly rank: Rank } | { readonly type: 'clear' } | null;

export function keyAction(k: KeyContext): KeyAction {
  if (k.dialogOpen || k.modified || k.inOtherInput) return null;
  if (/^[1-5]$/.test(k.key)) {
    // A digit inside a half-typed guess is part of the guess.
    if (k.inField && k.fieldText !== '') return null;
    return { type: 'select', rank: Number(k.key) as Rank };
  }
  if (k.key === 'Escape' && (k.inField || k.fieldText !== '')) return { type: 'clear' };
  return null;
}
