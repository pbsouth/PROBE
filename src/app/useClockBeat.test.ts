// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setReducedMotionOverride } from '../motion/reducedMotion';
import type { Scene } from '../motion/scene';
import { useClockBeat } from './useClockBeat';

function scene() {
  return { rimMode: vi.fn(), dimStars: vi.fn(), react: vi.fn(), tapFoot: vi.fn() };
}

let host: HTMLElement;
let root: Root;
let world: ReturnType<typeof scene>;
const pad = document.createElement('section');

function Probe({ seconds, live }: { seconds: number; live: boolean }) {
  useClockBeat(seconds, live, { pad: { current: pad }, scene: { current: world as unknown as Scene } });
  return null;
}

const show = (seconds: number, live: boolean) => act(async () => root.render(createElement(Probe, { seconds, live })));

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  Element.prototype.animate = (() => ({ finished: Promise.resolve(), finish() {}, cancel() {} })) as unknown as Element['animate'];
  world = scene();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  setReducedMotionOverride(null);
  vi.unstubAllGlobals();
});

describe('the final seconds', () => {
  it('stays out of the way until the clock is down to its last five', async () => {
    await show(6, true);
    expect(world.rimMode).not.toHaveBeenCalled();
    expect(world.dimStars).not.toHaveBeenCalled();
  });

  it('has the alien tap its foot through the last five, and stop when the prompt ends', async () => {
    await show(6, true);
    expect(world.tapFoot).not.toHaveBeenCalled();
    await show(5, true);
    await show(4, true);
    expect(world.tapFoot).toHaveBeenLastCalledWith(true);
    await show(3, false);
    expect(world.tapFoot).toHaveBeenLastCalledWith(false);
  });

  it('flickers the rim and dims the stars, and puts both back when the prompt ends in time', async () => {
    await show(5, true);
    expect(world.rimMode).toHaveBeenCalledExactlyOnceWith('flicker');
    expect(world.dimStars).toHaveBeenCalledExactlyOnceWith(true);
    await show(3, false);
    expect(world.rimMode).toHaveBeenLastCalledWith('progress');
    expect(world.dimStars).toHaveBeenLastCalledWith(false);
  });

  it('has the surveyor look up at three, once', async () => {
    await show(4, true);
    await show(3, true);
    await show(2, true);
    expect(world.react).toHaveBeenCalledExactlyOnceWith('glance');
  });

  it('leaves the world alone under reduced motion, where the clock\'s colour says it all', async () => {
    setReducedMotionOverride(true);
    await show(3, true);
    expect(world.rimMode).not.toHaveBeenCalled();
    expect(world.dimStars).not.toHaveBeenCalled();
    expect(world.react).not.toHaveBeenCalled();
  });
});
