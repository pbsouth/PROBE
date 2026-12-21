import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as daily from '../../src/data/daily';
import * as estimates from '../../src/data/estimates';
import * as lexicon from '../../src/data/lexicon';
import * as surveys from '../../src/data/surveys';
import * as match from '../../src/game/match';
import * as round from '../../src/game/round';
import * as calendar from '../../src/game/schedule';
import * as scheduler from '../../src/game/scheduler';
import { ESTIMATES as OLD_ESTIMATES, SURVEYS as OLD_SURVEYS } from '../../src/test/fixtures';
import { playedRefs } from '../../scripts/archive.mjs';
import { createLock } from '../../scripts/writeup.mjs';
import { createHandler, createJobs, startToken } from './index.mjs';
import { bestDay, chooseIdeas, createStudio, decisionPatch, freshId, playOrder, successRates } from './studio.mjs';

const game = { load: async () => ({ daily, estimates, lexicon, surveys, match, round, calendar, scheduler }) };
const offline = async () => ({ ok: false, error: 'offline', dates: {} });
const studio = createStudio({ game, live: offline, clock: () => new Date('2026-11-03T15:00:00-05:00') });
// The catalog as it is, by kind. Most of these prompts have been played.
const E = estimates.ESTIMATES.map((e) => `e${e.id}`);
// r1 was played in October 2026 and later deleted. A game that still holds it shows how a played prompt is treated.
const played = OLD_SURVEYS[0]!;
const gameWithPlayed = {
  load: async () => ({
    estimates, lexicon, match, round, calendar, scheduler,
    surveys: { SURVEYS: [played, ...surveys.SURVEYS] },
    daily: { ...daily, candidates: () => [{ ref: 'r1', kind: 'rank', theme: played.theme, difficulty: played.difficulty }, ...daily.candidates()] },
  }),
};
const studioWithPlayed = createStudio({ game: gameWithPlayed, live: offline, clock: () => new Date('2026-11-03T15:00:00-05:00') });
// Made-up prompts with ids no day holds, so the rules on a day's shape do not depend on the size of the catalog.
const madeRanks = Array.from({ length: 4 }, (_, i) => ({ ...OLD_SURVEYS[0]!, id: 900001 + i }));
const madeEstimates = Array.from({ length: 8 }, (_, i) => ({ ...OLD_ESTIMATES[0]!, id: 900001 + i }));
const MR = madeRanks.map((s) => `r${s.id}`);
const ME = madeEstimates.map((e) => `e${e.id}`);
const gameWithMadeUp = {
  load: async () => ({
    lexicon, match, round, calendar, scheduler,
    surveys: { SURVEYS: madeRanks },
    estimates: { ESTIMATES: madeEstimates },
    daily: {
      ...daily,
      candidates: () => [
        ...madeRanks.map((s) => ({ ref: `r${s.id}`, kind: 'rank', theme: s.theme, difficulty: s.difficulty })),
        ...madeEstimates.map((e) => ({ ref: `e${e.id}`, kind: 'estimate', theme: e.theme, difficulty: e.difficulty })),
      ],
    },
  }),
};
const studioWithMadeUp = createStudio({ game: gameWithMadeUp, live: offline, clock: () => new Date('2026-11-03T15:00:00-05:00') });

