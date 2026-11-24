/**
 * Matching, as a spec. Each table is one layer of the matcher; each row is
 * one promise it makes, with the reason in the comment column.
 */
import { describe, expect, it } from 'vitest';
import { LEXICON } from '../data/lexicon';
import { SURVEYS } from '../test/fixtures';
import {
  allowance,
  canonicalGuess,
  editDistance,
  guessKey,
  matchGuess,
  normalise,
  tidy,
  type Lexicon,
  type MatchResult,
} from './match';
import type { Survey } from './types';

/** Five countries chosen to sit next to traps in the lexicon. */
const COUNTRIES: Survey = {
  id: 901,
  question: 'Test countries',
  theme: 'geography',
  difficulty: 'easy',
  category: 'country',
  items: [
    { name: 'Australia', aliases: [] }, // Austria is in the lexicon
    { name: 'Nigeria', aliases: [] }, // Niger is in the lexicon
    { name: 'United Kingdom', aliases: [] }, // shares "united" with two others
    { name: 'Chad', aliases: [] }, // lexicon entry with no aliases of its own
    { name: 'El Salvador', aliases: [] }, // reachable by containment
  ],
};

const RIVERS = SURVEYS.find((s) => s.category === 'river') as Survey;
const e = (name: string, ...aliases: string[]) => ({ name, aliases });

describe('normalise: what both sides are reduced to before comparing', () => {
  it.each([
    // input                                  noise              expected
    ['Russia', [], 'russia'], //                                    lower case
    ['  The   Gambia ', [], 'gambia'], //                           trims, collapses, drops a leading article
    ['A Coruna', [], 'coruna'], //                                  "a" and "an" are articles too
    ['The', [], 'the'], //                                          a lone article is kept
    ['São Tomé', [], 'sao tome'], //                      strips accents
    ['Côte d’Ivoire', [], 'cote divoire'], //             apostrophes vanish without a gap
    ['U.S.A.', [], 'usa'], //                                       so do full stops
    ['Trinidad & Tobago', [], 'trinidad and tobago'], //            & reads as "and"
    ['Guinea-Bissau', [], 'guinea bissau'], //                      other punctuation separates words
    ['Øresund Straße', [], 'oresund strasse'], //         folds letters NFD keeps whole
    ['Nile River', ['river'], 'nile'], //                           noise words drop out...
    ['the river Thames', ['river'], 'thames'], //                   ...anywhere, then the article again
    ['River', ['river'], 'river'], //                               ...unless nothing would be left
    ['Democratic Republic of the Congo', ['republic of'], 'democratic the congo'], // multi-word noise
    ['Mt. Everest', ['mt'], 'everest'], //                          noise is normalised too
  ])('%j with noise %j is %j', (input, noise, expected) => {
    expect(normalise(input, noise)).toBe(expected);
  });

  it('tidy keeps the player text but trims and collapses whitespace', () => {
    expect(tidy('  wakanda   forever ')).toBe('wakanda forever');
  });
});

describe('allowance: edits forgiven by guess length (letters and digits)', () => {
  it.each([
    [1, 0],
    [3, 0], //  short guesses must be exact: "Ira" is not "Iraq"
    [4, 1],
    [5, 1],
    [6, 2],
    [8, 2],
    [9, 3],
    [12, 3],
    [13, 4],
    [40, 4],
  ])('%i characters allow %i edits', (length, edits) => {
    expect(allowance(length)).toBe(edits);
  });
});

describe('editDistance: Damerau-Levenshtein (optimal string alignment)', () => {
  it.each([
    ['', '', 0],
    ['abc', 'abc', 0],
    ['abc', 'abd', 1], //        substitution
    ['abc', 'ab', 1], //         deletion
    ['ab', 'abc', 1], //         insertion
    ['abcd', 'abdc', 1], //      adjacent transposition counts once
    ['nigerai', 'nigeria', 1], // the typo it exists for
    ['kitten', 'sitting', 3],
    ['ca', 'abc', 3], //         OSA never edits a substring twice (unrestricted DL would say 2)
  ])('%j to %j is %i', (a, b, d) => {
    expect(editDistance(a, b)).toBe(d);
  });

  it('stops early once the distance must exceed the cap, returning cap + 1', () => {
    expect(editDistance('a', 'abcdef', 2)).toBe(3); // lengths alone differ by 5
    expect(editDistance('abcdef', 'uvwxyz', 2)).toBe(3); // a whole row exceeds the cap
  });
});

type Expect =
  | { item: string; via: string }
  | { known: string; via: string }
  | { unknown: string }
  | { ambiguous: string[] }
  | { empty: true };

function summarise(m: MatchResult): Expect {
  switch (m.kind) {
    case 'item':
      return { item: m.name, via: m.via };
    case 'known':
      return { known: m.name, via: m.via };
    case 'unknown':
      return { unknown: m.text };
    case 'ambiguous':
      return { ambiguous: [...m.names].sort() };
    case 'empty':
      return { empty: true };
  }
}

