import { describe, expect, it } from 'vitest';
import * as daily from '../src/data/daily';
import * as estimates from '../src/data/estimates';
import * as surveys from '../src/data/surveys';
import * as round from '../src/game/round';
import { createLock, factCheckIssues, fixBrief, ideaForBrief, writeBrief, writeUp } from './writeup.mjs';

const idea = { id: 'i1', kind: 'estimate', q: 'How tall is Everest?', answer: '8849 m', status: 'keep', note: 'in meters', ts: 1 };
const draft = { ok: true, why: '', kind: 'estimate', prompt: { question: 'How tall is Mount Everest?', answer: 8849 }, nearMisses: [], sources: ['https://example.org/everest'] };

/** A write-up with every outside step faked: Claude, the Studio's saves, the fact check and the idea file. */
function harness({
  answers,
  problems = [[]] as string[][],
  reports = [{ verdict: 'pass', summary: 'Matches the survey.', sources: ['https://example.org/check'] }] as any[],
  checkError,
  saveError,
}: {
  answers: unknown[];
  problems?: string[][];
  reports?: any[];
  checkError?: string;
  saveError?: string;
}) {
  const lines: string[] = [];
  const failures: Record<string, unknown>[] = [];
  const records: Record<string, unknown>[] = [];
  const briefs: string[] = [];
  const events: string[] = [];
  let checks = 0;
  let factChecks = 0;
  let saves = 0;
  const saved = { id: 999, question: 'How tall is Mount Everest?', answer: 8849, unit: 'meters', min: 1000, max: 30000, decimals: 0 };
  const studio = {
    // The first call only asks for the categories, with an empty draft.
    checkIdeaDraft: async (_kind: string, d: object) => ({ problems: Object.keys(d).length ? problems[Math.min(checks++, problems.length - 1)] ?? [] : [], missingNames: [], categories: ['country'] }),
    createFromIdea: async () => {
      events.push('save');
      saves += 1;
      if (saveError) throw Object.assign(new Error(saveError), { problems: [saveError] });
      return { ref: 'e999', prompt: saved };
    },
    repairIdeaDraft: async (_kind: string, d: object) => ({ draft: d, repairs: [] }),
  };
  const game = { load: async () => ({ daily, surveys, round, estimates: { ESTIMATES: [...estimates.ESTIMATES, saved] } }) };
  const queue = [...answers];
  const run = () => writeUp({
    idea, studio, game, lock: createLock(), log: (l: string) => lines.push(l),
    ask: async (brief: string) => { events.push('ask'); briefs.push(brief); return queue.shift(); },
    check: async () => {
      events.push('check');
      if (checkError) throw new Error(checkError);
      return reports[Math.min(factChecks++, reports.length - 1)];
    },
    record: (entry: Record<string, unknown>) => records.push(entry),
    recordFailure: (_id: string, fields: Record<string, unknown>) => failures.push(fields),
  });
  return { run, lines, failures, records, briefs, events, saves: () => saves, factChecks: () => factChecks };
}

