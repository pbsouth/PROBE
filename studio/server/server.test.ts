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
import { createStudio } from './studio.mjs';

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

  it('refuses a day holding a prompt that was never approved', async () => {
    const unplayed: { ref: string; kind: string; review: string }[] = await studio.reviewQueue();
    const pending = (kind: string, n: number) => unplayed.filter((p) => p.kind === kind && p.review === 'pending').slice(0, n).map((p) => p.ref);
    const [r1, r2, r3] = pending('rank', 3);
    const [e1, e2, e3, e4] = pending('estimate', 4);
    await expect(studio.saveDays({ '2026-11-05': [e1, r1, e2, r2, e3, r3, e4] })).rejects.toThrow(/not been approved/);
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

  it('flags a question over the limit and a broken slider', async () => {
    const ref = 'e1';
    const { problems } = await studio.checkDraft(ref, { ...estimates.ESTIMATES[0], question: 'x'.repeat(80), min: 200, max: 100 });
    expect(problems.join(' ')).toMatch(/80 characters/);
    expect(problems.join(' ')).toMatch(/Slider/);
  });
});
