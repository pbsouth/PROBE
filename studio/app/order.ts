import { splitAccording } from '../../scripts/according.mjs';
import { shuffle, type Random } from '../../src/game/random';

/** What an idea needs for the order: the batch that wrote it (lens), its theme and the question, which names its source. */
export interface Spreadable {
  id: string;
  kind: string;
  q: string;
  theme?: string;
  lens?: string;
}

/** What makes two ideas feel alike side by side. */
interface Traits {
  lens?: string;
  theme?: string;
  /** The source the question opens with ("According to the SSA, ..."), without "the" and capitals, so "the SSA" and "SSA" match. */
  source?: string;
}

/** How many traits two ideas have in common. A missing trait matches nothing. */
function shared(a: Traits, b: Traits): number {
  const same = (x: string | undefined, y: string | undefined) => (x !== undefined && x === y ? 1 : 0);
  return same(a.lens, b.lens) + same(a.theme, b.theme) + same(a.source, b.source);
}

/**
 * The idea pile in a random order with like ideas kept apart: the next idea
 * differs from the one before in lens, theme and source whenever the pile
 * allows it. The same seed and pile always give the same order.
 *
 * `first` ideas all come before the rest. `after` is what was on screen just
 * before, oldest first, so the opening idea is unlike it too.
 */
export function spreadOrder<T extends Spreadable>(
  ideas: readonly T[],
  rand: Random,
  { first, after = [] }: { first?: (idea: T) => boolean; after?: readonly Spreadable[] } = {},
): T[] {
  const known = new Map<Spreadable, Traits>();
  const traitsOf = (idea: Spreadable) => {
    let traits = known.get(idea);
    if (!traits) {
      traits = { lens: idea.lens, theme: idea.theme, source: splitAccording(idea.q)?.source.replace(/^the\s+/i, '').toLowerCase() };
      known.set(idea, traits);
    }
    return traits;
  };
  // Sorted, so the order depends on the seed and the pile, not on how the pile was listed.
  const sorted = [...ideas].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const shown = after.slice(-2).map(traitsOf);
  if (!first) return spread(sorted, rand, shown, traitsOf);
  const lead = spread(sorted.filter(first), rand, shown, traitsOf);
  const rest = spread(sorted.filter((idea) => !first(idea)), rand, [...shown, ...lead.map(traitsOf)].slice(-2), traitsOf);
  return [...lead, ...rest];
}

/**
 * Each next idea is the one that shares the least with the idea before it,
 * then with the one before that, then has the earliest target place. A last
 * pass moves any idea still beside a like one.
 */
function spread<T extends Spreadable>(ideas: readonly T[], rand: Random, before: readonly Traits[], traitsOf: (idea: Spreadable) => Traits): T[] {
  const target = targets(ideas, rand);
  const left = [...ideas];
  const recent = [...before];
  const out: T[] = [];
  while (left.length > 0) {
    const prev = recent.at(-1);
    const prev2 = recent.at(-2);
    let pick = 0;
    let best = Infinity;
    left.forEach((idea, n) => {
      const traits = traitsOf(idea);
      // A match with the idea just before always outweighs every match with the one before that.
      const score = (prev ? shared(traits, prev) * 4 : 0) + (prev2 ? shared(traits, prev2) : 0);
      if (score < best || (score === best && target.get(idea)! < target.get(left[pick]!)!)) {
        best = score;
        pick = n;
      }
    });
    const [idea] = left.splice(pick, 1) as [T];
    out.push(idea);
    recent.push(traitsOf(idea));
  }
  untangle(out, before.at(-1), traitsOf);
  return out;
}

/**
 * A random target place in [0, 1) for each idea, spaced evenly within its lens
 * and within its theme, and the mean of the two. A lens that holds a tenth of
 * the pile gets a place about every tenth of the way through, from a random
 * start, so a big lens or theme is spread through the pile, not bunched at one
 * end.
 */
function targets(ideas: readonly Spreadable[], rand: Random): Map<Spreadable, number> {
  const target = new Map<Spreadable, number>(ideas.map((idea) => [idea, 0]));
  for (const field of ['lens', 'theme'] as const) {
    const groups = new Map<string, Spreadable[]>();
    for (const idea of ideas) {
      // An idea without the field is a group of its own: a random place.
      const key = idea[field] ?? `\0${idea.id}`;
      groups.set(key, [...(groups.get(key) ?? []), idea]);
    }
    for (const group of groups.values()) {
      const offset = rand();
      shuffle(group, rand).forEach((idea, n) => target.set(idea, target.get(idea)! + (n + offset) / group.length / 2));
    }
  }
  return target;
}

/**
 * Near the end of the pile the draw can run out of unlike ideas. An idea
 * still beside a like one moves to the nearest place where the neighbours,
 * all told, have less in common than before. A trait every idea shares (the
 * theme, when the editor picked one) adds the same everywhere, so it never
 * blocks a move. Every move lowers the total, so the passes always end.
 */
function untangle<T extends Spreadable>(out: T[], before: Traits | undefined, traitsOf: (idea: Spreadable) => Traits): void {
  const at = (list: readonly T[], n: number) => (n === -1 ? before : list[n] && traitsOf(list[n]));
  const cost = (a: Traits | undefined, b: Traits | undefined) => (a && b ? shared(a, b) : 0);
  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    for (let n = 0; n < out.length; n++) {
      if (cost(at(out, n - 1), at(out, n)) === 0) continue;
      for (const m of [n, n - 1]) {
        if (m < 0) continue;
        const idea = traitsOf(out[m]!);
        const leave = cost(at(out, m - 1), at(out, m + 1)) - cost(at(out, m - 1), idea) - cost(idea, at(out, m + 1));
        const rest = out.filter((_, k) => k !== m);
        const better = (gap: number) => leave + cost(at(rest, gap - 1), idea) + cost(idea, at(rest, gap)) - cost(at(rest, gap - 1), at(rest, gap)) < 0;
        const gap = nearest(m, rest.length, better);
        if (gap === undefined) continue;
        rest.splice(gap, 0, out[m]!);
        out.splice(0, out.length, ...rest);
        moved = true;
        break;
      }
    }
    if (!moved) return;
  }
}

/** The gap in 0..last nearest to `from` (not `from` itself, where nothing would change) that passes `ok`, if any. */
function nearest(from: number, last: number, ok: (gap: number) => boolean): number | undefined {
  for (let d = 1; d <= last; d++) {
    for (const gap of [from - d, from + d]) if (gap >= 0 && gap <= last && ok(gap)) return gap;
  }
  return undefined;
}
