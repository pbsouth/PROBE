import { describe, expect, it } from 'vitest';
import { SURVEYS } from '../data/surveys';
import { createGame } from '../game/engine';
import { EMPTY_STATS } from '../game/stats';
import type { Survey } from '../game/types';
import { initialState, reducer, type Action, type AppState } from './reducer';

const SURVEY = SURVEYS[0] as Survey; // Russia, China, United States, Canada, Brazil

function start(over: Partial<Parameters<typeof initialState>[0]> = {}): AppState {
  return initialState({ day: 7, survey: SURVEY, game: createGame(SURVEY), stats: EMPTY_STATS, skipArrival: true, ...over });
}

const run = (state: AppState, actions: Action[]) => actions.reduce(reducer, state);
const probe = (text: string): Action[] => [
  { type: 'draft', text },
  { type: 'submit' },
];

describe('initialState', () => {
  it('starts in arrival unless told to skip it', () => {
    expect(start({ skipArrival: false }).phase).toBe('arrival');
    expect(start().phase).toBe('playing');
  });

  it('opens straight on the result for a finished game', () => {
    const game = { ...createGame(SURVEY), status: 'lost' as const };
    expect(start({ game }).phase).toBe('result');
  });
});

describe('submit', () => {
  it('runs the guess through the engine, clears the field and numbers the outcome', () => {
    const s = run(start(), probe('Russia'));
    expect(s.game.slots[0].filled).toBe('Russia');
    expect(s.draft).toBe('');
    expect(s.last).toMatchObject({ seq: 1, typed: 'Russia', outcome: { kind: 'locked' } });
  });

  it('keeps the text when the guess was ignored, so it can be fixed', () => {
    const s = run(start(), probe('united'));
    expect(s.last?.outcome).toMatchObject({ kind: 'ignored', reason: 'ambiguous' });
    expect(s.draft).toBe('united');
  });

  it('does nothing for an empty field', () => {
    const s = start();
    expect(run(s, probe('   '))).toEqual({ ...s, draft: '   ' });
  });

  it('does nothing outside the playing phase', () => {
    const s = start({ skipArrival: false });
    expect(reducer(s, { type: 'submit' })).toBe(s);
  });

  it('starts the ending and records stats once when the game finishes', () => {
    const s = run(start(), [...probe('Peru'), ...probe('Chad'), ...probe('Mali')]);
    expect(s.game.status).toBe('lost');
    expect(s.phase).toBe('ending');
    expect(s.stats.played).toBe(1);
    expect(s.stats.lastDay).toBe(7);
    expect(reducer(s, { type: 'endingDone' }).phase).toBe('result');
  });
});

describe('select', () => {
  it('moves the selection and returns the same state when nothing changes', () => {
    const s = start();
    expect(reducer(s, { type: 'select', rank: 3 }).game.selectedRank).toBe(3);
    expect(reducer(s, { type: 'select', rank: 1 })).toBe(s);
  });
});

describe('abandon', () => {
  it('ends the game, closes the dialog and records the loss', () => {
    const s = run(start(), [{ type: 'openDialog', dialog: 'abandon' }, { type: 'abandon' }]);
    expect(s.game.status).toBe('abandoned');
    expect(s.dialog).toBeNull();
    expect(s.phase).toBe('ending');
    expect(s.stats.abandoned).toBe(1);
  });

  it('only closes the dialog when the game is already over', () => {
    const over = run(start(), [{ type: 'abandon' }, { type: 'endingDone' }, { type: 'openDialog', dialog: 'abandon' }]);
    const s = reducer(over, { type: 'abandon' });
    expect(s.dialog).toBeNull();
    expect(s.stats).toBe(over.stats);
  });
});

describe('phases, dialogs and toasts', () => {
  it('moves arrival to playing once, and ending to result once', () => {
    const arriving = start({ skipArrival: false });
    const playing = reducer(arriving, { type: 'arrivalDone' });
    expect(playing.phase).toBe('playing');
    expect(reducer(playing, { type: 'arrivalDone' })).toBe(playing);
    expect(reducer(playing, { type: 'endingDone' })).toBe(playing);
  });

  it('opens and closes dialogs', () => {
    const open = reducer(start(), { type: 'openDialog', dialog: 'stats' });
    expect(open.dialog).toBe('stats');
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

  it('ignores a draft that did not change, and loads a whole state', () => {
    const s = start();
    expect(reducer(s, { type: 'draft', text: '' })).toBe(s);
    const other = start({ day: 99 });
    expect(reducer(s, { type: 'load', state: other })).toBe(other);
  });
});
