// @vitest-environment jsdom
import { act, createElement, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDayRollover } from './useDayRollover';

let root: Root;
let host: HTMLDivElement;

function Probe() {
  return createElement('output', null, String(useDayRollover('2026-10-21')));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 9, 21, 23, 59, 59));
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('useDayRollover lifecycle', () => {
  it('rolls over at local midnight with only one timer in StrictMode', async () => {
    await act(async () => root.render(createElement(StrictMode, null, createElement(Probe))));
    expect(host.textContent).toBe('false');
    expect(vi.getTimerCount()).toBe(1);
    await act(async () => vi.advanceTimersByTime(1250));
    expect(host.textContent).toBe('true');
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['focus', 'pageshow', 'visibilitychange'])('catches up on %s after a suspended timer', async (event) => {
    await act(async () => root.render(createElement(Probe)));
    vi.setSystemTime(new Date(2026, 9, 22, 8));
    await act(async () => (event === 'visibilitychange' ? document : window).dispatchEvent(new Event(event)));
    expect(host.textContent).toBe('true');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('removes its timer and event listeners on unmount', async () => {
    const removeWindow = vi.spyOn(window, 'removeEventListener');
    const removeDocument = vi.spyOn(document, 'removeEventListener');
    await act(async () => root.render(createElement(Probe)));
    await act(async () => root.unmount());
    expect(vi.getTimerCount()).toBe(0);
    expect(removeWindow).toHaveBeenCalledWith('focus', expect.any(Function));
    expect(removeWindow).toHaveBeenCalledWith('pageshow', expect.any(Function));
    expect(removeDocument).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
    removeWindow.mockRestore();
    removeDocument.mockRestore();
    root = createRoot(host);
  });
});
