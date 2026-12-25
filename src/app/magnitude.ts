/**
 * Some estimates are asked in shortened units ("million people") so a guess
 * stays quick to type. The slider writes them out in full: 800 reads
 * "800,000,000". Display only: guesses, answers, scores and saved rounds all
 * stay in the estimate's own unit.
 */
import { formatNumber } from '../game/round';

const FACTORS = { thousand: 1e3, million: 1e6, billion: 1e9, trillion: 1e12 } as const;
type Magnitude = keyof typeof FACTORS;

export interface UnitReading {
  /** "million", or null for a unit that is already whole. */
  readonly word: Magnitude | null;
  /** What one of the unit is worth: 1,000,000 for "million people". */
  readonly factor: number;
  /** The unit without its magnitude: "people". */
  readonly noun: string;
}

/** Splits "million dollars" or "millions of people" into its magnitude and what is counted. */
export function readUnit(unit: string): UnitReading {
  const [, word, noun] = /^(thousand|million|billion|trillion)s?\s+(?:of\s+)?(\S.*)$/i.exec(unit) ?? [];
  if (!word || !noun) return { word: null, factor: 1, noun: unit };
  const magnitude = word.toLowerCase() as Magnitude;
  return { word: magnitude, factor: FACTORS[magnitude], noun };
}

/** A value in a shortened unit, written out: 800 at a million is "800,000,000". */
export function fullNumber(value: number, factor: number): string {
  // A guess has too few decimals to leave a fraction once scaled; any left is float noise (16.1 trillion).
  return formatNumber(factor === 1 ? value : Math.round(value * factor));
}
