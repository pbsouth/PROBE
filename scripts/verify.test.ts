import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ESTIMATES } from '../src/test/fixtures';
import { checkBrief, checkState, dropResearchDir, latestChecks, promptHash, readChecks, researchDir, saveCheck, unverified, type CheckReport } from './verify.mjs';

const e1 = ESTIMATES[0]!;
const report = (over: Partial<CheckReport>): CheckReport => ({
  ref: 'e1', hash: promptHash(e1), at: '2026-11-03T10:00:00Z', question: e1.question, verdict: 'pass',
  answer: { ok: true, note: '' }, units: { ok: true, note: '' }, slider: { ok: true, note: '' }, summary: '', sources: [], ...over,
});

describe('fact checks', () => {
  it('ask whether the named source backs the answer and the question pins down inflation', () => {
    const brief = checkBrief('estimate', ESTIMATES[0], []);
    expect(brief).toMatch(/According to/);
    expect(brief).toMatch(/inflation/);
  });

  it('pass a figure only when the named source itself gives it, or reports attribute it to that source', () => {
    const brief = checkBrief('estimate', ESTIMATES[0], []);
    expect(brief).toMatch(/attribute this figure to it/);
    expect(brief).not.toMatch(/between equally reputable sources/);
  });

  it('fingerprint a prompt by its content, not its key order', () => {
    const reordered = Object.fromEntries(Object.entries(e1).reverse());
    expect(promptHash(reordered)).toBe(promptHash(e1));
    expect(promptHash({ ...e1, answer: e1.answer + 1 })).not.toBe(promptHash(e1));
  });

  it('count only the newest check for a prompt', () => {
    const latest = latestChecks([report({ verdict: 'fail' }), report({ at: '2026-11-03T11:00:00Z' })]);
    expect(checkState('e1', e1, latest)).toBe('pass');
  });

  it('go stale when the prompt is edited after its check', () => {
    const latest = latestChecks([report({})]);
    expect(checkState('e1', { ...e1, question: 'Changed?' }, latest)).toBe('stale');
    expect(checkState('e2', ESTIMATES[1], latest)).toBe('none');
  });

  it('list every prompt that would stop a live deploy', () => {
    const latest = latestChecks([report({}), report({ ref: 'e2', hash: promptHash(ESTIMATES[1]), verdict: 'fail' })]);
    const promptOf = (ref: string) => ESTIMATES.find((e) => `e${e.id}` === ref);
    expect(unverified(['e1', 'e2', 'e3'], promptOf, latest)).toEqual([{ ref: 'e2', state: 'fail' }, { ref: 'e3', state: 'none' }]);
  });

  it('are saved as one more line each, so a later fail outranks the pass before it', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'checks-')), 'checks.jsonl');
    saveCheck(report({}), file);
    const first = readFileSync(file, 'utf8');
    saveCheck(report({ at: '2026-11-03T11:00:00Z', verdict: 'fail' }), file);
    expect(readFileSync(file, 'utf8').startsWith(first)).toBe(true);
    expect(readChecks(file)).toHaveLength(2);
    expect(checkState('e1', e1, latestChecks(readChecks(file)))).toBe('fail');
  });
});

describe('the folder a Claude run works in', () => {
  it('is removed after the run, and removing it twice is no error', () => {
    const dir = researchDir();
    expect(existsSync(dir)).toBe(true);
    dropResearchDir(dir);
    expect(existsSync(dir)).toBe(false);
    expect(() => dropResearchDir(dir)).not.toThrow();
  });
});
