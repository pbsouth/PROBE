/*
  The evening's light over the desert. A round runs from sunset through blue
  hour into night, one light per stretch of prompts. At night the desert is
  exactly the old night: the night's colours are the world's own tokens
  (void-*, horizon, haze, ridge, hill), and its numbers are the ones the
  scene always used. Colours are packed ABGR words, as the scene packs them.
*/
import type { Phase } from '../../app/reducer';

export type LightPhase = 'golden' | 'blue' | 'night';

export const LIGHT_PHASES: readonly LightPhase[] = ['golden', 'blue', 'night'];

/**
 * The light for prompt `index` (0-based) in app phase `phase`: sunset for the
 * opening and prompts 1-2, blue hour for 3-5, night for 6-7. The departure and
 * the results are always night; every other phase follows the index, so a
 * resumed round opens in the light of its next prompt.
 */
export function lightPhase(index: number, phase: Phase): LightPhase {
  if (phase === 'finish' || phase === 'results') return 'night';
  if (index <= 1) return 'golden';
  if (index <= 4) return 'blue';
  return 'night';
}

/** Everything one light decides about the desert, the sky and the cast. */
export interface Light {
  /** The sky from its top down to the horizon, five stops. */
  readonly sky: readonly [number, number, number, number, number];
  /** The faint glow high on the left: its tone, and its peak mix (none at sunset). */
  readonly glowTone: number;
  readonly glow: number;
  /** What the desert sinks into (the night's void-3), and its darkest ground (void-0). */
  readonly shadow: number;
  readonly deep: number;
  readonly haze: number;
  readonly ridge: number;
  readonly ridgeHi: number;
  readonly hill: number;
  /** How much of the desert's daytime colour survives: the moonlight's 0.5 at night, more before. */
  readonly lit: number;
  /** How much soil shows over the shadow at the horizon, and at the foot of the detailed strip. */
  readonly soil: readonly [number, number];
  /** The share of stars out, and how strongly the planets show. */
  readonly stars: number;
  readonly planets: number;
  /** The light the cast stands in, and how far its colours lean to it. */
  readonly tint: number;
  readonly tintBy: number;
}

/** The numbers of each light. Night's are the old scene's constants, so the night is unchanged. */
const NUMBERS: Readonly<Record<LightPhase, Pick<Light, 'glow' | 'lit' | 'soil' | 'stars' | 'planets' | 'tintBy'>>> = {
  golden: { glow: 0, lit: 0.85, soil: [0.5, 0.66], stars: 0, planets: 0.3, tintBy: 0.12 },
  blue: { glow: 0.15, lit: 0.66, soil: [0.36, 0.54], stars: 0.35, planets: 0.7, tintBy: 0.08 },
  night: { glow: 0.3, lit: 0.5, soil: [0.27, 0.45], stars: 1, planets: 1, tintBy: 0 },
};

/** Reads the three lights; `read` takes a token name without its `--` and returns the packed colour. */
export function readLights(read: (token: string) => number): Readonly<Record<LightPhase, Light>> {
  const early = (p: 'golden' | 'blue'): Light => ({
    sky: [read(`sky-${p}-0`), read(`sky-${p}-1`), read(`sky-${p}-2`), read(`sky-${p}-3`), read(`sky-${p}-4`)],
    glowTone: read('ink-faint'),
    shadow: read(`shadow-${p}`),
    deep: read(`deep-${p}`),
    haze: read(`haze-${p}`),
    ridge: read(`ridge-${p}`),
    ridgeHi: read(`ridge-hi-${p}`),
    hill: read(`hill-${p}`),
    tint: read(`tint-${p}`),
    ...NUMBERS[p],
  });
  const night: Light = {
    sky: [read('void-0'), read('void-1'), read('void-2'), read('void-3'), read('horizon')],
    glowTone: read('ink-faint'),
    shadow: read('void-3'),
    deep: read('void-0'),
    haze: read('haze'),
    ridge: read('ridge'),
    ridgeHi: read('ridge-hi'),
    hill: read('hill'),
    tint: read('void-3'),
    ...NUMBERS.night,
  };
  return { golden: early('golden'), blue: early('blue'), night };
}

/** Mixes two packed colours: t = 0 is a, t = 1 is b. Opaque result. */
export function mix(a: number, b: number, t: number): number {
  const ch = (c: number, shift: number) => (c >>> shift) & 255;
  const m = (shift: number) => Math.round(ch(a, shift) + (ch(b, shift) - ch(a, shift)) * t);
  return ((255 << 24) | (m(16) << 16) | (m(8) << 8) | m(0)) >>> 0;
}

/** The light part way from `a` to `b`: t = 0 is a, t = 1 is b. */
export function blendLight(a: Light, b: Light, t: number): Light {
  const c = (x: number, y: number) => mix(x, y, t);
  const n = (x: number, y: number) => x + (y - x) * t;
  const [a0, a1, a2, a3, a4] = a.sky;
  const [b0, b1, b2, b3, b4] = b.sky;
  return {
    sky: [c(a0, b0), c(a1, b1), c(a2, b2), c(a3, b3), c(a4, b4)],
    glowTone: c(a.glowTone, b.glowTone),
    glow: n(a.glow, b.glow),
    shadow: c(a.shadow, b.shadow),
    deep: c(a.deep, b.deep),
    haze: c(a.haze, b.haze),
    ridge: c(a.ridge, b.ridge),
    ridgeHi: c(a.ridgeHi, b.ridgeHi),
    hill: c(a.hill, b.hill),
    lit: n(a.lit, b.lit),
    soil: [n(a.soil[0], b.soil[0]), n(a.soil[1], b.soil[1])],
    stars: n(a.stars, b.stars),
    planets: n(a.planets, b.planets),
    tint: c(a.tint, b.tint),
    tintBy: n(a.tintBy, b.tintBy),
  };
}
