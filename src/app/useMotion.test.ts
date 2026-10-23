// @vitest-environment jsdom
import { act, createElement, Fragment, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SURVEYS } from '../data/surveys';
import type { PromptSpec } from '../game/round';
import type { Scene } from '../motion/scene';
import { initialState, type AppState } from './reducer';
import { useMotion } from './useMotion';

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
    paint: vi.fn(),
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
