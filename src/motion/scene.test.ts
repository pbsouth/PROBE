// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { CanvasUnavailableError, Scene } from './scene';
import { ALIEN, ALIEN_W, MINI_ENGINE, MINI_H, MINI_RIM, MINI_RIM_Y, MINI_W, SAUCER, SAUCER_MINI, SAUCER_W } from './sprites';
import { AMBIENT, ARRIVAL, COMPLETION, COMPLETION_SALUTE, FRAME, SALUTE } from './tokens';

const contexts = new Map<HTMLCanvasElement, ReturnType<typeof context>>();
const scenes: Scene[] = [];
const palette = readFileSync('src/styles/tokens.css', 'utf8');

function context() {
  return {
    imageSmoothingEnabled: true,
    putImageData: vi.fn(),
    clearRect: vi.fn(),
    drawImage: vi.fn(),
  };
}

function makeScene(seed = 1) {
  const back = document.createElement('canvas');
  const front = document.createElement('canvas');
  const scene = new Scene(back, front, seed);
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
  it.each([0, 1, 2, 3])('rejects unavailable canvas context %i before starting work', (missing) => {
    const back = document.createElement('canvas');
    const front = document.createElement('canvas');
    let contextIndex = 0;
    const getContext = vi.mocked(HTMLCanvasElement.prototype.getContext).mockImplementation((() =>
      contextIndex++ === missing ? null : context()
    ) as unknown as HTMLCanvasElement['getContext']);
    const resize = vi.spyOn(Scene.prototype, 'resize');
    const documentListener = vi.spyOn(document, 'addEventListener');
    const canvasListener = vi.spyOn(HTMLCanvasElement.prototype, 'addEventListener');

    expect(() => scenes.push(new Scene(back, front, 1))).toThrowError(CanvasUnavailableError);

    expect(getContext).toHaveBeenCalledTimes(4);
    expect(resize).not.toHaveBeenCalled();
    expect(documentListener.mock.calls.some(([event]) => event === 'visibilitychange')).toBe(false);
    expect(canvasListener.mock.calls.some(([event]) => event === 'contextrestored')).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('preserves the seeded scene pixels at its settled layout', () => {
    const previousStyle = document.documentElement.getAttribute('style');
    vi.stubGlobal('innerWidth', 1024);
    vi.stubGlobal('innerHeight', 768);
    vi.stubGlobal('devicePixelRatio', 1);
    document.documentElement.style.setProperty('--px', '2px');
    for (const [, name, value] of palette.matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-f]{6}|rgb\([^;]+\))\s*;/g)) {
      document.documentElement.style.setProperty(name!, value!);
    }
    try {
      const fingerprints = [0, 42, 0xffffffff].map((seed) => {
        const { scene } = makeScene(seed);
        scene.setReduced(true);
        scene.setLayout(new DOMRect(400, 200, 400, 500), new DOMRect(400, 30, 400, 100));
        scene.settle();
        scene.paint();
        const { back } = scene as unknown as { back: ImageData };
        expect(new Set(new Uint32Array(back.data.buffer)).size).toBeGreaterThan(10);
        return { seed, width: back.width, height: back.height, pixels: createHash('sha256').update(back.data).digest('hex') };
      });
      expect(new Set(fingerprints.map((item) => item.pixels)).size).toBe(3);
      expect(fingerprints).toMatchInlineSnapshot(`
        [
          {
            "height": 384,
            "pixels": "5fbdb7d1c43c0e25fb5c82f7503e2b747850222264ba2b22894e89aed5af4f27",
            "seed": 0,
            "width": 512,
          },
          {
            "height": 384,
            "pixels": "5a35baa25d29057a92ad0d20dfb911b5ac3f3058754631f70819e69b045f7dc8",
            "seed": 42,
            "width": 512,
          },
          {
            "height": 384,
            "pixels": "385e57c60a4b4a4e923d104b691da0167aea92ef2ed73e389a08442c1dac5672",
            "seed": 4294967295,
            "width": 512,
          },
        ]
      `);
    } finally {
      if (previousStyle === null) document.documentElement.removeAttribute('style');
      else document.documentElement.setAttribute('style', previousStyle);
    }
  });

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

  it('sets its strike lamps dark from the left, as the pad and a dying lamp do', async () => {
    const { scene } = makeScene();
    const lamps = () => [...(scene as unknown as { belly: boolean[] }).belly];
    scene.setReduced(true);
    scene.lampOut(0);
    await vi.advanceTimersByTimeAsync(100);
    const struck = lamps();
    scene.setLamps(3);
    expect(lamps()).toEqual([true, true, true]);
    scene.setLamps(2);
    expect(lamps()).toEqual(struck);
    expect(lamps()).toEqual([false, true, true]);
    scene.setLamps(1);
    expect(lamps()).toEqual([false, false, true]);
    scene.setLamps(0);
    expect(lamps()).toEqual([false, false, false]);
  });

  it('raises a floor under the cast on a wide screen, and keeps the cast together', () => {
    vi.stubGlobal('innerWidth', 1024);
    vi.stubGlobal('innerHeight', 768);
    vi.stubGlobal('devicePixelRatio', 1);
    const previousStyle = document.documentElement.getAttribute('style');
    document.documentElement.style.setProperty('--px', '2px');
    try {
      const { scene } = makeScene();
      scene.setLayout(new DOMRect(274, 200, 476, 470), new DOMRect(274, 8, 476, 90));
      const world = scene as unknown as { layout: string; groundY: number; H: number; saucer: { x: number }; alien: { homeX: number } };
      expect(world.layout).toBe('side');
      expect(world.H - world.groundY).toBe(54);
      expect(world.alien.homeX).toBe(137 - ALIEN_W - 8);
      expect(world.saucer.x).toBe(world.alien.homeX - SAUCER_W - 10);
    } finally {
      if (previousStyle === null) document.documentElement.removeAttribute('style');
      else document.documentElement.setAttribute('style', previousStyle);
    }
  });

  it.each([[800, 600, 162], [844, 390, 184]])('stays side-on at %ix%i, the ship running off the edge rather than hiding', (width, height, padX) => {
    vi.stubGlobal('innerWidth', width);
    vi.stubGlobal('innerHeight', height);
    vi.stubGlobal('devicePixelRatio', 1);
    const previousStyle = document.documentElement.getAttribute('style');
    document.documentElement.style.setProperty('--px', '2px');
    try {
      const { scene } = makeScene();
      scene.setLayout(new DOMRect(padX, 150, 476, 300), new DOMRect(padX, 8, 476, 90));
      const world = scene as unknown as { layout: string; saucer: { x: number }; alien: { homeX: number } };
      expect(world.layout).toBe('side');
      expect(world.saucer.x).toBeGreaterThanOrEqual(-Math.round(SAUCER_W * 0.45));
      expect(world.alien.homeX).toBeGreaterThan(world.saucer.x + SAUCER_W);
    } finally {
      if (previousStyle === null) document.documentElement.removeAttribute('style');
      else document.documentElement.setAttribute('style', previousStyle);
    }
  });

  it('keeps the cast clear of the bezel when the site is above the pad', () => {
    vi.stubGlobal('innerWidth', 390);
    vi.stubGlobal('innerHeight', 844);
    vi.stubGlobal('devicePixelRatio', 2);
    const previousStyle = document.documentElement.getAttribute('style');
    document.documentElement.style.setProperty('--px', '1.5px');
    try {
      const { scene } = makeScene();
      scene.setLayout(new DOMRect(8, 400, 374, 330), new DOMRect(8, 8, 374, 90));
      const world = scene as unknown as { layout: string; W: number; saucer: { x: number }; alien: { homeX: number } };
      expect(world.layout).toBe('top');
      expect(world.W - (world.saucer.x + SAUCER_W)).toBeGreaterThanOrEqual(10);
      expect(world.alien.homeX).toBeGreaterThanOrEqual(10);
    } finally {
      if (previousStyle === null) document.documentElement.removeAttribute('style');
      else document.documentElement.setAttribute('style', previousStyle);
    }
  });

  it('keeps the suit a suit when the surveyor holds the pad, and empty hands once it is yours', async () => {
    const pixels = (frame: keyof typeof ALIEN, key: string) => ALIEN[frame].join('').split(key).length - 1;
    expect(pixels('hold', 'q')).toBeLessThanOrEqual(12);
    expect(pixels('hold', 'b') + pixels('hold', 'B')).toBeGreaterThan(pixels('idleA', 'b') / 2);
    expect(pixels('lookDown', 'q')).toBe(0);
    const { scene } = makeScene();
    scene.react('glance');
    await vi.advanceTimersByTimeAsync(20);
    expect((scene as unknown as { reaction: { frame: string } | null }).reaction?.frame).toBe('lookDown');
  });

  it('keeps a small visitor at the horizon when the cast cannot fit', () => {
    vi.stubGlobal('innerWidth', 300);
    vi.stubGlobal('innerHeight', 200);
    vi.stubGlobal('devicePixelRatio', 1);
    const previousStyle = document.documentElement.getAttribute('style');
    document.documentElement.style.setProperty('--px', '2px');
    for (const [, name, value] of palette.matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-f]{6}|rgb\([^;]+\))\s*;/g)) {
      document.documentElement.style.setProperty(name!, value!);
    }
    try {
      const { scene } = makeScene();
      scene.setLayout(new DOMRect(8, 120, 284, 70), new DOMRect(8, 8, 284, 82));
      scene.settle();
      scene.paint();
      const world = scene as unknown as { actorsFit: boolean; b32: Uint32Array; ship: Record<string, number>; W: number };
      expect(world.actorsFit).toBe(false);
      // Its dome, in the ship's own glass.
      expect([...world.b32].includes(world.ship.d as number)).toBe(true);
    } finally {
      if (previousStyle === null) document.documentElement.removeAttribute('style');
      else document.documentElement.setAttribute('style', previousStyle);
    }
  });

  it('redraws the light on the sand when only the pad\'s height changes', async () => {
    const { scene, back } = makeScene();
    scene.setLayout(new DOMRect(400, 200, 400, 300), new DOMRect(400, 30, 400, 100));
    scene.setReduced(true);
    scene.settle();
    await vi.advanceTimersByTimeAsync(100);
    const resting = back.drawImage.mock.calls.length;
    scene.setLayout(new DOMRect(400, 200, 400, 360), new DOMRect(400, 30, 400, 100));
    await vi.advanceTimersByTimeAsync(100);
    expect(back.drawImage).toHaveBeenCalledTimes(resting + 1);
  });

  it('reaches a row above the hull from the dome', async () => {
    const { scene } = makeScene();
    scene.setLayout(new DOMRect(400, 200, 400, 500), new DOMRect(400, 30, 400, 100));
    scene.settle();
    const world = scene as unknown as { front: ImageData; saucer: { y: number; hover: number }; beam: unknown };
    const row = { x: 420, y: 240, w: 300, h: 24 };
    scene.beamAt('sweep', new DOMRect(row.x, row.y, row.w, row.h), 0, 400);
    await vi.advanceTimersByTimeAsync(200);
    expect(world.beam).not.toBeNull();
    const { data, width } = world.front;
    const lit = (y: number) => {
      let count = 0;
      for (let x = 0; x < width; x++) if (data[(y * width + x) * 4 + 3]) count++;
      return count;
    };
    const dome = world.saucer.y - world.saucer.hover;
    const top = Math.floor(row.y / 2);
    expect(top).toBeLessThan(dome);
    expect(lit(dome - 1)).toBeGreaterThan(0);
    expect(lit(Math.round((dome + top) / 2))).toBeGreaterThan(0);
    expect(lit(top)).toBeGreaterThan(0);
    expect(lit(top - 1)).toBe(0);
  });

  it.each([[2, 1, 3], [2, 2, 6], [3, 1, 5], [1.5, 2, 5], [1.6667, 3, 8]])(
    'holds the ending camera on whole device pixels at unit %d, dpr %d',
    (px, dpr, k) => {
      vi.stubGlobal('innerWidth', 1024);
      vi.stubGlobal('innerHeight', 768);
      vi.stubGlobal('devicePixelRatio', dpr);
      const previousStyle = document.documentElement.getAttribute('style');
      document.documentElement.style.setProperty('--px', `${px}px`);
      try {
        const { scene, back } = makeScene();
        scene.settleCompletion();
        scene.paint();
        const [, , , w, h, , , width, height] = back.drawImage.mock.calls.at(-1) as number[];
        const { W, H, scale } = scene as unknown as { W: number; H: number; scale: number };
        expect(width! / w!).toBe(k);
        expect(height! / h!).toBe(k);
        expect(width).toBeGreaterThanOrEqual(W * scale);
        expect(height).toBeGreaterThanOrEqual(H * scale);
      } finally {
        if (previousStyle === null) document.documentElement.removeAttribute('style');
        else document.documentElement.setAttribute('style', previousStyle);
      }
    },
  );

  it('steps the push in held cuts, never between whole device pixels', () => {
    vi.stubGlobal('innerWidth', 1024);
    vi.stubGlobal('innerHeight', 768);
    vi.stubGlobal('devicePixelRatio', 3);
    const previousStyle = document.documentElement.getAttribute('style');
    document.documentElement.style.setProperty('--px', '1.6667px');
    try {
      const { scene } = makeScene();
      const view = scene as unknown as { cameraView(camera: number): { k: number } };
      const seen = new Set(Array.from({ length: 101 }, (_, i) => view.cameraView(i / 100).k));
      expect([...seen]).toEqual([5, 6, 7, 8]);
    } finally {
      if (previousStyle === null) document.documentElement.removeAttribute('style');
      else document.documentElement.setAttribute('style', previousStyle);
    }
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

describe('the companion planet', () => {
  type Pixel = [number, number, number];
  interface World {
    companion: { x: number; r: number; halo: Pixel[]; frames: Pixel[][]; travel: number };
    planet: { x: number; r: number };
    b32: Uint32Array;
    W: number;
    topLimit: number;
    groundY: number;
    pad: { x: number };
    layout: string;
  }

  let previousStyle: string | null;
  beforeEach(() => {
    previousStyle = document.documentElement.getAttribute('style');
    vi.stubGlobal('innerWidth', 1024);
    vi.stubGlobal('innerHeight', 768);
    vi.stubGlobal('devicePixelRatio', 1);
    document.documentElement.style.setProperty('--px', '2px');
    for (const [, name, value] of palette.matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-f]{6}|rgb\([^;]+\))\s*;/g)) {
      document.documentElement.style.setProperty(name!, value!);
    }
  });
  afterEach(() => {
    if (previousStyle === null) document.documentElement.removeAttribute('style');
    else document.documentElement.setAttribute('style', previousStyle);
  });

  function placedScene() {
    const result = makeScene();
    result.scene.setLayout(new DOMRect(400, 200, 400, 500), new DOMRect(400, 30, 400, 100));
    result.scene.settle();
    result.scene.paint();
    return result;
  }

  /** Its distinct palette isolates the planet from twinkling stars and ship lights. */
  function renderedPlanet(scene: Scene) {
    const world = scene as unknown as World;
    const colors = new Set([...world.companion.halo, ...world.companion.frames.flat()].map((pixel) => pixel[2]));
    const pixels: Pixel[] = [];
    world.b32.forEach((color, i) => {
      if (colors.has(color)) pixels.push([i % world.W, Math.floor(i / world.W), color]);
    });
    expect(pixels.length).toBeGreaterThan(world.companion.r ** 2);
    const left = Math.min(...pixels.map(([x]) => x));
    const right = Math.max(...pixels.map(([x]) => x));
    const top = Math.min(...pixels.map(([, y]) => y));
    const bottom = Math.max(...pixels.map(([, y]) => y));
    return { left, right, top, bottom, surface: pixels.map(([x, y, color]) => [x - left, y - top, color]) };
  }

  it('drifts one way with the slowest stars while its cloud formations rotate', async () => {
    const { scene } = placedScene();
    const initial = renderedPlanet(scene);
    await vi.advanceTimersByTimeAsync((AMBIENT.drift[0] ?? 0) + FRAME * 2);
    const later = renderedPlanet(scene);
    expect(later.left).toBeLessThan(initial.left);
    expect(later.top).toBe(initial.top);
    expect(later.surface).not.toEqual(initial.surface);
  });

  it('holds a fixed planet with reduced motion and lets the scene sleep', async () => {
    const { scene, back } = placedScene();
    scene.setReduced(true);
    await vi.advanceTimersByTimeAsync(100);
    const initial = renderedPlanet(scene);
    const uploads = back.drawImage.mock.calls.length;
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(AMBIENT.planetStep * 8);
    expect(back.drawImage).toHaveBeenCalledTimes(uploads);
    // An unrelated repaint must also keep the same surface and position.
    scene.paint();
    expect(renderedPlanet(scene)).toEqual(initial);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['desktop', 'mobile'] as const)('keeps its whole drift in the open %s sky', async (viewport) => {
    const { scene } = placedScene();
    if (viewport === 'mobile') {
      vi.stubGlobal('innerWidth', 390);
      vi.stubGlobal('innerHeight', 844);
      vi.stubGlobal('devicePixelRatio', 3);
      document.documentElement.style.setProperty('--px', '1.6667px');
      scene.resize();
      scene.setLayout(new DOMRect(14, 400, 362, 360), new DOMRect(14, 16, 362, 56));
      scene.paint();
    }
    const world = scene as unknown as World;
    expect(world.layout).toBe(viewport === 'desktop' ? 'side' : 'top');
    expect(world.companion.r).toBeGreaterThan(0);
    const planet = renderedPlanet(scene);
    expect(planet.right).toBeLessThan(world.W);
    expect(planet.top).toBeGreaterThanOrEqual(world.topLimit + 8);
    expect(planet.bottom).toBeLessThan(world.groundY);
    if (viewport === 'desktop') expect(planet.right).toBeLessThan(world.pad.x);
    // The far end of its drift: on the screen, and short of the giant's ring.
    const end = world.companion.x - world.companion.travel - world.companion.r;
    expect(end).toBeGreaterThanOrEqual(0);
    if (viewport === 'mobile') expect(end).toBeGreaterThan(world.planet.x + world.planet.r * 2.05);
  });
});

