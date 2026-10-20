import { describe, expect, it } from 'vitest';
import { ESTIMATES } from '../data/estimates';
import { SURVEYS } from '../data/surveys';
import { estimateScore, type PromptSpec } from '../game/round';
import type { Estimate, Survey } from '../game/types';
import { initialState, reducer, type Action, type AppState } from './reducer';
import {
  selectEstimate,
  selectGuessField,
  selectHeader,
  selectHint,
  selectRoundResults,
  selectScoreCard,
  selectSlots,
  selectStrikes,
} from './selectors';

const LAND = SURVEYS[0] as Survey;
const PIANO = ESTIMATES.find((e) => e.answer === 88) as Estimate; // slider 1 to 1,000
const rank = (survey: Survey): PromptSpec => ({ kind: 'rank', survey });
const est = (estimate: Estimate): PromptSpec => ({ kind: 'estimate', estimate });
const others = SURVEYS.slice(1, 4).map(rank); // with the first and three estimates: seven
const moreEst = ESTIMATES.filter((e) => e !== PIANO).slice(0, 3).map(est);

const run = (state: AppState, actions: Action[]) => actions.reduce(reducer, state);
const probe = (text: string): Action[] => [
  { type: 'draft', text },
  { type: 'submit' },
];
const start = (first: PromptSpec) =>
  reducer(initialState({ day: 1, seed: 1, skipArrival: true, prompts: [first, ...others, ...moreEst] }), { type: 'introDone', now: 0 });

describe('header', () => {
  it('names the kind of prompt, its place in the round, and the points banked', () => {
    expect(selectHeader(start(rank(LAND)))).toEqual({ kind: 'Rank', position: '1 / 7', total: 0 });
    const next = run(start(est(PIANO)), [...probe('88'), { type: 'endingDone' }, { type: 'continue' }]);
    expect(selectHeader(next)).toEqual({ kind: 'Rank', position: '2 / 7', total: 1000 });
  });
});

describe('rank prompt views', () => {
  it('describes slots, strikes and the search bar', () => {
    const s = run(start(rank(LAND)), [...probe('Canada'), ...probe('Peru')]);
    const slots = selectSlots(s);
    expect(slots[3]).toMatchObject({ locked: true, name: 'Canada', label: 'Rank 4, verified: Canada' });
    expect(slots[0]).toMatchObject({ locked: false, rare: true, label: 'Rank 1, empty' });
    expect(selectStrikes(s)).toEqual({ lamps: ['dead', 'lit', 'lit'], left: 2, label: '2 of 3 strikes left' });
    expect(selectGuessField(s)).toEqual({
      enabled: true,
      submitLabel: 'Probe',
      fieldLabel: 'Search the top five',
      placeholder: 'Search',
      reason: null,
    });
    expect(selectHint(s)).toEqual({ text: 'Strike.', tone: 'warn' });
  });

  it('shuts the field before and after the live part', () => {
    const intro = initialState({ day: 1, seed: 1, skipArrival: true, prompts: [rank(LAND), ...others, ...moreEst] });
    expect(selectGuessField(intro).reason).toBe('Stand by');
    expect(selectGuessField(initialState({ day: 1, seed: 1, prompts: [rank(LAND), ...others, ...moreEst] })).reason).toBe('Stand by');
    expect(selectGuessField(run(start(rank(LAND)), [{ type: 'timeUp' }])).reason).toBe('Survey closed');
  });

  it('has no slots on an estimate prompt', () => {
    expect(selectSlots(start(est(PIANO)))).toEqual([]);
    expect(selectStrikes(start(est(PIANO))).left).toBe(3);
  });
});

describe('estimate prompt view', () => {
  it('puts the thumb mid-scale until there is a number, then follows it on a log scale', () => {
    const s = start(est(PIANO));
    expect(selectEstimate(s)).toMatchObject({ unit: 'keys', value: null, position: 0.5, minLabel: '1', maxLabel: '1,000', enabled: true });
    expect(selectEstimate(reducer(s, { type: 'draft', text: '100' }))?.position).toBeCloseTo(2 / 3);
    expect(selectEstimate(start(rank(LAND)))).toBeNull();
  });

  it('says when an early probe was not a number', () => {
    expect(selectHint(run(start(est(PIANO)), probe('lots')))).toEqual({ text: 'Digits only.', tone: 'warn' });
  });
});

