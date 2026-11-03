/**
 * The daily scheduler: lays unplayed prompts out into the days ahead, so
 * every prompt is played once, by everyone, on one date. It runs offline
 * (PROBE Studio's Fill) and its output is committed: days already written never
 * change, and adding prompts only ever fills new days.
 *
 * Every day it writes is three rank prompts and four estimates making a
 * healthy mix (see mixProblems): rank prompts on three different themes, at
 * least five themes in all and none more than twice, something fun, some
 * science and some history or geography, at least one easy prompt and no
 * more than one hard rank prompt. Picks favour the themes with the most
 * prompts left, so the pool runs down evenly, and avoid repeating yesterday's
 * themes. Randomness is seeded by the date, so a run is repeatable.
 */
import { mulberry32, stringSeed } from './random';
import { ESTIMATE_PROMPTS, RANK_PROMPTS } from './round';
import { addDays, isDateKey } from './schedule';
import type { Difficulty, Theme } from './types';

export type Family = 'fun' | 'science' | 'world';

/** The three kinds of subject every day mixes. */
export const THEME_FAMILY: Readonly<Record<Theme, Family>> = {
  culture: 'fun',
  sports: 'fun',
  everyday: 'fun',
  space: 'science',
  science: 'science',
  nature: 'science',
  body: 'science',
  history: 'world',
  geography: 'world',
  records: 'world',
};

export const MIX = {
  /** Different themes a day must touch. */
  minThemes: 5,
  /** Prompts one theme may fill in a day. */
  maxPerTheme: 2,
  /** Hard rank prompts a day may have. */
  maxHardRank: 1,
} as const;

export interface Candidate {
  /** "r12" for survey 12, "e40" for estimate 40. */
  readonly ref: string;
  readonly kind: 'rank' | 'estimate';
  readonly theme: Theme;
  readonly difficulty: Difficulty;
  /** Pulled from rotation: never picked for a new day, though days already written keep it. */
  readonly retired?: boolean;
}

/** Date key ("YYYY-MM-DD") to that day's prompt refs, in play order. */
export type Schedule = Readonly<Record<string, readonly string[]>>;

/** Everything wrong with one day's prompts as a mix, or [] when it is a good one. */
export function mixProblems(day: readonly Candidate[]): string[] {
  const problems: string[] = [];
  const ranks = day.filter((c) => c.kind === 'rank');
  const estimates = day.filter((c) => c.kind === 'estimate');
  if (ranks.length !== RANK_PROMPTS || estimates.length !== ESTIMATE_PROMPTS) {
    problems.push(`needs ${RANK_PROMPTS} rank prompts and ${ESTIMATE_PROMPTS} estimates`);
  }
  if (new Set(day.map((c) => c.ref)).size !== day.length) problems.push('repeats a prompt');
  if (new Set(ranks.map((c) => c.theme)).size !== ranks.length) problems.push('two rank prompts share a theme');
  const perTheme = new Map<Theme, number>();
  for (const c of day) perTheme.set(c.theme, (perTheme.get(c.theme) ?? 0) + 1);
  if (perTheme.size < MIX.minThemes) problems.push(`touches only ${perTheme.size} themes`);
  for (const [theme, n] of perTheme) if (n > MIX.maxPerTheme) problems.push(`has ${n} ${theme} prompts`);
  const families = new Set(day.map((c) => THEME_FAMILY[c.theme]));
  for (const family of ['fun', 'science', 'world'] as const) {
    if (!families.has(family)) problems.push(`has nothing ${family}`);
  }
  if (ranks.filter((c) => c.difficulty === 'hard').length > MIX.maxHardRank) problems.push('has more than one hard rank prompt');
  if (!day.some((c) => c.difficulty === 'easy')) problems.push('has no easy prompt');
  return problems;
}

const ATTEMPTS = 400;
/** Whole fresh plans tried before giving up: a later day can strand prompts an earlier one could have used. */
const RUNS = 40;
const LEVEL: Readonly<Record<Difficulty, number>> = { easy: 0, medium: 1, hard: 2 };

/**
 * One day's seven, chosen from what is left: rank prompts first, then the
 * estimates that round out the mix. Each attempt reshuffles; later attempts
 * stop caring about yesterday's themes. Null if no good mix can be found.
 */