describe('matchGuess: countries, against the real lexicon', () => {
  it.each<[string, Expect, string]>([
    // exact
    ['Australia', { item: 'Australia', via: 'exact' }, 'the name itself'],
    ['  australia ', { item: 'Australia', via: 'exact' }, 'case and spacing never matter'],
    ['UK', { item: 'United Kingdom', via: 'exact' }, 'lexicon aliases apply to survey items'],
    ['Great Britain', { item: 'United Kingdom', via: 'exact' }, 'more than one alias'],
    ['unitedkingdom', { item: 'United Kingdom', via: 'exact' }, 'spaces are not letters'],
    ['Austria', { known: 'Austria', via: 'exact' }, 'THE GUARD: a real country, so a miss, never Australia'],
    ['Niger', { known: 'Niger', via: 'exact' }, 'THE GUARD: Niger is not Nigeria'],
    ['Nigeria', { item: 'Nigeria', via: 'exact' }, 'and Nigeria is Nigeria'],
    // prefix and containment
    ['united king', { item: 'United Kingdom', via: 'prefix' }, 'whole-word prefix'],
    ['salvador', { item: 'El Salvador', via: 'prefix' }, 'a run of words inside the name'],
    ['united', { ambiguous: ['Mexico', 'United Arab Emirates', 'United Kingdom', 'United States'] }, 'four names hold it (Mexico as "United Mexican States")'],
    ['south', { unknown: 'south' }, 'several wrong answers share it: no strike-worthy match, and no item'],
    // fuzzy
    ['Austrailia', { item: 'Australia', via: 'fuzzy' }, 'one edit from Australia, three from Austria'],
    ['Nigerai', { item: 'Nigeria', via: 'fuzzy' }, 'a transposition is one edit'],
    ['Chda', { item: 'Chad', via: 'fuzzy' }, 'four letters still allow one edit'],
    ['Brazl', { known: 'Brazil', via: 'fuzzy' }, 'wrong answers are recognised through typos too'],
    ['Austrlia', { ambiguous: ['Australia', 'Austria'] }, 'one edit from both: ask, do not charge a strike'],
    ['Nigera', { ambiguous: ['Niger', 'Nigeria'] }, 'same tie, other pair'],
    // nothing
    ['Ira', { unknown: 'Ira' }, 'three letters: exact or nothing'],
    ['Wakanda', { unknown: 'Wakanda' }, 'not a country we know'],
    ['   ', { empty: true }, 'whitespace is not a guess'],
    ['!?', { empty: true }, 'nor is punctuation'],
  ])('%j -> %j (%s)', (input, expected) => {
    expect(summarise(matchGuess(input, COUNTRIES, LEXICON))).toEqual(expected);
  });
});

describe('matchGuess: survey and item noise words', () => {
  it.each<[string, Expect, string]>([
    ['Nile', { item: 'Nile', via: 'exact' }, 'plain name'],
    ['River Nile', { item: 'Nile', via: 'exact' }, 'survey noise "river" drops out'],
    ['the Nile river', { item: 'Nile', via: 'exact' }, 'article and noise together'],
    ['Mississippi', { item: 'Mississippi-Missouri', via: 'exact' }, 'lexicon alias for the system'],
    ['Missisipi', { item: 'Mississippi-Missouri', via: 'fuzzy' }, 'and its usual misspelling'],
    ['Yellow', { known: 'Yellow River', via: 'exact' }, 'noise applies to wrong answers too'],
    ['Thames River', { known: 'Thames', via: 'exact' }, ''],
  ])('%j -> %j (%s)', (input, expected) => {
    expect(summarise(matchGuess(input, RIVERS, LEXICON))).toEqual(expected);
  });

  it('applies an item’s own noise only to that item', () => {
    const survey: Survey = {
      id: 902,
      question: 'Item noise',
      theme: 'geography',
      difficulty: 'easy',
      category: 'lake', // no lexicon pool: the five items are the whole pool
      items: [
        { name: 'Republic of Testland', aliases: [], noise: ['republic of'] },
        { name: 'Republic of Otherland', aliases: [] },
        { name: 'Alpha', aliases: ['First'] },
        { name: 'Beta', aliases: [] },
        { name: 'Gamma', aliases: [] },
      ],
    };
    expect(summarise(matchGuess('Testland', survey, LEXICON))).toEqual({ item: 'Republic of Testland', via: 'exact' });
    expect(summarise(matchGuess('Otherland', survey, LEXICON))).toEqual({
      item: 'Republic of Otherland',
      via: 'prefix',
    });
    expect(summarise(matchGuess('first', survey, LEXICON))).toEqual({ item: 'Alpha', via: 'exact' });
  });

  it('treats two wrong answers sharing an alias as unknown, not as either', () => {
    const lexicon: Lexicon = { lake: [e('Twin A', 'Twin'), e('Twin B', 'Twin')] };
    const survey: Survey = {
      id: 903,
      question: 'Shared alias',
      theme: 'geography',
      difficulty: 'easy',
      category: 'lake',
      items: [1, 2, 3, 4, 5].map((n) => ({ name: `Lake ${n}`, aliases: [] })) as unknown as Survey['items'],
    };
    expect(summarise(matchGuess('twin', survey, lexicon))).toEqual({ unknown: 'twin' });
  });
});

describe('canonicalGuess: what history and share text record', () => {
  it.each([
    ['brazl', 'Brazil'], //           recognised wrong answer: lexicon spelling
    ['nigerai', 'Nigeria'], //        item: the item's name
    ['  wakanda   forever ', 'wakanda forever'], // unknown: tidied player text
    ['austrlia', 'austrlia'], //      ambiguous: not resolved, so not respelled
  ])('%j is recorded as %j', (input, expected) => {
    expect(canonicalGuess(input, COUNTRIES, LEXICON)).toBe(expected);
  });
});

describe('guessKey: one identity per answer, whatever the spelling', () => {
  const key = (text: string) => guessKey(matchGuess(text, COUNTRIES, LEXICON), text);

  it('gives every spelling of a recognised answer the same key', () => {
    expect(key('UK')).toBe(key('Great Britain'));
    expect(key('Brazl')).toBe(key('brazil'));
  });

  it('keys unknown text by its normalised letters', () => {
    expect(key('Wakanda')).toBe(key('  wa-kanda '));
    expect(key('Wakanda')).not.toBe(key('Genovia'));
  });
});
