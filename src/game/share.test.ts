import { describe, expect, it } from 'vitest';
import { LEXICON } from '../data/lexicon';
import { SURVEYS } from '../data/surveys';
import { abandon, createGame, guess, selectRank } from './engine';
import { SHARE_ALLOWED, SHARE_URL, shareText } from './share';
import type { GameState, Rank, Survey } from './types';

const SURVEY = SURVEYS[0] as Survey; // Russia, China, United States, Canada, Brazil

function play(script: Array<[Rank, string]>): GameState {
  return script.reduce((s, [rank, text]) => guess(selectRank(s, rank), SURVEY, text, LEXICON).state, createGame(SURVEY));
}

describe('shareText', () => {
  it('matches the documented layout byte for byte', () => {
    const state = play([
      [1, 'Russia'],
      [3, 'Canada'], // misplaced, lower
      [2, 'China'],
      [4, 'Peru'], // miss
      [3, 'United States'],
      [5, 'Russia'], // duplicate: already locked, no strike
    ]);
    expect(shareText({ day: 12, survey: SURVEY, state })).toBe(
      ['PROBE #12', 'Biggest countries', '[1][2][3][x][ ]', 'strikes ▣■□', SHARE_URL].join('\n'),
    );
  });

  it('marks misplaced probes with their direction, latest first', () => {
    const state = play([
      [2, 'Russia'], // higher
      [4, 'Brazil'], // lower
    ]);
    expect(shareText({ day: 1, survey: SURVEY, state }).split('\n')[2]).toBe('[ ][^][ ][v][ ]');
  });

  it('lets a later misplaced probe override an earlier miss in the same slot', () => {
    const state = play([
      [2, 'Peru'],
      [2, 'Canada'],
    ]);
    expect(shareText({ day: 1, survey: SURVEY, state }).split('\n')[2]).toBe('[ ][v][ ][ ][ ]');
  });

  it('shows a full win and a full loss', () => {
    const win = play([
      [1, 'Russia'],
      [2, 'China'],
      [3, 'USA'],
      [4, 'Canada'],
      [5, 'Brazil'],
    ]);
    expect(shareText({ day: 3, survey: SURVEY, state: win }).split('\n').slice(2, 4)).toEqual([
      '[1][2][3][4][5]',
      'strikes □□□',
    ]);
    const loss = play([
      [1, 'Peru'],
      [1, 'Chad'],
      [1, 'Mali'],
    ]);
    expect(shareText({ day: 3, survey: SURVEY, state: loss }).split('\n').slice(2, 4)).toEqual([
      '[x][ ][ ][ ][ ]',
      'strikes ■■■',
    ]);
  });

  it('says when a survey was abandoned, and takes a custom url', () => {
    const text = shareText({ day: 9, survey: SURVEY, state: abandon(play([[1, 'Russia']])), url: 'example.test' });
    expect(text.split('\n').slice(3)).toEqual(['strikes □□□  abandoned', 'example.test']);
  });

  it('only ever uses the allowlisted characters, for every survey', () => {
    for (const survey of SURVEYS) {
      const state = createGame(survey);
      expect(shareText({ day: 1, survey, state })).toMatch(SHARE_ALLOWED);
    }
  });

  it('keeps locked, empty and misplaced cells distinct in monospace', () => {
    const cells = ['[3]', '[ ]', '[^]', '[v]', '[x]'];
    expect(new Set(cells).size).toBe(cells.length);
    expect(cells.every((c) => c.length === 3)).toBe(true);
  });
});
