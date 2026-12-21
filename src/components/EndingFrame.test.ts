// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EndingFrame } from './EndingFrame';

let host: HTMLDivElement;
let root: Root;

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

describe("the departure's spoken line", () => {
  it('enters the page as an empty live region, so that its text is a change a screen reader announces', async () => {
    const first = document.createElement('div');
    first.innerHTML = renderToStaticMarkup(createElement(EndingFrame, { onSkip: vi.fn() }));
    expect(first.querySelector('[role="status"]')!.textContent).toBe('');

    await act(async () => root.render(createElement(EndingFrame, { onSkip: vi.fn() })));
    expect(host.querySelector('[role="status"]')!.textContent).toBe('Alien: Thanks!');
  });
});
