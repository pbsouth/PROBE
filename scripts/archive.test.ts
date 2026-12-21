import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as round from '../src/game/round';
import * as calendar from '../src/game/schedule';
import { ESTIMATES, SURVEYS } from '../src/test/fixtures';
import { appendJsonl, formatSchedule, parseBundleSchedule, playedRefs, readJsonl, syncArchive, writeJsonl } from './archive.mjs';

/** A game holding only the test prompts, so nothing here depends on the catalog. */
const resolvePrompt = (ref: string) => {
  const id = Number(ref.slice(1));
  if (ref[0] === 'r') return { kind: 'rank', survey: SURVEYS.find((s) => s.id === id)! };
  return { kind: 'estimate', estimate: ESTIMATES.find((e) => e.id === id)! };
};
const game = { daily: { resolvePrompt }, calendar, round };
const DAY1 = ['e1', 'r1', 'e2', 'r2', 'e3', 'r3', 'e4'];
const DAY2 = ['e5', 'r4', 'e6', 'r43', 'e14'];
const DAY3 = ['e14', 'r1', 'e6', 'r2', 'e5', 'r4', 'e1'];

describe('the live schedule', () => {
  it('is read out of a built bundle, whatever the quotes', () => {
    const js = 'x={"2026-10-30":[`e238`,`r108`],"2026-10-31":["e213",\'r104\']};';
    expect(parseBundleSchedule(js)).toEqual({ '2026-10-30': ['e238', 'r108'], '2026-10-31': ['e213', 'r104'] });
  });

  it('is written as an empty object when no day is written', () => {
    expect(formatSchedule({})).toBe('{}\n');
  });
});

describe('a jsonl file', () => {
  it('is written whole, with no temporary file left beside it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'jsonl-'));
    writeJsonl(join(dir, 'rows.jsonl'), [{ a: 1 }, { b: 2 }]);
    expect(readJsonl(join(dir, 'rows.jsonl'))).toEqual([{ a: 1 }, { b: 2 }]);
    expect(readdirSync(dir)).toEqual(['rows.jsonl']);
  });

  it('leaves no temporary file behind when the write fails', () => {
    const dir = mkdtempSync(join(tmpdir(), 'jsonl-'));
    // A folder stands where the file should go, so the rename fails.
    mkdirSync(join(dir, 'rows.jsonl'));
    expect(() => writeJsonl(join(dir, 'rows.jsonl'), [{ a: 1 }])).toThrow();
    expect(readdirSync(dir)).toEqual(['rows.jsonl']);
  });

  it('keeps a temporary file a killed write left in the archive out of git', () => {
    expect(readFileSync(new URL('../.gitignore', import.meta.url), 'utf8').split('\n')).toContain('archive/*.tmp');
  });

  it('takes one more line at its end, and is made when it is missing', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'jsonl-')), 'deep', 'rows.jsonl');
    appendJsonl(file, { a: 1 });
    appendJsonl(file, { b: 2 });
    expect(readFileSync(file, 'utf8')).toBe('{"a":1}\n{"b":2}\n');
  });

  it('starts a new line when the last one was left without its line end', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'jsonl-')), 'rows.jsonl');
    writeFileSync(file, '{"a":1}');
    appendJsonl(file, { b: 2 });
    expect(readJsonl(file)).toEqual([{ a: 1 }, { b: 2 }]);
  });

  it('keeps every line when several processes add to it at once', { timeout: 30_000 }, async () => {
    const file = join(mkdtempSync(join(tmpdir(), 'jsonl-')), 'rows.jsonl');
    const script = `import { appendJsonl } from ${JSON.stringify(new URL('./archive.mjs', import.meta.url).href)};
      for (let n = 0; n < 50; n++) appendJsonl(process.argv[1], { writer: process.argv[2], n });`;
    const writers = ['a', 'b', 'c', 'd'];
    const codes = await Promise.all(writers.map((writer) => new Promise((done) => {
      spawn(process.execPath, ['--input-type=module', '-e', script, file, writer], { stdio: 'ignore' }).on('close', done);
    })));
    expect(codes).toEqual([0, 0, 0, 0]);
    const rows = readJsonl(file);
    for (const writer of writers) expect(rows.filter((row) => row.writer === writer).map((row) => row.n)).toEqual(Array.from({ length: 50 }, (_, n) => n));
  });
});

