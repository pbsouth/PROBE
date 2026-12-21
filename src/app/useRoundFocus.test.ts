// @vitest-environment jsdom
import { act, createElement, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Dialog, Phase } from './reducer';
import { useRoundFocus } from './useRoundFocus';

interface At { phase: Phase; index: number; dialog: Dialog | null }

function Probe(at: At) {
  const app = useRef<HTMLDivElement>(null);
  const pad = useRef<HTMLElement>(null);
  const input = useRef<HTMLInputElement>(null);
  useRoundFocus(at, { app, pad, input });
  return createElement('div', { ref: app },
    createElement('button', { 'data-menu': true }, 'How to play'),
    createElement('section', { ref: pad },
      at.phase === 'ready' && createElement('button', { 'data-begin': true }, 'Begin'),
      at.phase === 'prompt' && createElement('input', { ref: input }),
      at.phase === 'score' && createElement('button', { 'data-continue': true }, 'Continue'),
      at.phase === 'results' && createElement('button', { 'data-share': true }, 'Share'),
    ),
    at.phase === 'finish' && createElement('button', { 'data-ending-skip': true }, 'Skip'),
  );
}

let host: HTMLDivElement;
let root: Root;

async function render(at: At) {
  await act(async () => root.render(createElement(Probe, at)));
}

const focused = () => {
  const el = document.activeElement;
  return el instanceof HTMLInputElement ? 'field' : el?.textContent ?? null;
};
const menu = () => host.querySelector<HTMLElement>('[data-menu]')!;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('focus follows the round', () => {
  it('moves to the one control of each new screen', async () => {
    await render({ phase: 'ready', index: 0, dialog: null });
    expect(focused()).toBe('Begin');
    await render({ phase: 'prompt', index: 0, dialog: null });
    expect(focused()).toBe('field');
    await render({ phase: 'score', index: 0, dialog: null });
    expect(focused()).toBe('Continue');
    await render({ phase: 'finish', index: 6, dialog: null });
    expect(focused()).toBe('Skip');
    await render({ phase: 'results', index: 6, dialog: null });
    expect(focused()).toBe('Share');
  });

  it('moves to the field again for the next prompt', async () => {
    await render({ phase: 'prompt', index: 0, dialog: null });
    menu().focus();
    await render({ phase: 'prompt', index: 1, dialog: null });
    expect(focused()).toBe('field');
  });
});

describe('a dialog over the round', () => {
  it('leaves focus alone while the dialog is open, then moves it to the screen that arrived under it', async () => {
    await render({ phase: 'prompt', index: 0, dialog: null });
    menu().focus();
    await render({ phase: 'prompt', index: 0, dialog: 'howto' });
    await render({ phase: 'ending', index: 0, dialog: 'howto' });
    await render({ phase: 'score', index: 0, dialog: 'howto' });
    expect(focused()).toBe('How to play');

    await render({ phase: 'score', index: 0, dialog: null });
    expect(focused()).toBe('Continue');
  });

  it('does not move focus when the dialog closes over the same screen', async () => {
    await render({ phase: 'score', index: 0, dialog: null });
    menu().focus();
    await render({ phase: 'score', index: 0, dialog: 'howto' });
    await render({ phase: 'score', index: 0, dialog: null });
    expect(focused()).toBe('How to play');
  });
});
