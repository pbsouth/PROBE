import { createServer, request, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as daily from '../../src/data/daily';
import * as estimates from '../../src/data/estimates';
import * as lexicon from '../../src/data/lexicon';
import * as surveys from '../../src/data/surveys';
import * as match from '../../src/game/match';
import * as round from '../../src/game/round';
import * as calendar from '../../src/game/schedule';
import * as scheduler from '../../src/game/scheduler';
import { createHandler } from './index.mjs';
import { bestDay, chooseIdeas, createStudio, playOrder } from './studio.mjs';

const game = { load: async () => ({ daily, estimates, lexicon, surveys, match, round, calendar, scheduler }) };
const offline = async () => ({ ok: false, error: 'offline', dates: {} });
const studio = createStudio({ game, live: offline, clock: () => new Date('2026-11-03T15:00:00-05:00') });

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

describe('Studio edits', () => {
  const day = (date: string) => ({ [date]: ['e1', 'e2', 'e3', 'e4', 'r1', 'r2', 'r3'] });

  it('refuses to change a day that has passed, but lets today through', async () => {
    await expect(studio.saveDays(day('2026-10-25'))).rejects.toThrow(/has passed/);
    // Today gets past the date check and stops at the next rule instead.
    await expect(studio.saveDays({ '2026-11-03': ['e1', 'e2', 'e3', 'r4', 'r1', 'r2', 'r3'] })).rejects.toThrow(/three rank prompts/);
  });

  it('checks only the prompts a day gains', async () => {
    const today = (await studio.overview()).days[0];
    const swapped = [...today.refs].reverse();
    // Rearranging today adds nothing, so its unapproved random-draw prompts do not block it.
    // (Saving would write the schedule, so this stops one rule short: a repeated prompt.)
    await expect(studio.saveDays({ '2026-11-03': [...swapped.slice(0, 6), swapped[0]] })).rejects.toThrow(/same prompt twice/);
  });

  it('refuses a day gaining a prompt that is not in Ready', async () => {
    // Every prompt written before the reset of 4 November 2026 is retired.
    const unplayed = Object.keys(daily.RETIRED).find((r) => !Object.values(daily.DAILY).flat().includes(r))!;
    await expect(studio.saveDays({ '2026-11-05': [unplayed] })).rejects.toThrow(/retired/);
  });

  it('keeps a day under seven prompts as a draft, but no more than 3 rank or 4 estimate', async () => {
    await expect(studio.saveDays({ '2026-11-05': ['r1', 'r2', 'r3', 'r4'] })).rejects.toThrow(/three rank prompts/);
    await expect(studio.saveDays({ '2026-11-05': ['e1', 'e2', 'e3', 'e4', 'e5'] })).rejects.toThrow(/four estimates/);
    await expect(studio.saveDays({ '2026-11-05': ['e1', 'e2', 'e3', 'e4', 'e5', 'e6', 'e7', 'e8'] })).rejects.toThrow(/at most seven/);
  });

  it('refuses a day with the wrong mix of kinds or a played prompt', async () => {
    await expect(studio.saveDays({ '2026-11-05': ['e1', 'e2', 'e3', 'r4', 'r1', 'r2', 'r3'] })).rejects.toThrow(/three rank prompts/);
    const played = daily.DAILY['2026-10-20']!;
    await expect(studio.saveDays({ '2026-11-05': played })).rejects.toThrow(/already been played/);
  });

  it('will not edit a prompt players have seen', async () => {
    const ref = daily.DAILY['2026-10-20']![0]!;
    await expect(studio.savePrompt(ref, {})).rejects.toThrow(/already seen/);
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

  it('shows today as it was pinned, and a later empty day as closed', async () => {
    const o = await studio.overview();
    expect(o.days[0]!.refs).toEqual(daily.DAILY['2026-11-03']);
    expect(o.days.find((d: { date: string }) => d.date === '2026-11-10')?.status).toBe('empty');
  });

  it('refuses a day further ahead than the week', async () => {
    await expect(studio.saveDays({ '2026-11-30': [] })).rejects.toThrow(/days ahead/);
  });

  it('holds a write-up to the rules the tests use: unit, plain text, length under 72', async () => {
    const draft = { question: 'x'.repeat(72), qualifier: 'by mass \u2192 tonnes', answer: 30, decimals: 0, min: 2, max: 400, theme: 'science', difficulty: 'easy', source: 'S', asOf: '2024' };
    const { problems } = await studio.checkIdeaDraft('estimate', draft);
    const all = problems.join(' ');
    expect(all).toMatch(/under 72/);
    expect(all).toMatch(/Add a unit/);
    expect(all).toMatch(/plain text/);
  });

  it('will not move or reopen an idea that is already written up', async () => {
    const { readIdeas } = await import('../../scripts/ideas.mjs');
    const promoted = readIdeas().find((i: { status: string }) => i.status === 'promoted');
    if (promoted) expect(() => studio.decide(promoted.id, { status: 'new' })).toThrow(/already written up/);
    expect(() => studio.decide('anything', { status: 'promoted' })).toThrow(/writing it up/);
  });

  it('flags a question over the limit and a broken slider', async () => {
    const ref = 'e1';
    const { problems } = await studio.checkDraft(ref, { ...estimates.ESTIMATES[0], question: 'x'.repeat(80), min: 200, max: 100 });
    expect(problems.join(' ')).toMatch(/80 characters/);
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

  it('shows the puzzle players are on as today when nothing is written for it', async () => {
    // Offline, like every studio in these tests: a readable live site would let overview() write the archive.
    const later = createStudio({ game, live: offline, clock: () => new Date('2026-11-12T15:00:00-05:00') });
    const overview = await later.overview();
    // 12 November ran as a random draw on the old build: a deploy keeps it, so nothing is closing.
    expect(overview.days[0]).toMatchObject({ date: '2026-11-12', status: 'today' });
    expect(overview.days[0].refs).toHaveLength(7);
    expect(overview.next).toMatchObject({ date: '2026-11-13' });
  });
});
