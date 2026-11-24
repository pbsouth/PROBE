import { describe, expect, it } from 'vitest';
import { LEXICON } from '../data/lexicon';
import { SURVEYS } from '../test/fixtures';
import { normalise } from './match';
import {
  abandon,
  createGame,
  filledCount,
  guess,
  guessAnywhere,
  isFinished,
  lowestEmptyRank,
  remainingStrikes,
  selectRank,
  strikesFromHistory,
} from './engine';
import { RANKS, type GameState, type Rank, type Survey } from './types';

// Biggest countries by land area: Russia, China, United States, Canada, Brazil.
const SURVEY = SURVEYS[0] as Survey;

/** Plays a script of [rank, text] pairs from a fresh game, returning every intermediate result. */
function play(script: Array<[Rank, string]>, from: GameState = createGame(SURVEY)) {
  let state = from;
  const outcomes = [];
  for (const [rank, text] of script) {
    state = selectRank(state, rank);
    const r = guess(state, SURVEY, text, LEXICON);
    state = r.state;
    outcomes.push(r.outcome);
  }
  return { state, outcomes };
}

describe('createGame', () => {
  it('starts with five empty slots, slot 1 selected, no strikes', () => {
    const g = createGame(SURVEY);
    expect(g.surveyId).toBe(SURVEY.id);
    expect(g.slots.map((s) => [s.rank, s.filled])).toEqual(RANKS.map((r) => [r, null]));
    expect(g.selectedRank).toBe(1);
    expect(g.status).toBe('playing');
    expect(remainingStrikes(g)).toBe(3);
    expect(filledCount(g)).toBe(0);
    expect(isFinished(g)).toBe(false);
  });
});

describe('happy path', () => {
  it('locks all five, advancing selection, and wins', () => {
    let state = createGame(SURVEY);
    const steps: Array<[string, Rank | null]> = [
      ['Russia', 2],
      ['china', 3],
      ['USA', 4], // alias
      ['Canada', 5],
      ['brazl', null], // typo, still locks
    ];
    for (const [text, nextSelected] of steps) {
      const before = state.selectedRank as Rank;
      const r = guess(state, SURVEY, text, LEXICON);
      expect(r.outcome).toMatchObject({ kind: 'locked', rank: before });
      expect(r.state.selectedRank).toBe(nextSelected);
      state = r.state;
    }
    expect(state.status).toBe('won');
    expect(state.slots.map((s) => s.filled)).toEqual(['Russia', 'China', 'United States', 'Canada', 'Brazil']);
    expect(state.strikes).toEqual([]);
    expect(state.history.every((h) => h.outcome === 'locked')).toBe(true);
  });

  it('advances to the lowest empty rank, not simply the next one', () => {
    const { state } = play([
      [3, 'United States'],
      [1, 'Russia'],
    ]);
    expect(state.selectedRank).toBe(2);
  });
});

describe('loss path', () => {
  it('ends on the third strike, clearing the selection', () => {
    const { state, outcomes } = play([
      [1, 'Austria'],
      [1, 'Wakanda'],
      [2, 'Canada'], // misplaced also costs a strike
    ]);
    expect(outcomes.map((o) => o.kind)).toEqual(['miss', 'miss', 'misplaced']);
    expect(state.status).toBe('lost');
    expect(state.selectedRank).toBeNull();
    expect(remainingStrikes(state)).toBe(0);
  });
});

describe('misplaced: direction for every pair of chosen and actual rank', () => {
  const pairs = RANKS.flatMap((chosen) => RANKS.filter((actual) => actual !== chosen).map((actual) => [chosen, actual]));
  it.each(pairs)('chosen %i, actual %i', (chosen, actual) => {
    const item = SURVEY.items[actual - 1]?.name as string;
    const state = selectRank(createGame(SURVEY), chosen as Rank);
    const r = guess(state, SURVEY, item, LEXICON);
    expect(r.outcome).toEqual({
      kind: 'misplaced',
      rank: chosen,
      actualRank: actual,
      direction: actual < chosen ? 'higher' : 'lower',
      text: item,
    });
    // Nothing is revealed in the slots, and the strike is recorded with its direction.
    expect(r.state.slots.every((s) => s.filled === null)).toBe(true);
    expect(r.state.strikes).toEqual([{ guess: 0, kind: 'misplaced' }]);
    expect(r.state.history[0]).toMatchObject({ outcome: 'misplaced', actualRank: actual });
  });
});

