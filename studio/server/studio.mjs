/**
 * PROBE Studio's model of the game: the week ahead, the pool, every prompt and
 * its history, the idea pile, and the edits the app can make. Every read goes
 * back to the files, so the nightly job, Claude and the app never see stale
 * data from one another. Writes go through the same helpers the scripts use.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fetchLive, formatSchedule, playedRefs, readDays, SCHEDULE_FILE, syncArchive } from '../../scripts/archive.mjs';
import { addLexiconNames, writePrompt } from '../../scripts/catalog.mjs';
import { ROOT } from '../../scripts/game.mjs';
import { addIdeas, readIdeas, stats as ideaStats, updateIdea } from '../../scripts/ideas.mjs';
import { HORIZON } from '../../scripts/ship.mjs';
import { checkState, latestChecks } from '../../scripts/verify.mjs';
import { openingProblems, repairOpening, splitAccording } from '../../scripts/according.mjs';
import { approvedRefs, readApprovals, setApproval } from '../../scripts/approvals.mjs';
import { validateSurveys } from '../../scripts/validate-surveys.mjs';
import { findViolations } from '../../scripts/check-emoji.mjs';

const RETIRED_FILE = join(ROOT, 'src/data/retired.json');
/** Days being put together in the Studio: fewer than seven prompts, so not in schedule.json and never shipped. */
export const DRAFTS_FILE = join(ROOT, 'archive/drafts.json');
const readDrafts = () => (existsSync(DRAFTS_FILE) ? JSON.parse(readFileSync(DRAFTS_FILE, 'utf8')) : {});
const writeDrafts = (drafts) => writeFileSync(DRAFTS_FILE, `${JSON.stringify(Object.fromEntries(Object.entries(drafts).sort()), null, 2)}\n`);
const LIVE_TTL_MS = 60_000;
const RANK_MAX = 80;
const ESTIMATE_MAX = 110;
const ASCII = /^[\x20-\x7e]*$/;
/** Units that only come whole (src/data/estimates.test.ts). */
const WHOLE_UNITS = /^(hearts|keys|bones|countries|elements|years|seconds|tonnes|Earths|Earth days|Earth years|teeth|legs|states|symphonies|time zones)$/;
/** Units that stop at 100, so a slider for one never runs past it. */
const PERCENT = /^(percent|per cent|percentage|%)/i;

/** Whether every slider position offers a number the question's decimals allow (src/data/estimates.test.ts). */
function stepsFit(round, { min, max, decimals }) {
  for (let i = 0; i <= round.SLIDER_STEPS; i += 5) {
    const v = round.niceNumber(round.sliderValue(i / round.SLIDER_STEPS, min, max), decimals);
    if (!(v > 0) || Math.round(v * 10 ** decimals) / 10 ** decimals !== v) return false;
  }
  return true;
}

/**
 * Slider ends for an estimate that meet every mechanical rule (scaleProblems,
 * the decimals, a percent's 100): the writer's own when they already do,
 * otherwise the round ends nearest to theirs, or null when none can.
 */
export function fitSlider({ answer, decimals, unit, min, max }, round) {
  if (!(answer > 0) || !Number.isFinite(answer) || !Number.isInteger(decimals) || decimals < 0 || decimals > 3) return null;
  const fits = (lo, hi) => lo >= 10 ** -decimals && !round.scaleProblems({ answer, decimals, min: lo, max: hi }).length && stepsFit(round, { min: lo, max: hi, decimals });
  if (min > 0 && max > min && fits(min, max)) return { min, max };
  const cap = PERCENT.test(unit ?? '') ? 100 : Infinity;
  const widest = decimals === 0 && answer < 100 ? round.SMALL_COUNT_SPAN_MAX : round.SCALE_SPAN_MAX;
  // Every round number (two significant figures at most) from a thousandth of the answer to a thousand times it.
  const top = Math.floor(Math.log10(answer));
  const ends = new Set();
  for (let e = top - 4; e <= top + 4; e++) {
    for (let k = 10; k <= 99; k++) {
      const v = Number((k * 10 ** (e - 1)).toPrecision(2));
      if (v >= 10 ** -decimals && round.roundTo(v, decimals) === v) ends.add(v);
    }
  }
  // Aim for the writer's ends where they are on the right side of the answer, else a high end about 10x the answer.
  const low = min > 0 && min < answer ? min : answer / 5;
  const high = max > answer && max <= cap ? max : Math.min(cap, answer * 10);
  // Ends people say come first: 300 over 150, and 150 over 780.
  const rough = (v) => {
    const lead = Number((v / 10 ** Math.floor(Math.log10(v) + 1e-9)).toPrecision(2));
    return Number.isInteger(lead) ? 0 : Number.isInteger(lead * 2) ? 0.05 : 0.15;
  };
  const far = (a, b) => Math.max(a, b) / Math.min(a, b) >= 1.74;
  // An end the writer got right on its own is their judgement of a fair guess, so moving it costs double.
  const keepLow = ends.has(min) && min < answer && far(min, answer) ? 2 : 1;
  const keepHigh = ends.has(max) && max > answer && max <= cap && far(max, answer) ? 2 : 1;
  const pairs = [];
  for (const lo of ends) {
    if (lo >= answer || lo < answer / 1000 || !far(lo, answer)) continue;
    for (const hi of ends) {
      if (hi <= answer || hi > cap || hi / lo < round.SCALE_SPAN_MIN || hi / lo > widest || !far(hi, answer)) continue;
      // The cheap parts of scaleProblems first, so only likely pairs pay for the full check.
      const t = Math.log(answer / lo) / Math.log(hi / lo);
      if (t < round.ANSWER_EDGE || t > 1 - round.ANSWER_EDGE || !far(Math.sqrt(lo * hi), answer)) continue;
      pairs.push([keepLow * Math.abs(Math.log10(lo / low)) + keepHigh * Math.abs(Math.log10(hi / high)) + rough(lo) + rough(hi), lo, hi]);
    }
  }
  pairs.sort((a, b) => a[0] - b[0]);
  const best = pairs.find(([, lo, hi]) => fits(lo, hi));
  return best ? { min: best[1], max: best[2] } : null;
}

/** A category as the writer spelled it ("Cities", "US states"), read as the lexicon's key ("city", "us-state"). */
function lexiconCategory(category, keys) {
  if (typeof category !== 'string') return undefined;
  const plain = category.trim().toLowerCase().replace(/[\s_]+/g, '-');
  const singular = [plain, plain.replace(/ies$/, 'y'), plain.replace(/es$/, ''), plain.replace(/s$/, '')];
  return singular.find((c) => keys.includes(c));
}

