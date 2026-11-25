/** Shared game types. Pure data: no functions, no DOM. */

export type Rank = 1 | 2 | 3 | 4 | 5;
export const RANKS: readonly Rank[] = [1, 2, 3, 4, 5];
export const MAX_STRIKES = 3;

/** Exactly five of something, one per rank, in rank order. */
export type Five<T> = readonly [T, T, T, T, T];

/** What kind of thing a survey's answers are. Selects the lexicon pool of plausible wrong answers. */
export type Category =
  | 'country'
  | 'river'
  | 'mountain'
  | 'lake'
  | 'ocean'
  | 'island'
  | 'us-state'
  | 'province'
  | 'city'
  | 'building'
  | 'airport'
  | 'language'
  | 'planet'
  | 'moon'
  | 'element'
  | 'gas'
  | 'mineral'
  | 'star'
  | 'bone'
  | 'monarch'
  | 'president'
  | 'tennis-player'
  | 'author'
  | 'musical'
  | 'surname'
  | 'actor'
  | 'album'
  | 'animal'
  | 'astronaut'
  | 'baseball-player'
  | 'book'
  | 'character'
  | 'chess-player'
  | 'coin'
  | 'color'
  | 'company'
  | 'continent'
  | 'dam'
  | 'film'
  | 'food'
  | 'game-piece'
  | 'game-space'
  | 'gift'
  | 'golf-score'
  | 'highway'
  | 'hockey-player'
  | 'layer'
  | 'letter'
  | 'note'
  | 'park'
  | 'pokemon'
  | 'poker-hand'
  | 'size'
  | 'spacecraft'
  | 'street'
  | 'university'
  | 'wave'
  | 'zodiac'
  | 'anatomy'
  | 'breed'
  | 'compound'
  | 'era'
  | 'phase'
  | 'prefix'
  | 'status'
  | 'taxon'
  | 'wind'
  | 'banknote'
  | 'car'
  | 'first-name'
  | 'basketball-player'
  | 'football-player'
  | 'team'
  | 'number'
  | 'position'
  | 'event'
  | 'leader'
  | 'dynasty'
  | 'snooker-ball'
  | 'console'
  | 'time-zone';

/**
 * What a prompt is about. The daily scheduler mixes these so no round leans
 * on one subject: see THEME_FAMILY in game/scheduler.ts.
 */
export type Theme =
  | 'geography'
  | 'space'
  | 'science'
  | 'nature'
  | 'body'
  | 'history'
  | 'culture'
  | 'sports'
  | 'everyday'
  | 'records';

/** How hard a prompt is for a typical player: easy (most know it), medium, hard (few will). */
export type Difficulty = 'easy' | 'medium' | 'hard';

export interface SurveyItem {
  /** Canonical display name. Also an accepted answer. */
  readonly name: string;
  /** Other accepted spellings. Merged at match time with the lexicon's aliases for the same name. */
  readonly aliases: readonly string[];
  /** Display string shown only after the round ends, e.g. "17,098,246". */
  readonly value?: string;
  /** Words this item lets a guess drop, on top of the survey's noise, e.g. ["republic of"]. */
  readonly noise?: readonly string[];
  /**
   * Other items in the survey spelled close to this one on purpose (North and
   * South America). The matcher's nearest-wins rule still tells them apart; this
   * tells the validator the pair is known, not a mistake.
   */
  readonly alike?: readonly string[];
}

export interface Survey {
  readonly id: number;
  /** The only text players see, so it names the source, the measure and what ranks #1. At most 80 characters, plain ASCII: "According to the CIA World Factbook, the biggest countries by land area". */
  readonly question: string;
  /** The precise measure for reviewers, under 40 characters: "by land area". Players never see it. */
  readonly qualifier?: string;
  /** Unit for the revealed values, e.g. "km²". */
  readonly unit?: string;
  readonly category: Category;
  readonly theme: Theme;
  readonly difficulty: Difficulty;
  readonly items: Five<SurveyItem>;
  /** Words any guess may drop when matched against this survey's pool, e.g. ["river"]. */
  readonly noise?: readonly string[];
  readonly source?: string;
  readonly asOf?: string;
}

export type Direction = 'higher' | 'lower';

export type IgnoreReason = 'finished' | 'no-rank' | 'empty' | 'ambiguous';

/**
 * What one submitted guess did.
 * - locked: the right item in the right slot.
 * - misplaced: on the list, wrong slot. A strike, but it tells you which way.
 *   "higher" means the item ranks nearer to #1 than the slot you chose.
 * - miss: not on the list. A strike.
 * - duplicate: you already learned this. Never a strike.
 * - ignored: not a guess at all (no slot picked, empty, unclear, or the survey is over).
 */
export type GuessOutcome =
  | { readonly kind: 'locked'; readonly rank: Rank; readonly text: string }
  | {
      readonly kind: 'misplaced';
      readonly rank: Rank;
      readonly actualRank: Rank;
      readonly direction: Direction;
      readonly text: string;
    }
  | { readonly kind: 'miss'; readonly rank: Rank; readonly text: string }
  | { readonly kind: 'duplicate'; readonly rank: Rank; readonly text: string }
  | { readonly kind: 'ignored'; readonly reason: IgnoreReason; readonly candidates?: readonly string[] };

export type RecordedOutcome = 'locked' | 'misplaced' | 'miss' | 'duplicate';

export interface GuessRecord {
  /** Canonical display text: the item's or lexicon's spelling, never the player's typo. */
  readonly text: string;
  /** Identity for duplicate detection, stable across spellings. */
  readonly key: string;
  readonly rank: Rank;
  readonly outcome: RecordedOutcome;
  readonly actualRank?: Rank;
  readonly direction?: Direction;
}

export interface StrikeRecord {
  /** Index into history of the guess that cost this strike. */
  readonly guess: number;
  readonly kind: 'miss' | 'misplaced';
}

export interface Slot {
  readonly rank: Rank;
  /** Canonical name of the locked item, or null while empty. */
  readonly filled: string | null;
}

export type GameStatus = 'playing' | 'won' | 'lost' | 'abandoned';

export interface GameState {
  readonly surveyId: number;
  readonly slots: Five<Slot>;
  /** Derived from history; kept alongside because lamps and share text read it directly. */
  readonly strikes: readonly StrikeRecord[];
  readonly history: readonly GuessRecord[];
  readonly selectedRank: Rank | null;
  readonly status: GameStatus;
}

/** A one-number question: how big, how far, how many. */
export interface Estimate {
  readonly id: number;
  /** At most 110 characters, plain ASCII. New ones open "According to <source>, ". */
  readonly question: string;
  /** The exact measure for reviewers: mean, maximum, which year. Players never see it. */
  readonly qualifier?: string;
  /** What the answer is counted in, shown under the question: "million km³". */
  readonly unit: string;
  /** Positive, in `unit`. */
  readonly answer: number;
  /**
   * The most decimal places a guess may carry: 0 for things counted whole
   * (keys, bones, hearts), so the slider never offers 75.5 keys.
   */
  readonly decimals: number;
  readonly theme: Theme;
  readonly difficulty: Difficulty;
  /**
   * The slider's ends, in `unit`, on a log scale. Each is a guess a person
   * might make and never past a hard limit the thing has. `scaleProblems`
   * holds the rest: how wide, how round, and how far the answer sits from
   * the middle and either end, so the range never gives the answer away.
   */
  readonly min: number;
  readonly max: number;
  readonly source: string;
  readonly asOf: string;
}
