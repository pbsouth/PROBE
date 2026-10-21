// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Modal } from './Modal';

let host: HTMLDivElement;
let launcher: HTMLButtonElement;
let root: Root;

async function render(onClose = vi.fn()) {
  await act(async () => root.render(createElement(Modal, {
    title: 'Confirm',
    onClose,
    children: createElement('a', { href: '#details' }, 'Details'),
    actions: createElement('div', null,
      createElement('button', { 'data-autofocus': true }, 'Cancel'),
      createElement('button', null, 'Confirm'),
    ),
  })));
  return { dialog: document.querySelector<HTMLElement>('[role="dialog"]')!, onClose };
}

async function key(value: string, shiftKey = false) {
  const event = new KeyboardEvent('keydown', { key: value, shiftKey, bubbles: true, cancelable: true });
  await act(async () => document.dispatchEvent(event));
  return event;
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  launcher = document.createElement('button');
  launcher.textContent = 'Open';
  host = document.createElement('div');
  document.body.append(launcher, host);
  root = createRoot(host);
  launcher.focus();
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  launcher.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a dialog that opens with the page', () => {
  async function opening() {
    await act(async () => root.render(createElement(Modal, {
      title: 'Begin',
      onClose: vi.fn(),
      withPage: true,
      children: 'A visiting alien has a survey',
      actions: createElement('button', { 'data-autofocus': true }, 'OK'),
    })));
    return document.activeElement as HTMLElement;
  }

  it('focuses its key without lighting the ring until another key is used', async () => {
    const ok = await opening();
    expect(ok.textContent).toBe('OK');
    expect(ok.hasAttribute('data-quiet-focus')).toBe(true);
    await key('Enter');
    expect(ok.hasAttribute('data-quiet-focus')).toBe(true);
    await key('Tab');
    expect(ok.hasAttribute('data-quiet-focus')).toBe(false);
  });

  it('rings normally once focus has left and come back', async () => {
    const ok = await opening();
    await act(async () => ok.blur());
    await act(async () => ok.focus());
    expect(ok.hasAttribute('data-quiet-focus')).toBe(false);
  });

  it('leaves dialogs opened later alone', async () => {
    await render();
    expect(document.activeElement?.hasAttribute('data-quiet-focus')).toBe(false);
  });
});

describe('dialog focus and dismissal', () => {
  it('focuses the marked safe action and restores the launcher on close', async () => {
    const { dialog } = await render();
    expect(document.activeElement?.textContent).toBe('Cancel');
    const title = document.getElementById(dialog.getAttribute('aria-labelledby')!);
    expect(title?.textContent).toBe('Confirm');
    expect(dialog.getAttribute('aria-modal')).toBe('true');

    await act(async () => root.render(null));

    expect(document.activeElement).toBe(launcher);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it('wraps Tab and Shift+Tab at the dialog boundaries', async () => {
    const { dialog } = await render();
    const controls = dialog.querySelectorAll<HTMLButtonElement | HTMLAnchorElement>('button, a');
    const head = controls[0]!;
    const tail = controls[controls.length - 1]!;
    tail.focus();
    expect((await key('Tab')).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(head);
    expect((await key('Tab', true)).defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(tail);
    dialog.focus();
    await key('Tab', true);
    expect(document.activeElement).toBe(tail);
  });

  it('uses the latest close callback for Escape and removes its listener on close', async () => {
    const original = vi.fn();
    const latest = vi.fn();
    await render(original);
    await render(latest);
    expect((await key('Escape')).defaultPrevented).toBe(true);
    expect(original).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledTimes(1);
    await act(async () => root.render(null));
    await key('Escape');
    expect(latest).toHaveBeenCalledTimes(1);
  });

  it('closes only when the backdrop itself is pressed', async () => {
    const { dialog, onClose } = await render();
    await act(async () => dialog.dispatchEvent(new Event('pointerdown', { bubbles: true })));
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => dialog.parentElement!.dispatchEvent(new Event('pointerdown', { bubbles: true })));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not restore focus to a launcher removed while the dialog is open', async () => {
    await render();
    launcher.remove();
    const focus = vi.spyOn(launcher, 'focus');
    await act(async () => root.render(null));
    expect(focus).not.toHaveBeenCalled();
  });
});
