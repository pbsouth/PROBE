import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as daily from '../src/data/daily';
import * as estimates from '../src/data/estimates';
import * as surveys from '../src/data/surveys';
import * as round from '../src/game/round';
import { askClaude, createLock, ideaForBrief, parseArgs, writeBrief, writeUp } from './writeup.mjs';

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
    repairIdeaDraft: async (_kind: string, d: object) => ({ draft: d, repairs: [] }),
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

describe('the write-up command line', () => {
  it('takes the ideas named, each once, three at a time unless told', () => {
    expect(parseArgs(['a', 'b', 'a'])).toEqual({ ids: ['a', 'b'], parallel: 3 });
    expect(parseArgs(['a', '--parallel', '5', 'b'])).toEqual({ ids: ['a', 'b'], parallel: 5 });
  });

  it.each([['-1'], ['0'], ['0.5'], ['two'], []])('refuses --parallel %s, which would run nothing and report success', (...value) => {
    expect(() => parseArgs(['a', '--parallel', ...value])).toThrow(/whole number/);
  });

  it('needs an idea to be named', () => {
    expect(() => parseArgs(['--parallel', '2'])).toThrow(/Name the kept ideas/);
  });
});

describe('a Claude run', { timeout: 20_000 }, () => {
  const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
  const running = (pid: number) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  /** Run `work` with a made-up `claude` command: a shell script that never reaches the real one. */
  async function withFakeClaude(script: string, work: (dir: string) => Promise<void>) {
    const dir = mkdtempSync(join(tmpdir(), 'fake-claude-'));
    writeFileSync(join(dir, 'claude'), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
    const before = process.env.CLAUDE_BIN;
    process.env.CLAUDE_BIN = join(dir, 'claude');
    try {
      await work(dir);
    } finally {
      if (before === undefined) delete process.env.CLAUDE_BIN;
      else process.env.CLAUDE_BIN = before;
    }
  }

  it('gives the structured answer when no one stops it', async () => {
    await withFakeClaude(`echo '{"structured_output":{"ok":true}}'`, async () => {
      expect(await askClaude('anything', {}, 'write-up', { signal: new AbortController().signal })).toEqual({ ok: true });
      expect(await askClaude('anything', {})).toEqual({ ok: true });
    });
  });

  it('ends its child process when the caller stops it', async () => {
    await withFakeClaude('echo $$ > "$(dirname "$0")/pid"\nexec sleep 30', async (dir) => {
      const stop = new AbortController();
      const stopped = expect(askClaude('anything', {}, 'write-up', { signal: stop.signal })).rejects.toThrow('write-up: stopped');
      const pidFile = join(dir, 'pid');
      while (!existsSync(pidFile) || !readFileSync(pidFile, 'utf8').trim()) await pause(20);
      const pid = Number(readFileSync(pidFile, 'utf8'));
      expect(running(pid)).toBe(true);
      stop.abort();
      await stopped;
      for (let i = 0; i < 100 && running(pid); i++) await pause(20);
      expect(running(pid)).toBe(false);
    });
  });
});
