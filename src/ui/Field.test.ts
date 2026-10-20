// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Field } from './Field';

let host: HTMLDivElement;
let root: Root;

async function render(value: string) {
  await act(async () => root.render(createElement(Field, {
    label: 'Your answer',
    value,
    onChange: () => {},
    icon: createElement('span', null, '?'),
    style: { '--px': '2px', fontSize: '28px', fontFamily: 'monospace' } as React.CSSProperties,
  })));
  return host.querySelector('input')!;
}

async function frame() {
  await act(async () => vi.advanceTimersByTime(16));
}

function caret() {
  return host.querySelector<HTMLElement>('.blink');
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => setTimeout(() => callback(0), 16));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    measureText: (text: string) => ({ width: text.length * 10 }),
  } as CanvasRenderingContext2D);
  // Include the field's padding and search icon in its text origin.
  vi.spyOn(HTMLInputElement.prototype, 'offsetLeft', 'get').mockReturnValue(36);
  vi.spyOn(HTMLInputElement.prototype, 'clientWidth', 'get').mockReturnValue(100);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('pixel field caret', () => {
  it('returns to the text origin when React clears a submitted answer without a native event', async () => {
    const input = await render('Russia');
    input.focus();
    input.setSelectionRange(6, 6);
    await frame();
    expect(caret()?.style.transform).toBe('translateX(96px)');

    await render('');

    expect(document.activeElement).toBe(input);
    expect(caret()?.style.transform).toBe('translateX(36px)');
  });

  it('keeps the full caret inside a horizontally scrolled input, clear of the search icon', async () => {
    const input = await render('A'.repeat(20));
    input.focus();
    input.setSelectionRange(20, 20);
    await frame();
    expect(caret()?.style.transform).toBe('translateX(134px)');

    input.scrollLeft = 100;
    input.setSelectionRange(0, 0);
    await frame();
    expect(caret()?.style.transform).toBe('translateX(36px)');
  });

  it('follows a moved cursor and yields to native selections and blur', async () => {
    const input = await render('Russia');
    input.focus();
    input.setSelectionRange(2, 2);
    await frame();
    expect(caret()?.style.transform).toBe('translateX(56px)');

    input.setSelectionRange(1, 4);
    await frame();
    expect(caret()).toBeNull();

    input.setSelectionRange(3, 3);
    await frame();
    expect(caret()?.style.transform).toBe('translateX(66px)');

    input.blur();
    await frame();
    expect(caret()).toBeNull();
  });
});
