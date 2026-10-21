import { describe, expect, it } from 'vitest';
import { ESTIMATES } from '../data/estimates';
import { SURVEYS } from '../data/surveys';
import { estimateScore, type PromptSpec } from '../game/round';
import type { Estimate, Survey } from '../game/types';
import { loadDay, saveDay, type StoragePort } from '../storage';
import { currentPrompt, initialState, reducer, restoreResults, savedProgress, type Action, type AppState } from './reducer';

const LAND = SURVEYS[0] as Survey; // Russia, China, United States, Canada, Brazil
const RIVERS = SURVEYS[1] as Survey;
const PIANO = ESTIMATES.find((e) => e.answer === 88) as Estimate;
const MOON = ESTIMATES.find((e) => e.answer === 238_855) as Estimate;

const rank = (survey: Survey): PromptSpec => ({ kind: 'rank', survey });
const est = (estimate: Estimate): PromptSpec => ({ kind: 'estimate', estimate });
const LINEUP: PromptSpec[] = [rank(LAND), est(PIANO), rank(RIVERS), est(MOON), est(ESTIMATES[0] as Estimate), rank(SURVEYS[2] as Survey), est(ESTIMATES[1] as Estimate)];

const T0 = 1_000_000;

function start(prompts: PromptSpec[] = LINEUP): AppState {
  return reducer(initialState({ day: 1, seed: 9, skipArrival: true, prompts }), { type: 'introDone', now: T0 });
}

const run = (state: AppState, actions: Action[]) => actions.reduce(reducer, state);
const probe = (text: string): Action[] => [
  { type: 'draft', text },
  { type: 'submit' },
];

describe('starting a round', () => {
  it('draws seven prompts from the seed and opens on the popup', () => {
    const s = initialState({ day: 3, seed: 1234 });
    expect(s.prompts).toHaveLength(7);
    expect(s.phase).toBe('welcome');
    expect(s.index).toBe(0);
    expect(s.results).toEqual([]);
    expect(s.game === null).toBe(s.prompts[0]?.kind === 'estimate');
    expect(initialState({ day: 3, seed: 1234 }).prompts).toEqual(s.prompts);
  });

  it('goes popup, arrival, Begin, intro, then live with the clock set for the kind of prompt', () => {
    const welcome = initialState({ day: 1, seed: 9, prompts: LINEUP });
    expect(reducer(welcome, { type: 'begin' })).toBe(welcome); // Begin only once the pad has arrived
    const arriving = reducer(welcome, { type: 'welcomeDone' });
    expect(arriving.phase).toBe('arrival');
    const ready = reducer(arriving, { type: 'arrivalDone' });
    expect(ready.phase).toBe('ready');
    expect(ready.deadline).toBeNull();
    expect(reducer(ready, { type: 'arrivalDone' })).toBe(ready);
    const intro = reducer(ready, { type: 'begin' });
    expect(intro.phase).toBe('intro');
    expect(intro.deadline).toBeNull();
    const live = reducer(intro, { type: 'introDone', now: T0 });
    expect(live.phase).toBe('prompt');
    expect(live.deadline).toBe(T0 + 60_000);
    expect(reducer(live, { type: 'introDone', now: T0 + 5 })).toBe(live);
  });
});

