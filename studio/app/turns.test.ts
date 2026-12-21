import { describe, expect, it } from 'vitest';
import { listTurns } from './turns';

describe('listTurns', () => {
  it('takes a read when nothing changed while it was on its way', () => {
    const turns = listTurns();
    const take = turns.read();
    expect(take()).toBe('use');
  });

  it('takes only the newest of two reads, and asks for no further read', () => {
    const turns = listTurns();
    const first = turns.read();
    const second = turns.read();
    expect(first()).toBe('skip');
    expect(second()).toBe('use');
    const saved = turns.change();
    expect(saved()).toBe(false);
  });

  it('drops a read that a change overtook, and asks for a new read when the change is saved', () => {
    const turns = listTurns();
    const take = turns.read();
    const saved = turns.change();
    expect(take()).toBe('skip');
    expect(saved()).toBe(true);
  });

  it('asks for the new read once, after the last of several changes is saved', () => {
    const turns = listTurns();
    const take = turns.read();
    const first = turns.change();
    const second = turns.change();
    expect(take()).toBe('skip');
    expect(first()).toBe(false);
    expect(second()).toBe(true);
    const third = turns.change();
    expect(third()).toBe(false);
  });

  it('drops a read that started while a change was being saved', () => {
    const turns = listTurns();
    const saved = turns.change();
    const take = turns.read();
    expect(take()).toBe('skip');
    expect(saved()).toBe(true);
  });

  it('asks for a new read at once when a read is dropped after the change was saved', () => {
    const turns = listTurns();
    const take = turns.read();
    const saved = turns.change();
    expect(saved()).toBe(false);
    expect(take()).toBe('again');
    expect(turns.read()()).toBe('use');
  });

  it('asks for a new read after a change that was not saved', () => {
    const turns = listTurns();
    const saved = turns.change();
    expect(saved(false)).toBe(true);
  });
});
