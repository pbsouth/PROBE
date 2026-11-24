import { describe, expect, it } from 'vitest';
import { ESTIMATES } from '../test/fixtures';
import { SURVEYS } from '../test/fixtures';
import { createGame } from './engine';
import { estimateResult, rankResult, type PromptResult } from './round';
import { cells, SHARE_ALLOWED, SHARE_URL, shareText } from './share';
import type { Estimate, GameState, Survey } from './types';

const SURVEY = SURVEYS[0] as Survey;
const PIANO = ESTIMATES.find((e) => e.answer === 88) as Estimate;

function rank(found: number): PromptResult {
  const game = createGame(SURVEY);
  const slots = game.slots.map((s, i) => ({ ...s, filled: i < found ? (SURVEY.items[i]?.name ?? null) : null }));
  return rankResult(SURVEY, { ...game, slots } as unknown as GameState, found === 5 ? 'complete' : 'time');
}

describe('shareText', () => {
  it('matches the documented layout byte for byte', () => {
    const results = [estimateResult(PIANO, 88), rank(3), estimateResult(PIANO, null)];
    expect(shareText({ day: 2, results })).toBe(
      ['PROBE #2  1,600 / 7,000', '■■■■■ Estimate 1,000', '■■■□□ Rank 600', '□□□□□ Estimate 0', SHARE_URL].join('\n'),
    );
  });

  it('gives an estimate its points in fifths, rounded', () => {
    expect(cells(estimateResult(PIANO, 100))).toBe('■■■■□'); // 15% off scores 840
    expect(cells(estimateResult(PIANO, 1000))).toBe('□□□□□');
  });

  it('gives a rank prompt one cell per slot found', () => {
    expect([0, 1, 5].map((n) => cells(rank(n)))).toEqual(['□□□□□', '■□□□□', '■■■■■']);
  });

  it('takes a custom url and only ever uses the allowlisted characters', () => {
    const text = shareText({ day: 40, results: [rank(5), estimateResult(PIANO, 50)], url: 'example.test' });
    expect(text.split('\n').at(-1)).toBe('example.test');
    expect(text).toMatch(SHARE_ALLOWED);
  });
});
