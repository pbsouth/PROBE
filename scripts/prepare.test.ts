import { describe, expect, it } from 'vitest';
// @ts-expect-error The skill's helper is plain JavaScript with no type declarations.
import { problem, sift } from '../.claude/skills/ideas/prepare.mjs';

// Made-up ideas, so nothing here depends on the catalog or the pile.
const rank = { kind: 'rank', q: 'According to the Test Bureau, the tallest made-up towers', theme: 'records', five: ['Aa', 'Bb', 'Cc', 'Dd', 'Ee'] };
const estimate = { kind: 'estimate', q: 'According to the Test Bureau, how many made-up moons orbit Zog?', theme: 'space', answer: '12 moons' };
const file = (lens: string, value: unknown) => ({ lens, text: typeof value === 'string' ? value : JSON.stringify(value) });

describe('adding a batch of ideas to the pile', () => {
  it('keeps well-formed ideas, under their lens', () => {
    const { ready, dropped, kept } = sift([file('towers', [rank]), file('moons', [estimate])], []);
    expect(ready.map((i: { lens: string; kind: string }) => [i.lens, i.kind])).toEqual([['towers', 'rank'], ['moons', 'estimate']]);
    expect(dropped).toEqual([]);
    expect(kept).toEqual({ towers: 1, moons: 1 });
  });

  it('drops a malformed entry and keeps the rest of the batch', () => {
    const named = { ...rank, five: [{ name: 'Aa' }, 'Bb', 'Cc', 'Dd', 'Ee'] };
    const { ready, dropped } = sift([file('towers', [null, 'text', named, rank]), file('moons', [estimate])], []);
    expect(ready).toHaveLength(2);
    expect(dropped).toHaveLength(3);
    expect(dropped[0]).toMatch(/towers: null.*not an object/);
    expect(dropped[2]).toMatch(/a name is not text/);
  });

  it('drops a file that is not a JSON array and still reads the other files', () => {
    const { ready, dropped, kept } = sift([file('wrapped', { ideas: [rank] }), file('broken', '[{'), file('moons', [estimate])], []);
    expect(ready).toHaveLength(1);
    expect(dropped).toEqual(['wrapped: file is not a JSON array', 'broken: file is not valid JSON']);
    expect(kept).toEqual({ wrapped: 0, broken: 0, moons: 1 });
  });

  it('drops a repeat of an idea kept earlier in the same batch', () => {
    const { ready, dropped } = sift([file('towers', [rank, { ...rank }])], []);
    expect(ready).toHaveLength(1);
    expect(dropped[0]).toMatch(/close to/);
  });

  it('names what is wrong with an idea', () => {
    expect(problem(rank)).toBeNull();
    expect(problem(estimate)).toBeNull();
    expect(problem(undefined)).toBe('not an object');
    expect(problem({ ...rank, five: ['Aa', 'Bb', 'Cc', 'Dd', ' '] })).toBe('a name is not text');
    expect(problem({ ...estimate, answer: undefined })).toBe('no answer');
  });
});
