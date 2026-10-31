// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHEERS, estimateMood, GROANS, pickedFlourish, pickFlourish, PICKS, playFlourish, type Flourish } from './flourishes';
import { setReducedMotionOverride } from './reducedMotion';
import { finishAll, openScope } from './registry';
import { playEstimate, playLock, playMiss, type Stage } from './sequences';
import { CHEER, ESTIMATE, ESTIMATE_CHEER_FROM, FLOURISH_AT, FLOURISH_REST, GROAN, LOCK, MISS } from './tokens';

const EVERY = [...CHEERS, ...GROANS];
const CHANNELS = ['pad', 'ending'];

/** A datapad with a locked row, a refused field and an estimate readout, as the hosts find them. */
function stage(): Stage {
  document.body.innerHTML = `
    <section data-pad>
      <div data-glass><div data-screen>
        <hgroup data-question><h2>Biggest countries</h2></hgroup>
        ${[1, 2, 3, 4, 5]
          .map(
            (r) => `<div data-slot="${r}"><span data-slot-cell></span><span data-slot-fill>
              ${r <= 2 ? `<span data-slot-name>${r === 1 ? 'Russia' : 'Canada'}</span>` : ''}${r === 3 ? '<span data-slot-caret></span>' : ''}
            </span>${r <= 2 ? '<span data-slot-stamp></span>' : ''}</div>`,
          )
          .join('')}
        <p data-estimate-readout>8,800</p>
        <span data-slider-thumb></span>
      </div></div>
      <div data-dock>
        <span data-lamp="0"></span><span data-lamp="1"></span><span data-lamp="2"></span>
        <label><input data-field /></label><button data-submit>Probe</button>
        <p data-hint>Verified.</p>
      </div>
    </section>
    <div class="fx-layer"></div>`;
  return {
    pad: document.querySelector('[data-pad]') as HTMLElement,
    fx: document.querySelector('.fx-layer') as HTMLElement,
    scene: null,
  };
}

/** A scene that records what it was asked to do. */
function sceneSpies() {
  const names = ['react', 'hop', 'bounce', 'sputter', 'smoke', 'fireworks', 'shower', 'flareStars', 'rimMode', 'beamAt', 'burst', 'lampOut', 'pulseBelly'] as const;
  const spies = Object.fromEntries(names.map((n) => [n, vi.fn()])) as Record<(typeof names)[number], ReturnType<typeof vi.fn>>;
  const scene = { ...spies, anchor: vi.fn(() => ({ x: 40, y: 300 })) };
  return { scene: scene as unknown as NonNullable<Stage['scene']>, spies };
}

let runs: Array<{ element: Element; frames: Keyframe[]; options: KeyframeAnimationOptions }> = [];

beforeEach(() => {
  vi.useFakeTimers();
  runs = [];
  Element.prototype.animate = function (frames: Keyframe[] | PropertyIndexedKeyframes | null, options?: number | KeyframeAnimationOptions) {
    runs.push({ element: this, frames: (frames ?? []) as Keyframe[], options: typeof options === 'object' ? options : {} });
    return { finished: Promise.resolve(), finish() {}, cancel() {} } as unknown as Animation;
  };
  HTMLCanvasElement.prototype.getContext = (() => null) as unknown as HTMLCanvasElement['getContext'];
});

afterEach(() => {
  CHANNELS.forEach((c) => finishAll(c));
  setReducedMotionOverride(null);
  vi.useRealTimers();
});

/** When the last thing an animation shows has been shown, in ms from the host's trigger. */
const lastFrame = () => Math.max(0, ...runs.map((r) => Number(r.options.delay ?? 0) + Number(r.options.duration ?? 0)));

describe('the sets', () => {
  it('offers at least ten cheers and ten groans, each with its own name and label', () => {
    expect(CHEERS.length).toBeGreaterThanOrEqual(10);
    expect(GROANS.length).toBeGreaterThanOrEqual(10);
    expect(new Set(EVERY.map((f) => f.name)).size).toBe(EVERY.length);
    expect(new Set(EVERY.map((f) => f.label)).size).toBe(EVERY.length);
    expect(CHEERS.every((f) => f.mood === 'win' && f.length === CHEER[f.name as keyof typeof CHEER].done)).toBe(true);
    expect(GROANS.every((f) => f.mood === 'miss' && f.length === GROAN[f.name as keyof typeof GROAN].done)).toBe(true);
  });

  it('plays the picked cheer and groan for each kind of prompt, from the sets', () => {
    expect(PICKS.rank).toEqual({ win: 'glint', miss: 'buzzer' });
    expect(PICKS.estimate).toEqual({ win: 'shockwave', miss: 'static' });
    expect(pickedFlourish('rank', 'win')).toBe(CHEERS.find((f) => f.name === 'glint'));
    expect(pickedFlourish('rank', 'miss')).toBe(GROANS.find((f) => f.name === 'buzzer'));
    expect(pickedFlourish('estimate', 'win')).toBe(CHEERS.find((f) => f.name === 'shockwave'));
    expect(pickedFlourish('estimate', 'miss')).toBe(GROANS.find((f) => f.name === 'static'));
  });

  it('cheers an estimate from the threshold up and groans below it', () => {
    expect(estimateMood(1000)).toBe('win');
    expect(estimateMood(ESTIMATE_CHEER_FROM)).toBe('win');
    expect(estimateMood(ESTIMATE_CHEER_FROM - 1)).toBe('miss');
    expect(estimateMood(0)).toBe('miss');
  });
});