describe('duplicates never cost a strike', () => {
  it('spots a repeated miss across spellings and ranks', () => {
    const { state, outcomes } = play([
      [1, 'UK'],
      [2, 'Great Britain'],
      [3, 'great britian'],
    ]);
    expect(outcomes.map((o) => o.kind)).toEqual(['miss', 'duplicate', 'duplicate']);
    expect(state.strikes).toHaveLength(1);
    expect(state.history.map((h) => h.text)).toEqual(['United Kingdom', 'United Kingdom', 'United Kingdom']);
  });

  it('spots an item that is already locked', () => {
    const { outcomes } = play([
      [1, 'Russia'],
      [2, 'Russian Federation'],
    ]);
    expect(outcomes.map((o) => o.kind)).toEqual(['locked', 'duplicate']);
  });

  it('repeats a misplaced item into the same slot as a duplicate, but a new slot is a new guess', () => {
    const { state, outcomes } = play([
      [1, 'Canada'], // misplaced, lower
      [1, 'canada'], // same slot: duplicate
      [3, 'Canada'], // new slot: misplaced again, lower
      [4, 'Canada'], // right slot: locks
    ]);
    expect(outcomes.map((o) => o.kind)).toEqual(['misplaced', 'duplicate', 'misplaced', 'locked']);
    expect(state.strikes).toHaveLength(2);
  });

  it('treats a repeated unknown guess as a duplicate', () => {
    const { outcomes } = play([
      [1, 'Wakanda'],
      [2, 'wakanda'],
    ]);
    expect(outcomes.map((o) => o.kind)).toEqual(['miss', 'duplicate']);
  });
});

describe('ignored guesses return the same state object', () => {
  it('ignores a guess with no slot selected', () => {
    const state: GameState = { ...createGame(SURVEY), selectedRank: null };
    const r = guess(state, SURVEY, 'Russia', LEXICON);
    expect(r.outcome).toEqual({ kind: 'ignored', reason: 'no-rank' });
    expect(r.state).toBe(state);
  });

  it('ignores an empty guess', () => {
    const state = createGame(SURVEY);
    const r = guess(state, SURVEY, '   ', LEXICON);
    expect(r.outcome).toEqual({ kind: 'ignored', reason: 'empty' });
    expect(r.state).toBe(state);
  });

  it('ignores an ambiguous guess and says what it could have been', () => {
    const state = createGame(SURVEY);
    const r = guess(state, SURVEY, 'united', LEXICON);
    expect(r.outcome).toMatchObject({ kind: 'ignored', reason: 'ambiguous' });
    expect(r.outcome.kind === 'ignored' && r.outcome.candidates).toContain('United States');
    expect(r.state).toBe(state);
  });
});

describe('after the game ends, every action is ignored and returns the same object', () => {
  const won = play([
    [1, 'Russia'],
    [2, 'China'],
    [3, 'USA'],
    [4, 'Canada'],
    [5, 'Brazil'],
  ]).state;
  const lost = play([
    [1, 'Austria'],
    [1, 'Chad'],
    [1, 'Peru'],
  ]).state;
  const abandoned = abandon(createGame(SURVEY));

  it.each([
    ['won', won],
    ['lost', lost],
    ['abandoned', abandoned],
  ])('%s', (_name, state) => {
    expect(isFinished(state)).toBe(true);
    expect(guess(state, SURVEY, 'Russia', LEXICON)).toEqual({ state, outcome: { kind: 'ignored', reason: 'finished' } });
    expect(guess(state, SURVEY, 'Russia', LEXICON).state).toBe(state);
    expect(selectRank(state, 2)).toBe(state);
    expect(abandon(state)).toBe(state);
  });
});

describe('selectRank', () => {
  it('moves the selection', () => {
    expect(selectRank(createGame(SURVEY), 4).selectedRank).toBe(4);
  });

  it('ignores the slot already selected, returning the same object', () => {
    const g = createGame(SURVEY);
    expect(selectRank(g, 1)).toBe(g);
  });

  it('ignores a locked slot', () => {
    const { state } = play([[1, 'Russia']]);
    expect(selectRank(state, 1)).toBe(state);
  });
});

describe('abandon', () => {
  it('ends the game without touching slots or strikes', () => {
    const { state } = play([
      [1, 'Russia'],
      [2, 'Peru'],
    ]);
    const a = abandon(state);
    expect(a.status).toBe('abandoned');
    expect(a.selectedRank).toBeNull();
    expect(a.slots).toBe(state.slots);
    expect(a.strikes).toBe(state.strikes);
  });
});

describe('invariants', () => {
  it('keeps strikes equal to the strikes derivable from history', () => {
    const scripts: Array<Array<[Rank, string]>> = [
      [[1, 'Peru'], [1, 'Russia'], [3, 'China'], [3, 'China'], [2, 'China']],
      [[5, 'Brazil'], [4, 'Wakanda'], [4, 'wakanda'], [1, 'Russia'], [2, 'Canada']],
      [[2, 'UK'], [3, 'Great Britain'], [3, 'united'], [3, 'USA'], [4, 'Canada']],
    ];
    for (const script of scripts) {
      let state = createGame(SURVEY);
      for (const [rank, text] of script) {
        state = guess(selectRank(state, rank), SURVEY, text, LEXICON).state;
        expect(state.strikes).toEqual(strikesFromHistory(state.history));
      }
    }
  });

  it('lowestEmptyRank is null once every slot is filled', () => {
    const { state } = play([
      [1, 'Russia'],
      [2, 'China'],
      [3, 'USA'],
      [4, 'Canada'],
      [5, 'Brazil'],
    ]);
    expect(lowestEmptyRank(state.slots)).toBeNull();
  });

  it('refuses a survey that is not the game’s', () => {
    expect(() => guess(createGame(SURVEY), SURVEYS[1] as Survey, 'Nile', LEXICON)).toThrow(/is not game/);
  });
});