/** The authority a citation starts with ("Guinness World Records, Tallest man" -> "Guinness World Records"). */
const citationHead = (citation) => String(citation ?? '').split(/,|\(|:|;| - /)[0].trim();

export class StudioError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** The share of write-ups assumed to end as a prompt until a kind has enough finished ones to measure. */
const YIELD = 0.7;
const MIN_OUTCOMES = 6;

/**
 * The share of finished write-ups that became prompts, per kind, so picks
 * allow for the ones that fail. A failure counts whether the idea is still
 * kept or was dropped since; your own ideas (kind raw) are left out.
 */
export function successRates(ideas) {
  const rate = (kind) => {
    const promoted = ideas.filter((i) => i.kind === kind && i.status === 'promoted').length;
    const failed = ideas.filter((i) => i.kind === kind && i.status !== 'promoted' && i.failed).length;
    if (promoted + failed < MIN_OUTCOMES) return YIELD;
    return Math.round(Math.min(0.95, Math.max(0.25, promoted / (promoted + failed))) * 100) / 100;
  };
  return { rank: rate('rank'), estimate: rate('estimate') };
}

/**
 * The fields a yes, a no or an undo saves on an idea. A yes is a fresh try,
 * so the last failure no longer stands; a no keeps it on record. The editor's
 * own choice is never a pick.
 */
export function decisionPatch(fields, now = Date.now()) {
  const { status } = fields;
  if (!status) throw new StudioError('Say yes or no to the idea.');
  if (status === 'promoted') throw new StudioError('An idea is promoted only by writing it up.');
  return { status, ...(status !== 'new' && { decidedAt: now }), ...(status !== 'nope' && { failed: null }), picked: null };
}
/** A stable scramble of an idea id, so picks are spread across the pile rather than taken from one writer. */
const scramble = (id) => {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return (h >>> 0) / 2 ** 32;
};
/** One past the highest id of this kind among the refs: ids are never reused. */
export function freshId(kind, refs) {
  const letter = kind === 'rank' ? 'r' : 'e';
  return Math.max(0, ...[...refs].filter((r) => r[0] === letter).map((r) => Number(r.slice(1)))) + 1;
}

/** Estimate, rank, estimate...: the ranks rising easiest to hardest. */
const LEVEL = { easy: 0, medium: 1, hard: 2 };
export function playOrder(day) {
  const ranks = day.filter((c) => c.kind === 'rank').sort((a, b) => LEVEL[a.difficulty] - LEVEL[b.difficulty]);
  return day.filter((c) => c.kind === 'estimate').flatMap((e, i) => (ranks[i] ? [e.ref, ranks[i].ref] : [e.ref]));
}

/**
 * The best seven the prompts left can make, good mix or not: for a day about
 * to open, which is better filled than closed. Refs in play order, or null
 * without enough rank prompts and estimates.
 */
export function bestDay(left, { mixProblems, ranks: rankCount = 3, estimates: estimateCount = 4, tries = 1500, random = Math.random }) {
  const ranks = left.filter((c) => c.kind === 'rank');
  const estimates = left.filter((c) => c.kind === 'estimate');
  if (ranks.length < rankCount || estimates.length < estimateCount) return null;
  const some = (list, n) => {
    const from = [...list];
    return Array.from({ length: n }, () => from.splice(Math.floor(random() * from.length), 1)[0]);
  };
  let best = null;
  let fewest = Infinity;
  for (let i = 0; i < tries && fewest > 0; i++) {
    const day = [...some(ranks, rankCount), ...some(estimates, estimateCount)];
    const problems = mixProblems(day).length;
    if (problems < fewest) [best, fewest] = [day, problems];
  }
  return playOrder(best);
}

/**
 * Which unreviewed ideas to say yes to for one more day. `held` is what Ready
 * and the write-ups under way already cover (kind, theme, difficulty each);
 * `want` is how many of each kind to pick. Themes held least come first, then
 * ideas the writer was sure of, then a stable shuffle.
 */
export function chooseIdeas({ ideas, held, want }) {
  const count = new Map();
  const bump = (kind, theme) => count.set(`${kind}:${theme}`, (count.get(`${kind}:${theme}`) ?? 0) + 1);
  for (const c of held) bump(c.kind, c.theme);
  const needEasy = !held.some((c) => c.difficulty === 'easy');
  const picked = [];
  for (const kind of ['rank', 'estimate']) {
    const options = ideas.filter((i) => i.status === 'new' && i.kind === kind);
    for (let n = 0; n < (want[kind] ?? 0); n++) {
      const score = (i) => (count.get(`${kind}:${i.theme}`) ?? 0) * 4 + (i.shaky ? 2 : 0) - (needEasy && i.difficulty === 'easy' ? 1 : 0) + scramble(i.id);
      const best = options.filter((i) => !picked.includes(i)).sort((a, b) => score(a) - score(b))[0];
      if (!best) break;
      picked.push(best);
      bump(kind, best.theme);
    }
  }
  return picked;
}

const refOf = (spec) => (spec.kind === 'rank' ? `r${spec.survey.id}` : `e${spec.estimate.id}`);
const kindOf = (ref) => (ref.startsWith('r') ? 'rank' : 'estimate');
const idOf = (ref) => Number(ref.slice(1));

export function createStudio({ game, clock = () => new Date(), live: liveSource = fetchLive }) {
  let live = { ok: false, error: 'not checked yet', dates: {} };
  let liveAt = 0;

  async function liveSchedule(force = false) {
    if (force || Date.now() - liveAt > LIVE_TTL_MS) {
      live = await liveSource();
      liveAt = Date.now();
    }
    return live;
  }

  /** Everything the app needs about the catalog right now, read fresh. */
  async function load() {
    const m = await game.load();
    const schedule = JSON.parse(readFileSync(SCHEDULE_FILE, 'utf8'));
    const retired = JSON.parse(readFileSync(RETIRED_FILE, 'utf8'));
    const days = readDays();
    const today = m.calendar.dateKey(clock());
    const byRef = new Map();
    for (const s of m.surveys.SURVEYS) byRef.set(`r${s.id}`, { kind: 'rank', survey: s });
    for (const e of m.estimates.ESTIMATES) byRef.set(`e${e.id}`, { kind: 'estimate', estimate: e });
    const approvals = readApprovals();
    const ideas = readIdeas();
    const drafts = Object.fromEntries(Object.entries(readDrafts()).filter(([date]) => date >= today));
    // Everything players have had, today's lineup included (the archive records each day as it starts).
    const seen = playedRefs(days);
    return { m, schedule, drafts, retired, days, today, byRef, seen, checks: latestChecks(), approvals, ideas, approved: approvedRefs(approvals, ideas) };
  }

  /**
   * The id a new prompt of this kind takes. Ids are never reused: the archive
   * and players' saves name puzzles that have since been deleted from the catalog.
   */
  function nextId(ctx, kind) {
    // Checked prompts count too: unplayed prompts deleted from the catalog keep their checks.
    return freshId(kind, [...ctx.byRef.keys(), ...ctx.seen, ...ctx.ideas.map((i) => i.ref).filter(Boolean), ...ctx.checks.keys()]);
  }

  function summary(ctx, ref) {
    const spec = ctx.byRef.get(ref);
    if (!spec) return { ref, missing: true };
    const p = spec.kind === 'rank' ? spec.survey : spec.estimate;
    return {
      ref, kind: spec.kind, theme: p.theme, difficulty: p.difficulty, question: p.question,
      ...(p.qualifier && { qualifier: p.qualifier }),
      answer: spec.kind === 'rank' ? p.items.map((i) => i.name) : `${ctx.m.round.formatNumber(p.answer)} ${p.unit}`,
      ...(ctx.retired[ref] !== undefined && { retired: ctx.retired[ref] || true }),
      check: checkState(ref, p, ctx.checks),
      ...(ctx.seen.has(ref) && { seen: true }),
      ...(ctx.checks.get(ref) && { checkSummary: ctx.checks.get(ref).summary, checkSources: ctx.checks.get(ref).sources ?? [] }),
      ...(p.source && { source: p.source }),
      ...(p.asOf && { asOf: p.asOf }),
    };
  }

  /** Where each ref has been or will be used: played dates, today, scheduled dates. */
  function usage(ctx, todayRefs) {
    const use = new Map();
    const add = (ref, entry) => use.set(ref, [...(use.get(ref) ?? []), entry]);
    for (const d of ctx.days) if (d.date < ctx.today) for (const r of d.refs) add(r, { date: d.date, as: 'played' });
    for (const r of todayRefs) add(r, { date: ctx.today, as: 'today' });
    for (const [date, refs] of Object.entries(ctx.schedule)) if (date > ctx.today) for (const r of refs) add(r, { date, as: 'scheduled' });
    for (const [date, refs] of Object.entries(ctx.drafts)) if (date > ctx.today && !ctx.schedule[date]) for (const r of refs) add(r, { date, as: 'scheduled' });
    return use;
  }

  /**
   * What players are getting today: the live lineup, or what the archive
   * recorded when the site cannot be read. No refs means the game is closed
   * today, or still on the first build, whose unwritten days cannot be told.
   */
  function liveToday(ctx, liveNow) {
    if (liveNow.dates[ctx.today]) return { refs: liveNow.dates[ctx.today], source: 'written' };
    const archived = ctx.days.find((d) => d.date === ctx.today);
    // A day recorded from the first build names puzzles that no longer exist.
    if (!liveNow.ok && archived?.refs.length && archived.refs.every((r) => ctx.byRef.has(r))) return { refs: archived.refs, source: 'written' };
    return { refs: [], source: 'closed' };
  }

  /**
   * Today as the next deploy would ship it, beside what players have now.
   * With nothing written for today, a deploy keeps the puzzle players are on
   * (scripts/ship.mjs keepToday), so that is today's lineup. A draft for today
   * waits until it is full; only a full written lineup replaces the live one.
   */
  function todayLineup(ctx, liveNow) {
    const live = liveToday(ctx, liveNow);
    const written = ctx.schedule[ctx.today];
    const draft = written ? undefined : ctx.drafts[ctx.today];
    const refs = written ?? draft ?? live.refs;
    let status;
    if (refs.join(' ') === live.refs.join(' ')) status = refs.length ? 'today' : 'empty';
    else status = written ? 'changed' : 'draft';
    return { refs, live: live.refs, source: live.source, status };
  }

  /** Every prompt as the scheduler should see it: played or unapproved ones go in as out of rotation. */
  function candidates(ctx) {
    // Prompts on a draft day are taken too, though the scheduler only sees full days.
    const taken = new Set([...ctx.seen, ...Object.values(ctx.drafts).flat()]);
    // Fill only picks prompts a deploy will take: approved and passing their fact check.
    const passing = (ref) => checkState(ref, ctx.byRef.get(ref)?.kind === 'rank' ? ctx.byRef.get(ref).survey : ctx.byRef.get(ref)?.estimate, ctx.checks) === 'pass';
    return ctx.m.daily.candidates().map((c) => ((taken.has(c.ref) || !ctx.approved.has(c.ref) || !passing(c.ref)) && !c.retired ? { ...c, retired: true } : c));
  }

  /** Unplayed prompts still in rotation, approved or not. */
  function unplayed(ctx) {
    const used = new Set([...Object.values(ctx.schedule).flat(), ...Object.values(ctx.drafts).flat(), ...playedRefs(ctx.days)]);
    return ctx.m.daily.candidates().filter((c) => !c.retired && !used.has(c.ref));
  }

  /** The pool the week is planned from: unplayed and approved. */
  const pool = (ctx) => unplayed(ctx).filter((c) => ctx.approved.has(c.ref));

  /** Prompts a new day can take: approved, passing their fact check, unplayed and on no day yet. */
  function available(ctx, schedule = ctx.schedule) {
    const placed = new Set(Object.values(schedule).flat());
    return candidates(ctx).filter((c) => !c.retired && !placed.has(c.ref));
  }

  /** What a set of prompts lacks to make one good day, in words for the editor. */
  function mixGaps(ctx, left) {
    const { THEME_FAMILY, MIX } = ctx.m.scheduler;
    const { RANK_PROMPTS } = ctx.m.round;
    const ranks = left.filter((c) => c.kind === 'rank');
    const gaps = [];
    const rankThemes = new Set(ranks.map((c) => c.theme)).size;
    if (rankThemes < RANK_PROMPTS) gaps.push(`rank prompts on ${RANK_PROMPTS - rankThemes} more theme${RANK_PROMPTS - rankThemes === 1 ? '' : 's'}`);
    if (new Set(left.map((c) => c.theme)).size < MIX.minThemes) gaps.push('more themes');
    const families = { fun: 'something fun (culture, sports, everyday)', science: 'some science (space, science, nature, body)', world: 'some history, geography or records' };
    for (const [family, label] of Object.entries(families)) if (!left.some((c) => THEME_FAMILY[c.theme] === family)) gaps.push(label);
    if (!left.some((c) => c.difficulty === 'easy')) gaps.push('an easy prompt');
    if (ranks.filter((c) => c.difficulty !== 'hard').length < RANK_PROMPTS - MIX.maxHardRank) gaps.push('a rank prompt that is not hard');
    return gaps;
  }

  /**
   * Record every day that has started and is not archived yet, so the archive
   * stays complete whether or not anyone deploys. Needs the live site.
   */
  async function recordPlayed() {
    // The live site is read first, so no network wait falls between reading the files and writing them.
    const liveNow = await liveSchedule();
    const ctx = await load();
    const result = syncArchive({ game: ctx.m, live: liveNow, today: ctx.today, schedule: ctx.schedule, days: ctx.days });
    return { recorded: result.recorded?.map((d) => d.date) ?? [], error: result.error };
  }

  async function overview({ refreshLive = false, record = true } = {}) {
    if (refreshLive) await liveSchedule(true);
    const archived = record ? await recordPlayed() : { recorded: [] };
    const ctx = await load();
    const liveNow = await liveSchedule();
    const { calendar, scheduler, round } = ctx.m;
    const known = new Map(ctx.m.daily.candidates().map((c) => [c.ref, c]));
    const day = (date, refs, extra) => ({
      date,
      day: calendar.dayNumber(calendar.dateFromKey(date)),
      refs,
      prompts: refs.map((r) => summary(ctx, r)),
      problems: refs.length === 7 ? scheduler.mixProblems(refs.map((r) => known.get(r)).filter(Boolean)) : [],
      ...extra,
    });
    const today = todayLineup(ctx, liveNow);
    const ahead = Array.from({ length: HORIZON }, (_, i) => calendar.addDays(ctx.today, i + 1)).map((date) => {
      const written = ctx.schedule[date];
      const refs = written ?? ctx.drafts[date] ?? [];
      const liveRefs = liveNow.dates[date];
      const status = !refs.length ? 'empty' : !written ? 'draft' : liveRefs && liveRefs.join(' ') === refs.join(' ') ? 'live' : 'changed';
      return day(date, refs, { status, locked: false });
    });
    const left = pool(ctx);
    const ranks = left.filter((c) => c.kind === 'rank').length;
    // The next day with nothing on it, and what the verified prompts still lack to fill it.
    const free = available(ctx);
    const freeRanks = free.filter((c) => c.kind === 'rank').length;
    const openDays = ahead.filter((d) => d.status === 'empty').map((d) => d.date);
    if (today.status === 'empty' && liveNow.ok) openDays.unshift(ctx.today);
    const needRanks = Math.max(0, round.RANK_PROMPTS - freeRanks);
    const needEstimates = Math.max(0, round.ESTIMATE_PROMPTS - (free.length - freeRanks));
    return {
      today: ctx.today,
      horizon: HORIZON,
      days: [day(ctx.today, today.refs, {
        status: today.status, source: today.source, today: true, locked: false,
        ...(today.live.join(' ') !== today.refs.join(' ') && today.live.length && { live: today.live }),
      }), ...ahead],
      live: { ok: liveNow.ok, error: liveNow.error, checkedAt: liveNow.checkedAt, closes: liveNow.closes === true },
      pool: { ranks, estimates: left.length - ranks, days: Math.floor(Math.min(ranks / round.RANK_PROMPTS, (left.length - ranks) / round.ESTIMATE_PROMPTS)), unverified: left.length - free.length },
      next: openDays.length ? {
        date: openDays[0], open: openDays.length, ranks: freeRanks, estimates: free.length - freeRanks, needRanks, needEstimates,
        gaps: needRanks || needEstimates ? [] : mixGaps(ctx, free),
      } : null,
      archive: { days: ctx.days.length, prompts: playedRefs(ctx.days).size, recorded: archived.recorded, ...(archived.error && { error: archived.error }) },
      ideas: ideaStats(ctx.ideas),
      rates: successRates(ctx.ideas),
    };
  }

  async function poolList() {
    const ctx = await load();
    return pool(ctx).map((c) => summary(ctx, c.ref));
  }

  function history() {
    return readDays().reverse();
  }

  /** Problems with a prompt as it would be saved. Blocking ones stop the save. */
  function check(ctx, kind, p) {
    const problems = [];
    const max = kind === 'rank' ? RANK_MAX : ESTIMATE_MAX;
    if (!p.question?.trim()) problems.push('The question is empty.');
    else {
      // The same limits as src/data/*.test.ts and scripts/validate-surveys.mjs.
      if (p.question.length > max) problems.push(`The question is ${p.question.length} characters; the limit is ${max}.`);
      if (!ASCII.test(p.question)) problems.push('The question must be plain ASCII: no curly quotes, dashes or accents.');
    }
    if (!p.source?.trim()) problems.push('Add a source a reviewer can check.');
    if (!p.asOf?.trim()) problems.push('Add the year the facts are from (as of).');
    const missingNames = [];
    if (kind === 'rank') {
      if (p.qualifier && p.qualifier.length > 39) problems.push('The qualifier must be 39 characters or fewer.');
      const pool = ctx.m.lexicon.LEXICON[p.category];
      if (!pool) problems.push(`The category "${p.category}" has no lexicon of wrong answers, so pick another.`);
      const others = ctx.m.surveys.SURVEYS.filter((s) => s.id !== p.id);
      const before = new Set(validateSurveys({ surveys: others, lexicon: ctx.m.lexicon.LEXICON, ...ctx.m.match }));
      const known = new Set((pool ?? []).map((e) => ctx.m.match.normalise(e.name)));
      for (const item of p.items) if (pool && item.name && !known.has(ctx.m.match.normalise(item.name))) missingNames.push(item.name);
      const lexicon = { ...ctx.m.lexicon.LEXICON, ...(pool && { [p.category]: [...pool, ...missingNames.map((name) => ({ name }))] }) };
      for (const msg of validateSurveys({ surveys: [...others, p], lexicon, ...ctx.m.match })) {
        if (!before.has(msg)) problems.push(msg.replace(/^survey \d+ \([^)]*\): /, ''));
      }
    } else {
      // The same rules src/data/estimates.test.ts holds every estimate to, so a deploy's tests never stop on them.
      const { round } = ctx.m;
      if (!p.unit?.trim()) problems.push('Add a unit, such as "meters" or "people".');
      const bad = findViolations(`${p.question ?? ''} ${p.qualifier ?? ''} ${p.unit ?? ''}`);
      if (bad.length) problems.push(`Remove ${bad.map((v) => v.char ?? v).join(' ')}: plain text only.`);
      if (!Number.isInteger(p.decimals) || p.decimals < 0 || p.decimals > 3) problems.push('Decimals must be a whole number from 0 to 3.');
      if (WHOLE_UNITS.test(p.unit ?? '') && p.decimals !== 0) problems.push(`${p.unit} only come whole, so decimals must be 0.`);
      if (!(p.answer > 0) || !Number.isFinite(p.answer)) problems.push('The answer must be a number above 0.');
      else if (!(p.min > 0) || !(p.max > p.min)) problems.push('Slider: the low end must be above 0 and the high end above it.');
      else {
        problems.push(...round.scaleProblems(p).map((m) => `Slider: ${m}.`));
        if (p.min < 10 ** -p.decimals) problems.push(`Slider: the low end must be at least ${10 ** -p.decimals} with ${p.decimals} decimals.`);
        if (!stepsFit(round, p)) problems.push('Slider: some positions give numbers a guess cannot have with these decimals.');
      }
    }
    return { problems: [...new Set(problems)], missingNames };
  }

  function clean(kind, id, input) {
    const text = (v) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
    const list = (v) => (Array.isArray(v) ? v.map((s) => String(s).trim()).filter(Boolean) : []);
    const num = (v) => (v === '' || v === null || v === undefined ? NaN : Number(v));
    const base = { id, question: text(input.question) ?? '', qualifier: text(input.qualifier), unit: text(input.unit) };
    const tail = { theme: input.theme, difficulty: input.difficulty };
    if (kind === 'rank') {
      const noise = list(input.noise);
      return {
        ...base, category: input.category, ...tail, ...(noise.length && { noise }),
        items: (input.items ?? []).slice(0, 5).map((it) => {
          const itemNoise = list(it.noise);
          const alike = list(it.alike);
          return { name: text(it.name) ?? '', aliases: list(it.aliases), ...(text(it.value) && { value: text(it.value) }), ...(itemNoise.length && { noise: itemNoise }), ...(alike.length && { alike }) };
        }),
        source: text(input.source), asOf: text(input.asOf),
      };
    }
    return {
      ...base, answer: num(input.answer), decimals: Math.max(0, Math.trunc(num(input.decimals) || 0)), ...tail,
      min: num(input.min), max: num(input.max), source: text(input.source), asOf: text(input.asOf),
    };
  }

  /** Why a prompt cannot be edited: players have had it, or have it today. */
  function lockedReason(ctx, ref, todayRefs) {
    if (ctx.seen.has(ref) || todayRefs.includes(ref)) return 'Players have already seen this prompt, so it cannot change. Retire it and rewrite it as a new prompt instead.';
    return null;
  }

  async function prompt(ref) {
    const ctx = await load();
    const spec = ctx.byRef.get(ref);
    if (!spec) throw new StudioError(`No prompt ${ref}.`, 404);
    const p = spec.kind === 'rank' ? spec.survey : spec.estimate;
    const liveNow = await liveSchedule();
    const todayRefs = todayLineup(ctx, liveNow).live;
    return {
      ref, kind: spec.kind, prompt: p,
      retired: ctx.retired[ref],
      locked: lockedReason(ctx, ref, todayRefs),
      uses: usage(ctx, todayRefs).get(ref) ?? [],
      ...check(ctx, spec.kind, p),
      checkState: checkState(ref, p, ctx.checks),
      ...(ctx.checks.get(ref) && { factCheck: ctx.checks.get(ref) }),
      options: { categories: Object.keys(ctx.m.lexicon.LEXICON).sort() },
    };
  }

  async function checkDraft(ref, input) {
    const ctx = await load();
    const kind = kindOf(ref);
    const p = clean(kind, idOf(ref), input);
    const result = check(ctx, kind, p);
    // Prompts players have had are locked; every other prompt names its source up front.
    if (!ctx.seen.has(ref) && p.question) result.problems.push(...openingProblems(p.question));
    return result;
  }

  async function savePrompt(ref, input, { addNames = false } = {}) {
    const ctx = await load();
    const spec = ctx.byRef.get(ref);
    if (!spec) throw new StudioError(`No prompt ${ref}.`, 404);
    const liveNow = await liveSchedule();
    const locked = lockedReason(ctx, ref, todayLineup(ctx, liveNow).live);
    if (locked) throw new StudioError(locked, 409);
    const p = clean(spec.kind, idOf(ref), input);
    const { problems, missingNames } = check(ctx, spec.kind, p);
    // Past the lock, so never played: it names its source up front like any new prompt.
    if (p.question) problems.push(...openingProblems(p.question));
    if (problems.length) throw new StudioError(`Not saved: ${problems.join(' ')}`, 422);
    if (missingNames.length) {
      if (!addNames) throw new StudioError(`Not saved: add ${missingNames.join(', ')} to the lexicon first.`, 422);
      addLexiconNames(p.category, missingNames);
    }
    writePrompt(spec.kind, JSON.parse(JSON.stringify(p)));
    return prompt(ref);
  }

  function writeRetired(retired) {
    writeFileSync(RETIRED_FILE, `${JSON.stringify(Object.fromEntries(Object.entries(retired).sort()), null, 2)}\n`);
  }

  /** Take a prompt out of rotation for good, and out of every future day. */
  async function retire(ref, why) {
    const ctx = await load();
    if (!ctx.byRef.has(ref)) throw new StudioError(`No prompt ${ref}.`, 404);
    if (typeof why !== 'string' || !why.trim()) throw new StudioError('Say why, so new prompts avoid the same problem.');
    // Work everything out first, so a swap that cannot be made changes nothing.
    const pool = candidates(ctx).map((c) => (c.ref === ref ? { ...c, retired: true } : c));
    const swapped = [];
    const schedule = { ...ctx.schedule };
    for (const date of Object.keys(schedule).filter((d) => d > ctx.today && schedule[d].includes(ref))) {
      try {
        const { refs } = ctx.m.scheduler.swapPrompt({ schedule, pool, date, out: ref });
        schedule[date] = refs;
        swapped.push({ date, in: refs.find((r) => !ctx.schedule[date].includes(r)) });
      } catch {
        // Nothing in Ready can take its place: the day drops to a draft without it.
        delete schedule[date];
        ctx.drafts[date] = ctx.schedule[date].filter((r) => r !== ref);
        swapped.push({ date, in: null });
      }
    }
    const drafts = Object.fromEntries(Object.entries(ctx.drafts).map(([d, refs]) => [d, refs.filter((r) => r !== ref)]).filter(([, refs]) => refs.length));
    ctx.retired[ref] = why.trim();
    writeRetired(ctx.retired);
    writeFileSync(SCHEDULE_FILE, formatSchedule(schedule));
    writeDrafts(drafts);
    return { retired: ref, swapped };
  }

  /** Retire a played prompt and copy it to a new id that can be edited. */
  async function rewrite(ref, why) {
    const ctx = await load();
    const spec = ctx.byRef.get(ref);
    if (!spec) throw new StudioError(`No prompt ${ref}.`, 404);
    // Settled before the copy is written, so a reason retire() would refuse cannot leave the copy behind.
    const reason = typeof why === 'string' && why.trim() ? why.trim() : 'rewritten';
    const id = nextId(ctx, spec.kind);
    const copy = JSON.parse(JSON.stringify({ ...(spec.kind === 'rank' ? spec.survey : spec.estimate), id }));
    writePrompt(spec.kind, copy, undefined, { create: true });
    const copyRef = `${spec.kind === 'rank' ? 'r' : 'e'}${id}`;
    // The editor chose to make it, so the copy is approved and lands in Ready once it passes its fact check.
    setApproval(copyRef, 'yes');
    await retire(ref, reason);
    return { ref: copyRef };
  }

  /**
   * Rewrite whole days at once, so a swap across two days lands together. Today
   * can change too; past days cannot. Only prompts being added to a day must be
   * approved, unplayed and in rotation, so a day that already holds others can
   * still be rearranged. `before` is each day as the caller last saw it: a day
   * that has changed since (a write-up filled it) is refused, not overwritten.
   */
  async function saveDays(changes, { before } = {}) {
    const ctx = await load();
    const liveNow = await liveSchedule();
    const pool = new Map(ctx.m.daily.candidates().map((c) => [c.ref, c]));
    const next = { ...ctx.schedule };
    const drafts = { ...ctx.drafts };
    const { RANK_PROMPTS, ESTIMATE_PROMPTS, ROUND_SIZE } = ctx.m.round;
    const lastDay = ctx.m.calendar.addDays(ctx.today, HORIZON);
    const today = todayLineup(ctx, liveNow);
    for (const [date, was] of Object.entries(before ?? {})) {
      const now = date === ctx.today ? today.refs : (ctx.schedule[date] ?? ctx.drafts[date] ?? []);
      if (!Array.isArray(was) || was.join(' ') !== now.join(' ')) throw new StudioError(`${date} changed while you were editing it. Look at the week again, then try again.`, 409);
    }
    for (const [date, refs] of Object.entries(changes ?? {})) {
      if (!ctx.m.calendar.isDateKey(date)) throw new StudioError(`${date} is not a date.`);
      if (date < ctx.today) throw new StudioError(`${date} has passed, so it cannot change.`, 409);
      if (date > lastDay) throw new StudioError(`${date} is more than ${HORIZON} days ahead.`);
      if (!Array.isArray(refs) || refs.length > ROUND_SIZE) throw new StudioError(`${date} holds at most seven prompts.`);
      const kinds = refs.map((r) => pool.get(r)?.kind);
      if (kinds.includes(undefined)) throw new StudioError(`${date} names a prompt that does not exist.`);
      if (kinds.filter((k) => k === 'rank').length > RANK_PROMPTS) throw new StudioError(`A day holds three rank prompts, and ${date} would have more.`);
      if (kinds.filter((k) => k === 'estimate').length > ESTIMATE_PROMPTS) throw new StudioError(`A day holds four estimates, and ${date} would have more.`);
      if (new Set(refs).size !== refs.length) throw new StudioError(`${date} holds the same prompt twice.`);
      // Today may always get back what players have now, though those prompts count as played (and may be retired).
      const current = date === ctx.today ? [...today.refs, ...today.live] : (ctx.schedule[date] ?? ctx.drafts[date] ?? []);
      const added = refs.filter((r) => !current.includes(r));
      const seen = added.filter((r) => ctx.seen.has(r));
      if (seen.length) throw new StudioError(`${seen.join(', ')} ${seen.length === 1 ? 'has' : 'have'} already been played, so ${seen.length === 1 ? 'it' : 'they'} cannot go on ${date}.`);
      if (added.some((r) => pool.get(r).retired)) throw new StudioError(`${date} would gain a retired prompt.`);
      const unapproved = added.filter((r) => !ctx.approved.has(r));
      if (unapproved.length) throw new StudioError(`${unapproved.join(', ')} ${unapproved.length === 1 ? 'is' : 'are'} not in Ready.`);
      // A full day is written and ships; anything less is a draft kept here, and that date is closed until it fills.
      delete next[date];
      delete drafts[date];
      if (refs.length === ROUND_SIZE) next[date] = refs;
      else if (refs.length) drafts[date] = refs;
    }
    const seen = new Map();
    for (const [date, refs] of [...Object.entries(next), ...Object.entries(drafts)]) {
      if (date < ctx.today) continue;
      for (const r of refs) {
        if (seen.has(r)) throw new StudioError(`${r} would be on both ${seen.get(r)} and ${date}.`);
        seen.set(r, date);
      }
    }
    writeFileSync(SCHEDULE_FILE, formatSchedule(next));
    writeDrafts(drafts);
    return overview();
  }

  /**
   * Fill every empty day the verified prompts can cover, soonest first. It runs
   * by itself each time a write-up lands (`auto`), and from the Week page's
   * Fill button. Days get a good mix; the day that opens next takes the best
   * seven there are rather than stay closed. Today is filled only when no
   * written puzzle is live today, so nobody is partway through one.
   */
  async function fill({ auto = false } = {}) {
    const ctx = await load();
    const liveNow = await liveSchedule();
    const schedule = { ...ctx.schedule };
    const picked = [];
    const tomorrow = ctx.m.calendar.addDays(ctx.today, 1);
    const dates = Array.from({ length: HORIZON }, (_, i) => ctx.m.calendar.addDays(ctx.today, i + 1));
    if (liveNow.ok && !liveToday(ctx, liveNow).refs.length) dates.unshift(ctx.today);
    for (const date of dates) {
      if (schedule[date] || ctx.drafts[date]) continue;
      const left = available(ctx, schedule);
      const ranks = left.filter((c) => c.kind === 'rank').length;
      const horizon = Math.max(1, Math.floor(Math.min(ranks / 3, (left.length - ranks) / 4)));
      try {
        Object.assign(schedule, ctx.m.scheduler.extendSchedule({ schedule, pool: candidates(ctx), days: 1, from: date, horizon }));
      } catch (error) {
        // No good mix is left. The day that opens next takes the best seven there are; later days wait for more prompts.
        const loose = date <= tomorrow ? bestDay(left, { mixProblems: ctx.m.scheduler.mixProblems, ranks: ctx.m.round.RANK_PROMPTS, estimates: ctx.m.round.ESTIMATE_PROMPTS }) : null;
        if (loose) {
          schedule[date] = loose;
        } else {
          // Ready ran out: keep the days already picked. Other days stay closed until more ideas are written up.
          if (picked.length || auto) break;
          const reason = error.message.replace(/^schedule: /, '').replace(/ unplayed\)\. Add prompts and run again\./, ' verified and unplayed).');
          throw new StudioError(`${reason} Say yes to more ideas.`, 409);
        }
      }
      picked.push(date);
    }
    if (picked.length) writeFileSync(SCHEDULE_FILE, formatSchedule(schedule));
    return { picked, overview: auto ? undefined : await overview() };
  }

  /**
   * Say yes, for the editor, to enough ideas for one more day: the kinds the
   * next open day still lacks, on the themes Ready is shortest of, with room
   * for write-ups that fail. `inflight` are ideas already being written, which
   * count toward the day. Returns the ideas it kept: none when the day is covered.
   */
  async function pickIdeas({ inflight = [] } = {}) {
    const ctx = await load();
    const { RANK_PROMPTS, ESTIMATE_PROMPTS } = ctx.m.round;
    const free = available(ctx);
    const coming = ctx.ideas.filter((i) => inflight.includes(i.id));
    const rates = successRates(ctx.ideas);
    const have = (kind) => free.filter((c) => c.kind === kind).length + rates[kind] * coming.filter((i) => i.kind === kind).length;
    const want = {
      rank: Math.ceil(Math.max(0, RANK_PROMPTS - have('rank')) / rates.rank),
      estimate: Math.ceil(Math.max(0, ESTIMATE_PROMPTS - have('estimate')) / rates.estimate),
    };
    const picked = chooseIdeas({ ideas: ctx.ideas, held: [...free, ...coming], want });
    const at = Date.now();
    return picked.map((i) => updateIdea(i.id, { status: 'keep', decidedAt: at, picked: true, failed: null }));
  }

  /**
   * What a write-up draft would need fixing before it can be saved, without
   * saving it, and advice for the Claude run that fixes it. Also returns the
   * lexicon categories a rank draft can use.
   */
  async function checkIdeaDraft(kind, draft) {
    const ctx = await load();
    const p = clean(kind, nextId(ctx, kind), draft);
    const result = check(ctx, kind, p);
    const advice = [];
    if (p.question) {
      const opening = openingProblems(p.question);
      result.problems.push(...opening);
      const split = splitAccording(p.question);
      if (opening.length && !split) {
        const head = citationHead(p.source);
        advice.push(head && !openingProblems(`According to ${head}, x`).length
          ? `Start the question "According to ${head}, " (the source your citation names), or with the original source the answer comes from if that is another.`
          : 'Start the question "According to <source>, ", naming the original source the answer comes from.');
      }
      const max = kind === 'rank' ? RANK_MAX : ESTIMATE_MAX;
      if (split && p.question.length > max) {
        const opening = p.question.slice(0, p.question.length - split.rest.length);
        advice.push(`Keep "${opening}" and cut the rest to ${max - opening.length} characters or fewer: the opening counts toward the limit.`);
      }
    }
    // clean() keeps the first five items, so count them before it does.
    const count = (draft.items ?? []).length;
    if (kind === 'rank' && Object.keys(draft).length && count !== 5) {
      result.problems = result.problems.filter((m) => !/must have exactly five items$/.test(m));
      result.problems.push(`The list has ${count} item${count === 1 ? '' : 's'}; a rank prompt needs exactly five.`);
      advice.push(count < 5
        ? `Find the item${count === 4 ? '' : 's'} ranked #${count + 1}${count < 4 ? ' to #5' : ''} in the same source and add ${count === 4 ? 'it' : 'them'} in rank order. If that source does not rank a full five, set ok false and say so.`
        : 'Keep the top five in rank order. If two places tie for #5, set ok false and say so.');
    }
    if (kind === 'estimate' && p.answer > 0 && Number.isFinite(p.answer) && result.problems.some((m) => m.startsWith('Slider:')) && !fitSlider(p, ctx.m.round)) {
      if (PERCENT.test(p.unit ?? '') && p.answer > 50) {
        result.problems.push(`A share of ${p.answer} percent is too high for the slider, which stops at 100.`);
        const other = ctx.m.round.formatNumber(ctx.m.round.roundTo(100 - p.answer, p.decimals));
        advice.push(`Ask for the other share instead, the people or things that do not ..., which is ${other} percent, from the same source, and keep the unit "percent".`);
      } else {
        advice.push(`No round slider ends fit an answer of ${p.answer} with ${p.decimals} decimal${p.decimals === 1 ? '' : 's'}: allow decimals, or use a unit that makes the number bigger.`);
      }
    }
    return { ...result, problems: [...new Set(result.problems)], advice, categories: Object.keys(ctx.m.lexicon.LEXICON).sort() };
  }

  /**
   * A write-up draft with the rule errors that need no judgement put right,
   * and a line on each change: the According to opening (`earlier` is the
   * question before a fix-up, which may have dropped it), a category spelled
   * unlike the lexicon's, an item named unlike the lexicon entry it already
   * is (New York, which the lexicon calls New York City), two of the five a
   * typo apart and not yet marked alike, and slider ends that break the
   * rules. Anything else is left for checkIdeaDraft to report.
   */
  async function repairIdeaDraft(kind, draft, { earlier } = {}) {
    const ctx = await load();
    const fixed = JSON.parse(JSON.stringify(draft ?? {}));
    const repairs = [];
    if (typeof fixed.question === 'string' && openingProblems(fixed.question.trim()).length) {
      const question = repairOpening(fixed.question, { citation: fixed.source, earlier });
      if (question) {
        fixed.question = question;
        repairs.push(`Opened the question "${question.slice(0, question.length - splitAccording(question).rest.length)}".`);
      }
    }
    const { LEXICON } = ctx.m.lexicon;
    if (kind === 'rank') {
      const category = LEXICON[fixed.category] ? fixed.category : lexiconCategory(fixed.category, Object.keys(LEXICON));
      if (category && category !== fixed.category) {
        repairs.push(`Read the category "${fixed.category}" as "${category}".`);
        fixed.category = category;
      }
      const pool = LEXICON[fixed.category];
      if (pool && Array.isArray(fixed.items)) {
        const key = (s) => ctx.m.match.normalise(String(s)).replace(/ /g, '');
        const named = new Set(pool.map((e) => key(e.name)));
        const renames = [];
        const items = fixed.items.map((item) => {
          if (!item?.name || named.has(key(item.name))) return item;
          const spellings = new Set([item.name, ...(item.aliases ?? [])].map(key));
          const owners = pool.filter((e) => [e.name, ...(e.aliases ?? [])].some((s) => spellings.has(key(s))));
          if (owners.length !== 1 || fixed.items.some((other) => other !== item && key(other.name) === key(owners[0].name))) return item;
          const { name } = owners[0];
          renames.push(`Named "${item.name}" "${name}", as the lexicon does.`);
          return { ...item, name, aliases: [...new Set([item.name, ...(item.aliases ?? [])])].filter((a) => key(a) !== key(name)) };
        });
        // Only a rename that clears problems is kept.
        const problemsOf = (list) => check(ctx, 'rank', clean('rank', nextId(ctx, 'rank'), { ...fixed, items: list })).problems;
        if (renames.length && problemsOf(items).length < problemsOf(fixed.items).length) {
          fixed.items = items;
          repairs.push(...renames);
        }
        // Two of the five spelled a typo apart (Algeria and Nigeria) are both right answers: alike tells the game so.
        const pairs = new Map();
        for (const m of problemsOf(fixed.items)) {
          const near = /^"[^"]*" \((.+)\) is within \d+ edits? of "[^"]*" \((.+)\)$/.exec(m);
          if (near && near[1] !== near[2]) pairs.set([near[1], near[2]].sort().join('\u0000'), [near[1], near[2]].sort());
        }
        if (pairs.size) {
          const alikeOf = (name) => [...pairs.values()].flatMap(([a, b]) => (a === name ? [b] : b === name ? [a] : []));
          const marked = fixed.items.map((item) => {
            const add = alikeOf(item?.name).filter((n) => !(item.alike ?? []).includes(n));
            return add.length ? { ...item, alike: [...(item.alike ?? []), ...add] } : item;
          });
          if (problemsOf(marked).length < problemsOf(fixed.items).length) {
            fixed.items = marked;
            repairs.push(...[...pairs.values()].map(([a, b]) => `Marked ${a} and ${b} alike: both are right answers, spelled a typo apart.`));
          }
        }
      }
    } else {
      const answer = Number(fixed.answer);
      const decimals = Math.max(0, Math.trunc(Number(fixed.decimals) || 0));
      const ends = fitSlider({ answer, decimals, unit: fixed.unit, min: Number(fixed.min), max: Number(fixed.max) }, ctx.m.round);
      if (ends && (ends.min !== fixed.min || ends.max !== fixed.max)) {
        const { formatNumber } = ctx.m.round;
        const span = (lo, hi) => `${formatNumber(lo)}-${formatNumber(hi)}`;
        const had = Number(fixed.min) > 0 && Number(fixed.max) > 0;
        repairs.push(`${had ? `Moved the slider from ${span(Number(fixed.min), Number(fixed.max))}` : 'Set the slider'} to ${span(ends.min, ends.max)} so it fits the rules.`);
        Object.assign(fixed, ends);
      }
    }
    return { draft: repairs.length ? fixed : draft, repairs };
  }

  /**
   * Save a write-up of a kept idea as a new prompt, and mark the idea promoted
   * to it. A promoted idea's prompt counts as approved, so it is in Ready at
   * once. Item names a rank draft needs, and its near misses, join the lexicon.
   */
  async function createFromIdea(ideaId, kind, draft, { nearMisses = [] } = {}) {
    const ctx = await load();
    const idea = ctx.ideas.find((i) => i.id === ideaId);
    if (!idea) throw new StudioError(`No idea ${ideaId}.`, 404);
    if (idea.status !== 'keep') throw new StudioError(`Idea ${ideaId} is ${idea.status}, not kept.`, 409);
    if (kind !== 'rank' && kind !== 'estimate') throw new StudioError(`Unknown kind ${kind}.`);
    // Checked before anything is written: a rank draft adds names to the lexicon below.
    if (idea.kind !== 'raw' && idea.kind !== kind) throw new StudioError(`The idea is a ${idea.kind} prompt, but the draft is a ${kind}.`, 422);
    const id = nextId(ctx, kind);
    const p = clean(kind, id, draft);
    const { problems, missingNames } = check(ctx, kind, p);
    // New prompts name their source up front; prompts played before this rule are edited without it.
    if (p.question) problems.push(...openingProblems(p.question));
    if (problems.length) {
      const error = new StudioError(`Not saved: ${problems.join(' ')}`, 422);
      error.problems = problems;
      throw error;
    }
    if (kind === 'rank') {
      const known = new Set(ctx.m.lexicon.LEXICON[p.category].map((e) => ctx.m.match.normalise(e.name)));
      const extra = nearMisses.map((n) => String(n).trim()).filter((n) => n && n.length <= 40 && ASCII.test(n) && !known.has(ctx.m.match.normalise(n)));
      let names = [...new Set([...missingNames, ...extra])];
      // Near misses are a nicety: drop them if they would make the lexicon clash with any survey.
      const lexiconWith = (add) => ({ ...ctx.m.lexicon.LEXICON, [p.category]: [...ctx.m.lexicon.LEXICON[p.category], ...add.map((name) => ({ name }))] });
      const clashes = (add) => validateSurveys({ surveys: [...ctx.m.surveys.SURVEYS, p], lexicon: lexiconWith(add), ...ctx.m.match }).length;
      if (extra.length && clashes(names) > clashes(missingNames)) names = missingNames;
      if (names.length) addLexiconNames(p.category, names);
    }
    writePrompt(kind, JSON.parse(JSON.stringify(p)), undefined, { create: true });
    const ref = `${kind === 'rank' ? 'r' : 'e'}${id}`;
    updateIdea(ideaId, { status: 'promoted', ref, promotedAt: Date.now(), failed: null });
    return { ref, prompt: p };
  }

  async function addNames(category, names) {
    if (!Array.isArray(names)) throw new StudioError('Give the names as a list.');
    const ctx = await load();
    if (!ctx.m.lexicon.LEXICON[category]) throw new StudioError(`No lexicon pool for ${category}.`);
    const known = new Set(ctx.m.lexicon.LEXICON[category].map((e) => ctx.m.match.normalise(e.name)));
    const fresh = [...new Set(names.map((n) => String(n).trim()).filter((n) => n && !known.has(ctx.m.match.normalise(n))))];
    addLexiconNames(category, fresh);
    return { added: fresh };
  }

  return {
    overview, poolList, checkIdeaDraft, repairIdeaDraft, createFromIdea, history, prompt, checkDraft, savePrompt, retire, rewrite, saveDays, fill, pickIdeas, addNames,
    refreshLive: () => liveSchedule(true),
    ideas: (status) => readIdeas().filter((i) => !status || i.status === status),
    decide(id, fields) {
      if (fields.status === 'promoted') throw new StudioError('An idea is promoted only by writing it up.');
      const idea = readIdeas().find((i) => i.id === id);
      if (idea?.status === 'promoted') throw new StudioError('This idea is already written up: it is in Ready.', 409);
      const patch = decisionPatch({ status: fields.status });
      try {
        return updateIdea(id, patch);
      } catch (error) {
        throw new StudioError(error.message, /no idea/.test(error.message) ? 404 : 400);
      }
    },
    addIdea(q) {
      if (typeof q !== 'string' || !q.trim()) throw new StudioError('Type the idea first.');
      return addIdeas([{ kind: 'raw', q: q.trim(), lens: 'mine', status: 'keep', decidedAt: Date.now() }])[0];
    },
  };
}
