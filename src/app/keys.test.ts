import { describe, expect, it } from 'vitest';
import { keyAction, type KeyAction, type KeyContext } from './keys';

const base: KeyContext = { key: '', modified: false, inField: false, fieldText: '', dialogOpen: false };
const k = (over: Partial<KeyContext>) => keyAction({ ...base, ...over });

describe('keyAction', () => {
  it.each<[Partial<KeyContext>, KeyAction, string]>([
    [{ key: 'Escape', inField: true }, { type: 'clear' }, 'Escape clears the field'],
    [{ key: 'Escape', fieldText: 'Peru' }, { type: 'clear' }, 'even with focus elsewhere'],
    [{ key: 'Escape' }, null, 'nothing to clear'],
    [{ key: 'Escape', inField: true, dialogOpen: true }, null, 'dialogs own the keyboard'],
    [{ key: 'Escape', inField: true, modified: true }, null, 'shortcuts with modifiers are left alone'],
    [{ key: '3', inField: true }, null, 'digits are just typing: there are no slots to pick'],
  ])('%j -> %j (%s)', (over, expected) => {
    expect(k(over)).toEqual(expected);
  });
});
