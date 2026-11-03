import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { addIdeas, readIdeas, stats, updateIdea } from './ideas.mjs';

const pile = () => join(mkdtempSync(join(tmpdir(), 'ideas-')), 'ideas.jsonl');

describe('the idea pile', () => {
  it('adds ideas with ids, as new', () => {
    const file = pile();
    const [a, b] = addIdeas([{ kind: 'rank', q: 'One', lens: 'test' }, { kind: 'estimate', q: 'Two', lens: 'test' }], file);
    expect(a!.id).not.toBe(b!.id);
    expect(readIdeas(file).map((i) => [i.q, i.status])).toEqual([['One', 'new'], ['Two', 'new']]);
  });

  it('saves a decision and drops emptied fields', () => {
    const file = pile();
    const [a] = addIdeas([{ kind: 'rank', q: 'One', note: 'old' }], file);
    updateIdea(a!.id, { status: 'keep', note: '' }, file);
    const [saved] = readIdeas(file);
    expect(saved!.status).toBe('keep');
    expect(saved).not.toHaveProperty('note');
    expect(stats(readIdeas(file)).keep!.rank).toBe(1);
  });

  it('refuses an unknown status or idea', () => {
    const file = pile();
    const [a] = addIdeas([{ kind: 'rank', q: 'One' }], file);
    expect(() => updateIdea(a!.id, { status: 'maybe' }, file)).toThrow(/unknown status/);
    expect(() => updateIdea('nope', { status: 'keep' }, file)).toThrow(/no idea/);
  });
});