describe('writing up an idea', () => {
  it('drafts, fact-checks, reviews, then saves into Ready', async () => {
    const h = harness({ answers: [draft] });
    expect(await h.run()).toBe(true);
    expect(h.events).toEqual(['ask', 'check', 'save']);
    expect(h.lines).toEqual([
      '[i1] WRITING How tall is Everest?',
      '[i1] CHECKING How tall is Mount Everest?',
      '[i1] REVIEWING passed',
      '[i1] READY e999 PASS Matches the survey.',
    ]);
    expect(h.records[0]).toMatchObject({ ref: 'e999', verdict: 'pass', sources: ['https://example.org/check', 'https://example.org/everest'] });
  });

  it('sends mechanical problems back for a fix after review, then saves once it passes', async () => {
    const fixed = { ...draft, prompt: { ...draft.prompt, question: 'How tall is Everest?' } };
    const h = harness({ answers: [draft, fixed], problems: [['The question is 80 characters; the limit is 72.'], []] });
    expect(await h.run()).toBe(true);
    expect(h.lines).toContain('[i1] FIXING The question is 80 characters; the limit is 72.');
    expect(h.events).toEqual(['ask', 'check', 'ask', 'check', 'save']);
  });

  it('fixes a slider-only fact-check failure using the suggested bounds before saving', async () => {
    const wide = { ...draft, prompt: { ...draft.prompt, min: 5, max: 120 } };
    const tight = { ...draft, prompt: { ...draft.prompt, min: 5, max: 60 } };
    const failReport = {
      verdict: 'fail',
      answer: { ok: true, note: 'Confirmed.' },
      units: { ok: true, note: 'Fine.' },
      slider: { ok: false, note: '120 is beyond any realistic guess.', suggestion: 'min 5, max 60' },
      summary: 'Lower the slider max to 60.',
      sources: ['https://example.org/a'],
    };
    const passReport = {
      verdict: 'pass',
      answer: { ok: true, note: 'Confirmed.' },
      units: { ok: true, note: 'Fine.' },
      slider: { ok: true, note: 'Realistic bounds.' },
      summary: 'Ready to publish.',
      sources: ['https://example.org/b'],
    };
    const h = harness({ answers: [wide, tight], reports: [failReport, passReport] });
    expect(await h.run()).toBe(true);
    expect(h.briefs[1]).toContain('min 5, max 60');
    expect(h.briefs[1]).toContain('120 is beyond any realistic guess.');
    expect(h.saves()).toBe(1);
    expect(h.factChecks()).toBe(2);
    expect(h.events).toEqual(['ask', 'check', 'ask', 'check', 'save']);
  });

  it('combines mechanical problems and fact-check notes in a single fix brief', () => {
    const fc = factCheckIssues({
      verdict: 'fail',
      answer: { ok: false, note: 'Missing "at launch".', correct: '499 at June launch' },
      units: { ok: false, note: 'Use billion views instead.' },
      slider: { ok: false, note: 'Too high.', suggestion: 'min 5, max 60' },
      summary: 'Needs wording, unit, and slider fixes.',
    }, 'estimate');
    const brief = fixBrief(draft, ['The question is too long.', ...fc.problems], ['Shorten it.', ...fc.advice], {
      report: {
        verdict: 'fail',
        answer: { ok: false, note: 'Missing "at launch".', correct: '499 at June launch' },
        units: { ok: false, note: 'Use billion views instead.' },
        slider: { ok: false, note: 'Too high.', suggestion: 'min 5, max 60' },
        summary: 'Needs wording, unit, and slider fixes.',
      },
    });
    expect(brief).toContain('The question is too long.');
    expect(brief).toContain('Shorten it.');
    expect(brief).toContain('499 at June launch');
    expect(brief).toContain('Use billion views instead.');
    expect(brief).toContain('min 5, max 60');
    expect(brief).toContain('Fact-check report:');
  });

  it('never saves when fact-check fails after two fix rounds', async () => {
    const d1 = { ...draft, prompt: { ...draft.prompt, min: 1, max: 500 } };
    const d2 = { ...draft, prompt: { ...draft.prompt, min: 1, max: 300 } };
    const d3 = { ...draft, prompt: { ...draft.prompt, min: 1, max: 200 } };
    const h = harness({
      answers: [d1, d2, d3],
      reports: [
        { verdict: 'fail', answer: { ok: true, note: '' }, units: { ok: true, note: '' }, slider: { ok: false, note: 'Max 500 is too high.' }, summary: 'Too high.' },
        { verdict: 'fail', answer: { ok: true, note: '' }, units: { ok: true, note: '' }, slider: { ok: false, note: 'Max 300 is too high.' }, summary: 'Still high.' },
        { verdict: 'fail', answer: { ok: true, note: '' }, units: { ok: true, note: '' }, slider: { ok: false, note: 'Max 200 is too high.' }, summary: 'Still high.' },
      ],
    });
    expect(await h.run()).toBe(false);
    expect(h.saves()).toBe(0);
    expect(h.briefs).toHaveLength(3);
    expect(h.lines.at(-1)).toBe('[i1] FAILED Slider: Max 200 is too high.');
    expect(h.failures).toEqual([{ failed: 'Slider: Max 200 is too high.' }]);
  });

  it('never saves when the fact check throws an error', async () => {
    const h = harness({ answers: [draft], checkError: 'timeout' });
    expect(await h.run()).toBe(false);
    expect(h.saves()).toBe(0);
    expect(h.lines.at(-1)).toBe('[i1] FAILED Fact check could not run: timeout');
    expect(h.failures).toEqual([{ failed: 'Fact check could not run: timeout' }]);
  });

  it('leaves the idea kept, with why it failed, when it cannot be written', async () => {
    const h = harness({ answers: [{ ...draft, ok: false, why: 'No source agrees on the order.' }] });
    expect(await h.run()).toBe(false);
    expect(h.saves()).toBe(0);
    expect(h.lines.at(-1)).toBe('[i1] FAILED No source agrees on the order.');
    expect(h.failures).toEqual([{ failed: 'No source agrees on the order.' }]);
  });

  it('gives up immediately when a fix leaves the exact same problems', async () => {
    const h = harness({ answers: [draft, draft], problems: [['Slider: too wide.']] });
    expect(await h.run()).toBe(false);
    expect(h.saves()).toBe(0);
    expect(h.briefs).toHaveLength(2);
    expect(h.lines.at(-1)).toBe('[i1] FAILED Slider: too wide.');
  });
});

describe('the writer brief', () => {
  it('asks the writer to open According to and pin down where, when and inflation', () => {
    const brief = writeBrief({ idea: { id: 'i1', kind: 'estimate', q: 'How tall is Everest?', status: 'keep' }, categories: ['country'], existing: [], retired: {} });
    expect(brief).toMatch(/According to/);
    expect(brief).toMatch(/inflation/);
    expect(brief).toMatch(/80 characters/);
    expect(brief).toMatch(/110 characters/);
  });

  it('tells the writer what the Studio fixes and what it cannot', () => {
    const brief = writeBrief({ idea, categories: ['country'], existing: [], retired: {} });
    expect(brief).toMatch(/opening counts toward/);
    expect(brief).toMatch(/ask for the share that does not/);
    expect(brief).toMatch(/never set ok false over the slider ends/i);
  });

  it('carries the question but not the draft answer, and the reasons prompts were retired', () => {
    const brief = writeBrief({ idea, categories: ['country', 'river'], existing: ['Biggest countries by land area'], retired: { r1: 'rewritten', r2: 'Too easy: everyone knows it' } });
    expect(brief).toContain('"q": "How tall is Everest?"');
    expect(brief).not.toContain('8849');
    expect(brief).not.toContain('in meters');
    expect(brief).toContain('country, river');
    expect(brief).toContain('- Biggest countries by land area');
    expect(brief).toContain('- Too easy: everyone knows it');
    expect(brief).not.toContain('- rewritten');
    expect(ideaForBrief({ ...idea, kind: 'raw' })).toMatch(/work out the prompt/);
  });
});
