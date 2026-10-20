import { describe, expect, it } from 'vitest';
import { SURVEYS } from '../data/surveys';
import { createGame } from '../game/engine';
import { EMPTY_STATS } from '../game/stats';
import type { GuessOutcome, Survey } from '../game/types';
import { initialState, reducer, type Action, type AppState } from './reducer';
import {
  hintFor,
  selectGuessField,
  selectHint,
  selectResult,
  selectShareText,
  selectSlots,
  selectStatsSummary,
  selectStrikes,
} from './selectors';

const SURVEY = SURVEYS[0] as Survey;
const start = (): AppState =>
  initialState({ day: 3, survey: SURVEY, game: createGame(SURVEY), stats: EMPTY_STATS, skipArrival: true });
const run = (state: AppState, actions: Action[]) => actions.reduce(reducer, state);
const probe = (text: string): Action[] => [
  { type: 'draft', text },
  { type: 'submit' },
];

describe('selectSlots', () => {
  it('describes each slot for sight and for screen readers', () => {
    const s = run(start(), probe('Russia'));
    const [one, two, three] = selectSlots(s);
    expect(one).toMatchObject({ locked: true, rare: true, name: 'Russia', selectable: false, label: 'Rank 1, verified: Russia' });
    expect(two).toMatchObject({ selected: true, selectable: true, label: 'Rank 2, empty, selected' });
    expect(three).toMatchObject({ selected: false, rare: false, label: 'Rank 3, empty' });
  });

  it('makes nothing selectable outside play', () => {
    const s = initialState({ day: 3, survey: SURVEY, game: createGame(SURVEY), stats: EMPTY_STATS });
    expect(selectSlots(s).some((v) => v.selectable)).toBe(false);
  });
});

describe('selectStrikes', () => {
  it('kills lamps left to right as strikes are spent', () => {
    const s = run(start(), probe('Peru'));
    expect(selectStrikes(s)).toEqual({ lamps: ['dead', 'lit', 'lit'], left: 2, label: '2 of 3 strikes left' });
  });
});

describe('hints', () => {
  it.each<[GuessOutcome | null, string]>([
    [null, 'Pick a slot, then probe.'],
    [{ kind: 'locked', rank: 2, text: 'China' }, 'Verified. China is #2.'],
    [{ kind: 'misplaced', rank: 2, actualRank: 1, direction: 'higher', text: 'Russia' }, 'On the list. Ranks higher.'],
    [{ kind: 'misplaced', rank: 2, actualRank: 4, direction: 'lower', text: 'Canada' }, 'On the list. Ranks lower.'],
    [{ kind: 'miss', rank: 2, text: 'Peru' }, 'Not on the list.'],
    [{ kind: 'duplicate', rank: 2, text: 'Peru' }, 'Already probed.'],
    [{ kind: 'ignored', reason: 'ambiguous' }, 'Signal unclear. Be more specific.'],
    [{ kind: 'ignored', reason: 'no-rank' }, 'Pick a slot first.'],
    [{ kind: 'ignored', reason: 'finished' }, 'Survey closed.'],
  ])('%j says %j', (outcome, text) => {
    expect(hintFor(outcome).text).toBe(text);
  });

  it('reads the latest guess', () => {
    expect(selectHint(run(start(), probe('Peru'))).tone).toBe('warn');
  });
});

describe('selectGuessField', () => {
  it('labels the field and key with the selected rank', () => {
    expect(selectGuessField(start())).toMatchObject({
      enabled: true,
      submitLabel: 'Probe #1',
      submitName: 'Probe rank 1',
      fieldLabel: 'Guess for rank 1',
      reason: null,
    });
  });

  it('explains why it is shut', () => {
    const noRank = { ...start(), game: { ...createGame(SURVEY), selectedRank: null } };
    expect(selectGuessField(noRank)).toMatchObject({ enabled: false, reason: 'Pick a slot first', submitLabel: 'Probe' });
    const over = run(start(), [{ type: 'abandon' }]);
    expect(selectGuessField(over).reason).toBe('Survey closed');
  });
});

describe('selectResult', () => {
  it('is null while playing', () => {
    expect(selectResult(start())).toBeNull();
  });

  it('lists the true top five, marking what the player found', () => {
    const s = run(start(), [...probe('Russia'), ...probe('Peru'), ...probe('Chad'), ...probe('Mali')]);
    const r = selectResult(s);
    expect(r?.status).toBe('lost');
    expect(r?.stamp).toBe('Survey\nterminated');
    expect(r?.rows.map((row) => [row.name, row.found])).toEqual([
      ['Russia', true],
      ['China', false],
      ['United States', false],
      ['Canada', false],
      ['Brazil', false],
    ]);
    expect(r?.unit).toBe('km²');
    expect(r?.summary).toBe('1 of 5 verified, 3 of 3 strikes used');
    expect(r?.source).toBe('CIA World Factbook, land area, 2024');
  });
});

describe('summary and share', () => {
  it('summarises stats and only offers share text once the game is over', () => {
    const s = start();
    expect(selectStatsSummary(s)).toEqual({ played: 0, winRate: 0, currentStreak: 0, bestStreak: 0 });
    expect(selectShareText(s)).toBeNull();
    expect(selectShareText(run(s, [{ type: 'abandon' }]))).toMatch(/^PROBE #3\nBiggest countries\n/);
  });
});