describe('guessAnywhere: one search bar, no slots to pick', () => {
  const anywhere = (script: string[], from: GameState = { ...createGame(SURVEY), selectedRank: null }) => {
    let state = from;
    const outcomes = [];
    for (const text of script) {
      const r = guessAnywhere(state, SURVEY, text, LEXICON);
      state = r.state;
      outcomes.push(r.outcome);
    }
    return { state, outcomes };
  };

  it('drops each item into its own slot, in any order', () => {
    const { state, outcomes } = anywhere(['Canada', 'Russia', 'brazl', 'USA', 'China']);
    expect(outcomes.map((o) => (o.kind === 'locked' ? o.rank : o.kind))).toEqual([4, 1, 5, 3, 2]);
    expect(state.slots.map((s) => s.filled)).toEqual(['Russia', 'China', 'United States', 'Canada', 'Brazil']);
    expect(state.status).toBe('won');
    expect(state.strikes).toEqual([]);
  });

  it('never has a misplaced outcome, and keeps selection null', () => {
    const { state, outcomes } = anywhere(['Canada', 'Peru']);
    expect(outcomes.map((o) => o.kind)).toEqual(['locked', 'miss']);
    expect(state.selectedRank).toBeNull();
  });

  it('charges a strike only for a miss, and ends on the third', () => {
    const { state, outcomes } = anywhere(['Peru', 'Russia', 'Chad', 'Mali']);
    expect(outcomes.map((o) => o.kind)).toEqual(['miss', 'locked', 'miss', 'miss']);
    expect(state.status).toBe('lost');
    expect(state.slots[0].filled).toBe('Russia');
  });

  it('keeps repeats free, across spellings, locked or missed', () => {
    const { state, outcomes } = anywhere(['Russia', 'Russian Federation', 'UK', 'Great Britain']);
    expect(outcomes.map((o) => o.kind)).toEqual(['locked', 'duplicate', 'miss', 'duplicate']);
    expect(state.strikes).toHaveLength(1);
  });

  it('ignores empty and unclear guesses without touching the state', () => {
    const start = { ...createGame(SURVEY), selectedRank: null };
    expect(guessAnywhere(start, SURVEY, '   ', LEXICON)).toEqual({ state: start, outcome: { kind: 'ignored', reason: 'empty' } });
    const unclear = guessAnywhere(start, SURVEY, 'united', LEXICON);
    expect(unclear.state).toBe(start);
    expect(unclear.outcome).toMatchObject({ kind: 'ignored', reason: 'ambiguous' });
  });

  it('ignores everything once the game is over', () => {
    const { state } = anywhere(['Peru', 'Chad', 'Mali']);
    expect(guessAnywhere(state, SURVEY, 'Russia', LEXICON)).toEqual({ state, outcome: { kind: 'ignored', reason: 'finished' } });
  });

  it('preserves ranked-engine outcomes for every answer and active authored alias', () => {
    for (const survey of SURVEYS) {
      const entries = new Map((LEXICON[survey.category] ?? []).map((entry) => [normalise(entry.name), entry]));
      for (const [index, item] of survey.items.entries()) {
        const extra = entries.get(normalise(item.name))?.aliases ?? [];
        for (const text of new Set([item.name, ...item.aliases, ...extra])) {
          const state = { ...createGame(survey), selectedRank: null };
          const expected = guess({ ...state, selectedRank: (index + 1) as Rank }, survey, text, LEXICON);
          const actual = guessAnywhere(state, survey, text, LEXICON);
          expect(actual, `survey ${survey.id}: ${text}`).toEqual({
            state: { ...expected.state, selectedRank: null },
            outcome: expected.outcome,
          });
        }
      }
    }
  });

  it('preserves ranked-engine outcomes for misses, duplicates, and ignored input', () => {
    for (const text of ['Peru', 'Wakanda', 'brazl', '', '!?', 'united', 'austrlia']) {
      let state: GameState = { ...createGame(SURVEY), selectedRank: null };
      const rank = text === 'brazl' ? 5 : 1;
      for (let attempt = 0; attempt < 2; attempt++) {
        const expected = guess({ ...state, selectedRank: rank }, SURVEY, text, LEXICON);
        const actual = guessAnywhere(state, SURVEY, text, LEXICON);
        expect(actual, text).toEqual({ state: { ...expected.state, selectedRank: null }, outcome: expected.outcome });
        state = actual.state;
      }
    }
  });

  it('refuses a survey that does not match the game', () => {
    expect(() => guessAnywhere(createGame(SURVEY), SURVEYS[1]!, 'Nile', LEXICON)).toThrow(/is not game/);
  });

  it('preserves state identity if no open rank remains', () => {
    const complete = anywhere(SURVEY.items.map((item) => item.name)).state;
    const state: GameState = { ...complete, status: 'playing' };
    const result = guessAnywhere(state, SURVEY, 'Peru', LEXICON);
    expect(result).toEqual({ state, outcome: { kind: 'ignored', reason: 'no-rank' } });
    expect(result.state).toBe(state);
  });
});
