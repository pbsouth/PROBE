import { describe, expect, it } from 'vitest';
import { createWriter } from './writer.mjs';

type Idea = { id: string; q: string; kind: string; status: string; failed?: string; decidedAt?: number };

/** A queue over a pretend pile, whose write-ups finish only when the test says so. */
function setup({ paused = false, parallel = 2 } = {}) {
  const pile: Idea[] = ['a', 'b', 'c', 'd'].map((id, n) => ({ id, q: `Question ${id}`, kind: 'estimate', status: 'keep', decidedAt: n }));
  const started: string[] = [];
  const finish = new Map<string, (result: boolean | 'unverified') => void>();
  const failures: Record<string, unknown>[] = [];
  const pauses: boolean[] = [];
  const writer = createWriter({
    studio: {}, game: {}, lock: (task: () => unknown) => Promise.resolve().then(task),
    parallel, paused, grace: 0,
    ideas: () => pile,
    recordFailure: (id: string, fields: Record<string, unknown>) => failures.push({ id, ...fields }),
    onPause: (value: boolean) => pauses.push(value),
    onLanded: async (done: { outcome: string }) => (done.outcome === 'ready' ? { filled: ['2026-11-20'] } : {}),
    run: ({ idea, log, recordFailure }: { idea: Idea; log: (line: string) => void; recordFailure: (id: string, fields: object) => void }) => {
      started.push(idea.id);
      log(`[${idea.id}] WRITING ${idea.q}`);
      return new Promise<boolean | 'unverified'>((resolve) => finish.set(idea.id, (result) => {
        if (result) log(`[${idea.id}] READY e9 ${result === true ? 'PASS' : 'FAIL'} checked`);
        else { log(`[${idea.id}] FAILED no source`); recordFailure(idea.id, { failed: 'no source' }); }
        resolve(result);
      }));
    },
  });
  const settle = () => new Promise((r) => setTimeout(r, 0));
  return { writer, pile, started, finish, failures, pauses, settle };
}

describe('the write-up queue', () => {
  it('writes a few ideas at a time, in the order of the yeses', async () => {
    const { writer, started, finish, settle } = setup();
    writer.resumeKept();
    expect(started).toEqual(['a', 'b']);
    expect(writer.state().waiting).toEqual(['c', 'd']);
    expect(writer.state().active.map((a: { step: string }) => a.step)).toEqual(['WRITING', 'WRITING']);
    finish.get('a')!(true);
    await settle();
    expect(started).toEqual(['a', 'b', 'c']);
    expect(writer.state().recent[0]).toMatchObject({ id: 'a', outcome: 'ready', ref: 'e9', filled: ['2026-11-20'] });
  });

  it('tracks CHECKING and REVIEWING steps emitted by writeUp', async () => {
    const pile: Idea[] = [{ id: 'a', q: 'Question a', kind: 'estimate', status: 'keep', decidedAt: 0 }];
    let stepLog: ((line: string) => void) | null = null;
    let done!: (v: boolean) => void;
    const writer = createWriter({
      studio: {}, game: {}, lock: (task: () => unknown) => Promise.resolve().then(task),
      parallel: 1, paused: false, grace: 0, ideas: () => pile,
      run: ({ idea, log }: { idea: Idea; log: (line: string) => void }) => {
        stepLog = log;
        return new Promise<boolean>((resolve) => { done = resolve; });
      },
    });
    writer.enqueue('a');
    await new Promise((r) => setTimeout(r, 0));
    stepLog!('[a] CHECKING Question a');
    expect(writer.state().active[0]).toMatchObject({ step: 'CHECKING', text: 'Question a' });
    stepLog!('[a] REVIEWING passed');
    expect(writer.state().active[0]).toMatchObject({ step: 'REVIEWING', text: 'passed' });
    stepLog!('[a] READY e9 PASS ok');
    done(true);
    await new Promise((r) => setTimeout(r, 0));
    expect(writer.state().recent[0]).toMatchObject({ id: 'a', outcome: 'ready', ref: 'e9' });
  });

  it('queues an idea once, however often it is asked', () => {
    const { writer, started } = setup({ parallel: 1 });
    writer.enqueue('a');
    writer.enqueue('a');
    writer.enqueue('b');
    writer.enqueue('b');
    expect(started).toEqual(['a']);
    expect(writer.pending()).toEqual(['a', 'b']);
  });

  it('starts nothing while paused, except an idea started by hand', async () => {
    const { writer, started, pauses } = setup({ paused: true });
    writer.resumeKept();
    expect(started).toEqual([]);
    writer.runNow('c');
    expect(started).toEqual(['c']);
    expect(writer.state().waiting).toEqual(['a', 'b', 'd']);
    writer.setPaused(false);
    expect(started).toEqual(['c', 'a']);
    expect(pauses).toEqual([false]);
  });

  it('leaves out an idea taken back before its turn', () => {
    const { writer, pile, started } = setup({ parallel: 1 });
    writer.resumeKept();
    writer.drop('b');
    pile.find((i) => i.id === 'c')!.status = 'nope';
    expect(writer.state().waiting).toEqual(['c', 'd']);
    writer.setPaused(false);
    expect(started).toEqual(['a']);
  });

  it('skips an idea that is no longer kept when its turn comes', async () => {
    const { writer, pile, started, finish, settle } = setup({ parallel: 1 });
    writer.resumeKept();
    pile.find((i) => i.id === 'b')!.status = 'nope';
    finish.get('a')!('unverified');
    await settle();
    expect(started).toEqual(['a', 'c']);
    expect(writer.state().recent[0]).toMatchObject({ id: 'a', outcome: 'unverified' });
  });

  it('records why a write-up failed, but not on an idea undone meanwhile', async () => {
    const { writer, pile, finish, failures, settle } = setup();
    writer.resumeKept();
    pile.find((i) => i.id === 'b')!.status = 'new';
    finish.get('a')!(false);
    finish.get('b')!(false);
    await settle();
    expect(failures).toEqual([{ id: 'a', failed: 'no source' }]);
    expect(writer.state().recent.map((r: { outcome: string }) => r.outcome)).toEqual(['failed', 'failed']);
  });

  it('gives a fresh yes a moment, so an undo costs nothing', async () => {
    const { started, pile } = setup();
    const waits = createWriter({ studio: {}, game: {}, lock: (t: () => unknown) => Promise.resolve().then(t), grace: 20, ideas: () => pile, run: async ({ idea }: { idea: Idea }) => { started.push(idea.id); return true; } });
    waits.enqueue('a');
    waits.enqueue('b');
    waits.drop('a');
    expect(waits.state().waiting).toEqual(['b']);
    await new Promise((r) => setTimeout(r, 40));
    expect(started).toEqual(['b']);
  });
});

