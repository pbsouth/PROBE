import { describe, expect, it } from 'vitest';
import { ESTIMATE_PROMPTS, RANK_PROMPTS, ROUND_SIZE } from '../game/round';
import { EXAMPLE_ESTIMATE, EXAMPLE_PROMPTS, EXAMPLE_SURVEY } from './examplePrompts';

describe('the example round the dev review screens draw', () => {
  it('is a full round with the usual number of each kind', () => {
    expect(EXAMPLE_PROMPTS).toHaveLength(ROUND_SIZE);
    expect(EXAMPLE_PROMPTS.filter((prompt) => prompt.kind === 'rank')).toHaveLength(RANK_PROMPTS);
    expect(EXAMPLE_PROMPTS.filter((prompt) => prompt.kind === 'estimate')).toHaveLength(ESTIMATE_PROMPTS);
  });

  it('names one survey and one estimate from the round for the score cards', () => {
    expect(EXAMPLE_PROMPTS).toContainEqual({ kind: 'rank', survey: EXAMPLE_SURVEY });
    expect(EXAMPLE_PROMPTS).toContainEqual({ kind: 'estimate', estimate: EXAMPLE_ESTIMATE });
    expect(EXAMPLE_SURVEY.items).toHaveLength(5);
  });
});