describe('a rank prompt', () => {
  it('locks through the engine and scores 200 a slot when all five lock', () => {
    const s = run(start(), [...probe('Russia'), ...probe('China'), ...probe('USA'), ...probe('Canada'), ...probe('Brazil')]);
    expect(s.phase).toBe('ending');
    expect(s.deadline).toBeNull();
    expect(s.results[0]).toMatchObject({ kind: 'rank', points: 1000, locked: 5, ended: 'complete' });
  });

  it('drops an item into its own slot from the one search bar', () => {
    const s = run(start(), probe('Canada')); // ranks 4th
    expect(s.game?.slots.map((x) => x.filled)).toEqual([null, null, null, 'Canada', null]);
    expect(s.game?.strikes).toHaveLength(0);
    expect(s.last?.outcome).toMatchObject({ kind: 'locked', rank: 4 });
    expect(s.game?.selectedRank).toBeNull();
    expect(s.phase).toBe('prompt');
  });

  it('ends on the third strike, scoring only what locked', () => {
    const s = run(start(), [...probe('Russia'), ...probe('Peru'), ...probe('Chad'), ...probe('Mali')]);
    expect(s.results[0]).toMatchObject({ points: 200, locked: 1, ended: 'struck-out' });
    expect(s.phase).toBe('ending');
  });

  it('keeps duplicates free and an unclear guess in the field', () => {
    const dup = run(start(), [...probe('Peru'), ...probe('peru')]);
    expect(dup.game?.strikes).toHaveLength(1);
    expect(dup.last?.outcome.kind).toBe('duplicate');
    const unclear = run(start(), probe('united'));
    expect(unclear.last?.outcome).toMatchObject({ kind: 'ignored', reason: 'ambiguous' });
    expect(unclear.draft).toBe('united');
  });

  it('freezes the pad as it is when time runs out', () => {
    const before = run(start(), [...probe('Russia'), ...probe('Peru')]);
    const s = reducer({ ...before, draft: 'half a gue' }, { type: 'timeUp' });
    expect(s.game?.slots.map((x) => x.filled)).toEqual(['Russia', null, null, null, null]);
    expect(s.game?.strikes).toHaveLength(1);
    expect(s.game?.status).toBe('abandoned');
    expect(s.draft).toBe('');
    expect(s.results[0]).toMatchObject({ points: 200, locked: 1, ended: 'time' });
  });

  it('skips early with earned points, without submitting the draft or spending a strike', () => {
    const before = run(start(), [...probe('Russia'), ...probe('Canada'), ...probe('Peru'), { type: 'draft', text: 'Brazil' }]);
    const skipped = reducer(before, { type: 'skipRank', now: T0 + 5000 });
    expect(skipped).toMatchObject({ phase: 'ending', draft: '', deadline: null });
    expect(skipped.results[0]).toMatchObject({ kind: 'rank', points: 400, locked: 2, ended: 'skipped' });
    expect(skipped.game?.slots).toBe(before.game?.slots);
    expect(skipped.game?.strikes).toBe(before.game?.strikes);
    expect(skipped.game?.history).toBe(before.game?.history);
    expect(skipped.game?.status).toBe('abandoned');
    const next = run(skipped, [{ type: 'endingDone' }, { type: 'continue' }]);
    expect(next).toMatchObject({ index: 1, phase: 'intro', draft: '', deadline: null, game: null });
    expect(next.results).toBe(skipped.results);
  });

  it('can skip an empty rank prompt for zero points', () => {
    const skipped = reducer(start(), { type: 'skipRank', now: T0 });
    expect(skipped.results[0]).toMatchObject({ points: 0, locked: 0, ended: 'skipped', slots: [null, null, null, null, null] });
    expect(skipped.game?.strikes).toHaveLength(0);
  });

  it('treats a skip at or after the deadline as time up', () => {
    const before = run(start(), probe('Russia'));
    for (const now of [T0 + 60_000, T0 + 61_000]) {
      const expired = reducer(before, { type: 'skipRank', now });
      expect(expired.results[0]).toMatchObject({ points: 200, locked: 1, ended: 'time' });
      expect(expired.deadline).toBeNull();
    }
  });

  it('only permits skipping a live rank prompt', () => {
    const intro = initialState({ day: 1, seed: 9, skipArrival: true, prompts: LINEUP });
    const estimate = start([est(PIANO), ...LINEUP.slice(1)]);
    expect(reducer(intro, { type: 'skipRank', now: T0 })).toBe(intro);
    expect(reducer(estimate, { type: 'skipRank', now: T0 })).toBe(estimate);
  });

  it('ignores a submit that does not change anything', () => {
    const s = start();
    expect(run(s, probe('   '))).toEqual({ ...s, draft: '   ' });
  });
});

