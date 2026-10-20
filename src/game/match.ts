/**
 * The forgiving part: turns whatever the player typed into one of the
 * survey's items, a recognised wrong answer, or nothing we know.
 *
 * Layers, in order. The first layer that decides, wins.
 *  1. Normalise both sides (accents, case, punctuation, articles, noise words).
 *  2. Exact: the guess equals an item's name or alias, or a lexicon entry's.
 *  3. Prefix / containment: a guess of 4+ characters that is a whole-word run
 *     inside exactly one entry ("united king" -> United Kingdom,
 *     "salvador" -> El Salvador).
 *  4. Fuzzy: Damerau-Levenshtein within an allowance that grows with length,
 *     accepted only when one entry is strictly nearest. The pool includes the
 *     category's plausible wrong answers, which is what keeps "Austria" from
 *     ever matching Australia.
 *
 * When the nearest answer is a tie that involves a survey item, the guess is
 * "ambiguous": the player is asked to be more specific instead of being
 * charged a strike for a typo.
 */
import type { Category, Survey } from './types';

export interface LexiconEntry {
  readonly name: string;
  readonly aliases?: readonly string[];
}

/** Plausible answers per category, right or wrong. Survey items are looked up here for extra aliases. */
export type Lexicon = Partial<Readonly<Record<Category, readonly LexiconEntry[]>>>;

export type MatchVia = 'exact' | 'prefix' | 'fuzzy';

export type MatchResult =
  | { readonly kind: 'empty' }
  | { readonly kind: 'item'; readonly index: number; readonly name: string; readonly via: MatchVia }
  | { readonly kind: 'known'; readonly name: string; readonly via: MatchVia }
  | { readonly kind: 'unknown'; readonly text: string }
  | { readonly kind: 'ambiguous'; readonly names: readonly string[] };

/** A guess must be at least this long (letters and digits) to match by prefix or containment. */
export const PREFIX_MIN = 4;

/** Edits forgiven for a guess of `length` letters and digits. */
export function allowance(length: number): number {
  if (length <= 3) return 0;
  if (length <= 5) return 1;
  if (length <= 8) return 2;
  if (length <= 12) return 3;
  return 4;
}

/** Letters that NFD does not decompose, folded to what a plain keyboard types. */
const FOLD: Readonly<Record<string, string>> = {
  ø: 'o',
  æ: 'ae',
  œ: 'oe',
  ß: 'ss',
  ł: 'l',
  đ: 'd',
  ð: 'd',
  þ: 'th',
  ı: 'i',
};
const ARTICLES = new Set(['the', 'a', 'an']);

/**
 * Lower-case words separated by single spaces, with accents, punctuation,
 * a leading article and any `noise` phrases removed. Apostrophes and full
 * stops vanish without a gap ("d'Ivoire" -> "divoire", "U.S.A." -> "usa");
 * every other non-letter separates words. If removing noise would leave
 * nothing, the noise is kept.
 */
export function normalise(text: string, noise: readonly string[] = []): string {
  const cleaned = text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[øæœßłđðþı]/g, (c) => FOLD[c] as string)
    .replace(/&/g, ' and ')
    .replace(/['‘’ʼ`´.]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
  let words = dropArticle(cleaned ? cleaned.split(' ') : []);
  if (noise.length) {
    const stripped = dropNoise(words, noise);
    if (stripped.length) words = dropArticle(stripped);
  }
  return words.join(' ');
}

function dropArticle(words: string[]): string[] {
  return words.length > 1 && ARTICLES.has(words[0] as string) ? words.slice(1) : words;
}

function dropNoise(words: string[], noise: readonly string[]): string[] {
  const phrases = noise.map((p) => normalise(p).split(' '));
  const out: string[] = [];
  for (let i = 0; i < words.length; ) {
    const hit = phrases.find((p) => p.every((w, j) => words[i + j] === w));
    if (hit) i += hit.length;
    else out.push(words[i++] as string);
  }
  return out;
}

/**
 * Damerau-Levenshtein distance in its optimal-string-alignment form:
 * insertions, deletions, substitutions and adjacent transpositions each cost
 * one. Stops early and returns `max + 1` once the distance must exceed `max`.
 */
export function editDistance(a: string, b: string, max = Infinity): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev2: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let d = Math.min((prev[j] as number) + 1, (row[j - 1] as number) + 1, (prev[j - 1] as number) + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d = Math.min(d, (prev2[j - 2] as number) + 1);
      }
      row.push(d);
      rowMin = Math.min(rowMin, d);
    }
    if (rowMin > max) return max + 1;
    prev2 = prev;
    prev = row;
  }
  return prev[b.length] as number;
}

interface Form {
  readonly words: readonly string[];
  /** The words joined without spaces, so "newzealand" and "new zealand" agree. */
  readonly key: string;
}

interface Entry {
  readonly name: string;
  /** Index of the survey item this entry is, or null for a wrong answer. */
  readonly item: number | null;
  readonly noise: readonly string[];
  readonly forms: readonly Form[];
}

