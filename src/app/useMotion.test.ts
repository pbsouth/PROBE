// @vitest-environment jsdom
import { act, createElement, Fragment, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ESTIMATES } from '../test/fixtures';
import { SURVEYS } from '../test/fixtures';
import { fullNumber, readUnit } from './magnitude';
import { niceNumber, sliderPosition, type PromptSpec } from '../game/round';
import { PICKS } from '../motion/flourishes';
import type { Scene } from '../motion/scene';
import { playEstimate, playLock, playMiss } from '../motion/sequences';
import { initialState, reducer, type AppState } from './reducer';
import { useMotion } from './useMotion';

vi.mock('../motion/sequences', async (original) => ({
  ...(await original<typeof import('../motion/sequences')>()),
  playLock: vi.fn(() => Promise.resolve()),
  playMiss: vi.fn(() => Promise.resolve()),
  playEstimate: vi.fn(() => Promise.resolve()),
}));

let root: Root;
let host: HTMLDivElement;

const NOW = 1_000_000;
const rank: PromptSpec = { kind: 'rank', survey: SURVEYS[0]! };

function stubScene() {
  return {
    setReduced: vi.fn(),
    setLamps: vi.fn(),
    prepareArrival: vi.fn(),
    settle: vi.fn(),
    settleCompletion: vi.fn(),
    setPhase: vi.fn(),
    setProgress: vi.fn(),
    paint: vi.fn(),
    finish: vi.fn(),
  };
}

function Probe({ state, scene }: { state: AppState; scene: Scene }) {
  const pad = useRef<HTMLElement>(null);
  const fx = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<Scene | null>(scene);
  useMotion(state, () => undefined, { pad, fx, scene: sceneRef });
  return createElement(Fragment, null, createElement('section', { ref: pad }), createElement('div', { ref: fx }));
}

async function mount(state: AppState) {
  const scene = stubScene();
  await act(async () => root.render(createElement(Probe, { state, scene: scene as unknown as Scene })));
  return scene;
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('saucer lamps on load', () => {
  it('match the strikes a resumed rank prompt has already spent', async () => {
    const state = initialState({
      day: 1,
      seed: 1,
      prompts: [rank],
      saved: { results: [], live: { guesses: ['zzzz qqqq', 'xxxx wwww'], draft: '', deadline: NOW + 30_000 } },
      now: NOW,
    });
    expect(state.phase).toBe('prompt');
    expect(state.game?.strikes).toHaveLength(2);

    const scene = await mount(state);
    expect(scene.setLamps).toHaveBeenLastCalledWith(1);
    expect(scene.settle).toHaveBeenCalled();
  });

  it('are all lit for a round that has not started a prompt yet', async () => {
    const scene = await mount(initialState({ day: 1, seed: 1, prompts: [rank], now: NOW }));
    expect(scene.setLamps).toHaveBeenLastCalledWith(3);
    expect(scene.prepareArrival).toHaveBeenCalled();
  });
});

describe('rank answers', () => {
  async function answer(text: string) {
    const live = initialState({
      day: 1,
      seed: 1,
      prompts: [rank],
      saved: { results: [], live: { guesses: [], draft: '', deadline: NOW + 30_000 } },
      now: NOW,
    });
    expect(live.phase).toBe('prompt');
    const scene = stubScene() as unknown as Scene;
    await act(async () => root.render(createElement(Probe, { state: live, scene })));
    const judged = reducer(reducer(live, { type: 'draft', text }), { type: 'submit' });
    await act(async () => root.render(createElement(Probe, { state: judged, scene })));
    return judged;
  }

  it('play the picked cheer, or none, on every verified answer', async () => {
    for (const item of rank.survey.items.slice(0, 2)) {
      const judged = await answer(item.name);
      expect(judged.last?.outcome.kind).toBe('locked');
      expect(vi.mocked(playLock).mock.lastCall?.[1].flourish?.name ?? null).toBe(PICKS.rank.win);
    }
  });

  it('play the picked groan on every strike', async () => {
    const judged = await answer('zzzz qqqq');
    expect(judged.last?.outcome.kind).toBe('miss');
    expect(vi.mocked(playMiss).mock.lastCall?.[1].flourish?.name).toBe(PICKS.rank.miss);
  });
});

describe('estimates', () => {
  const e = ESTIMATES[0]!;
  const spec: PromptSpec = { kind: 'estimate', estimate: e };

  async function probe(value: number) {
    const live = initialState({
      day: 1,
      seed: 1,
      prompts: [spec],
      saved: { results: [], live: { guesses: [], draft: '', deadline: NOW + 30_000 } },
      now: NOW,
    });
    expect(live.phase).toBe('prompt');
    const scene = stubScene() as unknown as Scene;
    await act(async () => root.render(createElement(Probe, { state: live, scene })));
    const filed = reducer(reducer(live, { type: 'draft', text: String(value) }), { type: 'submit' });
    expect(filed.phase).toBe('ending');
    await act(async () => root.render(createElement(Probe, { state: filed, scene })));
    return filed;
  }

  it('cheer with the picked cheer when they are worth 500 or more, every time', async () => {
    for (let i = 0; i < 2; i++) {
      const filed = await probe(e.answer);
      expect(filed.results[0]?.points).toBe(1000);
      expect(vi.mocked(playEstimate).mock.lastCall?.[1]?.flourish?.name).toBe(PICKS.estimate.win);
    }
  });

  it('groan with the picked groan when they are worth less', async () => {
    const filed = await probe(e.answer * 1000);
    expect(filed.results[0]?.points).toBeLessThan(500);
    expect(vi.mocked(playEstimate).mock.lastCall?.[1]?.flourish?.name).toBe(PICKS.estimate.miss);
  });

  it('count the answer in along the slider, landing on the value the slider offers at its place', async () => {
    await probe(e.answer);
    const count = vi.mocked(playEstimate).mock.lastCall?.[1]?.count;
    expect(count?.(sliderPosition(e.answer, e.min, e.max) as number)).toBe(fullNumber(niceNumber(e.answer, e.decimals), readUnit(e.unit).factor));
    expect(count?.(0)).toBe(fullNumber(e.min, readUnit(e.unit).factor));
    expect(count?.(1)).toBe(fullNumber(e.max, readUnit(e.unit).factor));
  });
});
