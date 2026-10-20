import { describe, expect, it } from 'vitest';
import { keyAction, type KeyAction, type KeyContext } from './keys';

const base: KeyContext = { key: '', modified: false, inField: false, inOtherInput: false, fieldText: '', dialogOpen: false };
const k = (over: Partial<KeyContext>) => keyAction({ ...base, ...over });

describe('keyAction', () => {
  it.each<[Partial<KeyContext>, KeyAction, string]>([
    [{ key: '3' }, { type: 'select', rank: 3 }, 'a digit anywhere selects its slot'],
    [{ key: '5', inField: true }, { type: 'select', rank: 5 }, 'including from an empty field'],
    [{ key: '2', inField: true, fieldText: 'Avatar ' }, null, 'but it is typed into a half-written guess'],
    [{ key: '6' }, null, 'there is no slot 6'],
    [{ key: '1', modified: true }, null, 'shortcuts with modifiers are left alone'],
    [{ key: '1', dialogOpen: true }, null, 'dialogs own the keyboard'],
    [{ key: '1', inOtherInput: true }, null, 'other inputs keep their digits'],
    [{ key: 'Escape', inField: true }, { type: 'clear' }, 'Escape clears the field'],
    [{ key: 'Escape', fieldText: 'Peru' }, { type: 'clear' }, 'even with focus elsewhere'],
    [{ key: 'Escape' }, null, 'nothing to clear'],
    [{ key: 'a', inField: true }, null, 'letters are just typing'],
  ])('%j -> %j (%s)', (over, expected) => {
    expect(k(over)).toEqual(expected);
  });
});
