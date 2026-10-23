// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STYLESHEET_WAIT, stylesheetsLoaded } from './stylesheets';

let host: HTMLDivElement;

/** A stylesheet link whose `sheet` is set (loaded) or null (still loading, or failed). */
function link(loaded: boolean): HTMLLinkElement {
  const el = document.createElement('link');
  el.rel = 'stylesheet';
  Object.defineProperty(el, 'sheet', { value: loaded ? {} : null });
  host.append(el);
  return el;
}

function track(promise: Promise<void>) {
  const state = { settled: false };
  void promise.then(() => (state.settled = true));
  return state;
}

beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement('div');
  document.body.append(host);
});

afterEach(() => {
  host.remove();
  vi.useRealTimers();
});

describe('waiting for stylesheets before the first render', () => {
  it('settles at once when every stylesheet has already loaded', async () => {
    link(true);
    const wait = track(stylesheetsLoaded(host));
    await vi.advanceTimersByTimeAsync(0);
    expect(wait.settled).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('waits for each stylesheet still loading, whether it loads or fails', async () => {
    const first = link(false);
    const second = link(false);
    const wait = track(stylesheetsLoaded(host));
    first.dispatchEvent(new Event('load'));
    await vi.advanceTimersByTimeAsync(0);
    expect(wait.settled).toBe(false);
    second.dispatchEvent(new Event('error'));
    await vi.advanceTimersByTimeAsync(0);
    expect(wait.settled).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('renders anyway once the wait is over, when a stylesheet failed before the check', async () => {
    link(false);
    const wait = track(stylesheetsLoaded(host));
    await vi.advanceTimersByTimeAsync(STYLESHEET_WAIT - 1);
    expect(wait.settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(wait.settled).toBe(true);
  });
});
