// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Scene } from './scene';
import { COMPLETION } from './tokens';

const contexts = new Map<HTMLCanvasElement, ReturnType<typeof context>>();
const scenes: Scene[] = [];

function context() {
  return {
    imageSmoothingEnabled: true,
    putImageData: vi.fn(),
    clearRect: vi.fn(),
    drawImage: vi.fn(),
  };
}

function makeScene() {
  const back = document.createElement('canvas');
  const front = document.createElement('canvas');
  const scene = new Scene(back, front, 1);
  scenes.push(scene);
  return { scene, back: contexts.get(back)!, front: contexts.get(front)! };
}

/** Inspect the world state that is rendered, rather than comparing hand-painted pixel buffers. */
function completionState(scene: Scene) {
  return scene as unknown as {
    completion: boolean;
    farewell: number;
    boarding: number;
    engine: number;
    flight: number;
    endingCamera: number;
    rim: string;
    saucer: { visible: boolean; hatch: number; y: number; restY: number };
    alien: { visible: boolean; frame: string; x: number; homeX: number; walking: boolean };
    tweens: unknown[];
    particles: unknown[];
    beam: unknown;
  };
}

function expectCompletion(scene: Scene) {
  const world = completionState(scene);
  expect(world.completion).toBe(true);
  expect(world.farewell).toBe(0);
  expect(world.tweens).toHaveLength(0);
  expect(world.alien.walking).toBe(false);
  expect(world.saucer.hatch).toBe(0);
  expect(world.boarding).toBe(1);
  expect(world.flight).toBe(1);
  expect(world.engine).toBe(0);
  expect(world.alien.visible).toBe(false);
  expect(world.saucer.visible).toBe(false);
}

beforeEach(() => {
  vi.useFakeTimers();
  contexts.clear();
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  vi.stubGlobal('ImageData', class {
    readonly data: Uint8ClampedArray;
    constructor(readonly width: number, readonly height: number) {
      this.data = new Uint8ClampedArray(width * height * 4);
    }
  });
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => window.setTimeout(() => fn(performance.now()), 16));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    if (!contexts.has(this)) contexts.set(this, context());
    return contexts.get(this) as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext']);
});

