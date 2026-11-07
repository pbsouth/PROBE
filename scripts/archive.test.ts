import { describe, expect, it } from 'vitest';
import * as daily from '../src/data/daily';
import * as estimates from '../src/data/estimates';
import * as surveys from '../src/data/surveys';
import * as round from '../src/game/round';
import * as calendar from '../src/game/schedule';
import { parseBundleSchedule, playedRefs, RESET_REASON, syncArchive } from './archive.mjs';

const game = { daily, calendar, round, surveys, estimates };
// Before the reset of 4 November 2026 every prompt was in rotation, and an unwritten day drew from them.
const before = { ...game, daily: { ...daily, RETIRED: {} } };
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
    const { recorded } = syncArchive({ game: before, live, today: '2026-10-22', schedule: {}, days: [], dry: true });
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
    const first = syncArchive({ game: before, live, today: '2026-10-21', schedule: {}, days: [], dry: true });
    const again = syncArchive({ game: before, live, today: '2026-10-22', schedule: {}, days: first.recorded, dry: true });
    expect(again.recorded.map((d) => d.date)).toEqual(['2026-10-22']);
    expect(playedRefs(first.recorded).size).toBe(14);
  });

  it('corrects a past day to what went live, and leaves today and the future to the editor', () => {
    const schedule = { '2026-10-20': written('2026-10-20'), '2026-10-21': ['e1'], '2026-10-22': ['e2'], '2026-10-30': ['e3'] };
    const { corrected, schedule: next } = syncArchive({ game, live, today: '2026-10-22', schedule, days: [], dry: true });
    expect(corrected).toEqual([{ date: '2026-10-21', was: ['e1'], now: written('2026-10-21') }]);
    expect(next!['2026-10-22']).toEqual(['e2']);
    expect(next!['2026-10-30']).toEqual(['e3']);
  });

  it('keeps the earlier lineup when today changes mid-day', () => {
    const first = syncArchive({ game: before, live: { ok: true, dates: {} }, today: '2026-10-22', schedule: {}, days: [], dry: true });
    const morning = first.recorded.at(-1)!;
    const changed = { ok: true, dates: { '2026-10-22': written('2026-10-22') } };
    const { revised } = syncArchive({ game: before, live: changed, today: '2026-10-22', schedule: {}, days: first.recorded, dry: true });
    expect(revised![0]!.refs).toEqual(written('2026-10-22'));
    expect(revised![0]!.earlier![0]!.refs).toEqual(morning.refs);
    expect(playedRefs(revised).size).toBe(new Set([...morning.refs, ...written('2026-10-22')]).size);
  });

  it('records an unwritten day as closed once the live build closes them', () => {
    const { recorded } = syncArchive({ game, live: { ...live, closes: true }, today: '2026-10-22', schedule: {}, days: [], dry: true });
    expect(recorded.at(-1)).toMatchObject({ date: '2026-10-22', source: 'closed', refs: [], prompts: [] });
  });

  it('draws an unwritten day the way the old live build does: from the prompts the reset retired', () => {
    const { recorded } = syncArchive({ game, live, today: '2026-10-22', schedule: {}, days: [], dry: true });
    const drawn = recorded.at(-1)!;
    expect(drawn).toMatchObject({ date: '2026-10-22', source: 'random draw' });
    // Never a prompt written since the reset: the old build does not have them.
    expect(drawn.refs).toHaveLength(7);
    expect(drawn.refs.every((r: string) => daily.RETIRED[r] === RESET_REASON)).toBe(true);
  });

  it('leaves a day unrecorded when no round can be drawn', () => {
    const empty = { ...game, surveys: { SURVEYS: [] } };
    const { recorded } = syncArchive({ game: empty, live, today: '2026-10-22', schedule: {}, days: [], dry: true });
    expect(recorded.map((d) => d.date)).toEqual(['2026-10-20', '2026-10-21']);
  });

  it('keeps a random draw pinned in schedule.json as players had it', () => {
    const drawn = syncArchive({ game: before, live, today: '2026-10-22', schedule: {}, days: [], dry: true }).recorded;
    const day = drawn.at(-1)!;
    const { corrected } = syncArchive({ game, live, today: '2026-10-23', schedule: { [day.date]: day.refs }, days: drawn, dry: true });
    expect(corrected).toEqual([]);
  });

  it('records nothing when the live site cannot be read', () => {
    const result = syncArchive({ game, live: { ok: false, error: 'offline', dates: {} }, today: '2026-10-22', schedule: {}, days: [], dry: true });
    expect(result.recorded).toEqual([]);
    expect(result.error).toMatch(/offline/);
  });
});
