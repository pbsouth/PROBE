// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { isTextEntry, keyboardOpen } from './useKeyboardViewport';

describe('keyboardOpen', () => {
  it.each([
    [{ editing: true, visible: 420, full: 760 }, true, 'typing with the keyboard over half the screen'],
    [{ editing: true, visible: 700, full: 760 }, false, 'focused, but nothing covers the screen (a hardware keyboard)'],
    [{ editing: false, visible: 420, full: 760 }, false, 'nothing focused: the viewport is just smaller'],
    [{ editing: true, visible: 607, full: 760 }, true, 'just past the threshold'],
    [{ editing: true, visible: 0, full: 760 }, false, 'no reading yet'],
    [{ editing: true, visible: 420, full: 0 }, false, 'no full height known'],
  ])('%j -> %s (%s)', (reading, open) => {
    expect(keyboardOpen(reading)).toBe(open);
  });
});

describe('isTextEntry', () => {
  it('counts fields that bring up a keyboard, and nothing else', () => {
    const text = document.createElement('input');
    const disabled = Object.assign(document.createElement('input'), { disabled: true });
    const range = Object.assign(document.createElement('input'), { type: 'range' });
    const button = document.createElement('button');
    const slider = Object.assign(document.createElement('div'), { tabIndex: 0 });
    expect(isTextEntry(text)).toBe(true);
    expect(isTextEntry(document.createElement('textarea'))).toBe(true);
    expect(isTextEntry(disabled)).toBe(false);
    expect(isTextEntry(range)).toBe(false);
    expect(isTextEntry(button)).toBe(false);
    expect(isTextEntry(slider)).toBe(false);
    expect(isTextEntry(null)).toBe(false);
  });
});
