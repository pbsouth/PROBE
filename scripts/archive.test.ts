import { describe, expect, it } from 'vitest';
import * as daily from '../src/data/daily';
import * as estimates from '../src/data/estimates';
import * as surveys from '../src/data/surveys';
import * as round from '../src/game/round';
import * as calendar from '../src/game/schedule';
import { parseBundleSchedule, playedRefs, syncArchive } from './archive.mjs';

const game = { daily, calendar, round, surveys, estimates };
const written = (date: string) => [...daily.DAILY[date]!];

describe('the live schedule', () => {
  it('is read out of a built bundle, whatever the quotes', () => {
    const js = 'x={"2026-10-30":[`e238`,`r108`],"2026-10-31":["e213",\'r104\']};';
    expect(parseBundleSchedule(js)).toEqual({ '2026-10-30': ['e238', 'r108'], '2026-10-31': ['e213', 'r104'] });
  });
});

describe('syncArchive', () => {
  const live = { ok: true, dates: { '2026-10-20': written('2026-10-20'), '2026-10-21': written('2026-10-21') } };

  it('records written days from the live site and random draws for the rest', () => {
    const { recorded } = syncArchive({ game, live, today: '2026-10-22', schedule: {}, days: [], dry: true });
    expect(recorded.map((d) => [d.date, d.day, d.source])).toEqual([
      ['2026-10-20', 1, 'written'],
      ['2026-10-21', 2, 'written'],
      ['2026-10-22', 3, 'random draw'],
    ]);
    expect(recorded[0]!.refs).toEqual(written('2026-10-20'));
    expect(recorded[2]!.refs).toHaveLength(7);
    expect(recorded[0]!.prompts[0]).toMatchObject({ ref: recorded[0]!.refs[0], question: expect.any(String) });
  });

  it('skips days already archived', () => {
    const first = syncArchive({ game, live, today: '2026-10-21', schedule: {}, days: [], dry: true });
    const again = syncArchive({ game, live, today: '2026-10-22', schedule: {}, days: first.recorded, dry: true });
    expect(again.recorded.map((d) => d.date)).toEqual(['2026-10-22']);
    expect(playedRefs(first.recorded).size).toBe(14);
  });

  it('corrects a past day that never went live, and leaves the future alone', () => {
    const schedule = { '2026-10-20': written('2026-10-20'), '2026-10-22': ['e1'], '2026-10-30': ['e2'] };
    const { corrected, schedule: next } = syncArchive({ game, live, today: '2026-10-22', schedule, days: [], dry: true });
    expect(corrected).toEqual([{ date: '2026-10-22', was: ['e1'], now: null }]);
    expect(Object.keys(next!)).toEqual(['2026-10-20', '2026-10-30']);
  });

  it('records nothing when the live site cannot be read', () => {
    const result = syncArchive({ game, live: { ok: false, error: 'offline', dates: {} }, today: '2026-10-22', schedule: {}, days: [], dry: true });
    expect(result.recorded).toEqual([]);
    expect(result.error).toMatch(/offline/);
  });
});
