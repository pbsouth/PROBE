import { describe, expect, it } from 'vitest';
import { ESTIMATES } from '../test/fixtures';
import { SURVEYS } from '../test/fixtures';
import { ESTIMATE_CHEER_FROM, estimateScore, sliderPosition, type PromptSpec } from '../game/round';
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
const PIANO = ESTIMATES.find((e) => e.answer === 88) as Estimate; // slider 5 to 200
const rank = (survey: Survey): PromptSpec => ({ kind: 'rank', survey });
const est = (estimate: Estimate): PromptSpec => ({ kind: 'estimate', estimate });
const others = SURVEYS.slice(1, 4).map(rank); // with the first and three estimates: seven
const FIVE = ['Russia', 'China', 'United States', 'Canada', 'Brazil'];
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
    });
    expect(selectHint(s)).toEqual({ text: 'Strike.', tone: 'warn' });
  });

  it('says the whole form is verified once the fifth answer locks', () => {
    expect(selectHint(run(start(rank(LAND)), FIVE.slice(0, 4).flatMap(probe)))).toEqual({ text: 'Verified.', tone: 'ok' });
    expect(selectHint(run(start(rank(LAND)), FIVE.flatMap(probe)))).toEqual({ text: 'All five verified.', tone: 'ok' });
  });

  it('shuts the field before and after the live part', () => {
    const intro = initialState({ day: 1, seed: 1, skipArrival: true, prompts: [rank(LAND), ...others, ...moreEst] });
    expect(selectGuessField(intro).enabled).toBe(false);
    expect(selectGuessField(initialState({ day: 1, seed: 1, prompts: [rank(LAND), ...others, ...moreEst] })).enabled).toBe(false);
    expect(selectGuessField(run(start(rank(LAND)), [{ type: 'timeUp' }])).enabled).toBe(false);
  });

  it('has no slots on an estimate prompt', () => {
    expect(selectSlots(start(est(PIANO)))).toEqual([]);
    expect(selectStrikes(start(est(PIANO))).left).toBe(3);
  });
});

describe('estimate prompt view', () => {
  it('puts the thumb mid-scale until there is a number, then follows it on a log scale', () => {
    const s = start(est(PIANO));
    expect(selectEstimate(s)).toMatchObject({ unit: 'keys', value: null, position: 0.5, minLabel: '5', maxLabel: '200', enabled: true });
    expect(selectEstimate(reducer(s, { type: 'draft', text: '50' }))?.position).toBeCloseTo(1 / Math.log10(40));
    expect(selectEstimate(start(rank(LAND)))).toBeNull();
  });

  it('writes a shortened unit out in full, while the guess itself stays short', () => {
    const japan = ESTIMATES.find((e) => e.unit === 'million people') as Estimate;
    const s = start(est(japan));
    expect(selectEstimate(s)).toMatchObject({ unit: 'people', magnitude: 'million', readout: null, minLabel: '5,000,000', maxLabel: '500,000,000' });
    const locked = run(s, probe('120'));
    expect(selectEstimate(locked)).toMatchObject({ value: 120, readout: '120,000,000', reveal: { answer: '123,800,000' } });
    expect(locked.results[0]).toMatchObject({ guess: 120, answer: 123.8 });
    expect(selectScoreCard(locked)).toMatchObject({ guess: '120', answer: '123.8', unit: 'million people' });
  });

  it('says when an early probe was not a number', () => {
    expect(selectHint(run(start(est(PIANO)), probe('lots')))).toEqual({ text: 'Digits only.', tone: 'warn' });
  });

  it('keeps the answer back while the clock runs, then reveals it on the slider beside the locked guess', () => {
    const s = start(est(PIANO));
    expect(selectEstimate(reducer(s, { type: 'draft', text: '153' }))?.reveal).toBeNull();
    const locked = selectEstimate(run(s, probe('153')));
    expect(locked).toMatchObject({ value: 153, enabled: false, reveal: { answer: '88' } });
    expect(locked?.reveal?.at).toBeCloseTo(sliderPosition(88, PIANO.min, PIANO.max) as number);
  });

  it('glows near from the cheer threshold up and far below it, or with nothing to compare', () => {
    expect(estimateScore(153, 88)).toBeGreaterThanOrEqual(ESTIMATE_CHEER_FROM);
    expect(estimateScore(155, 88)).toBeLessThan(ESTIMATE_CHEER_FROM);
    const s = start(est(PIANO));
    expect(selectEstimate(run(s, probe('153')))?.reveal?.near).toBe(true);
    expect(selectEstimate(run(s, probe('155')))?.reveal?.near).toBe(false);
    expect(selectEstimate(reducer(s, { type: 'timeUp' }))?.reveal).toMatchObject({ answer: '88', near: false });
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

  it('celebrates a perfect score and an estimate within 5%, and nothing else', () => {
    const fanfare = (guess: string) => selectScoreCard(run(start(est(PIANO)), [...probe(guess), { type: 'endingDone' }]))?.fanfare;
    expect(fanfare('88')).toBe('max');
    expect(fanfare('92')).toBe('close');
    expect(fanfare('84')).toBe('close');
    expect(fanfare('93')).toBeNull();
    expect(fanfare('44')).toBeNull();
    const sweep = run(start(rank(LAND)), [...FIVE.flatMap(probe), { type: 'endingDone' }]);
    expect(selectScoreCard(sweep)).toMatchObject({ points: 1000, fanfare: 'max' });
    const four = run(start(rank(LAND)), [...FIVE.slice(0, 4).flatMap(probe), { type: 'skipRank', now: 5000 }, { type: 'endingDone' }]);
    expect(selectScoreCard(four)?.fanfare).toBeNull();
  });
});

describe('round results', () => {
  it('lists every prompt in play order with its detail and total', () => {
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
    expect(view.rows[1]?.detail.kind === 'rank' && view.rows[1].detail.pairs[0]).toEqual({ rank: 1, yours: 'Nile', truth: 'Nile', value: '4,132' });
    expect(view.total).toBe(1400);
    expect(view.max).toBe(7000);
  });
});