describe('the Studio API', () => {
  let server: Server;
  let port = 0;
  const calls: string[] = [];
  const fake = { overview: async () => { calls.push('overview'); return { ok: true }; } };

  beforeAll(async () => {
    const handler = createHandler({ studio: fake, jobs: { start: () => ({}), get: () => null }, token: 'secret', port: () => port });
    server = createServer(handler);
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as { port: number }).port;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  const call = (headers: Record<string, string>) => fetch(`http://127.0.0.1:${port}/api/overview`, { headers });
  // fetch never sends a custom Host header, so a rebinding attack is played with a raw request.
  const callAs = (host: string) => new Promise<number>((resolve, reject) => {
    request({ host: '127.0.0.1', port, path: '/api/overview', headers: { host, 'x-studio-token': 'secret' } }, (res) => { res.resume(); resolve(res.statusCode!); }).on('error', reject).end();
  });

  it('answers with the right token', async () => {
    const res = await call({ 'x-studio-token': 'secret' });
    expect(res.status).toBe(200);
    expect(calls).toEqual(['overview']);
  });

  it('refuses a request without the token', async () => {
    expect((await call({})).status).toBe(401);
    expect((await call({ 'x-studio-token': 'wrong!' })).status).toBe(401);
  });

  it('refuses requests from other sites', async () => {
    expect((await call({ 'x-studio-token': 'secret', origin: 'https://evil.example' })).status).toBe(403);
    expect(await callAs('evil.example')).toBe(403);
    expect(calls).toEqual(['overview']);
  });
});

describe('the write-up queue over the API', () => {
  let server: Server;
  let port = 0;
  const ran: string[] = [];
  const dropped: string[] = [];
  const enqueued: string[] = [];
  const fake = {
    addIdea: (q: string) => ({ id: 'mine', q, status: 'keep' }),
    decide: (id: string, fields: { status: string }) => ({ id, status: fields.status }),
    ideas: () => [],
    pickIdeas: async () => [{ id: 'p1' }, { id: 'p2' }],
  };
  const writer = {
    enqueue: (id: string) => enqueued.push(id), drop: (id: string) => dropped.push(id), runNow: (id: string) => ran.push(id),
    setPaused() {}, pending: () => [], state: () => ({ paused: true, active: [], waiting: ran }),
  };

  beforeAll(async () => {
    server = createServer(createHandler({ studio: fake, jobs: { start: () => ({}), get: () => null, latest: () => null }, token: 'secret', port: () => port, writer }));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as { port: number }).port;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  const send = (method: string, path: string, body?: unknown) => fetch(`http://127.0.0.1:${port}${path}`, {
    method, headers: { 'x-studio-token': 'secret', 'content-type': 'application/json' }, ...(body !== undefined && { body: JSON.stringify(body) }),
  });

  it('starts nothing on a yes, an idea of the editor\'s own, or a picked day', async () => {
    expect((await send('PATCH', '/api/ideas/a', { status: 'keep' })).status).toBe(200);
    expect((await send('POST', '/api/ideas', { q: 'How tall is it?' })).status).toBe(200);
    expect((await send('POST', '/api/ideas/pick')).status).toBe(200);
    expect(enqueued).toEqual([]);
    expect(ran).toEqual([]);
  });

  it('writes up only the ideas the editor picks, in that order', async () => {
    const res = await send('POST', '/api/writer/run', { ids: ['b', 'a'] });
    expect(res.status).toBe(200);
    expect(ran).toEqual(['b', 'a']);
  });

  it('takes a picked idea back out of line, and a no out of the queue', async () => {
    await send('POST', '/api/writer/cancel', { ids: ['a'] });
    await send('PATCH', '/api/ideas/b', { status: 'nope' });
    expect(dropped).toEqual(['a', 'b']);
  });

  it('has no way to switch automatic write-ups on', async () => {
    expect((await send('POST', '/api/writer', { paused: false })).status).toBe(404);
  });
});

describe('saves over the API', () => {
  let server: Server;
  let port = 0;
  let log: string[] = [];
  let release: Record<string, () => void> = {};
  let deploy: { id: string; done: boolean } | null = null;
  let overviewOptions: unknown[] = [];
  // Each save starts, then waits until the test lets it finish.
  const slow = (name: string) => async () => {
    log.push(`${name} starts`);
    await new Promise<void>((resolve) => { release[name] = resolve; });
    log.push(`${name} ends`);
    return {};
  };
  const fake = {
    saveDays: slow('days'), fill: slow('fill'), savePrompt: slow('prompt'),
    overview: async (options: unknown) => { overviewOptions.push(options); return {}; },
  };
  const jobs = {
    start: () => { log.push('deploy starts'); deploy = { id: 'd1', done: false }; return deploy; },
    get: () => null,
    latest: () => deploy,
  };
  const until = async (ready: () => boolean) => { while (!ready()) await new Promise((r) => setTimeout(r, 5)); };
  const pause = () => new Promise((r) => setTimeout(r, 40));
  // Counts the tasks handed to the lock, so a test can wait until a request stands in line.
  let queued = 0;
  const inner = createLock();
  const lock = <T>(task: () => T | Promise<T>) => { queued += 1; return inner(task); };

  beforeAll(async () => {
    server = createServer(createHandler({ studio: fake, jobs, token: 'secret', port: () => port, lock }));
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as { port: number }).port;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));
  beforeEach(() => { log = []; release = {}; deploy = null; overviewOptions = []; queued = 0; });

  const send = (method: string, path: string, body?: unknown) => fetch(`http://127.0.0.1:${port}${path}`, {
    method, headers: { 'x-studio-token': 'secret', 'content-type': 'application/json' }, ...(body !== undefined && { body: JSON.stringify(body) }),
  });

  it('runs one save at a time', async () => {
    const days = send('PUT', '/api/days', { changes: {} });
    await until(() => log.includes('days starts'));
    const fill = send('POST', '/api/fill');
    await pause();
    expect(log).toEqual(['days starts']);
    release.days!();
    await until(() => log.includes('fill starts'));
    release.fill!();
    expect((await days).status).toBe(200);
    expect((await fill).status).toBe(200);
    expect(log).toEqual(['days starts', 'days ends', 'fill starts', 'fill ends']);
  });

  it('starts a deploy after the save in flight, and refuses a save that waited behind it', async () => {
    const days = send('PUT', '/api/days', { changes: {} });
    await until(() => log.includes('days starts'));
    const started = send('POST', '/api/deploy', {});
    // The deploy must stand in line before the late save is sent, or the save would run first.
    await until(() => queued === 2);
    // No deploy runs yet, so this save gets past the first check and waits in line.
    const late = send('PUT', '/api/prompts/e900001', { prompt: {} });
    await until(() => queued === 3);
    expect(log).toEqual(['days starts']);
    release.days!();
    // Whatever stood next in line has started. A late save that ran after all is let go, so a wrong order fails here and does not wait for the timeout.
    await until(() => log.length >= 3);
    release.prompt?.();
    expect((await days).status).toBe(200);
    expect((await started).status).toBe(200);
    expect((await late).status).toBe(409);
    expect(log).toEqual(['days starts', 'days ends', 'deploy starts']);
  });

  it('does not record the archive while a deploy runs', async () => {
    await send('GET', '/api/overview');
    deploy = { id: 'd1', done: false };
    await send('GET', '/api/overview');
    expect(overviewOptions).toEqual([{ refreshLive: false, record: true }, { refreshLive: false, record: false }]);
  });

  it('refuses a body that is not a JSON object', async () => {
    for (const body of [null, [], 'text', 5]) {
      const res = await send('PUT', '/api/days', body);
      expect(res.status).toBe(400);
      expect((await res.json()).error).toMatch(/JSON object/);
    }
    expect(log).toEqual([]);
  });

  it('refuses an empty token or a flag in its place', () => {
    expect(() => startToken('')).toThrow(/--token/);
    expect(() => startToken('--port')).toThrow(/--token/);
    expect(startToken('dev')).toBe('dev');
    expect(startToken(undefined)).toMatch(/^[0-9a-f]{48}$/);
  });
});

describe('server jobs', () => {
  it('stops a running fact check when asked, and says when no job runs', async () => {
    // A stand-in script that would run for a minute, so no real check or deploy starts.
    const dir = mkdtempSync(join(tmpdir(), 'studio-jobs-'));
    const script = join(dir, 'wait.mjs');
    writeFileSync(script, 'setTimeout(() => {}, 60_000);\n');
    try {
      const jobs = createJobs({ scripts: { verify: script, deploy: script } });
      await jobs.idle('verify');
      const job = jobs.start('verify', []);
      expect(() => jobs.start('verify', [])).toThrow(/already running/);
      jobs.stop('verify');
      await jobs.idle('verify');
      expect(job).toMatchObject({ done: true, ok: false });
      // Nothing runs now, so stopping again does nothing.
      jobs.stop('verify');
      jobs.stop('deploy');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('Studio edits', () => {
  it('refuses a week save built on a day that has changed since', async () => {
    // The made-up ref is on no day, so what the caller saw can never match.
    await expect(studioWithMadeUp.saveDays({ '2026-11-05': [] }, { before: { '2026-11-05': [ME[0]] } })).rejects.toMatchObject({ status: 409, message: expect.stringMatching(/changed/) });
  });

  it('needs a reason in words to retire a prompt', async () => {
    await expect(studioWithPlayed.retire('r1', 5)).rejects.toMatchObject({ status: 400, message: expect.stringMatching(/Say why/) });
    await expect(studioWithPlayed.retire('r1', '   ')).rejects.toThrow(/Say why/);
  });

  it('needs a list of names for the lexicon, and words for an idea', async () => {
    await expect(studio.addNames('country', 'France')).rejects.toMatchObject({ status: 400 });
    expect(() => studio.addIdea(5)).toThrow(/Type the idea/);
  });

  it('refuses to change a day that has passed, but lets today through', async () => {
    await expect(studio.saveDays({ '2026-10-25': [] })).rejects.toThrow(/has passed/);
    // Today gets past the date check and stops at the next rule instead.
    await expect(studioWithMadeUp.saveDays({ '2026-11-03': [...ME.slice(0, 3), ...MR.slice(0, 4)] })).rejects.toThrow(/three rank prompts/);
  });

  it('refuses the same prompt twice on a day', async () => {
    await expect(studioWithMadeUp.saveDays({ '2026-11-03': [ME[0], ME[0]] })).rejects.toThrow(/same prompt twice/);
  });

  it('refuses a prompt that no longer exists', async () => {
    // Every prompt from before 24 November 2026 was deleted; the archive still names them.
    await expect(studio.saveDays({ '2026-11-05': ['e1'] })).rejects.toThrow(/does not exist/);
  });

  it('keeps a day under seven prompts as a draft, but no more than 3 rank or 4 estimate', async () => {
    await expect(studioWithMadeUp.saveDays({ '2026-11-05': MR.slice(0, 4) })).rejects.toThrow(/three rank prompts/);
    await expect(studioWithMadeUp.saveDays({ '2026-11-05': ME.slice(0, 5) })).rejects.toThrow(/four estimates/);
    await expect(studioWithMadeUp.saveDays({ '2026-11-05': ME.slice(0, 8) })).rejects.toThrow(/at most seven/);
  });

  it('refuses a day gaining a played prompt, and will not edit one', async () => {
    await expect(studioWithPlayed.saveDays({ '2026-11-05': ['r1'] })).rejects.toThrow(/already been played/);
    await expect(studioWithPlayed.savePrompt('r1', {})).rejects.toThrow(/already seen/);
  });

  it('freshId counts every ref it is given, checks of deleted prompts included', () => {
    expect(freshId('estimate', ['e264', 'e270', 'r191'])).toBe(271);
    expect(freshId('rank', ['e270', 'r191'])).toBe(192);
    expect(freshId('rank', [])).toBe(1);
  });

  it('never gives a new prompt the id of a deleted one', async () => {
    // Fewer rank prompts are in the catalog than have ever existed, so a count would collide.
    const { problems } = await studio.checkIdeaDraft('rank', { question: 'x' });
    expect(problems.join(' ')).not.toMatch(/duplicate id/);
  });

  it('reports the archive, and records nothing while the live site is unreadable', async () => {
    const o = await studio.overview();
    expect(o.archive.days).toBeGreaterThanOrEqual(15);
    expect(o.archive.recorded).toEqual([]);
    expect(o.archive.error).toMatch(/offline/);
  });

  it('checks a write-up draft without saving it, and lists the categories', async () => {
    const { problems, categories } = await studio.checkIdeaDraft('estimate', { question: 'How tall is it?', answer: 10, min: 1, max: 2, unit: 'm', theme: 'science', difficulty: 'easy' });
    expect(problems.join(' ')).toMatch(/source/);
    expect(problems.join(' ')).toMatch(/Slider/);
    expect(categories).toContain('country');
  });

  it('writes up only an idea that is kept', async () => {
    await expect(studio.createFromIdea('no-such-idea', 'rank', {})).rejects.toThrow(/No idea/);
  });

  it('shows a today with nothing written, and a later empty day, as empty', async () => {
    const o = await studio.overview();
    // 3 November ran on the first build, from puzzles since deleted: nothing of it is shown.
    expect(o.days[0]).toMatchObject({ date: '2026-11-03', refs: [], status: 'empty' });
    expect(o.days.find((d: { date: string }) => d.date === '2026-11-10')?.status).toBe('empty');
  });

  it('refuses a day further ahead than the week', async () => {
    await expect(studio.saveDays({ '2026-11-30': [] })).rejects.toThrow(/days ahead/);
  });

  it('holds a write-up to the rules the tests use: unit, plain text, length', async () => {
    const draft = { question: `According to S, ${'x'.repeat(95)}`, qualifier: 'by mass \u2192 tonnes', answer: 30, decimals: 0, min: 2, max: 400, theme: 'science', difficulty: 'easy', source: 'S', asOf: '2024' };
    const { problems } = await studio.checkIdeaDraft('estimate', draft);
    const all = problems.join(' ');
    expect(all).toMatch(/limit is 110/);
    expect(all).toMatch(/Add a unit/);
    expect(all).toMatch(/plain text/);
  });

  it('asks a write-up to open According to', async () => {
    const draft = { question: 'How many saunas are in Finland?', unit: 'saunas', answer: 3000000, decimals: 0, min: 200000, max: 20000000, theme: 'everyday', difficulty: 'medium', source: 'S', asOf: '2024' };
    const { problems } = await studio.checkIdeaDraft('estimate', draft);
    expect(problems.join(' ')).toMatch(/must open "According to/);
  });

  it('asks an unplayed prompt to keep its According to opening when edited', async () => {
    // A made-up prompt with an id no day holds, so it stays unplayed whatever later deploys record.
    const ref = `e${freshId('estimate', [...E, ...playedRefs()])}`;
    const { problems } = await studio.checkDraft(ref, { ...OLD_ESTIMATES[0]!, question: 'How many rotisserie chickens did Costco sell worldwide in fiscal 2025?' });
    expect(problems.join(' ')).toMatch(/must open "According to/);
  });

  it('does not ask a played prompt to open According to', async () => {
    // r1 is the played fixture prompt. Its question does not open "According to".
    expect(playedRefs().has('r1')).toBe(true);
    const { problems } = await studioWithPlayed.checkDraft('r1', { ...played });
    expect(problems.join(' ')).not.toMatch(/According to/);
  });

  it('will not move or reopen an idea that is already written up', async () => {
    const { readIdeas } = await import('../../scripts/ideas.mjs');
    const promoted = readIdeas().find((i: { status: string }) => i.status === 'promoted');
    if (promoted) expect(() => studio.decide(promoted.id, { status: 'new' })).toThrow(/already written up/);
    expect(() => studio.decide('anything', { status: 'promoted' })).toThrow(/writing it up/);
  });

  it('flags a question over the limit and a broken slider', async () => {
    const ref = 'e1';
    const { problems } = await studio.checkDraft(ref, { ...OLD_ESTIMATES[0]!, question: 'x'.repeat(111), min: 200, max: 100 });
    expect(problems.join(' ')).toMatch(/111 characters/);
    expect(problems.join(' ')).toMatch(/Slider/);
  });
});

describe('filling days by itself', () => {
  const c = (ref: string, theme: string, difficulty = 'medium') => ({ ref, kind: ref.startsWith('r') ? 'rank' : 'estimate', theme, difficulty });

  it('plays estimates and ranks in turn, the ranks easiest first', () => {
    const day = [c('r1', 'sports', 'hard'), c('r2', 'space', 'easy'), c('r3', 'history'), c('e1', 'body'), c('e2', 'culture'), c('e3', 'nature'), c('e4', 'records')];
    expect(playOrder(day)).toEqual(['e1', 'r2', 'e2', 'r3', 'e3', 'r1', 'e4']);
  });

  it('takes the best seven there are for a day about to open, and none without enough prompts', () => {
    // Four rank prompts on two themes cannot make a good mix, but they can make the least bad one.
    const left = [c('r1', 'everyday', 'easy'), c('r2', 'everyday'), c('r3', 'everyday'), c('r4', 'sports'), c('e1', 'space'), c('e2', 'history'), c('e3', 'body'), c('e4', 'culture'), c('e5', 'culture')];
    const day = bestDay(left, { mixProblems: scheduler.mixProblems })!;
    expect(day).toHaveLength(7);
    expect(day).toContain('r4');
    expect(new Set(day).size).toBe(7);
    expect(bestDay(left.filter((p) => p.ref !== 'e1' && p.ref !== 'e2'), { mixProblems: scheduler.mixProblems })).toBeNull();
  });

  it('picks ideas on the themes Ready is short of, sure ones first', () => {
    const idea = (id: string, kind: string, theme: string, extra = {}) => ({ id, kind, theme, status: 'new', difficulty: 'medium', ...extra });
    const ideas = [
      idea('a', 'rank', 'everyday'), idea('b', 'rank', 'space'), idea('c', 'rank', 'history', { shaky: true }), idea('d', 'rank', 'history'),
      idea('e', 'estimate', 'body'), idea('f', 'estimate', 'body', { status: 'nope' }), idea('g', 'estimate', 'culture'),
    ];
    const held = [c('r1', 'everyday', 'easy'), c('r2', 'everyday')];
    const picked = chooseIdeas({ ideas, held, want: { rank: 2, estimate: 3 } }).map((i: { id: string }) => i.id);
    // Two rank ideas off the theme Ready already has twice, the unsure one last; only unreviewed estimates.
    expect(picked.slice(0, 2).sort()).toEqual(['b', 'd']);
    expect(picked.slice(2).sort()).toEqual(['e', 'g']);
  });

  it('offers tomorrow as the next open day while the live site cannot be read', async () => {
    // Offline, like every studio in these tests: a readable live site would let overview() write the archive.
    const later = createStudio({ game, live: offline, clock: () => new Date('2026-11-12T15:00:00-05:00') });
    const overview = await later.overview();
    // Today is filled only when the site is known to have nothing written for it.
    expect(overview.days[0]).toMatchObject({ date: '2026-11-12', status: 'empty', refs: [] });
    expect(overview.next).toMatchObject({ date: '2026-11-13' });
  });
});

describe('successRates', () => {
  const ideas = (kind: string, promoted: number, failed: number, failedStatus = 'keep') => [
    ...Array.from({ length: promoted }, (_, i) => ({ id: `${kind}p${i}`, kind, status: 'promoted' })),
    ...Array.from({ length: failed }, (_, i) => ({ id: `${kind}f${i}`, kind, status: failedStatus, failed: 'No source settles it.' })),
  ];

  it('is the share of finished write-ups that became prompts, per kind', () => {
    expect(successRates([...ideas('rank', 10, 10), ...ideas('estimate', 17, 8)])).toEqual({ rank: 0.5, estimate: 0.68 });
  });

  it('counts a failure whether the idea is still kept or was dropped', () => {
    expect(successRates([...ideas('rank', 6, 3), ...ideas('rank', 0, 3, 'nope').map((i) => ({ ...i, id: `${i.id}x` }))]).rank).toBe(0.5);
  });

  it('falls back to 0.7 with fewer than six outcomes, and ignores your own ideas', () => {
    expect(successRates([])).toEqual({ rank: 0.7, estimate: 0.7 });
    expect(successRates([...ideas('rank', 2, 3), ...ideas('raw', 0, 9)])).toEqual({ rank: 0.7, estimate: 0.7 });
  });

  it('never goes below a quarter or above 0.95', () => {
    expect(successRates(ideas('rank', 0, 10)).rank).toBe(0.25);
    expect(successRates(ideas('estimate', 10, 0)).estimate).toBe(0.95);
  });
});

describe('decisionPatch', () => {
  it('keeps why an idea failed when it is dropped', () => {
    expect(decisionPatch({ status: 'nope' }, 5)).toEqual({ status: 'nope', decidedAt: 5, picked: null });
  });

  it('clears the failure on a yes, a fresh try', () => {
    expect(decisionPatch({ status: 'keep' }, 5)).toEqual({ status: 'keep', decidedAt: 5, failed: null, picked: null });
  });

  it('puts an idea back unreviewed without a decision time', () => {
    expect(decisionPatch({ status: 'new' }, 5)).toEqual({ status: 'new', failed: null, picked: null });
  });

  it('needs a yes or a no', () => {
    expect(() => decisionPatch({}, 5)).toThrow('Say yes or no to the idea.');
  });
});
