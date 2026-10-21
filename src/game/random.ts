/** Seeded randomness, so a round can be rebuilt (and tested) from its seed alone. */

export type Random = () => number;

/** A small, fast 32-bit generator. The same seed always gives the same sequence in [0, 1). */
export function mulberry32(seed: number): Random {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A shuffled copy (Fisher-Yates). */
export function shuffle<T>(items: readonly T[], rand: Random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j] as T, out[i] as T];
  }
  return out;
}

/** `n` different items, in random order. */
export function pickDistinct<T>(items: readonly T[], n: number, rand: Random): T[] {
  if (n > items.length) throw new Error(`pickDistinct: wanted ${n} of only ${items.length}`);
  return shuffle(items, rand).slice(0, n);
}

/** A fresh seed for a new round. */
export function newSeed(): number {
  return Math.floor(Math.random() * 2 ** 32) >>> 0;
}

/** An independent identity makes retries idempotent, even when two round seeds coincide. */
export function newRoundId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

/** A stable 32-bit seed for a string such as a date key (FNV-1a), the same on every device. */
export function stringSeed(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}