describe('dealing', () => {
  it.each([0, 1, 20261023, 0xffffffff])('seed %i: every flourish comes round once a pass, and never twice running', (seed) => {
    for (const [mood, set] of [['win', CHEERS], ['miss', GROANS]] as const) {
      const dealt = Array.from({ length: set.length * 6 }, (_, n) => pickFlourish(mood, n, seed));
      for (let pass = 0; pass < 6; pass++) {
        const cards = dealt.slice(pass * set.length, (pass + 1) * set.length);
        expect(new Set(cards).size, `${mood} pass ${pass}`).toBe(set.length);
      }
      dealt.forEach((f, n) => {
        expect(f.mood).toBe(mood);
        if (n > 0) expect(f, `${mood} deal ${n}`).not.toBe(dealt[n - 1]);
      });
    }
  });

  it('deals the same order for the same seed, and a different one for another day', () => {
    const order = (seed: number) => Array.from({ length: CHEERS.length }, (_, n) => pickFlourish('win', n, seed).name).join();
    expect(order(7)).toBe(order(7));
    expect(order(7)).not.toBe(order(8));
  });
});

describe.each(EVERY.map((f) => [f.label, f] as const))('%s', (_, flourish: Flourish) => {
  it('rides on a lock, a strike and an estimate, and is gone when fast-forwarded', async () => {
    for (const host of ['lock', 'miss', 'estimate'] as const) {
      const s = stage();
      const { scene } = sceneSpies();
      const live = { ...s, scene };
      runs = [];
      const run =
        host === 'lock'
          ? playLock(live, { rank: 2, typed: 'Canada', name: 'Canada', next: 3, flourish })
          : host === 'miss'
            ? playMiss(live, { typed: 'Peru', lamp: 0, flourish })
            : playEstimate(live, { flourish });
      await vi.advanceTimersByTimeAsync(10);
      CHANNELS.forEach((c) => finishAll(c));
      await expect(run).resolves.toBeUndefined();
      expect(s.fx.children, host).toHaveLength(0);
      expect(s.pad.querySelector('[data-field]')?.hasAttribute('data-lifting')).toBe(false);
    }
  });

  it('finishes every frame inside its own timeline', () => {
    const s = stage();
    const scope = openScope('pad');
    const end = playFlourish(scope, s, flourish, s.pad.querySelector('[data-slot="2"]'), 100);
    expect(end).toBe(100 + flourish.length);
    expect(runs.length).toBeGreaterThan(0);
    expect(lastFrame()).toBeLessThanOrEqual(end);
    expect(runs.every((r) => Number(r.options.delay) >= 100)).toBe(true);
    scope.finishAll();
    expect(s.fx.children).toHaveLength(0);
  });

  it('plays nothing with reduced motion', () => {
    setReducedMotionOverride(true);
    const s = stage();
    const { scene, spies } = sceneSpies();
    const scope = openScope('pad');
    expect(playFlourish(scope, { ...s, scene }, flourish, s.pad.querySelector('[data-estimate-readout]'), 50)).toBe(50);
    expect(runs).toHaveLength(0);
    expect(s.fx.children).toHaveLength(0);
    expect(Object.values(spies).every((spy) => spy.mock.calls.length === 0)).toBe(true);
  });
});

describe('hosts', () => {
  it('holds a lock open until its cheer is over, and lets the cheer bring the surveyor\'s reaction', async () => {
    const flourish = CHEERS.find((f) => f.name === 'confetti')!;
    const s = stage();
    const { scene, spies } = sceneSpies();
    let settled = false;
    void playLock({ ...s, scene }, { rank: 2, typed: 'Canada', name: 'Canada', next: 3, flourish }).then(() => (settled = true));
    const end = FLOURISH_AT.lock + flourish.length;
    expect(end).toBeGreaterThan(LOCK.done);
    await vi.advanceTimersByTimeAsync(end - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBe(true);
    expect(spies.react.mock.calls.map(([kind]) => kind)).toEqual(['celebrate']);
  });

  it('holds a strike open until its groan is over', async () => {
    const flourish = GROANS.find((f) => f.name === 'tumbleweed')!;
    const s = stage();
    let settled = false;
    void playMiss(s, { typed: 'Peru', lamp: 0, flourish }).then(() => (settled = true));
    const end = FLOURISH_AT.miss + flourish.length;
    expect(end).toBeGreaterThan(MISS.done);
    await vi.advanceTimersByTimeAsync(end - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBe(true);
  });

  it('files an estimate only once its flourish is over, and groans without the approving nod', async () => {
    const flourish = GROANS.find((f) => f.name === 'cross')!;
    const s = stage();
    const { scene, spies } = sceneSpies();
    let settled = false;
    void playEstimate({ ...s, scene }, { flourish }).then(() => (settled = true));
    const fileOut = ESTIMATE.flourish + flourish.length + FLOURISH_REST;
    const screenRuns = runs.filter((r) => r.element === s.pad.querySelector('[data-screen]'));
    expect(screenRuns.map((r) => r.options.delay)).toEqual([fileOut]);
    await vi.advanceTimersByTimeAsync(fileOut + (ESTIMATE.done - ESTIMATE.fileOut) - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toBe(true);
    expect(spies.react.mock.calls.map(([kind]) => kind)).not.toContain('nod');
  });
});
