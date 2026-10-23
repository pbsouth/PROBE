// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setReducedMotionOverride } from './reducedMotion';
import { after, finishAll, onEnd, openScope, Scope } from './registry';
import {
  playCompletion,
  playEstimate,
  playFullScan,
  playLock,
  playMiss,
  playPromptOut,
  playResize,
  playResults,
  playScore,
  playTimeUp,
  SEQUENCES,
  type Stage,
} from './sequences';
import {
  CHEER,
  COMPLETION,
  COMPLETION_SALUTE,
  DURATION,
  ESTIMATE,
  FANFARE,
  FRAME,
  FULL_SCAN,
  GROAN,
  JACKPOT,
  LOCK,
  NESTED,
  PROMPT_OUT,
  REDUCED,
  RESULTS,
  SALUTE,
  SCORE,
  SPACING_BEATS,
  TIME_UP,
  TIMELINES,
  type SequenceName,
} from './tokens';

const NAMES = Object.keys(TIMELINES) as SequenceName[];
const EVERY_TIMELINE: Record<string, Record<string, number>> = { ...TIMELINES, ...NESTED, ...CHEER, ...GROAN };
const CHANNELS = ['arrival', 'select', 'pad', 'ending', 'completion', 'handoff', 'intro', 'casing'];

/** A datapad with every hook the sequences look for. */
function stage(): Stage {
  document.body.innerHTML = `
    <section data-pad>
      <div data-glass><div data-screen>
        <hgroup data-question><h2>Biggest countries</h2><p>by land area</p></hgroup>
        ${[1, 2, 3, 4, 5]
          .map(
            (r) => `<button data-slot="${r}"><span data-slot-cell></span><span data-slot-fill>
              ${r === 1 ? '<span data-slot-name>Russia</span>' : ''}${r === 2 ? '<span data-slot-caret></span>' : ''}
            </span>${r === 1 ? '<canvas data-slot-stamp></canvas>' : ''}</button>`,
          )
          .join('')}
        <div data-ending-stamp></div>
        <div data-result><canvas data-outcome-stamp></canvas>
          <div data-result-row="1"><span data-result-value>16,377,742</span><canvas></canvas></div>
        </div>
      </div></div>
      <div data-dock>
        <span data-lamp="0"></span><span data-lamp="1"></span><span data-lamp="2"></span>
        <label><input data-field /></label><button data-submit>Probe #1</button>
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

function completionStage() {
  const scene = {
    complete: vi.fn(),
    settleFarewell: vi.fn(),
    settleCompletion: vi.fn(),
    finish: vi.fn(),
  };
  return { ...stage(), scene: scene as unknown as NonNullable<Stage['scene']>, sceneSpies: scene };
}

let keyframes: Keyframe[][] = [];
let runs: Array<{ element: Element; options: KeyframeAnimationOptions; cancel: ReturnType<typeof vi.fn> }> = [];

beforeEach(() => {
  vi.useFakeTimers();
  keyframes = [];
  runs = [];
  Element.prototype.animate = function (frames: Keyframe[] | PropertyIndexedKeyframes | null, options?: number | KeyframeAnimationOptions) {
    keyframes.push((frames ?? []) as Keyframe[]);
    const cancel = vi.fn();
    runs.push({ element: this, options: typeof options === 'object' ? options : {}, cancel });
    return { finished: Promise.resolve(), finish() {}, cancel } as unknown as Animation;
  };
  HTMLCanvasElement.prototype.getContext = (() => null) as unknown as HTMLCanvasElement['getContext'];
});

describe('glyph flights', () => {
  it('lands every letter of a maximum-length guess before the answer resolves', () => {
    const s = stage();
    playLock(s, { rank: 1, typed: 'A'.repeat(60), name: 'Russia', next: 2 });
    const flights = runs.filter((run) => run.element.classList.contains('fx-glyph') && run.options.duration === DURATION.flight);
    expect(flights).toHaveLength(60);
    for (const { options } of flights) {
      expect(Number(options.delay) + Number(options.duration)).toBeLessThanOrEqual(LOCK.landed - FRAME);
    }
  });

  it('lifts only the visible part of a scrolled field, with its original typography', () => {
    HTMLCanvasElement.prototype.getContext = (() => ({
      measureText: (text: string) => ({ width: text.length * 12 }),
    })) as unknown as HTMLCanvasElement['getContext'];
    const s = stage();
    const input = s.pad.querySelector<HTMLInputElement>('[data-field]')!;
    input.style.fontFamily = 'monospace';
    input.style.fontSize = '20px';
    input.style.lineHeight = '28px';
    input.style.padding = '0';
    input.dataset.probeScroll = '120';
    input.getBoundingClientRect = () => new DOMRect(100, 200, 60, 28);
    playLock(s, { rank: 1, typed: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', name: 'Russia', next: 2 });
    const letters = [...s.fx.querySelectorAll<HTMLElement>('.fx-glyph')];
    expect(letters.map((letter) => letter.textContent).join('')).toBe('KLMNO');
    expect(letters.map((letter) => letter.style.left)).toEqual(['100px', '112px', '124px', '136px', '148px']);
    expect(letters[0]?.style.lineHeight).toBe('28px');
    expect(input.dataset.probeScroll).toBeUndefined();
  });

  it('never lifts partial edge glyphs over the search icon or casing', () => {
    HTMLCanvasElement.prototype.getContext = (() => ({ measureText: (text: string) => ({ width: text.length * 12 }) })) as unknown as HTMLCanvasElement['getContext'];
    const s = stage();
    const input = s.pad.querySelector<HTMLInputElement>('[data-field]')!;
    input.style.padding = '0';
    input.dataset.probeScroll = '125';
    input.getBoundingClientRect = () => new DOMRect(100, 200, 60, 28);
    playLock(s, { rank: 1, typed: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ', name: 'Russia', next: 2 });
    const letters = [...s.fx.querySelectorAll<HTMLElement>('.fx-glyph')];
    expect(letters.map((letter) => letter.textContent).join('')).toBe('LMNO');
    for (const letter of letters) {
      expect(parseFloat(letter.style.left)).toBeGreaterThanOrEqual(100);
      expect(parseFloat(letter.style.left) + 12).toBeLessThanOrEqual(160);
    }
  });

  it.each(['lock', 'miss'] as const)('clears %s ghosts when the next draft begins, leaving input usable', (kind) => {
    const s = stage();
    const input = s.pad.querySelector<HTMLInputElement>('[data-field]')!;
    if (kind === 'lock') playLock(s, { rank: 1, typed: 'Russia', name: 'Russia', next: 2 });
    else playMiss(s, { typed: 'Peru', lamp: 0 });
    expect(s.fx.children.length).toBeGreaterThan(0);
    expect(input.hasAttribute('data-lifting')).toBe(true);
    input.dispatchEvent(new Event('beforeinput'));
    input.value = 'Canada';
    input.dispatchEvent(new Event('input'));
    expect(s.fx.children).toHaveLength(0);
    expect(input.hasAttribute('data-lifting')).toBe(false);
    expect(input.disabled).toBe(false);
    expect(input.value).toBe('Canada');
  });

  it('cleans up a finished guess without clearing a later flight or its input state', async () => {
    const s = stage();
    const input = s.pad.querySelector<HTMLInputElement>('[data-field]')!;
    const first = playLock(s, { rank: 1, typed: 'Russia', name: 'Russia', next: 2 });
    input.dispatchEvent(new Event('input'));
    playMiss(s, { typed: 'Peru', lamp: 0 });
    await first;
    expect(s.fx.querySelectorAll('.fx-glyph')).toHaveLength(4);
    expect(input.hasAttribute('data-lifting')).toBe(true);
    finishAll('pad');
    expect(s.fx.children).toHaveLength(0);
    expect(input.hasAttribute('data-lifting')).toBe(false);
    input.dispatchEvent(new Event('input'));
    expect(s.fx.children).toHaveLength(0);
  });
});

afterEach(() => {
  CHANNELS.forEach((c) => finishAll(c));
  setReducedMotionOverride(null);
  vi.useRealTimers();
});

describe('timelines', () => {
  it.each(Object.keys(EVERY_TIMELINE))('%s lists its beats in the order they happen', (name) => {
    const beats = Object.entries(EVERY_TIMELINE[name]!).filter(([k]) => !SPACING_BEATS.has(k));
    beats.forEach(([beat, ms], i) => {
      expect(Number.isInteger(ms) && ms >= 0, `${name}.${beat}`).toBe(true);
      const prev = beats[i - 1];
      if (prev) expect(ms, `${name}.${beat} comes after ${prev[0]}`).toBeGreaterThanOrEqual(prev[1]);
    });
  });

  it('moves the farewell and everything after it back by the salute, and nothing before it', () => {
    for (const [beat, ms] of Object.entries(COMPLETION)) {
      expect(COMPLETION_SALUTE[beat as keyof typeof COMPLETION], beat).toBe(ms >= COMPLETION.thanks ? ms + SALUTE.done : ms);
    }
  });
});

describe('round completion', () => {
  it('waits for the departure before handing off to the final score', async () => {
    const s = completionStage();
    let handedOff = false;
    const result = playCompletion(s).then(() => { handedOff = true; });
    expect(s.sceneSpies.complete).toHaveBeenCalledTimes(1);
    expect(s.sceneSpies.settleCompletion).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(COMPLETION.handoff - 1);
    expect(handedOff).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await result;
    expect(handedOff).toBe(true);
    expect(s.fx.children).toHaveLength(0);
    expect(s.sceneSpies.finish).toHaveBeenCalledTimes(1);
    expect(s.sceneSpies.settleCompletion).toHaveBeenCalledTimes(1);
  });

  it('waits for a strong round\'s salute too before handing off', async () => {
    const s = completionStage();
    let handedOff = false;
    const result = playCompletion(s, { salute: true }).then(() => { handedOff = true; });
    expect(s.sceneSpies.complete).toHaveBeenCalledWith(0, true);
    await vi.advanceTimersByTimeAsync(COMPLETION_SALUTE.handoff - 1);
    expect(handedOff).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await result;
    expect(handedOff).toBe(true);
    expect(s.sceneSpies.settleCompletion).toHaveBeenCalledTimes(1);
  });

  it('holds a still farewell without travel before reduced-motion scores', async () => {
    setReducedMotionOverride(true);
    const s = completionStage();
    const result = playCompletion(s);
    expect(s.sceneSpies.settleFarewell).toHaveBeenCalledTimes(1);
    expect(s.sceneSpies.settleCompletion).not.toHaveBeenCalled();
    expect(s.sceneSpies.complete).not.toHaveBeenCalled();
    expect(keyframes.every((frames) => frames.every((frame) => Object.keys(frame).every((key) => key === 'opacity')))).toBe(true);
    await vi.advanceTimersByTimeAsync(REDUCED.COMPLETION - 1);
    expect(s.sceneSpies.settleCompletion).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toBeUndefined();
    expect(s.sceneSpies.settleCompletion).toHaveBeenCalledTimes(1);
    expect(s.fx.children).toHaveLength(0);
  });

  it('can skip the still farewell without leaving its bubble or a hidden score', async () => {
    setReducedMotionOverride(true);
    const s = completionStage();
    const result = playCompletion(s);
    finishAll('completion');
    await expect(result).resolves.toBeUndefined();
    expect(s.sceneSpies.finish).toHaveBeenCalledTimes(1);
    expect(s.sceneSpies.settleCompletion).toHaveBeenCalledTimes(1);
    expect(runs.find((run) => run.element === s.pad)?.cancel).toHaveBeenCalledTimes(1);
  });

  it('can be skipped without leaving the final score hidden', async () => {
    const s = completionStage();
    const result = playCompletion(s);
    await vi.advanceTimersByTimeAsync(10);
    finishAll('completion');
    await expect(result).resolves.toBeUndefined();
    expect(s.fx.children).toHaveLength(0);
    expect(s.sceneSpies.finish).toHaveBeenCalledTimes(1);
    expect(s.sceneSpies.settleCompletion).toHaveBeenCalledTimes(1);
    const loweredPad = runs.find((run) => run.element === s.pad && run.options.fill === 'forwards');
    expect(loweredPad).toBeDefined();
    expect(loweredPad?.cancel).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(COMPLETION.handoff + 1);
    expect(s.fx.children).toHaveLength(0);
    expect(s.sceneSpies.complete).toHaveBeenCalledTimes(1);
  });

  it('files an individual prompt without starting a departure', async () => {
    const s = completionStage();
    const result = playPromptOut(s);
    await vi.advanceTimersByTimeAsync(PROMPT_OUT.done);
    await expect(result).resolves.toBeUndefined();
    expect(s.sceneSpies.complete).not.toHaveBeenCalled();
    expect(s.sceneSpies.settleCompletion).not.toHaveBeenCalled();
    expect(s.sceneSpies.finish).not.toHaveBeenCalled();
    expect(s.fx.children).toHaveLength(0);
  });
});


describe('filing a prompt', () => {
  it.each([
    { name: 'answered rank', play: playPromptOut, at: PROMPT_OUT.dim, end: PROMPT_OUT.done },
    { name: 'timed-out rank', play: playTimeUp, at: TIME_UP.fileOut, end: TIME_UP.done },
    { name: 'locked estimate', play: playEstimate, at: ESTIMATE.fileOut, end: ESTIMATE.done },
  ])('$name: the screen powers down and stays down until the score replaces it', ({ play, at, end }) => {
    const s = stage();
    void play(s);
    const screen = s.pad.querySelector('[data-screen]');
    const out = runs.filter((run) => run.element === screen);
    expect(out).toHaveLength(1);
    expect(out[0]?.options).toMatchObject({ delay: at, fill: 'forwards' });
    expect(Number(out[0]?.options.delay) + Number(out[0]?.options.duration)).toBe(end);
    const frames = keyframes[runs.indexOf(out[0]!)]!;
    expect(frames[0]?.clipPath).toBe('inset(0 0 0px 0)');
    expect(frames.at(-1)?.clipPath).toBe('inset(0 0 100% 0)');
  });

  it.each([playPromptOut, playTimeUp, playEstimate])('%o never leaves a fill on the glass, which outlives the prompt', (play) => {
    for (const reduced of [false, true]) {
      setReducedMotionOverride(reduced);
      runs = [];
      const s = stage();
      void play(s);
      const glass = s.pad.querySelector('[data-glass]');
      expect(runs.filter((run) => run.element === glass && run.options.fill !== 'none')).toHaveLength(0);
    }
  });
});

describe('estimate reveal', () => {
  /** A locked estimate: the thumb on the guess at 150px along, the answer's pin at 50px, on a slider 212px wide from x=100. */
  function estimateStage(near: boolean) {
    const s = stage();
    const screen = s.pad.querySelector('[data-screen]')!;
    screen.insertAdjacentHTML(
      'beforeend',
      `<p data-estimate-readout>1,200</p>
      <div data-slider><span><span data-slider-trail></span></span><span data-slider-thumb></span>
        <span data-slider-pin="${near ? 'near' : 'far'}"></span><span data-slider-tag style="left: 26px">8,849</span></div>`,
    );
    const at = (selector: string, left: number, width: number) => {
      const el = s.pad.querySelector<HTMLElement>(selector)!;
      el.getBoundingClientRect = () => new DOMRect(left, 0, width, 10);
      Object.defineProperty(el, 'offsetWidth', { configurable: true, get: () => width });
      Object.defineProperty(el, 'clientWidth', { configurable: true, get: () => width });
      return el;
    };
    at('[data-slider]', 100, 212);
    at('[data-slider-thumb]', 250, 12);
    const pin = at('[data-slider-pin]', 150, 12);
    const tag = at('[data-slider-tag]', 120, 60);
    const scene = { react: vi.fn() };
    return { ...s, scene: scene as unknown as NonNullable<Stage['scene']>, react: scene.react, pin, tag };
  }

  const moves = (el: Element, property: string) =>
    runs.flatMap((run, i) => (run.element === el && keyframes[i]?.[0]?.[property] !== undefined ? [{ ...run, frames: keyframes[i]! }] : []));

  it('rolls the pin from the thumb to the answer, slowing as it arrives, with the trail growing behind it', () => {
    const s = estimateStage(true);
    void playEstimate(s);
    const [roll] = moves(s.pin, 'transform');
    expect(roll?.options).toMatchObject({ delay: ESTIMATE.launch, duration: DURATION.reveal });
    const xs = roll!.frames.map((f) => Number(/translateX\((-?[\d.]+)px\)/.exec(String(f.transform))?.[1]));
    expect(xs[0]).toBe(150);
    expect(xs.at(-1)).toBe(50);
    // Never backwards, quickest off the thumb, and over half way within the first third.
    const steps = xs.slice(1).map((x, i) => (xs[i] as number) - x);
    expect(steps.every((step) => step >= 0)).toBe(true);
    expect(steps[0]).toBe(Math.max(...steps));
    expect(150 - (xs[Math.round((xs.length - 1) / 3)] as number)).toBeGreaterThan(50);
    const [trail] = moves(s.pad.querySelector('[data-slider-trail]')!, 'clipPath');
    expect(trail?.frames[0]?.clipPath).toBe('inset(0 0 0 100px)');
    expect(trail?.frames.at(-1)?.clipPath).toBe('inset(0 0 0 0px)');
  });

  it('keeps the verdict colours neutral until the pin lands, then flashes them', () => {
    const s = estimateStage(false);
    void playEstimate(s);
    const [neutral, flash] = moves(s.pad.querySelector('[data-slider]')!, '--verdict');
    expect(neutral?.options).toMatchObject({ duration: ESTIMATE.land, fill: 'none' });
    expect(flash?.options).toMatchObject({ delay: ESTIMATE.land, fill: 'none' });
  });

  it('keeps the tag under the pin and counts the values it passes, landing on the rendered answer', async () => {
    const s = estimateStage(true);
    void playEstimate(s, { count: (t) => `at ${Math.round(t * 200)}` });
    const text = () => s.tag.textContent;
    expect(text()).toBe('at 150');
    const [slide] = moves(s.tag, 'transform');
    // Centred under the pin: 150 + 6 - 30 = 126 at the start, from its resting left of 50 + 6 - 30 = 26.
    expect(slide?.frames[0]?.transform).toBe('translateX(100px)');
    expect(slide?.frames.at(-1)?.transform).toBe('translateX(0px)');
    await vi.advanceTimersByTimeAsync(ESTIMATE.launch + FRAME);
    expect(text()).not.toBe('at 150');
    expect(text()).not.toBe('8,849');
    finishAll('ending');
    expect(text()).toBe('8,849');
  });

  it('pops the tag and nods when near; shakes the pin and the glass when far', () => {
    const near = estimateStage(true);
    void playEstimate(near);
    expect(moves(near.tag, 'transform').some((run) => run.options.delay === ESTIMATE.land)).toBe(true);
    expect(near.react).toHaveBeenCalledWith('nod', ESTIMATE.land);
    finishAll('ending');
    runs = [];
    keyframes = [];
    const far = estimateStage(false);
    void playEstimate(far);
    const glass = far.pad.querySelector('[data-glass]')!;
    expect(moves(far.pin, 'transform').filter((run) => run.options.delay === ESTIMATE.land)).toHaveLength(1);
    expect(runs.some((run) => run.element === glass && run.options.delay === ESTIMATE.land)).toBe(true);
    expect(far.react).not.toHaveBeenCalled();
  });

  it('fades the answer in where it rests under reduced motion', () => {
    setReducedMotionOverride(true);
    const s = estimateStage(true);
    void playEstimate(s, { count: () => 'never' });
    for (const el of [s.pin, s.tag]) expect(moves(el, 'opacity')).toHaveLength(1);
    expect(s.tag.textContent).toBe('8,849');
  });
});

describe('casing resize', () => {
  function pad(height: number) {
    const s = stage();
    Object.defineProperty(s.pad, 'offsetHeight', { configurable: true, get: () => height });
    return s.pad;
  }

  it('grows to the new screen in whole units, then lets the layout own the height again', async () => {
    const el = pad(300);
    playResize(el, 100);
    const run = runs.find((r) => r.element === el);
    expect(run?.options).toMatchObject({ duration: DURATION.resize, fill: 'none' });
    const heights = keyframes[runs.indexOf(run!)]!.map((f) => parseFloat(String(f.height)));
    expect(heights[0]).toBe(100);
    expect(heights.at(-1)).toBe(300);
    for (let i = 1; i < heights.length; i++) expect(heights[i]!).toBeGreaterThanOrEqual(heights[i - 1]!);
    for (const h of heights) expect(h % 2).toBe(0);
    expect(el.hasAttribute('data-resizing')).toBe(true);
    finishAll('casing');
    expect(el.hasAttribute('data-resizing')).toBe(false);
  });

  it('leaves an unchanged casing, and reduced motion, alone', () => {
    playResize(pad(200), 200);
    setReducedMotionOverride(true);
    playResize(pad(300), 100);
    expect(runs).toHaveLength(0);
  });
});

describe('strike feedback', () => {
  it('rings the field in the warning colour as the guess is refused', () => {
    const s = stage();
    void playMiss(s, { typed: 'Peru', lamp: 0 });
    const field = s.pad.querySelector('[data-field]')!.parentElement;
    const ring = runs.find((run) => run.element === field);
    expect(ring?.options.delay).toBe(0);
    expect(keyframes[runs.indexOf(ring!)]!.map((f) => (f as Record<string, unknown>)['--ring'])).toHaveLength(4);
  });
});

describe('score reveal', () => {
  it.each([
    { name: 'prompt score', play: playScore, timeline: SCORE },
    { name: 'final round score', play: playResults, timeline: RESULTS },
  ])('$name completes its progress fill before its scope closes', async ({ play, timeline }) => {
    const s = stage();
    s.pad.innerHTML = `
      <div data-score data-results>
        <p data-score-points data-results-total><span data-score-amount>1,400</span> / 7,000</p>
        <p data-score-total>Round total 1,400 / 7,000</p>
        <span data-score-progress style="transform: scaleX(0.2)"></span>
        <ul></ul>
      </div>`;
    const result = play(s);
    const progress = s.pad.querySelector('[data-score-progress]');
    const fill = runs.find((run) => run.element === progress);
    expect(fill).toBeDefined();
    expect(Number(fill?.options.delay) + Number(fill?.options.duration)).toBeLessThanOrEqual(timeline.done);
    await vi.advanceTimersByTimeAsync(timeline.done);
    await expect(result).resolves.toBeUndefined();
  });
});

describe('score count', () => {
  it('rolls the round total up to exactly what was rendered, and restores it however it ends', async () => {
    const s = stage();
    s.pad.innerHTML = `
      <div data-results>
        <p data-results-total><span data-score-amount>6,420</span> / 7,000</p>
        <span data-score-progress data-score-from="0.75" style="transform: scaleX(0.92)"></span>
      </div>`;
    const amount = s.pad.querySelector<HTMLElement>('[data-score-amount]')!;
    const result = playResults(s);
    expect(amount.textContent).toBe('0');
    const seen: number[] = [];
    for (let t = 0; t < RESULTS.total + DURATION.count + FRAME; t += FRAME) {
      await vi.advanceTimersByTimeAsync(FRAME);
      seen.push(Number(amount.textContent!.replace(/\D/g, '')));
    }
    expect(amount.textContent).toBe('6,420');
    expect(seen.some((v) => v > 0 && v < 6420)).toBe(true);
    for (let i = 1; i < seen.length; i++) expect(seen[i]!).toBeGreaterThanOrEqual(seen[i - 1]!);
    expect(amount.style.minWidth).toBe('');
    await vi.advanceTimersByTimeAsync(RESULTS.done);
    await result;

    void playResults(s);
    expect(amount.textContent).toBe('0');
    finishAll('handoff');
    expect(amount.textContent).toBe('6,420');
  });

  it('fills the round bar from its total before this prompt', () => {
    const s = stage();
    s.pad.innerHTML = `
      <div data-score>
        <p data-score-points><span data-score-amount>+100</span></p>
        <span data-score-progress data-score-from="0.25" style="transform: scaleX(0.4)"></span>
      </div>`;
    void playScore(s);
    const progress = s.pad.querySelector('[data-score-progress]');
    const frames = keyframes[runs.findIndex((run) => run.element === progress)]!;
    expect(frames[0]?.transform).toBe('scaleX(0.25)');
    expect(frames.at(-1)?.transform).toBe('scaleX(0.4)');
  });
});

/** A score card as React renders it: "+" and the figure are separate text nodes. */
function scoreCard(s: Stage, figure: string, fanfare?: 'max' | 'close') {
  s.pad.innerHTML = `
    <div data-glass><div data-score ${fanfare ? `data-fanfare="${fanfare}"` : ''}>
      <p data-score-points><span data-score-amount></span><span> / 1,000</span>${fanfare ? `<span data-score-badge>${fanfare}</span>` : ''}</p>
      <div><span data-score-progress data-score-from="0.25" style="transform: scaleX(0.4)"></span></div>
    </div></div>`;
  const amount = s.pad.querySelector<HTMLElement>('[data-score-amount]')!;
  amount.append('+', figure);
  return amount;
}

function scoreScene() {
  const scene = { burst: vi.fn(), react: vi.fn(), flareStars: vi.fn() };
  return { ...stage(), scene: scene as unknown as NonNullable<Stage['scene']>, sceneSpies: scene };
}

const lockAt = (k: number) => SCORE.points + JACKPOT.lock + k * JACKPOT.lockStagger;

describe('jackpot count', () => {
  it('spins every digit, then lands them left to right on exactly what was rendered', async () => {
    const s = stage();
    const amount = scoreCard(s, '1,000');
    const result = playScore(s);
    let now = 0;
    const until = async (t: number) => {
      await vi.advanceTimersByTimeAsync(t - now);
      now = t;
    };
    const digits = () => amount.textContent!.replace(/\D/g, '');
    await until(SCORE.points + JACKPOT.spin + FRAME);
    expect(digits()).toHaveLength(4);
    expect(digits()).not.toBe('1000');
    for (let k = 0; k < 4; k++) {
      await until(lockAt(k));
      expect(digits().slice(0, k + 1)).toBe('1000'.slice(0, k + 1));
    }
    await until(SCORE.done);
    await result;
    expect(amount.textContent).toBe('+1,000');
    expect(amount.children).toHaveLength(0);
    expect(amount.childNodes).toHaveLength(2);

    void playScore(s);
    finishAll('handoff');
    expect(amount.textContent).toBe('+1,000');
    expect(amount.children).toHaveLength(0);
  });

  it('celebrates a perfect score: badge, flash, jolt, sparks and a cheer, and hands off once they are done', async () => {
    const s = scoreScene();
    scoreCard(s, '1,000', 'max');
    let handedOff = false;
    const result = playScore(s).then(() => { handedOff = true; });
    const landed = lockAt(3) + FRAME * 2;
    const badge = runs.find((run) => run.element.hasAttribute('data-score-badge'));
    expect(badge?.options.delay).toBe(landed + FANFARE.badge);
    expect(runs.some((run) => run.element.hasAttribute('data-glass') && run.options.delay === landed + FANFARE.flash)).toBe(true);
    expect(s.sceneSpies.burst).toHaveBeenCalledWith(expect.anything(), landed + FANFARE.sparks);
    expect(s.sceneSpies.react).toHaveBeenCalledWith('celebrate', landed + FANFARE.sparks);
    await vi.advanceTimersByTimeAsync(landed + FANFARE.done - 1);
    expect(handedOff).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await result;
    expect(handedOff).toBe(true);
    expect(s.fx.children).toHaveLength(0);
  });

  it('gives a close estimate its badge and a nod, without the sparks', () => {
    const s = scoreScene();
    scoreCard(s, '962', 'close');
    void playScore(s);
    expect(runs.some((run) => run.element.hasAttribute('data-score-badge'))).toBe(true);
    expect(s.sceneSpies.react).toHaveBeenCalledWith('nod', expect.any(Number));
    expect(s.sceneSpies.burst).not.toHaveBeenCalled();
  });

  it('plays an ordinary score with no fanfare, on time', async () => {
    const s = scoreScene();
    scoreCard(s, '640');
    let handedOff = false;
    const result = playScore(s).then(() => { handedOff = true; });
    expect(s.sceneSpies.react).not.toHaveBeenCalled();
    expect(s.sceneSpies.burst).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(SCORE.done);
    await result;
    expect(handedOff).toBe(true);
  });
});

describe('full scan', () => {
  it('opens the wide beam over the glass and flashes each row as the line crosses it, top to bottom', async () => {
    const s = stage();
    const scene = { beamAt: vi.fn(), react: vi.fn(), flareStars: vi.fn(), rimMode: vi.fn() };
    const glass = s.pad.querySelector<HTMLElement>('[data-glass]')!;
    glass.getBoundingClientRect = () => new DOMRect(0, 100, 300, 200);
    s.pad.querySelectorAll<HTMLElement>('[data-slot]').forEach((row, i) => {
      row.getBoundingClientRect = () => new DOMRect(0, 140 + i * 30, 300, 24);
    });
    const result = playFullScan({ ...s, scene: scene as unknown as NonNullable<Stage['scene']> });
    expect(scene.beamAt).toHaveBeenCalledWith('wide', expect.objectContaining({ top: 100, height: 200 }), FULL_SCAN.beamOn, FULL_SCAN.beamOff + FRAME * 4);
    const flashes = runs.filter((run) => run.element.hasAttribute('data-slot')).map((run) => Number(run.options.delay));
    expect(flashes).toHaveLength(5);
    expect(flashes[0]).toBeGreaterThanOrEqual(FULL_SCAN.scan);
    for (let i = 1; i < flashes.length; i++) expect(flashes[i]!).toBeGreaterThan(flashes[i - 1]!);
    expect(flashes.at(-1)!).toBeLessThanOrEqual(FULL_SCAN.beamOff);
    expect(runs.find((run) => run.element.hasAttribute('data-hint'))?.options.delay).toBe(FULL_SCAN.verified);
    expect(scene.react).toHaveBeenCalledWith('celebrate', FULL_SCAN.beamOff);
    expect(s.fx.children).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(FULL_SCAN.done);
    await expect(result).resolves.toBeUndefined();
    expect(s.fx.children).toHaveLength(0);
  });
});

describe('reduced motion', () => {
  it('keeps reduced fades short and leaves time to read the still farewell', () => {
    expect(Object.keys(REDUCED).sort()).toEqual([...NAMES].sort());
    for (const [name, ms] of Object.entries(REDUCED)) {
      expect(ms).toBeGreaterThanOrEqual(120);
      expect(ms).toBeLessThanOrEqual(name === 'COMPLETION' ? 1400 : 200);
    }
  });

  it.each(NAMES)('%s, reduced: animates opacity only and leaves nothing behind', async (name) => {
    setReducedMotionOverride(true);
    const s = stage();
    SEQUENCES[name](s);
    await vi.advanceTimersByTimeAsync(REDUCED[name] + 1);
    expect(s.fx.children).toHaveLength(0);
    for (const frames of keyframes) {
      for (const frame of frames) {
        const props = Object.keys(frame).filter((k) => !['offset', 'easing', 'composite'].includes(k));
        expect(props, `${name} animates ${props.join(', ')}`).toEqual(['opacity']);
      }
    }
  });
});

describe('fast-forward', () => {
  it.each(NAMES)('%s: finishing every scope lands at the end with nothing left over', async (name) => {
    const s = stage();
    const result = SEQUENCES[name](s);
    await vi.advanceTimersByTimeAsync(10);
    CHANNELS.forEach((c) => finishAll(c));
    if (result instanceof Promise) await expect(result).resolves.toBeUndefined();
    expect(s.fx.children).toHaveLength(0);
    expect(s.pad.querySelector('[data-field]')?.hasAttribute('data-lifting')).toBe(false);
  });
});

describe('scopes', () => {
  it('runs pending beats immediately when finished, and cleanups on finish or cancel', () => {
    const scope = new Scope('t');
    const ran: string[] = [];
    after(scope, 1000, () => ran.push('beat'));
    onEnd(scope, () => ran.push('cleanup'));
    scope.finishAll();
    expect(ran).toEqual(['beat', 'cleanup']);
    expect(scope.size).toBe(0);

    const other = new Scope('u');
    after(other, 1000, () => ran.push('never'));
    onEnd(other, () => ran.push('cleanup 2'));
    other.cancelAll();
    vi.advanceTimersByTime(2000);
    expect(ran).toEqual(['beat', 'cleanup', 'cleanup 2']);
  });

  it('fast-forwards what a channel was running when it opens a new scope', () => {
    const ran: string[] = [];
    after(openScope('test'), 5000, () => ran.push('first'));
    openScope('test');
    expect(ran).toEqual(['first']);
  });

  it('finishes work added to a scope that is already finished', () => {
    const scope = new Scope('late');
    scope.finishAll();
    const ran: string[] = [];
    after(scope, 1000, () => ran.push('late'));
    expect(ran).toEqual(['late']);
  });
});
