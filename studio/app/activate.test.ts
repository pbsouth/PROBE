import { describe, expect, it, vi } from 'vitest';
import { activate } from './activate';

const key = (k: string) => ({ key: k, preventDefault: vi.fn() });

describe('activate', () => {
  it('makes a row a button that runs on click', () => {
    const run = vi.fn();
    const props = activate(run);
    expect(props.role).toBe('button');
    expect(props.tabIndex).toBe(0);
    props.onClick();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('runs on Enter and on Space, and Space does not scroll the page', () => {
    const run = vi.fn();
    const space = key(' ');
    activate(run).onKeyDown(key('Enter'));
    activate(run).onKeyDown(space);
    expect(run).toHaveBeenCalledTimes(2);
    expect(space.preventDefault).toHaveBeenCalled();
  });

  it('leaves keys pressed on a button inside the row to that button', () => {
    const run = vi.fn();
    const row = {};
    activate(run).onKeyDown({ ...key(' '), target: {}, currentTarget: row });
    expect(run).not.toHaveBeenCalled();
  });

  it('ignores other keys', () => {
    const run = vi.fn();
    activate(run).onKeyDown(key('a'));
    expect(run).not.toHaveBeenCalled();
  });
});