describe('an estimate prompt', () => {
  const atEstimate = () => run(start([est(PIANO), ...LINEUP.slice(1)]), []);

  it('takes a typed number early and scores it', () => {
    const s = run(atEstimate(), probe('88'));
    expect(s.results[0]).toMatchObject({ kind: 'estimate', guess: 88, points: 1000, ratio: 1 });
    expect(s.phase).toBe('ending');
  });

  it('refuses an early probe that is not a number, without scoring it', () => {
    const live = atEstimate();
    const s = run(live, probe('lots'));
    expect(s.phase).toBe('prompt');
    expect(s.results).toEqual([]);
    expect(s.refused).toBe(1);
  });

  it('submits whatever is in the field when time runs out', () => {
    const typed = run(atEstimate(), [{ type: 'draft', text: '44' }, { type: 'timeUp' }]);
    expect(typed.results[0]).toMatchObject({ guess: 44, points: estimateScore(44, 88) });
    const empty = run(atEstimate(), [{ type: 'timeUp' }]);
    expect(empty.results[0]).toMatchObject({ guess: null, points: 0 });
  });

  it('runs a 30-second clock', () => {
    expect(atEstimate().deadline).toBe(T0 + 30_000);
  });
});

describe('the round', () => {
  it('ignores submit and time up once the prompt has closed, so they cannot race', () => {
    const closed = run(start(), [{ type: 'timeUp' }]);
    expect(reducer(closed, { type: 'timeUp' })).toBe(closed);
    expect(reducer(closed, { type: 'submit' })).toBe(closed);
    expect(closed.results).toHaveLength(1);
  });

  it('records one result when skipping races with submit, timeout or a second skip', () => {
    const before = run(start(), [...probe('Russia'), { type: 'draft', text: 'China' }]);
    const skipped = reducer(before, { type: 'skipRank', now: T0 + 10_000 });
    expect(reducer(skipped, { type: 'submit' })).toBe(skipped);
    expect(reducer(skipped, { type: 'timeUp' })).toBe(skipped);
    expect(reducer(skipped, { type: 'skipRank', now: T0 + 10_001 })).toBe(skipped);
    expect(skipped.results).toHaveLength(1);
    expect(skipped.results[0]?.points).toBe(200);

    const expired = reducer(before, { type: 'timeUp' });
    expect(reducer(expired, { type: 'skipRank', now: T0 + 60_000 })).toBe(expired);
    const complete = run(start(), [...probe('Russia'), ...probe('China'), ...probe('USA'), ...probe('Canada'), ...probe('Brazil')]);
    expect(reducer(complete, { type: 'skipRank', now: T0 + 10_000 })).toBe(complete);
  });

  it('shows a score card, then moves to the next prompt fresh', () => {
    const ending = run(start(), [...probe('Peru'), { type: 'timeUp' }]);
    const card = reducer(ending, { type: 'endingDone' });
    expect(card.phase).toBe('score');
    const next = reducer(card, { type: 'continue' });
    expect(next).toMatchObject({ index: 1, phase: 'intro', game: null, draft: '', last: null, deadline: null });
    expect(reducer(next, { type: 'continue' })).toBe(next);
  });

  it('finishes all seven prompts before the departure, even with a zero score', () => {
    let s = start();
    for (let i = 0; i < 7; i++) {
      expect(reducer(s, { type: 'finishDone' })).toBe(s);
      s = run(s, [{ type: 'timeUp' }, { type: 'endingDone' }, { type: 'continue' }]);
      if (i < 6) {
        expect(s.phase).toBe('intro');
        s = reducer(s, { type: 'introDone', now: T0 });
      }
    }
    expect(s.phase).toBe('finish');
    expect(s.deadline).toBeNull();
    expect(s.results).toHaveLength(7);
    expect(s.results.every((result) => result.points === 0)).toBe(true);
    expect(s.results.map((r) => r.kind)).toEqual(LINEUP.map((p) => p.kind));
    expect(reducer(s, { type: 'continue' })).toBe(s);
    expect(reducer(s, { type: 'submit' })).toBe(s);
    expect(reducer(s, { type: 'timeUp' })).toBe(s);

    const results = reducer(s, { type: 'finishDone' });
    expect(results.phase).toBe('results');
    expect(results.results).toBe(s.results);
    expect(reducer(results, { type: 'finishDone' })).toBe(results);
    // One round a day: nothing starts another.
    for (const action of [{ type: 'begin' }, { type: 'continue' }, { type: 'introDone', now: T0 }] as Action[]) {
      expect(reducer(results, action)).toBe(results);
    }
  });

  it('uses the same completion step for a perfect round without changing its points', () => {
    let s = start(Array.from({ length: 7 }, () => est(PIANO)));
    for (let i = 0; i < 7; i++) {
      s = run(s, [...probe('88'), { type: 'endingDone' }, { type: 'continue' }]);
      if (i < 6) s = reducer(s, { type: 'introDone', now: T0 });
    }
    expect(s.phase).toBe('finish');
    expect(s.results.reduce((total, result) => total + result.points, 0)).toBe(7000);
    const results = reducer(s, { type: 'finishDone' });
    expect(results.phase).toBe('results');
    expect(results.results).toBe(s.results);
  });
});

