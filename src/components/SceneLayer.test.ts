// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Scene } from '../motion/scene';
import { SceneLayer } from './SceneLayer';

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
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

describe('optional canvas scene', () => {
  it('keeps the page mounted without observers or timers when canvas is unavailable', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const resizeObserver = vi.fn();
    vi.stubGlobal('ResizeObserver', resizeObserver);
    const sceneRef: { current: Scene | null } = { current: null };
    const padRef = { current: null };

    await act(async () => root.render(createElement('div', null,
      createElement(SceneLayer, { seed: 1, sceneRef, padRef }),
      createElement('button', null, 'Begin'),
    )));

    expect(sceneRef.current).toBeNull();
    expect(host.querySelectorAll('canvas')).toHaveLength(2);
    expect(resizeObserver).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('resize'));
    expect(vi.getTimerCount()).toBe(0);
    const button = host.querySelector('button')!;
    button.focus();
    expect(document.activeElement).toBe(button);

    await act(async () => root.render(null));
    expect(sceneRef.current).toBeNull();
    expect(host.children).toHaveLength(0);
  });

  it('propagates unexpected initialization errors instead of hiding them', async () => {
    const failure = new Error('Unexpected scene failure');
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => { throw failure; });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const onError = (event: ErrorEvent) => {
      if (event.error === failure) event.preventDefault();
    };
    window.addEventListener('error', onError);
    try {
      await expect(act(async () => root.render(createElement(SceneLayer, {
        seed: 1,
        sceneRef: { current: null },
        padRef: { current: null },
      })))).rejects.toBe(failure);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      window.removeEventListener('error', onError);
    }
  });
});