function planDay(date: string, run: number, daysLeft: number, left: readonly Candidate[], recent: readonly (readonly Theme[])[]): Candidate[] | null {
  const rand = mulberry32(stringSeed(run ? `${date}#${run}` : date));
  const remaining = new Map<string, number>();
  for (const c of left) remaining.set(`${c.kind}:${c.theme}`, (remaining.get(`${c.kind}:${c.theme}`) ?? 0) + 1);
  // Only one hard rank prompt fits a day: once they outnumber the days left, every day takes one.
  const hardLeft = left.filter((c) => c.kind === 'rank' && c.difficulty === 'hard').length;
  const needHard = hardLeft >= daysLeft;
  // How pressing a prompt is: what is left of its kind over the room left for it. A rank
  // theme fits once a day and an estimate theme up to twice, so a theme that falls behind
  // (or a pile of hard rank prompts) is taken sooner rather than stranded at the end.
  const urgency = (c: Candidate) =>
    (remaining.get(`${c.kind}:${c.theme}`) ?? 0) / (daysLeft * (c.kind === 'rank' ? 1 : MIX.maxPerTheme)) +
    (c.kind === 'rank' && c.difficulty === 'hard' ? hardLeft / daysLeft : 0);
  const yesterday = new Set(recent[0] ?? []);
  const before = new Set(recent[1] ?? []);

  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const patient = attempt < ATTEMPTS / 2;
    const score = (c: Candidate, today: readonly Candidate[]) => {
      const hasEasy = today.some((t) => t.difficulty === 'easy');
      return (
        2 * urgency(c) +
        rand() * 0.6 -
        (patient && yesterday.has(c.theme) ? 0.4 : 0) -
        (patient && before.has(c.theme) ? 0.2 : 0) -
        (today.some((t) => t.theme === c.theme) ? 0.6 : 0) +
        // One easy prompt a day: welcome the first, hold back the rest for later days.
        (c.difficulty === 'easy' ? (hasEasy ? -0.3 : 0.3) : 0)
      );
    };

    const day: Candidate[] = [];
    const pick = (kind: Candidate['kind'], count: number, fits: (c: Candidate) => boolean) => {
      for (let n = 0; n < count; n++) {
        const options = left.filter((c) => c.kind === kind && !day.includes(c) && fits(c));
        if (!options.length) return false;
        let best = options[0] as Candidate;
        let bestScore = -Infinity;
        for (const c of options) {
          const s = score(c, day);
          if (s > bestScore) [best, bestScore] = [c, s];
        }
        day.push(best);
      }
      return true;
    };
    const themeCount = (theme: Theme) => day.filter((c) => c.theme === theme).length;
    const okRank = (c: Candidate) =>
      themeCount(c.theme) === 0 && (c.difficulty !== 'hard' || day.filter((d) => d.difficulty === 'hard').length < MIX.maxHardRank);
    const okEstimate = (c: Candidate) => themeCount(c.theme) < MIX.maxPerTheme;
    if (needHard && !pick('rank', 1, (c) => c.difficulty === 'hard')) continue;
    if (!pick('rank', RANK_PROMPTS - day.length, okRank) || !pick('estimate', ESTIMATE_PROMPTS, okEstimate)) continue;
    if (mixProblems(day).length === 0) return day;
  }
  return null;
}

/** Estimate, rank, estimate...: the ranks rising easiest to hardest, the estimates as picked. */
function playOrder(day: readonly Candidate[]): string[] {
  const ranks = day.filter((c) => c.kind === 'rank').sort((a, b) => LEVEL[a.difficulty] - LEVEL[b.difficulty]);
  const estimates = day.filter((c) => c.kind === 'estimate');
  const out: string[] = [];
  estimates.forEach((e, i) => {
    out.push(e.ref);
    const r = ranks[i];
    if (r) out.push(r.ref);
  });
  return out;
}

export interface ExtendInput {
  readonly schedule: Schedule;
  readonly pool: readonly Candidate[];
  readonly days: number;
  /** The first date to fill; by default the day after the last one scheduled. */
  readonly from?: string;
  /**
   * Days the unplayed pool is paced over; by default `days`. A one-day run with a
   * longer horizon picks as though more days follow, rather than spending the
   * scarcest prompts (and a hard rank prompt) on the one day.
   */
  readonly horizon?: number;
}

/**
 * New days for the schedule, from the prompts it has not used or retired. Returns
 * only the added days; existing ones are never touched. Throws when the pool
 * cannot fill a day with a good mix, naming what is left.
 */
