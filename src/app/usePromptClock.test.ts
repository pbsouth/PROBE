// @vitest-environment jsdom
import { act, createElement, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePromptClock } from './usePromptClock';

let root: Root;
let host: HTMLDivElement;

function Probe({ deadline, promptKey = 0, onExpire }: { deadline: number | null; promptKey?: number; onExpire: () => void }) {
  const seconds = usePromptClock(deadline, 30, promptKey, onExpire);
  return createElement('output', null, seconds);
}

async function render(deadline: number | null, onExpire: () => void, promptKey = 0) {
  await act(async () => root.render(createElement(StrictMode, null, createElement(Probe, { deadline, onExpire, promptKey }))));
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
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

describe('usePromptClock lifecycle', () => {
  it('waits for a deadline, expires once in StrictMode and uses the latest callback', async () => {
    const original = vi.fn();
    const latest = vi.fn();
    await render(null, original);
    expect(host.textContent).toBe('30');
    expect(vi.getTimerCount()).toBe(0);
    await render(1_030_000, original);
    await act(async () => vi.advanceTimersByTime(1000));
    expect(host.textContent).toBe('29');
    await render(1_030_000, latest);
    await act(async () => vi.advanceTimersByTime(40_000));
    expect(host.textContent).toBe('0');
    expect(original).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('holds the closing second and resets for the next prompt without leaving timers', async () => {
    const expire = vi.fn();
    await render(1_030_000, expire);
    await act(async () => vi.advanceTimersByTime(5000));
    await render(null, expire);
    expect(host.textContent).toBe('25');
    expect(vi.getTimerCount()).toBe(0);
    await render(null, expire, 1);
    expect(host.textContent).toBe('30');
    await render(1_035_000, expire, 1);
    await act(async () => root.unmount());
    expect(vi.getTimerCount()).toBe(0);
    await act(async () => vi.advanceTimersByTime(60_000));
    expect(expire).not.toHaveBeenCalled();
    // Leave an empty root for the shared cleanup.
    root = createRoot(host);
  });
});
