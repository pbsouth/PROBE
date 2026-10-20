import type { Lexicon, MatchResult } from '../src/game/match';
import type { Survey } from '../src/game/types';

export function validateSurveys(input: {
  surveys: readonly Survey[];
  lexicon: Lexicon;
  normalise: (text: string, noise?: readonly string[]) => string;
  editDistance: (a: string, b: string, max?: number) => number;
  allowance: (length: number) => number;
  matchGuess: (text: string, survey: Survey, lexicon: Lexicon) => MatchResult;
}): string[];