describe('what the write-ups use', () => {
  const pile: Idea[] = ['a', 'b', 'c'].map((id, n) => ({ id, q: `Question ${id}`, kind: 'estimate', status: 'keep', decidedAt: n }));
  const base = { studio: {}, game: {}, lock: (task: () => unknown) => Promise.resolve().then(task), grace: 0, ideas: () => pile, usage: () => 'totals' };
  const settle = () => new Promise((r) => setTimeout(r, 0));

  it('adds up each run of a write-up and reports the totals', async () => {
    const writer = createWriter({
      ...base, parallel: 1,
      run: async ({ idea, log, onUsage }: { idea: Idea; log: (line: string) => void; onUsage: (row: object) => void }) => {
        onUsage({ costUsd: 0.21, inputTokens: 9000, outputTokens: 500 });
        onUsage({ costUsd: 0.4, inputTokens: 20_000, outputTokens: 800 });
        log(`[${idea.id}] READY e9 PASS checked`);
        return true;
      },
    });
    writer.enqueue('a');
    await settle();
    expect(writer.state().recent[0]).toMatchObject({ id: 'a', outcome: 'ready', costUsd: 0.61, tokens: 30_300 });
    expect(writer.state().usage).toBe('totals');
  });

  it('pauses itself when Claude is signed out, and leaves the ideas as yeses', async () => {
    const failures: string[] = [];
    const pauses: boolean[] = [];
    const started: string[] = [];
    const writer = createWriter({
      ...base, parallel: 1,
      recordFailure: (id: string) => failures.push(id),
      onPause: (value: boolean) => pauses.push(value),
      run: async ({ idea }: { idea: Idea }) => { started.push(idea.id); throw new Error('write-up: Failed to authenticate: this login reached its time limit'); },
    });
    writer.resumeKept();
    await settle();
    await settle();
    // One try was enough to know: the other two never start.
    expect(started).toEqual(['a']);
    expect(failures).toEqual([]);
    expect(pauses).toEqual([true]);
    expect(writer.state()).toMatchObject({ paused: true, notice: expect.stringMatching(/signed out/) });
    writer.setPaused(false);
    expect(writer.state().notice).toBeNull();
  });
});