export function extendSchedule({ schedule, pool, days, from, horizon = days }: ExtendInput): Record<string, string[]> {
  if (!Number.isInteger(days) || days < 1) throw new Error('schedule: days must be a whole number above 0');
  if (!Number.isInteger(horizon) || horizon < days) throw new Error('schedule: horizon must be a whole number of at least days');
  if (from !== undefined && !isDateKey(from)) throw new Error('schedule: from must be a valid date (YYYY-MM-DD)');
  const dates = Object.keys(schedule).sort();
  const last = dates.at(-1);
  const date = from ?? (last ? addDays(last, 1) : undefined);
  if (!date) throw new Error('schedule: nothing scheduled yet, so give a start date');
  const end = addDays(date, days - 1);
  const overlap = dates.find((written) => written >= date && written <= end);
  if (overlap) throw new Error(`schedule: ${overlap} is already scheduled`);

  const byRef = new Map(pool.map((c) => [c.ref, c]));
  const used = new Set(Object.values(schedule).flat());
  const left = pool.filter((c) => !used.has(c.ref) && !c.retired);
  const themesOn = (refs: readonly string[] | undefined) => (refs ?? []).flatMap((r) => byRef.get(r)?.theme ?? []);
  const recent: Theme[][] = [themesOn(schedule[addDays(date, -1)]), themesOn(schedule[addDays(date, -2)])];

  const firstRecent = recent.slice();
  const start = date;
  let stuck = { date: start, ranks: 0, estimates: 0 };
  for (let run = 0; run < RUNS; run++) {
    const added: Record<string, string[]> = {};
    let pending = left;
    const lately = firstRecent.slice();
    let day: Candidate[] | null = [];
    let at = start;
    for (let i = 0; i < days && day; i++, at = addDays(at, 1)) {
      day = planDay(at, run, horizon - i, pending, lately);
      if (!day) {
        const ranks = pending.filter((c) => c.kind === 'rank').length;
        if (at > stuck.date || run === 0) stuck = { date: at, ranks, estimates: pending.length - ranks };
        break;
      }
      added[at] = playOrder(day);
      const taken = day;
      pending = pending.filter((c) => !taken.includes(c));
      lately.unshift(day.map((c) => c.theme));
      lately.length = 2;
    }
    if (day) return added;
  }
  throw new Error(
    `schedule: no good mix left for ${stuck.date} (${stuck.ranks} rank prompts and ${stuck.estimates} estimates unplayed). Add prompts and run again.`,
  );
}

export interface SwapInput {
  readonly schedule: Schedule;
  /** Every prompt, retired ones included, so a day holding one can still be described. */
  readonly pool: readonly Candidate[];
  readonly date: string;
  /** The ref to take out of that day. */
  readonly out: string;
  /** The ref to put in; by default an unplayed prompt of the same kind that keeps the mix healthy. */
  readonly replacement?: string;
}

/**
 * One written day with `out` swapped for another prompt in the same slot, the
 * rank prompts re-sorted easiest to hardest. Returns only that day; the caller
 * writes it. A named replacement must be the same kind, in rotation and unused
 * on any written day; mix rules it breaks come back as problems rather than
 * refusals. Throws when nothing fits.
 */
export function swapPrompt({ schedule, pool, date, out, replacement }: SwapInput): { refs: string[]; problems: string[] } {
  const byRef = new Map(pool.map((c) => [c.ref, c]));
  const get = (ref: string) => {
    const c = byRef.get(ref);
    if (!c) throw new Error(`swap: no prompt ${ref}`);
    return c;
  };
  const day = schedule[date];
  if (!day) throw new Error(`swap: ${date} is not written`);
  const slot = day.indexOf(out);
  if (slot === -1) throw new Error(`swap: ${out} is not on ${date}`);
  const leaving = get(out);
  const rest = day.filter((r) => r !== out).map(get);
  const usedOn = new Map(Object.entries(schedule).flatMap(([d, refs]) => refs.map((r) => [r, d] as const)));

  let incoming: Candidate;
  if (replacement !== undefined) {
    incoming = get(replacement);
    const noun = (c: Candidate) => (c.kind === 'rank' ? 'a rank prompt' : 'an estimate');
    if (incoming.kind !== leaving.kind) throw new Error(`swap: ${replacement} is ${noun(incoming)} and ${out} is ${noun(leaving)}`);
    if (incoming.retired) throw new Error(`swap: ${replacement} is retired`);
    const on = usedOn.get(replacement);
    if (on) throw new Error(`swap: ${replacement} is already on ${on}`);
  } else {
    const options = pool.filter(
      (c) => c.kind === leaving.kind && !c.retired && !usedOn.has(c.ref) && mixProblems([...rest, c]).length === 0,
    );
    if (!options.length) throw new Error(`swap: no unplayed ${leaving.kind} prompt keeps ${date} a healthy mix. Add prompts or name one.`);
    const rand = mulberry32(stringSeed(`${date}:${out}`));
    incoming = options[Math.floor(rand() * options.length)] as Candidate;
  }

  const refs = day.map((r, i) => (i === slot ? incoming.ref : r));
  if (incoming.kind === 'rank') {
    const slots = refs.flatMap((r, i) => (get(r).kind === 'rank' ? [i] : []));
    const ranks = slots.map((i) => get(refs[i] as string)).sort((a, b) => LEVEL[a.difficulty] - LEVEL[b.difficulty]);
    slots.forEach((i, n) => (refs[i] = (ranks[n] as Candidate).ref));
  }
  return { refs, problems: mixProblems(refs.map(get)) };
}
