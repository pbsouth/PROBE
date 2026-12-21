/**
 * The example round the dev review screens draw. It is built from the fixed prompts in
 * `src/test/fixtures.ts`, never from the schedule or the catalog, because each Publish
 * changes those and a date or prompt named here would stop the screens from loading.
 */
import { ESTIMATE_PROMPTS, RANK_PROMPTS, type PromptSpec } from '../game/round';
import type { Estimate, Survey } from '../game/types';
import { ESTIMATES, SURVEYS } from '../test/fixtures';

const surveys = SURVEYS.slice(0, RANK_PROMPTS);
const estimates = ESTIMATES.slice(0, ESTIMATE_PROMPTS);
if (surveys.length < RANK_PROMPTS || estimates.length < ESTIMATE_PROMPTS) {
  throw new Error('PROBE: src/test/fixtures.ts holds too few prompts for an example round');
}

/** A full round. The two kinds alternate while both last, as they mix in a real lineup. */
export const EXAMPLE_PROMPTS: readonly PromptSpec[] = estimates.flatMap((estimate, i): PromptSpec[] => {
  const survey = surveys[i];
  return survey ? [{ kind: 'estimate', estimate }, { kind: 'rank', survey }] : [{ kind: 'estimate', estimate }];
});

export const EXAMPLE_SURVEY: Survey = surveys[0]!;
export const EXAMPLE_ESTIMATE: Estimate = estimates[0]!;
