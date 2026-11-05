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
import { approvedRefs, readApprovals, reviewState } from '../../scripts/approvals.mjs';
import { validateSurveys } from '../../scripts/validate-surveys.mjs';

const RETIRED_FILE = join(ROOT, 'src/data/retired.json');
/** Days being put together in the Studio: fewer than seven prompts, so not in schedule.json and never shipped. */
export const DRAFTS_FILE = join(ROOT, 'archive/drafts.json');
const readDrafts = () => (existsSync(DRAFTS_FILE) ? JSON.parse(readFileSync(DRAFTS_FILE, 'utf8')) : {});
const writeDrafts = (drafts) => writeFileSync(DRAFTS_FILE, `${JSON.stringify(Object.fromEntries(Object.entries(drafts).sort()), null, 2)}\n`);
const LIVE_TTL_MS = 60_000;
const RANK_MAX = 44;
const ESTIMATE_MAX = 72;
const ASCII = /^[\x20-\x7e]*$/;

export class StudioError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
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
    return { m, schedule, drafts, retired, days, today, byRef, checks: latestChecks(), approvals, ideas, approved: approvedRefs(approvals, ideas) };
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
      review: reviewState(ref, ctx.approvals, ctx.ideas),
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
    for (const [date, refs] of Object.entries(ctx.drafts)) if (!ctx.schedule[date]) for (const r of refs) add(r, { date, as: 'scheduled' });
    return use;
  }

  /** What players are getting today: the live lineup, or the seeded random draw when none is live. */
  function liveToday(ctx, liveNow) {
    if (liveNow.dates[ctx.today]) return { refs: liveNow.dates[ctx.today], source: 'written' };
    const archived = ctx.days.find((d) => d.date === ctx.today);
    if (archived) return { refs: archived.refs, source: archived.source };
    if (liveNow.closes) return { refs: [], source: 'closed' };
    const retiredSet = new Set(Object.keys(ctx.retired));
    const draw = ctx.m.round.buildRound(
      ctx.m.daily.dateSeed(ctx.today),
      ctx.m.surveys.SURVEYS.filter((s) => !retiredSet.has(`r${s.id}`)),
      ctx.m.estimates.ESTIMATES.filter((e) => !retiredSet.has(`e${e.id}`)),
    );
    if (draw.length !== 7) return { refs: [], source: 'closed' };
    return { refs: draw.map(refOf), source: liveNow.ok ? 'random draw' : 'unknown' };
  }

  /** Today as the Studio holds it: an edit saved here wins over what is live. */
  function todayLineup(ctx, liveNow) {
    const live = liveToday(ctx, liveNow);
    const draft = !ctx.schedule[ctx.today] && ctx.drafts[ctx.today];
    if (draft) return { refs: draft, source: live.source, changed: true, draft: true, live: live.refs };
    const saved = ctx.schedule[ctx.today];
    if (!saved || saved.join(' ') === live.refs.join(' ')) return { ...live, changed: false };
    return { refs: saved, source: 'written', changed: true, live: live.refs };
  }

  /** Every prompt as the scheduler should see it: played or unapproved ones go in as out of rotation. */
  function candidates(ctx) {
    const played = playedRefs(ctx.days);
    return ctx.m.daily.candidates().map((c) => ((played.has(c.ref) || !ctx.approved.has(c.ref)) && !c.retired ? { ...c, retired: true } : c));
  }

  /** Unplayed prompts still in rotation, approved or not. */
  function unplayed(ctx) {
    const used = new Set([...Object.values(ctx.schedule).flat(), ...Object.values(ctx.drafts).flat(), ...playedRefs(ctx.days)]);
    return ctx.m.daily.candidates().filter((c) => !c.retired && !used.has(c.ref));
  }

  /** The pool the week is planned from: unplayed and approved. */
  const pool = (ctx) => unplayed(ctx).filter((c) => ctx.approved.has(c.ref));

  /**
   * Record every day that has started and is not archived yet, so the archive
   * stays complete whether or not anyone deploys. Needs the live site.
   */
  async function recordPlayed() {
    const ctx = await load();
    const liveNow = await liveSchedule();
    const result = syncArchive({ game: ctx.m, live: liveNow, today: ctx.today, schedule: ctx.schedule, days: ctx.days });
    return { recorded: result.recorded?.map((d) => d.date) ?? [], error: result.error };
  }

  async function overview({ refreshLive = false } = {}) {
    if (refreshLive) await liveSchedule(true);
    const archived = await recordPlayed();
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
    const todayStatus = today.draft ? 'draft' : today.changed ? 'changed' : today.refs.length ? 'today' : 'empty';
    const ahead = Array.from({ length: HORIZON }, (_, i) => calendar.addDays(ctx.today, i + 1)).map((date) => {
      const written = ctx.schedule[date];
      const refs = written ?? ctx.drafts[date] ?? [];
      const liveRefs = liveNow.dates[date];
      const status = !refs.length ? 'empty' : !written ? 'draft' : liveRefs && liveRefs.join(' ') === refs.join(' ') ? 'live' : 'changed';
      return day(date, refs, { status, locked: false });
    });
    const left = pool(ctx);
    const ranks = left.filter((c) => c.kind === 'rank').length;
    return {
      today: ctx.today,
      horizon: HORIZON,
      days: [day(ctx.today, today.refs, { status: todayStatus, source: today.source, today: true, locked: false }), ...ahead],
      live: { ok: liveNow.ok, error: liveNow.error, checkedAt: liveNow.checkedAt, closes: liveNow.closes === true },
      pool: { ranks, estimates: left.length - ranks, days: Math.floor(Math.min(ranks / round.RANK_PROMPTS, (left.length - ranks) / round.ESTIMATE_PROMPTS)) },
      archive: { days: ctx.days.length, prompts: playedRefs(ctx.days).size, recorded: archived.recorded, ...(archived.error && { error: archived.error }) },
      ideas: ideaStats(readIdeas()),
    };
  }

  async function poolList() {
    const ctx = await load();
    return pool(ctx).map((c) => summary(ctx, c.ref));
  }

  async function prompts() {
    const ctx = await load();
    const liveNow = await liveSchedule();
    const use = usage(ctx, todayLineup(ctx, liveNow).refs);
    return [...ctx.byRef.keys()].map((ref) => {
      const uses = use.get(ref) ?? [];
      const status = ctx.retired[ref] !== undefined ? 'retired'
        : uses.some((u) => u.as === 'today') ? 'today'
          : uses.some((u) => u.as === 'scheduled') ? 'scheduled'
            : uses.some((u) => u.as === 'played') ? 'played' : 'unplayed';
      return { ...summary(ctx, ref), status, uses };
    });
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
      if (!(p.answer > 0)) problems.push('The answer must be a number above 0.');
      else problems.push(...ctx.m.round.scaleProblems(p).map((m) => `Slider: ${m}.`));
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

  function lockedReason(ctx, ref, todayRefs) {
    if (ctx.days.some((d) => d.date < ctx.today && d.refs.includes(ref))) return 'Players have already seen this prompt, so it cannot change. Retire it and rewrite it as a new prompt instead.';
    return null;
  }

  async function prompt(ref) {
    const ctx = await load();
    const spec = ctx.byRef.get(ref);
    if (!spec) throw new StudioError(`No prompt ${ref}.`, 404);
    const p = spec.kind === 'rank' ? spec.survey : spec.estimate;
    const liveNow = await liveSchedule();
    const todayRefs = todayLineup(ctx, liveNow).refs;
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
    return check(ctx, kind, clean(kind, idOf(ref), input));
  }

  async function savePrompt(ref, input, { addNames = false } = {}) {
    const ctx = await load();
    const spec = ctx.byRef.get(ref);
    if (!spec) throw new StudioError(`No prompt ${ref}.`, 404);
    const liveNow = await liveSchedule();
    const locked = lockedReason(ctx, ref, todayLineup(ctx, liveNow).refs);
    if (locked) throw new StudioError(locked, 409);
    const p = clean(spec.kind, idOf(ref), input);
    const { problems, missingNames } = check(ctx, spec.kind, p);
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
    if (!why?.trim()) throw new StudioError('Say why, so new prompts avoid the same problem.');
    ctx.retired[ref] = why.trim();
    writeRetired(ctx.retired);
    const pool = candidates(ctx).map((c) => (c.ref === ref ? { ...c, retired: true } : c));
    const swapped = [];
    const schedule = { ...ctx.schedule };
    for (const date of Object.keys(schedule).filter((d) => d >= ctx.today && schedule[d].includes(ref))) {
      const { refs } = ctx.m.scheduler.swapPrompt({ schedule, pool, date, out: ref });
      schedule[date] = refs;
      swapped.push({ date, in: refs.find((r) => !ctx.schedule[date].includes(r)) });
    }
    if (swapped.length) writeFileSync(SCHEDULE_FILE, formatSchedule(schedule));
    return { retired: ref, swapped };
  }

  /** Retire a played prompt and copy it to a new id that can be edited. */
  async function rewrite(ref, why) {
    const ctx = await load();
    const spec = ctx.byRef.get(ref);
    if (!spec) throw new StudioError(`No prompt ${ref}.`, 404);
    const list = spec.kind === 'rank' ? ctx.m.surveys.SURVEYS : ctx.m.estimates.ESTIMATES;
    const id = Math.max(...list.map((p) => p.id)) + 1;
    const copy = JSON.parse(JSON.stringify({ ...(spec.kind === 'rank' ? spec.survey : spec.estimate), id }));
    writePrompt(spec.kind, copy);
    await retire(ref, why || 'rewritten');
    return { ref: `${spec.kind === 'rank' ? 'r' : 'e'}${id}` };
  }

  /**
   * Rewrite whole days at once, so a swap across two days lands together. Today
   * can change too; past days cannot. Only prompts being added to a day must be
   * approved, unplayed and in rotation, so a day that already holds others (a
   * random draw, say) can still be rearranged.
   */
  async function saveDays(changes) {
    const ctx = await load();
    const liveNow = await liveSchedule();
    const pool = new Map(ctx.m.daily.candidates().map((c) => [c.ref, c]));
    const played = playedRefs(ctx.days);
    const next = { ...ctx.schedule };
    const drafts = { ...ctx.drafts };
    const { RANK_PROMPTS, ESTIMATE_PROMPTS, ROUND_SIZE } = ctx.m.round;
    for (const [date, refs] of Object.entries(changes ?? {})) {
      if (!ctx.m.calendar.isDateKey(date)) throw new StudioError(`${date} is not a date.`);
      if (date < ctx.today) throw new StudioError(`${date} has passed, so it cannot change.`, 409);
      if (!Array.isArray(refs) || refs.length > ROUND_SIZE) throw new StudioError(`${date} holds at most seven prompts.`);
      const kinds = refs.map((r) => pool.get(r)?.kind);
      if (kinds.includes(undefined)) throw new StudioError(`${date} names a prompt that does not exist.`);
      if (kinds.filter((k) => k === 'rank').length > RANK_PROMPTS) throw new StudioError(`A day holds three rank prompts, and ${date} would have more.`);
      if (kinds.filter((k) => k === 'estimate').length > ESTIMATE_PROMPTS) throw new StudioError(`A day holds four estimates, and ${date} would have more.`);
      if (new Set(refs).size !== refs.length) throw new StudioError(`${date} holds the same prompt twice.`);
      const current = date === ctx.today ? todayLineup(ctx, liveNow).refs : (ctx.schedule[date] ?? ctx.drafts[date] ?? []);
      const added = refs.filter((r) => !current.includes(r));
      const seen = added.filter((r) => played.has(r));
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

  /** Pick every empty day in the week ahead. */
  async function fill() {
    const ctx = await load();
    const schedule = { ...ctx.schedule };
    const picked = [];
    for (let i = 1; i <= HORIZON; i++) {
      const date = ctx.m.calendar.addDays(ctx.today, i);
      if (schedule[date] || ctx.drafts[date]) continue;
      const left = pool({ ...ctx, schedule });
      const ranks = left.filter((c) => c.kind === 'rank').length;
      const horizon = Math.max(1, Math.floor(Math.min(ranks / 3, (left.length - ranks) / 4)));
      try {
        Object.assign(schedule, ctx.m.scheduler.extendSchedule({ schedule, pool: candidates(ctx), days: 1, from: date, horizon }));
      } catch (error) {
        // Ready ran out: keep the days already picked. Other days stay closed until more is written up.
        if (picked.length) break;
        const reason = error.message.replace(/^schedule: /, '').replace(/ unplayed\)\. Add prompts and run again\./, ' approved and unplayed).');
        throw new StudioError(`${picked.length ? `Filled ${picked.length} day${picked.length === 1 ? '' : 's'}, then stopped: ` : ''}${reason} Write up more ideas in Review.`, 409);
      }
      picked.push(date);
    }
    if (picked.length) writeFileSync(SCHEDULE_FILE, formatSchedule(schedule));
    return { picked, overview: await overview() };
  }

  /**
   * What a write-up draft would need fixing before it can be saved, without
   * saving it. Also returns the lexicon categories a rank draft can use.
   */
  async function checkIdeaDraft(kind, draft) {
    const ctx = await load();
    const list = kind === 'rank' ? ctx.m.surveys.SURVEYS : ctx.m.estimates.ESTIMATES;
    const p = clean(kind, Math.max(0, ...list.map((x) => x.id)) + 1, draft);
    return { ...check(ctx, kind, p), categories: Object.keys(ctx.m.lexicon.LEXICON).sort() };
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
    const list = kind === 'rank' ? ctx.m.surveys.SURVEYS : ctx.m.estimates.ESTIMATES;
    const id = Math.max(0, ...list.map((x) => x.id)) + 1;
    const p = clean(kind, id, draft);
    const { problems, missingNames } = check(ctx, kind, p);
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
    writePrompt(kind, JSON.parse(JSON.stringify(p)));
    const ref = `${kind === 'rank' ? 'r' : 'e'}${id}`;
    updateIdea(ideaId, { status: 'promoted', ref, promotedAt: Date.now() });
    return { ref, prompt: p };
  }

  async function addNames(category, names) {
    const ctx = await load();
    if (!ctx.m.lexicon.LEXICON[category]) throw new StudioError(`No lexicon pool for ${category}.`);
    const known = new Set(ctx.m.lexicon.LEXICON[category].map((e) => ctx.m.match.normalise(e.name)));
    const fresh = [...new Set(names.map((n) => String(n).trim()).filter((n) => n && !known.has(ctx.m.match.normalise(n))))];
    addLexiconNames(category, fresh);
    return { added: fresh };
  }

  return {
    overview, poolList, prompts, checkIdeaDraft, createFromIdea, history, prompt, checkDraft, savePrompt, retire, rewrite, saveDays, fill, addNames,
    refreshLive: () => liveSchedule(true),
    ideas: (status) => readIdeas().filter((i) => !status || i.status === status),
    decide(id, fields) {
      const allowed = Object.fromEntries(Object.entries(fields).filter(([k]) => ['status', 'note'].includes(k)));
      if (allowed.status && allowed.status !== 'new') allowed.decidedAt = Date.now();
      try {
        return updateIdea(id, allowed);
      } catch (error) {
        throw new StudioError(error.message, /no idea/.test(error.message) ? 404 : 400);
      }
    },
    addIdea(q) {
      if (!q?.trim()) throw new StudioError('Type the idea first.');
      return addIdeas([{ kind: 'raw', q: q.trim(), lens: 'mine', status: 'keep', decidedAt: Date.now() }])[0];
    },
  };
}