describe('dialogs and toasts', () => {
  it('opens and closes the how-to', () => {
    const open = reducer(start(), { type: 'openDialog', dialog: 'howto' });
    expect(open.dialog).toBe('howto');
    const closed = reducer(open, { type: 'closeDialog' });
    expect(closed.dialog).toBeNull();
    expect(reducer(closed, { type: 'closeDialog' })).toBe(closed);
  });

  it('only clears the toast it was asked to clear', () => {
    const a = reducer(start(), { type: 'toast', message: 'one' });
    const b = reducer(a, { type: 'toast', message: 'two' });
    expect(reducer(b, { type: 'toastDone', seq: a.toast?.seq ?? -1 })).toBe(b);
    expect(reducer(b, { type: 'toastDone', seq: b.toast?.seq ?? -1 }).toast).toBeNull();
  });

  it('ignores a draft that did not change', () => {
    const s = start();
    expect(reducer(s, { type: 'draft', text: '' })).toBe(s);
  });
});

describe('saving and resuming the day', () => {
  const later = (state: AppState) => ({ results: JSON.parse(JSON.stringify(savedProgress(state).results)), live: savedProgress(state).live });
  const resume = (saved: ReturnType<typeof later> | null, now = T0, prompts = LINEUP) =>
    initialState({ day: 1, seed: 9, roundId: 'today', prompts, saved, now });

  it('saves nothing live outside a running prompt', () => {
    const fresh = initialState({ day: 1, seed: 9, prompts: LINEUP });
    expect(savedProgress(fresh)).toEqual({ results: [], live: null });
  });

  it('reopens a finished day on its results', () => {
    let s = start();
    for (let i = 0; i < 7; i++) {
      s = run(s, [{ type: 'timeUp' }, { type: 'endingDone' }, { type: 'continue' }]);
      if (i < 6) s = reducer(s, { type: 'introDone', now: T0 });
    }
    const back = resume(later(s));
    expect(back).toMatchObject({ phase: 'results', roundId: 'today', index: 6 });
    expect(back.results).toEqual(s.results);
  });

  it('opens again between prompts and resumes at the next one', () => {
    const s = run(start(), [...probe('Russia'), ...probe('China'), { type: 'timeUp' }, { type: 'endingDone' }]);
    const back = resume(later(s));
    expect(back).toMatchObject({ phase: 'welcome', index: 1, deadline: null });
    expect(back.results).toEqual(s.results);
    expect(back.results[0]).toMatchObject({ points: 400, locked: 2, ended: 'time' });
    const live = run(back, [{ type: 'welcomeDone' }, { type: 'arrivalDone' }, { type: 'begin' }, { type: 'introDone', now: T0 }]);
    expect(live).toMatchObject({ phase: 'prompt', index: 1 });
    expect(currentPrompt(live).kind).toBe('estimate');
  });

  it('puts a live rank prompt back in play with its guesses and the clock it had', () => {
    const s = run(start(), [...probe('Russia'), ...probe('Peru'), ...probe('canda')]);
    const back = resume(later(s), T0 + 20_000);
    expect(back).toMatchObject({ phase: 'prompt', index: 0, deadline: T0 + 60_000 });
    expect(back.game?.slots.map((x) => x.filled)).toEqual(['Russia', null, null, 'Canada', null]);
    expect(back.game?.strikes).toHaveLength(1);
    expect(back.game?.history).toEqual(s.game?.history);
  });

  it('scores a live prompt whose clock ran out while the page was closed', () => {
    const rank = run(start(), probe('Russia'));
    expect(resume(later(rank), T0 + 61_000)).toMatchObject({ phase: 'score', index: 0 });
    expect(resume(later(rank), T0 + 61_000).results[0]).toMatchObject({ points: 200, ended: 'time' });

    const lineup = [est(PIANO), ...LINEUP.slice(1)];
    const estimating = run(start(lineup), [{ type: 'draft', text: '88' }]);
    const back = resume(later(estimating), T0 + 31_000, lineup);
    expect(back).toMatchObject({ phase: 'score', index: 0 });
    expect(back.results[0]).toMatchObject({ kind: 'estimate', points: 1000 });
  });

  it('re-scores saved results by the rules and stops at the first that does not fit', () => {
    const s = run(start(), [...probe('Russia'), { type: 'timeUp' }, { type: 'endingDone' }, { type: 'continue' }, { type: 'introDone', now: T0 }, ...probe('88')]);
    const saved = later(s);
    expect(restoreResults(LINEUP, saved.results)).toEqual(s.results);
    const inflated = [{ ...saved.results[0], points: 1000, locked: 5 }, saved.results[1]];
    expect(restoreResults(LINEUP, inflated)).toEqual(s.results);
    expect(restoreResults(LINEUP, [{ ...saved.results[0], surveyId: 99 }, saved.results[1]])).toEqual([]);
    expect(restoreResults(LINEUP, [saved.results[0], { ...saved.results[1], guess: -4 }])).toEqual([s.results[0]]);
    expect(restoreResults(LINEUP, [{ ...saved.results[0], slots: ['Peru', null, null, null, null] }])).toEqual([]);
    expect(restoreResults(LINEUP, [null, 'junk'])).toEqual([]);
  });

  it('does not apply a later live prompt to a damaged result in the saved prefix', () => {
    const first = run(start(), [...probe('Russia'), { type: 'timeUp' }]);
    const saved = {
      results: [null],
      live: { guesses: [], draft: '88', deadline: T0 + 30_000 },
    };
    for (const now of [T0, T0 + 60_000]) {
      expect(resume(saved, now)).toMatchObject({ phase: 'welcome', index: 0, results: [], deadline: null, draft: '' });
      // Keep valid earlier results, but do not use a later prompt's guesses or deadline.
      expect(resume({ ...saved, results: [first.results[0], null] }, now)).toMatchObject({
        phase: 'welcome', index: 1, results: first.results, deadline: null, draft: '',
      });
    }
  });

  it('keeps saving live progress after more than 200 free repeat guesses', () => {
    let state = run(start(), probe('Russia'));
    for (let i = 0; i < 205; i++) state = run(state, probe('Russia'));
    state = run(state, [...probe('Canada'), ...probe('Peru')]);
    const values = new Map<string, string>();
    const storage: StoragePort = {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => { values.set(key, value); },
    };
    saveDay({ date: '2026-10-21', lineup: 'r1', roundId: 'today', ...savedProgress(state) }, storage);
    const saved = loadDay('2026-10-21', storage);
    expect(saved).not.toBeNull();
    const back = initialState({ day: 1, seed: 9, prompts: LINEUP, saved, now: T0 + 20_000 });
    expect(back).toMatchObject({ phase: 'prompt', deadline: state.deadline, results: [] });
    expect(back.game?.slots).toEqual(state.game?.slots);
    expect(back.game?.strikes.map((strike) => strike.kind)).toEqual(state.game?.strikes.map((strike) => strike.kind));
    // Repeats remain free after restore as well.
    const repeat = run(back, probe('Russia'));
    expect(repeat.last?.outcome.kind).toBe('duplicate');
    expect(repeat.game?.strikes).toEqual(back.game?.strikes);
  });
});

describe('an estimate with whole-number units', () => {
  it('counts a typed decimal as the nearest whole number', () => {
    const s = run(start([est(PIANO), ...LINEUP.slice(1)]), probe('87.6'));
    expect(s.results[0]).toMatchObject({ guess: 88, points: 1000 });
  });
});