describe('syncArchive', () => {
  const live = { ok: true, closes: true, dates: { '2026-10-20': DAY1, '2026-10-21': DAY2 } };

  it('records written days from the live site and closed days for the rest', () => {
    const { recorded } = syncArchive({ game, live, today: '2026-10-22', schedule: {}, days: [], dry: true });
    expect(recorded.map((d) => [d.date, d.day, d.source])).toEqual([
      ['2026-10-20', 1, 'written'],
      ['2026-10-21', 2, 'written'],
      ['2026-10-22', 3, 'closed'],
    ]);
    expect(recorded[0]!.refs).toEqual(DAY1);
    expect(recorded[2]).toMatchObject({ refs: [], prompts: [] });
    expect(recorded[0]!.prompts[0]).toMatchObject({ ref: 'e1', question: ESTIMATES[0]!.question });
  });

  it('skips days already archived', () => {
    const first = syncArchive({ game, live, today: '2026-10-21', schedule: {}, days: [], dry: true });
    const again = syncArchive({ game, live, today: '2026-10-22', schedule: {}, days: first.recorded, dry: true });
    expect(again.recorded.map((d) => d.date)).toEqual(['2026-10-22']);
    expect(playedRefs(first.recorded).size).toBe(12);
  });

  it('corrects a past day to what went live, and leaves today and the future to the editor', () => {
    const schedule = { '2026-10-20': DAY1, '2026-10-21': ['e1'], '2026-10-22': ['e2'], '2026-10-30': ['e3'] };
    const { corrected, schedule: next } = syncArchive({ game, live, today: '2026-10-22', schedule, days: [], dry: true });
    expect(corrected).toEqual([{ date: '2026-10-21', was: ['e1'], now: DAY2 }]);
    expect(next!['2026-10-22']).toEqual(['e2']);
    expect(next!['2026-10-30']).toEqual(['e3']);
  });

  it('drops a past day that was written but never went live', () => {
    const { corrected, schedule: next } = syncArchive({ game, live, today: '2026-10-25', schedule: { '2026-10-23': DAY3 }, days: [], dry: true });
    expect(corrected).toEqual([{ date: '2026-10-23', was: DAY3, now: null }]);
    expect(next!['2026-10-23']).toBeUndefined();
  });

  it('keeps the earlier lineup when today changes mid-day', () => {
    const first = syncArchive({ game, live, today: '2026-10-21', schedule: {}, days: [], dry: true });
    const changed = { ...live, dates: { ...live.dates, '2026-10-21': DAY3 } };
    const { revised } = syncArchive({ game, live: changed, today: '2026-10-21', schedule: {}, days: first.recorded, dry: true });
    expect(revised![0]!.refs).toEqual(DAY3);
    expect(revised![0]!.earlier![0]!.refs).toEqual(DAY2);
    expect(playedRefs(revised).size).toBe(new Set([...DAY2, ...DAY3]).size);
  });

  it('leaves an unwritten day unrecorded while the first build is live, since what it served cannot be told', () => {
    const { recorded } = syncArchive({ game, live: { ...live, closes: false }, today: '2026-10-22', schedule: {}, days: [], dry: true });
    expect(recorded.map((d) => d.date)).toEqual(['2026-10-20', '2026-10-21']);
  });

  it('records nothing when the live site cannot be read', () => {
    const result = syncArchive({ game, live: { ok: false, error: 'offline', dates: {} }, today: '2026-10-22', schedule: {}, days: [], dry: true });
    expect(result.recorded).toEqual([]);
    expect(result.error).toMatch(/offline/);
  });
});
