// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setReducedMotionOverride } from './reducedMotion';
import { after, finishAll, onEnd, openScope, Scope } from './registry';
import { playCompletion, playLock, playMiss, playPromptOut, playResults, playScore, SEQUENCES, type Stage } from './sequences';
import { COMPLETION, DURATION, FRAME, LOCK, PROMPT_OUT, REDUCED, RESULTS, SCORE, SPACING_BEATS, TIMELINES, type SequenceName } from './tokens';

const NAMES = Object.keys(TIMELINES) as SequenceName[];
const CHANNELS = ['arrival', 'select', 'pad', 'ending', 'completion', 'handoff', 'intro'];

/** A datapad with every hook the sequences look for. */
function stage(): Stage {
  document.body.innerHTML = `
    <section data-pad>
      <div data-glass>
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
      </div>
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
  it.each(NAMES)('%s lists its beats in the order they happen', (name) => {
    const beats = Object.entries(TIMELINES[name]).filter(([k]) => !SPACING_BEATS.has(k));
    beats.forEach(([beat, ms], i) => {
      expect(Number.isInteger(ms) && ms >= 0, `${name}.${beat}`).toBe(true);
      const prev = beats[i - 1];
      if (prev) expect(ms, `${name}.${beat} comes after ${prev[0]}`).toBeGreaterThanOrEqual(prev[1]);
    });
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