function toForm(normalised: string): Form {
  const words = normalised ? normalised.split(' ') : [];
  return { words, key: words.join('') };
}

const pools = new WeakMap<Survey, WeakMap<Lexicon, readonly Entry[]>>();

/** The survey's five items (with lexicon aliases merged in) plus every other entry in its category. */
function poolFor(survey: Survey, lexicon: Lexicon): readonly Entry[] {
  let byLexicon = pools.get(survey);
  if (!byLexicon) pools.set(survey, (byLexicon = new WeakMap()));
  const cached = byLexicon.get(lexicon);
  if (cached) return cached;

  const category = lexicon[survey.category] ?? [];
  const lookup = new Map(category.map((e) => [normalise(e.name), e]));
  const surveyNoise = survey.noise ?? [];
  const build = (name: string, aliases: readonly string[], item: number | null, noise: readonly string[]): Entry => {
    const forms = [...new Set([name, ...aliases].map((s) => normalise(s, noise)))].filter(Boolean).map(toForm);
    return { name, item, noise, forms };
  };

  const items = survey.items.map((it, i) => {
    const extra = lookup.get(normalise(it.name))?.aliases ?? [];
    return build(it.name, [...it.aliases, ...extra], i, [...surveyNoise, ...(it.noise ?? [])]);
  });
  const itemNames = new Set(survey.items.map((it) => normalise(it.name)));
  const others = category
    .filter((e) => !itemNames.has(normalise(e.name)))
    .map((e) => build(e.name, e.aliases ?? [], null, surveyNoise));

  const pool = [...items, ...others];
  byLexicon.set(lexicon, pool);
  return pool;
}

/** True when `guess` appears as a whole-word run in `words`, its last word possibly cut short. */
function containsRun(words: readonly string[], guess: readonly string[]): boolean {
  const n = guess.length;
  for (let start = 0; start + n <= words.length; start++) {
    let ok = true;
    for (let j = 0; j < n && ok; j++) {
      const w = words[start + j] as string;
      const g = guess[j] as string;
      ok = j === n - 1 ? w.startsWith(g) : w === g;
    }
    if (ok) return true;
  }
  return false;
}

/** The input as typed, trimmed and with runs of whitespace collapsed. */
export function tidy(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}

export function matchGuess(text: string, survey: Survey, lexicon: Lexicon): MatchResult {
  const pool = poolFor(survey, lexicon);
  const guesses = new Map<string, Form>();
  const guessFor = (noise: readonly string[]): Form => {
    const id = noise.join('\u0000');
    let form = guesses.get(id);
    if (!form) guesses.set(id, (form = toForm(normalise(text, noise))));
    return form;
  };

  if (!guessFor([]).key) return { kind: 'empty' };

  const exact = pool.filter((e) => {
    const key = guessFor(e.noise).key;
    return e.forms.some((f) => f.key === key);
  });
  if (exact.length) return decide(exact, 'exact', text);

  const prefix = pool.filter((e) => {
    const g = guessFor(e.noise);
    return g.key.length >= PREFIX_MIN && e.forms.some((f) => containsRun(f.words, g.words));
  });
  // Several wrong answers sharing a prefix tell us nothing yet; let the fuzzy layer try.
  if (prefix.length === 1 || prefix.some((e) => e.item !== null)) return decide(prefix, 'prefix', text);

  let best = Infinity;
  let nearest: Entry[] = [];
  for (const e of pool) {
    const key = guessFor(e.noise).key;
    const max = allowance(key.length);
    if (max === 0) continue;
    const d = Math.min(...e.forms.map((f) => editDistance(key, f.key, max)));
    if (d > max) continue;
    if (d < best) {
      best = d;
      nearest = [e];
    } else if (d === best) nearest.push(e);
  }
  if (nearest.length) return decide(nearest, 'fuzzy', text);

  return { kind: 'unknown', text: tidy(text) };
}

/** One entry decides the match; a tie is ambiguous if it touches an item, otherwise just unknown. */
function decide(entries: readonly Entry[], via: MatchVia, text: string): MatchResult {
  const only = entries.length === 1 ? entries[0] : undefined;
  if (only) {
    return only.item === null
      ? { kind: 'known', name: only.name, via }
      : { kind: 'item', index: only.item, name: only.name, via };
  }
  if (entries.some((e) => e.item !== null)) return { kind: 'ambiguous', names: entries.map((e) => e.name) };
  return { kind: 'unknown', text: tidy(text) };
}

/**
 * The spelling to record and display for a guess: the item's or lexicon's
 * canonical name when recognised, otherwise the player's text tidied up.
 */
export function canonicalGuess(text: string, survey: Survey, lexicon: Lexicon): string {
  const m = matchGuess(text, survey, lexicon);
  if (m.kind === 'item' || m.kind === 'known') return m.name;
  return tidy(text);
}

/** Identity used to spot repeated guesses across different spellings. */
export function guessKey(result: MatchResult, text: string): string {
  switch (result.kind) {
    case 'item':
    case 'known':
      return `name:${normalise(result.name)}`;
    default:
      return `raw:${normalise(text).replace(/ /g, '')}`;
  }
}