describe('score cards', () => {
  it('shows a rank prompt: points, slots locked, the true five, the round so far', () => {
    const s = run(start(rank(LAND)), [...probe('Russia'), { type: 'draft', text: '' }, { type: 'timeUp' }, { type: 'endingDone' }]);
    const card = selectScoreCard(s);
    expect(card).toMatchObject({ kind: 'rank', points: 200, max: 1000, locked: '1 / 5', ending: 'Time up', total: 200, totalMax: 7000, position: '1 / 7', last: false });
    expect(card?.kind === 'rank' && card.rows.map((r) => [r.name, r.found])).toEqual([
      ['Russia', true],
      ['China', false],
      ['United States', false],
      ['Canada', false],
      ['Brazil', false],
    ]);
  });

  it('labels an early skip clearly and reveals the remaining answers with earned points', () => {
    const s = run(start(rank(LAND)), [...probe('Russia'), { type: 'skipRank', now: 5000 }, { type: 'endingDone' }]);
    const card = selectScoreCard(s);
    expect(card).toMatchObject({ kind: 'rank', points: 200, locked: '1 / 5', ending: 'Skipped', total: 200 });
    expect(card?.kind === 'rank' && card.rows.filter((row) => row.found).map((row) => row.name)).toEqual(['Russia']);
    expect(selectGuessField(s).enabled).toBe(false);
  });

  it('shows an estimate with its guess, answer and magnitude of error', () => {
    const s = run(start(est(PIANO)), [...probe('44'), { type: 'endingDone' }]);
    const card = selectScoreCard(s);
    expect(card).toMatchObject({ kind: 'estimate', guess: '44', hasGuess: true, answer: '88', unit: 'keys', closeness: '2.0x off', points: estimateScore(44, 88) });
  });

  it('distinguishes a missing estimate from a numeric guess', () => {
    const card = selectScoreCard(run(start(est(PIANO)), [{ type: 'timeUp' }, { type: 'endingDone' }]));
    expect(card).toMatchObject({ kind: 'estimate', guess: 'No estimate', hasGuess: false, answer: '88', closeness: 'No estimate' });
  });

  it('is absent while a prompt is live', () => {
    expect(selectScoreCard(start(rank(LAND)))).toBeNull();
  });
});

describe('round results', () => {
  it('lists every prompt in play order with its detail, the total and the bests', () => {
    let s = start(est(PIANO));
    s = run(s, [...probe('88'), { type: 'endingDone' }, { type: 'continue' }, { type: 'introDone', now: 0 }]);
    s = run(s, [...probe('Nile'), ...probe('Amazon'), { type: 'timeUp' }, { type: 'endingDone' }, { type: 'continue' }]);
    for (let i = 2; i < 7; i++) s = run(s, [{ type: 'introDone', now: 0 }, { type: 'timeUp' }, { type: 'endingDone' }, { type: 'continue' }]);
    expect(s.phase).toBe('finish');
    expect(selectScoreCard(s)).toMatchObject({ last: true, position: '7 / 7', total: 1400 });
    s = reducer(s, { type: 'finishDone' });
    expect(s.phase).toBe('results');
    expect(selectScoreCard(s)).toBeNull();
    const view = selectRoundResults(s);
    expect(view.rows).toHaveLength(7);
    expect(view.rows[0]).toMatchObject({ kind: 'Estimate', points: 1000, detail: { kind: 'estimate', guess: '88', truth: '88', closeness: 'Exact' } });
    expect(view.rows[1]).toMatchObject({ kind: 'Rank', points: 400 });
    expect(view.rows[1]?.detail.kind === 'rank' && view.rows[1].detail.pairs[0]).toEqual({ rank: 1, yours: 'Nile', truth: 'Nile' });
    expect(view.total).toBe(1400);
    expect(view.max).toBe(7000);
    expect(view.summary[0]).toBe('7 / 7');
    expect(view.summary.join('\n')).toMatch(/Best estimate: .* Exact/);
    expect(view.summary.join('\n')).toMatch(/Best rank: Longest rivers 2 \/ 5/);
  });
});
