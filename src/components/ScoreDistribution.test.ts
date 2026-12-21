// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScoreDistribution, type ScoreDistributionProps } from './ScoreDistribution';

let host: HTMLDivElement;
let root: Root;

async function render(props: ScoreDistributionProps) {
  await act(async () => root.render(createElement(ScoreDistribution, props)));
}

const status = () => host.querySelector('[role="status"]')?.textContent ?? '';
const retryButton = () => [...host.querySelectorAll('button')].find((button) => button.textContent === 'Retry');

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  // jsdom has no ResizeObserver; the chart itself is not drawn at zero width.
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('the message above the score chart', () => {
  it('invites a player with no round today to finish one', async () => {
    await render({ scores: { status: 'ready', counts: { 2100: 4 } }, mine: null, onRetry: () => {} });
    expect(status()).toBe('Finish a round to see your place.');
    expect(retryButton()).toBeUndefined();
  });

  it('tells a player whose finished round was not sent that it is not recorded, and offers Retry', async () => {
    const onRetry = vi.fn();
    await render({ scores: { status: 'ready', counts: { 2100: 4 } }, mine: null, pending: true, onRetry });
    expect(status()).toBe('Your score is not recorded yet.');

    await act(async () => retryButton()!.click());
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('says the same when nobody else has a recorded round', async () => {
    await render({ scores: { status: 'ready', counts: {} }, mine: null, pending: true, onRetry: () => {} });
    expect(status()).toBe('Your score is not recorded yet.');
    expect(retryButton()).toBeDefined();
  });

  it('gives the place once the round is recorded', async () => {
    await render({ scores: { status: 'ready', counts: { 1200: 3, 2100: 1 } }, mine: 2100, pending: false, onRetry: () => {} });
    expect(status()).toBe('Better than 100% of other rounds.');
    expect(retryButton()).toBeUndefined();
  });

  it('keeps Retry for a failed read of the scores', async () => {
    await render({ scores: { status: 'error' }, mine: null, pending: true, onRetry: () => {} });
    expect(status()).toBe('Scores unavailable.');
    expect(retryButton()).toBeDefined();
  });
});