describe('the arrival', () => {
  interface Cast {
    alien: { visible: boolean; x: number; y: number; frame: string; walking: boolean };
    saucer: { x: number; y: number };
    boarding: number;
    b32: Uint32Array;
    W: number;
    col(name: string): number;
  }

  it('starts tucked inside the hatch before stepping out', async () => {
    const { scene } = makeScene();
    const world = scene as unknown as Cast;
    scene.arrive();
    await vi.advanceTimersByTimeAsync(ARRIVAL.alienRise - 50);
    expect(world.alien.visible).toBe(false);
    let firstSeenBoarding: number | null = null;
    for (let t = 0; t < ARRIVAL.alienOut - ARRIVAL.alienRise + 150; t += 16) {
      await vi.advanceTimersByTimeAsync(16);
      if (world.alien.visible && firstSeenBoarding === null) firstSeenBoarding = world.boarding;
    }
    // The rise begins tucked inside the hatch and ends fully emerged.
    expect(firstSeenBoarding).toBeGreaterThan(0.5);
    expect(world.boarding).toBe(0);
  });

  it.each([
    { layout: 'beside the pad', padX: 400 },
    { layout: 'above the pad', padX: 16 },
  ])('reveals the body gradually and keeps it solid through the last hatch frame $layout', ({ padX }) => {
    const previousStyle = document.documentElement.getAttribute('style');
    for (const [, name, value] of palette.matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-f]{6}|rgb\([^;]+\))\s*;/g)) {
      document.documentElement.style.setProperty(name!, value!);
    }
    try {
      const { scene } = makeScene();
      const world = scene as unknown as Cast;
      scene.setReduced(true);
      scene.setLayout(new DOMRect(padX, 200, 400, 500), new DOMRect(padX, 30, 400, 100));
      scene.settle();
      world.alien.x = world.saucer.x + 11;
      world.alien.frame = 'idleA';
      const frames = [1, 0.75, 0.5, 0.25, 0.02, 0].map((boarding) => {
        world.boarding = boarding;
        scene.paint();
        const pixels = Array.from(world.b32);
        return {
          pixels,
          skin: pixels.filter((pixel) => pixel === world.col('alien-skin') || pixel === world.col('alien-shade')).length,
        };
      });
      expect(frames[0]!.skin).toBe(0);
      expect(frames[2]!.skin).toBeGreaterThan(0);
      expect(frames[2]!.skin).toBeLessThan(frames[5]!.skin);
      for (let i = 1; i < frames.length; i++) expect(frames[i]!.skin).toBeGreaterThanOrEqual(frames[i - 1]!.skin);
      // Once the pose rounds to its standing position, leaving the hatch must
      // not suddenly replace the hull with the alien's eyes, torso and feet.
      expect(frames[4]!.pixels).toEqual(frames[5]!.pixels);
    } finally {
      if (previousStyle === null) document.documentElement.removeAttribute('style');
      else document.documentElement.setAttribute('style', previousStyle);
    }
  });

  it('stays a solid figure in front of the hull, which is its own suit colour', () => {
    const previousStyle = document.documentElement.getAttribute('style');
    for (const [, name, value] of palette.matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-f]{6}|rgb\([^;]+\))\s*;/g)) {
      document.documentElement.style.setProperty(name!, value!);
    }
    try {
      const { scene } = makeScene();
      const world = scene as unknown as Cast;
      scene.setReduced(true);
      scene.settle();
      const sprite = ALIEN.idleA;
      // Where it stands as it steps out: centred on the hatch, in front of the ship.
      world.alien.x = world.saucer.x + 11;
      world.alien.frame = 'idleA';
      scene.paint();
      const edge = world.col('pad-edge');
      const solid = (x: number, y: number) => (sprite[y - world.alien.y]?.[x - world.alien.x] ?? '.') !== '.';
      const onHull = (x: number, y: number) => (SAUCER[y - world.saucer.y]?.[x - world.saucer.x] ?? '.') !== '.';
      let rim = 0;
      for (let y = world.alien.y - 1; y <= world.alien.y + sprite.length; y++) {
        for (let x = world.alien.x - 1; x <= world.alien.x + sprite[0]!.length; x++) {
          if (solid(x, y) || !onHull(x, y)) continue;
          if (!(solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1))) continue;
          expect(world.b32[y * world.W + x], `rim at ${x},${y}`).toBe(edge);
          rim++;
        }
      }
      expect(rim).toBeGreaterThan(10);
    } finally {
      if (previousStyle === null) document.documentElement.removeAttribute('style');
      else document.documentElement.setAttribute('style', previousStyle);
    }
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

  it('salutes a strong round with flares before the farewell, which waits until the sparks are out', async () => {
    const { scene } = makeScene();
    scene.complete(0, true);
    const world = completionState(scene);
    let now = 0;
    const until = async (t: number) => {
      await vi.advanceTimersByTimeAsync(t - now);
      now = t;
    };
    await until(COMPLETION.thanks + FRAME);
    expect(world.rim).toBe('party');
    await until(COMPLETION.thanks + SALUTE.burst + FRAME);
    expect(world.particles.length).toBeGreaterThan(20);
    expect(world.farewell).toBe(0);
    await until(COMPLETION_SALUTE.thanks + 150);
    expect(world.farewell).toBe(1);
    expect(world.rim).toBe('progress');
    expect(world.particles).toHaveLength(0);
    await until(COMPLETION_SALUTE.handoff + 100);
    expectCompletion(scene);
  });

  it('clears the salute when the departure is skipped', async () => {
    const { scene } = makeScene();
    scene.complete(0, true);
    await vi.advanceTimersByTimeAsync(COMPLETION.thanks + SALUTE.burst + 100);
    expect(completionState(scene).particles.length).toBeGreaterThan(0);
    scene.finish();
    expectCompletion(scene);
    expect(completionState(scene).particles).toHaveLength(0);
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

interface SkyState {
  meteor: { x: number; y: number; dir: 1 | -1; run: number; reach: number; dur: number } | null;
  flyby: unknown;
  groundY: number;
  topLimit: number;
  W: number;
  flight: number;
}

/** Every shooting star seen while time runs on, sampled a few times a second. */
async function watchSky(scene: Scene, ms: number) {
  const world = scene as unknown as SkyState;
  const seen: NonNullable<SkyState['meteor']>[] = [];
  for (let t = 0; t < ms; t += 200) {
    await vi.advanceTimersByTimeAsync(200);
    if (world.meteor && !seen.includes(world.meteor)) seen.push(world.meteor);
  }
  return { world, seen };
}

describe('flourish effects', () => {
  interface Stagecraft {
    saucer: { hover: number; wobble: number; squash: boolean };
    alien: { lift: number };
    rim: string;
    reaction: unknown;
    tweens: unknown[];
    particles: Array<{ x: number; y: number }>;
    pad: { x: number };
    layout: string;
    groundY: number;
  }
  const rest = (w: Stagecraft) => [w.saucer.hover, w.saucer.wobble, w.saucer.squash, w.alien.lift, w.rim, w.reaction];
  const RESTING = [0, 0, false, 0, 'progress', null];

  function busyScene() {
    const { scene } = makeScene();
    scene.settle();
    scene.bounce(0);
    scene.sputter(0);
    scene.hop(0);
    scene.react('dance', 0);
    return { scene, world: scene as unknown as Stagecraft };
  }

  it('lift, rock, cough and dance, then come back to rest on their own', async () => {
    const { world } = busyScene();
    await vi.advanceTimersByTimeAsync(FRAME * 4);
    expect(world.saucer.hover).toBeGreaterThan(0);
    expect(world.alien.lift).toBeGreaterThan(0);
    expect(world.rim).toBe('flicker');
    expect(world.reaction).not.toBeNull();
    expect(world.particles.length).toBeGreaterThan(0);
    await vi.advanceTimersByTimeAsync(1500);
    expect(rest(world)).toEqual(RESTING);
  });

  it('come back to rest at once when the moment is skipped', async () => {
    const { scene, world } = busyScene();
    await vi.advanceTimersByTimeAsync(FRAME * 2);
    scene.finish();
    expect(rest(world)).toEqual(RESTING);
    expect(world.tweens).toHaveLength(0);
  });

  it('keep fireworks and shooting stars in the open sky over the cast, clear of the pad', async () => {
    vi.stubGlobal('innerWidth', 1024);
    vi.stubGlobal('innerHeight', 768);
    vi.stubGlobal('devicePixelRatio', 1);
    document.documentElement.style.setProperty('--px', '2px');
    try {
      const { scene } = makeScene();
      scene.resize();
      scene.setLayout(new DOMRect(400, 200, 400, 500), new DOMRect(400, 30, 400, 100));
      scene.settle();
      const world = scene as unknown as Stagecraft;
      expect(world.layout).toBe('side');
      scene.fireworks(0, 3, FRAME * 5);
      scene.shower(0, 6, FRAME * 3);
      await vi.advanceTimersByTimeAsync(SALUTE.burst - SALUTE.launch + FRAME * 12);
      expect(world.particles.length).toBeGreaterThan(50);
      for (const p of world.particles) {
        expect(p.x).toBeLessThan(world.pad.x);
        expect(p.y).toBeLessThan(world.groundY);
      }
    } finally {
      document.documentElement.style.removeProperty('--px');
    }
  });

  it('do nothing with reduced motion', async () => {
    const { scene } = makeScene();
    scene.settle();
    scene.setReduced(true);
    const world = scene as unknown as Stagecraft;
    scene.bounce(0);
    scene.sputter(0);
    scene.hop(0);
    scene.fireworks(0);
    scene.shower(0);
    scene.smoke(new DOMRect(10, 10, 40, 20));
    scene.react('headshake');
    await vi.advanceTimersByTimeAsync(FRAME * 4);
    expect(world.tweens).toHaveLength(0);
    expect(world.particles).toHaveLength(0);
    expect(rest(world)).toEqual(RESTING);
  });
});

describe('the night sky', () => {
  it('sends a shooting star every so often, always across the open sky', async () => {
    const { scene } = makeScene();
    const { world, seen } = await watchSky(scene, 120_000);
    // One every 11-22 s, the first within 16 s.
    expect(seen.length).toBeGreaterThanOrEqual(5);
    expect(seen.length).toBeLessThanOrEqual(11);
    for (const m of seen) {
      expect(m.y).toBeGreaterThanOrEqual(world.topLimit + 2);
      expect(m.y + Math.ceil(m.reach / m.run)).toBeLessThanOrEqual(Math.round(world.groundY * 0.55));
      for (const x of [m.x, m.x + m.dir * m.reach]) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThan(world.W);
      }
      expect(m.dur).toBeGreaterThanOrEqual(AMBIENT.meteor);
      expect(m.dur).toBeLessThanOrEqual(AMBIENT.meteor + AMBIENT.meteorSpread);
    }
    expect(new Set(seen.map((m) => m.dir)).size).toBe(2);
  });

  it('leaves the landing alone, even when the opening popup was up long enough for one to be due', async () => {
    const { scene } = makeScene();
    const world = scene as unknown as SkyState;
    scene.prepareArrival();
    await vi.advanceTimersByTimeAsync(60_000);
    scene.arrive();
    let busy = false;
    for (let t = 0; t < ARRIVAL.done; t += 100) {
      await vi.advanceTimersByTimeAsync(100);
      busy ||= Boolean(world.meteor || world.flyby);
    }
    expect(busy).toBe(false);
    const after = await watchSky(scene, 30_000);
    expect(after.seen.length).toBeGreaterThan(0);
  });

  it('shows none with reduced motion', async () => {
    const { scene } = makeScene();
    scene.setReduced(true);
    const { seen } = await watchSky(scene, 60_000);
    expect(seen).toHaveLength(0);
  });

  it('holds them through the departure, then lets them back over the results', async () => {
    const { scene } = makeScene();
    scene.complete();
    const departing = await watchSky(scene, COMPLETION.gone - 400);
    expect(departing.seen).toHaveLength(0);
    scene.settleCompletion();
    const after = await watchSky(scene, 60_000);
    expect(after.world.flight).toBe(1);
    expect(after.seen.length).toBeGreaterThan(0);
  });
});

describe('the passing saucer', () => {
  it('is a small copy of the visitor, whole and square', () => {
    expect(SAUCER_MINI).toHaveLength(MINI_H);
    expect(SAUCER_MINI.every((row) => row.length === MINI_W)).toBe(true);
    // Running lights sit on its hull, and the engine glows just under it.
    for (const x of MINI_RIM) expect(SAUCER_MINI[MINI_RIM_Y]?.[x]).not.toBe('.');
    expect(MINI_ENGINE.y).toBe(MINI_H);
    expect(SAUCER_MINI[MINI_H - 1]?.[MINI_ENGINE.x]).not.toBe('.');
  });

  it('crosses the sky now and then', async () => {
    const { scene } = makeScene();
    const world = scene as unknown as SkyState;
    let crossings = 0;
    let flying = false;
    for (let t = 0; t < 90_000; t += 500) {
      await vi.advanceTimersByTimeAsync(500);
      if (world.flyby && !flying) crossings++;
      flying = Boolean(world.flyby);
    }
    expect(crossings).toBeGreaterThanOrEqual(1);
    expect(crossings).toBeLessThanOrEqual(4);
  });
});
