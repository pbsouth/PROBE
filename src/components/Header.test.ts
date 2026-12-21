// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Header } from './Header';

let host: HTMLDivElement;
let root: Root;

async function render(inert?: boolean) {
  await act(async () => root.render(createElement(Header, { day: 1, onHowTo: vi.fn(), ...(inert === undefined ? {} : { inert }) })));
  return host.querySelector('header')!;
}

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

describe('a header hidden for the departure', () => {
  it('takes no focus or clicks while inert, and takes them again after', async () => {
    expect((await render()).inert).toBeFalsy();
    expect((await render(true)).inert).toBe(true);
    expect(host.querySelector('[aria-label="How to play"]')).not.toBeNull();
    expect((await render(false)).inert).toBe(false);
  });
});
