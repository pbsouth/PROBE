import { describe, expect, it } from 'vitest';
import * as daily from '../src/data/daily';
import * as estimates from '../src/data/estimates';
import * as surveys from '../src/data/surveys';
import * as round from '../src/game/round';
import { planReset } from './reset-to-ideas.mjs';
import { createLock, ideaForBrief, RESET_REASON, writeBrief, writeUp } from './writeup.mjs';

const idea = { id: 'i1', kind: 'estimate', q: 'How tall is Everest?', answer: '8849 m', status: 'keep', note: 'in meters', ts: 1 };
const draft = { ok: true, why: '', kind: 'estimate', prompt: { question: 'How tall is Mount Everest?', answer: 8849 }, nearMisses: [], sources: ['https://example.org/everest'] };

/** A write-up with every outside step faked: Claude, the Studio's saves, the fact check and the idea file. */
function harness({ answers, problems = [[]] as string[][], saveError }: { answers: unknown[]; problems?: string[][]; saveError?: string }) {
  const lines: string[] = [];
  const failures: Record<string, unknown>[] = [];
  const records: Record<string, unknown>[] = [];
  let checks = 0;
  const saved = { id: 999, question: 'How tall is Mount Everest?', answer: 8849, unit: 'meters', min: 1000, max: 30000, decimals: 0 };
  const studio = {
    // The first call only asks for the categories, with an empty draft.
    checkIdeaDraft: async (_kind: string, d: object) => ({ problems: Object.keys(d).length ? problems[Math.min(checks++, problems.length - 1)] ?? [] : [], missingNames: [], categories: ['country'] }),
    createFromIdea: async () => { if (saveError) throw Object.assign(new Error(saveError), { problems: [saveError] }); return { ref: 'e999' }; },
  };
  const game = { load: async () => ({ daily, surveys, round, estimates: { ESTIMATES: [...estimates.ESTIMATES, saved] } }) };
  const queue = [...answers];
  const run = () => writeUp({
    idea, studio, game, lock: createLock(), log: (l: string) => lines.push(l),
    ask: async () => queue.shift(),
    check: async () => ({ verdict: 'pass', summary: 'Matches the survey.', sources: ['https://example.org/check'] }),
    record: (entry: Record<string, unknown>) => records.push(entry),
    recordFailure: (_id: string, fields: Record<string, unknown>) => failures.push(fields),
  });
  return { run, lines, failures, records };
}

describe('writing up an idea', () => {
  it('drafts, saves, then fact-checks it into Ready', async () => {
    const h = harness({ answers: [draft] });
    expect(await h.run()).toBe(true);
    expect(h.lines).toEqual(['[i1] WRITING How tall is Everest?', '[i1] CHECKING e999', '[i1] READY e999 PASS Matches the survey.']);
    expect(h.records[0]).toMatchObject({ ref: 'e999', verdict: 'pass', sources: ['https://example.org/check', 'https://example.org/everest'] });
  });

  it('sends mechanical problems back once for a fix', async () => {
    const h = harness({ answers: [draft, draft], problems: [['The question is 80 characters; the limit is 72.'], []] });
    expect(await h.run()).toBe(true);
    expect(h.lines[1]).toBe('[i1] FIXING The question is 80 characters; the limit is 72.');
  });

  it('leaves the idea kept, with why it failed, when it cannot be written', async () => {
    const h = harness({ answers: [{ ...draft, ok: false, why: 'No source agrees on the order.' }] });
    expect(await h.run()).toBe(false);
    expect(h.lines.at(-1)).toBe('[i1] FAILED No source agrees on the order.');
    expect(h.failures).toEqual([{ failed: 'No source agrees on the order.' }]);
  });

  it('gives up after one fix that still fails', async () => {
    const h = harness({ answers: [draft, draft], problems: [['Slider: too wide.']] });
    expect(await h.run()).toBe(false);
    expect(h.lines.at(-1)).toBe('[i1] FAILED Slider: too wide.');
  });
});

describe('the writer brief', () => {
  it('carries the question but not the draft answer, and skips reset retirements', () => {
    const brief = writeBrief({ idea, categories: ['country', 'river'], existing: ['Biggest countries by land area'], retired: { r1: RESET_REASON, r2: 'Too easy: everyone knows it' } });
    expect(brief).toContain('"q": "How tall is Everest?"');
    expect(brief).not.toContain('8849');
    expect(brief).not.toContain('in meters');
    expect(brief).toContain('country, river');
    expect(brief).toContain('- Biggest countries by land area');
    expect(brief).toContain('- Too easy: everyone knows it');
    expect(brief).not.toContain(RESET_REASON);
    expect(ideaForBrief({ ...idea, kind: 'raw' })).toMatch(/work out the prompt/);
  });
});

describe('the reset', () => {
  it('pins random-draw days up to today and retires every prompt once', () => {
    const days = [
      { date: '2026-11-01', source: 'random draw', refs: ['e1', 'e2', 'e3', 'e4', 'r1', 'r2', 'r3'] },
      { date: '2026-10-31', source: 'written', refs: ['e5', 'e6', 'e7', 'e8', 'r4', 'r5', 'r6'] },
    ];
    const plan = planReset({ schedule: { '2026-10-31': days[1]!.refs }, retired: { r9: 'old' }, days, refs: ['r1', 'r9', 'e1'], today: '2026-11-04' });
    expect(plan.pinned).toEqual(['2026-11-01']);
    expect(plan.schedule['2026-11-01']).toEqual(days[0]!.refs);
    expect(plan.retiring).toEqual(['r1', 'e1']);
    expect(plan.retired).toEqual({ r9: 'old', r1: RESET_REASON, e1: RESET_REASON });
  });
});