afterEach(() => {
  scenes.splice(0).forEach((scene) => scene.destroy());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('scene rendering', () => {
  it('sleeps completely when reduced motion is still and wakes for a lamp change', async () => {
    const { scene, back, front } = makeScene();
    scene.setReduced(true);
    await vi.advanceTimersByTimeAsync(100);
    expect(vi.getTimerCount()).toBe(0);
    const resting = back.drawImage.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(back.drawImage).toHaveBeenCalledTimes(resting);
    scene.setLamps(1);
    await vi.advanceTimersByTimeAsync(100);
    expect(back.drawImage).toHaveBeenCalledTimes(resting + 1);
    expect(front.drawImage).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('uploads the front only while an effect crosses the glass, then clears it', async () => {
    const { scene, back, front } = makeScene();
    scene.beamAt('sweep', new DOMRect(300, 300, 200, 40), 0, 100);
    await vi.advanceTimersByTimeAsync(300);
    expect(front.drawImage.mock.calls.length).toBeGreaterThan(1);
    const frontUploads = front.drawImage.mock.calls.length;
    const backUploads = back.drawImage.mock.calls.length;
    await vi.advanceTimersByTimeAsync(1000);
    expect(back.drawImage.mock.calls.length).toBeGreaterThan(backUploads);
    expect(front.drawImage).toHaveBeenCalledTimes(frontUploads);
    expect(front.clearRect).toHaveBeenCalledTimes(frontUploads);
  });
});

describe('completion world', () => {
  it('holds a readable farewell before the alien starts boarding', async () => {
    const { scene } = makeScene();
    scene.complete();
    const world = completionState(scene);
    await vi.advanceTimersByTimeAsync(COMPLETION.thanks - 1);
    expect(world.farewell).toBe(0);
    await vi.advanceTimersByTimeAsync(150);
    expect(world.farewell).toBe(1);
    expect(world.alien.visible).toBe(true);
    expect(world.alien.walking).toBe(false);
    await vi.advanceTimersByTimeAsync(COMPLETION.farewellDone - COMPLETION.thanks - 200);
    expect(world.farewell).toBe(1);
    expect(world.alien.walking).toBe(false);
    await vi.advanceTimersByTimeAsync(300);
    expect(world.farewell).toBe(0);
    expect(world.alien.walking).toBe(true);
  });

  it('finishes the departure before the final score handoff', async () => {
    const { scene } = makeScene();
    scene.complete();
    await vi.advanceTimersByTimeAsync(COMPLETION.handoff + 100);
    expectCompletion(scene);
  });

  it('can finish immediately with no transient effects', () => {
    const { scene } = makeScene();
    scene.complete();
    scene.finish();
    expectCompletion(scene);
    const world = completionState(scene);
    expect(world.particles).toHaveLength(0);
    expect(world.beam).toBeNull();
  });

  it('clears an already-visible farewell when the departure is skipped', async () => {
    const { scene } = makeScene();
    scene.complete();
    await vi.advanceTimersByTimeAsync(COMPLETION.thanks + 200);
    expect(completionState(scene).farewell).toBe(1);
    scene.finish();
    expectCompletion(scene);
  });

  it('restores the visitor for replay, with no delayed departure returning', async () => {
    const { scene } = makeScene();
    scene.complete();
    await vi.advanceTimersByTimeAsync(COMPLETION.thanks + 200);
    scene.calm();
    const checkResting = () => {
      const world = completionState(scene);
      expect(world.completion).toBe(false);
      expect(world.farewell).toBe(0);
      expect([world.boarding, world.engine, world.flight, world.endingCamera]).toEqual([0, 0, 0, 0]);
      expect(world.saucer.visible).toBe(true);
      expect(world.saucer.hatch).toBe(1);
      expect(world.saucer.y).toBe(world.saucer.restY);
      expect(world.alien.visible).toBe(true);
      expect(world.alien.x).toBe(world.alien.homeX);
      expect(world.alien.walking).toBe(false);
      expect(world.tweens).toHaveLength(0);
      expect(world.beam).toBeNull();
    };
    checkResting();
    await vi.advanceTimersByTimeAsync(COMPLETION.handoff + 100);
    checkResting();
  });

  it('keeps the reduced completion tableau still without rendering or timers', async () => {
    const { scene, back, front } = makeScene();
    scene.setReduced(true);
    scene.settleCompletion();
    await vi.advanceTimersByTimeAsync(100);
    expectCompletion(scene);
    expect(vi.getTimerCount()).toBe(0);
    const uploads = back.drawImage.mock.calls.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(back.drawImage).toHaveBeenCalledTimes(uploads);
    expect(front.drawImage).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps the reduced farewell readable and still until the handoff or Skip', async () => {
    const { scene, back } = makeScene();
    scene.setReduced(true);
    scene.settleFarewell();
    await vi.advanceTimersByTimeAsync(100);
    const world = completionState(scene);
    expect(world.farewell).toBe(1);
    expect(world.alien.visible).toBe(true);
    expect(world.saucer.visible).toBe(true);
    expect([world.boarding, world.engine, world.flight, world.endingCamera]).toEqual([0, 0, 0, 0]);
    expect(vi.getTimerCount()).toBe(0);
    const uploads = back.drawImage.mock.calls.length;
    await vi.advanceTimersByTimeAsync(1400);
    expect(back.drawImage).toHaveBeenCalledTimes(uploads);
    scene.finish();
    expectCompletion(scene);
    await vi.advanceTimersByTimeAsync(100);
    expect(vi.getTimerCount()).toBe(0);
    scene.calm();
    expect(world.farewell).toBe(0);
    expect(world.alien.visible).toBe(true);
  });

  it('respects a reduced-motion change during the cinematic', async () => {
    const { scene } = makeScene();
    scene.complete();
    await vi.advanceTimersByTimeAsync(500);
    scene.setReduced(true);
    await vi.advanceTimersByTimeAsync(100);
    expectCompletion(scene);
    expect(vi.getTimerCount()).toBe(0);
  });
});
