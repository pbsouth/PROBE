// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Scene } from './scene';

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
