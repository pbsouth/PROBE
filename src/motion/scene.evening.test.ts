// @vitest-environment jsdom
/*
  The evening over the desert, the ship that keeps the score, and the alien's
  new moves. The rest of the scene's behaviour is in scene.test.ts.
*/
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Scene } from './scene';
import { ALIEN, ALIEN_H, ALIEN_W, RAMP, RIM_LIGHTS, RIM_Y, SAUCER_H } from './sprites';
import { AMBIENT, ARRIVAL, COMPLETION, FRAME, PHASE_SHIFT } from './tokens';

const palette = readFileSync('src/styles/tokens.css', 'utf8');
const scenes: Scene[] = [];
const restores: Array<() => void> = [];

/** Packs a #rrggbb token the way the scene does: little-endian ABGR, opaque. */
function pack(css: string): number {
  const n = parseInt(css.slice(1), 16);
  return ((255 << 24) | ((n & 255) << 16) | (((n >> 8) & 255) << 8) | (n >> 16)) >>> 0;
}
const token = (name: string) => pack(getComputedStyle(document.documentElement).getPropertyValue(`--${name}`).trim());

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  vi.stubGlobal('ImageData', class {
    readonly data: Uint8ClampedArray;
    constructor(readonly width: number, readonly height: number) {
      this.data = new Uint8ClampedArray(width * height * 4);
    }
  });
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => window.setTimeout(() => fn(performance.now()), 16));
  vi.stubGlobal('cancelAnimationFrame', (id: number) => window.clearTimeout(id));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => ({ imageSmoothingEnabled: true, putImageData: vi.fn(), clearRect: vi.fn(), drawImage: vi.fn() }) as unknown as CanvasRenderingContext2D,
  );
  const previousStyle = document.documentElement.getAttribute('style');
  restores.push(() => {
    if (previousStyle === null) document.documentElement.removeAttribute('style');
    else document.documentElement.setAttribute('style', previousStyle);
  });
  document.documentElement.style.setProperty('--px', '2px');
  for (const [, name, value] of palette.matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-f]{6}|rgb\([^;]+\))\s*;/g)) {
    document.documentElement.style.setProperty(name!, value!);
  }
  vi.stubGlobal('innerWidth', 1024);
  vi.stubGlobal('innerHeight', 768);
  vi.stubGlobal('devicePixelRatio', 1);
});

afterEach(() => {
  scenes.splice(0).forEach((scene) => scene.destroy());
  restores.splice(0).forEach((restore) => restore());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** A seeded scene on a 1024x768 screen, side-on, with the real palette, under reduced motion, settled and painted. */
function settledScene(seed = 11) {
  const scene = new Scene(document.createElement('canvas'), document.createElement('canvas'), seed);
  scenes.push(scene);
  scene.setReduced(true);
  scene.setLayout(new DOMRect(400, 200, 400, 500), new DOMRect(400, 30, 400, 100));
  scene.settle();
  scene.paint();
  return scene;
}

const pixels = (scene: Scene) => new Uint32Array((scene as unknown as { back: ImageData }).back.data.buffer);
const fingerprint = (scene: Scene) => createHash('sha256').update((scene as unknown as { back: ImageData }).back.data).digest('hex');

interface World {
  W: number;
  groundY: number;
  rim: string;
  meteor: unknown;
  flyby: unknown;
  reaction: { frame: string; cycle?: readonly string[]; then?: { frame: string } } | null;
  saucer: { x: number; y: number; legs: number; ramp: number; hatch: number };
  alien: { visible: boolean; ramp: number; x: number; homeX: number };
  look: { stars: number; planets: number; lampOff: number; sprite: Record<string, number> };
  restFrame(now: number): string;
}
const world = (scene: Scene) => scene as unknown as World;

describe('the evening', () => {
  it('paints three different lights and remembers which one it is in', () => {
    const scene = settledScene();
    const hashes = (['golden', 'blue', 'night'] as const).map((phase) => {
      scene.setPhase(phase, { cut: true });
      scene.paint();
      expect(scene.phase).toBe(phase);
      return fingerprint(scene);
    });
    expect(new Set(hashes).size).toBe(3);
  });

  it('ends in the old night: its sky starts from the night\'s own darkest tone', () => {
    const scene = settledScene();
    scene.setPhase('golden', { cut: true });
    scene.paint();
    expect(pixels(scene)[0]).toBe(token('sky-golden-0'));
    scene.setPhase('night', { cut: true });
    scene.paint();
    expect(pixels(scene)[0]).toBe(token('void-0'));
  });

  it('keeps its light when the world settles, waits for an arrival or ends', () => {
    const scene = settledScene();
    scene.setPhase('blue', { cut: true });
    for (const reset of [() => scene.settle(), () => scene.prepareArrival(), () => scene.settleCompletion()]) {
      reset();
      scene.paint();
      expect(scene.phase).toBe('blue');
      expect(pixels(scene)[0]).toBe(token('sky-blue-0'));
    }
  });

  it('turns in three held steps after its delay', async () => {
    const scene = settledScene();
    scene.setPhase('golden', { cut: true });
    scene.setReduced(false);
    const golden = token('sky-golden-0');
    const blue = token('sky-blue-0');
    const start = performance.now();
    scene.setPhase('blue', { delay: FRAME * 3 });
    expect(scene.phase).toBe('blue');
    const at = async (ms: number) => {
      await vi.advanceTimersByTimeAsync(start + ms - performance.now());
      return pixels(scene)[0];
    };
    expect(await at(FRAME * 3 + PHASE_SHIFT.half - 5)).toBe(golden);
    const half = await at(FRAME * 3 + PHASE_SHIFT.half + FRAME + 5);
    expect(half).not.toBe(golden);
    expect(half).not.toBe(blue);
    expect(await at(FRAME * 3 + PHASE_SHIFT.done + FRAME + 5)).toBe(blue);
  });

  it('cuts at once under reduced motion, and leaves no timer behind', async () => {
    const scene = settledScene();
    scene.setPhase('golden', { cut: true });
    await vi.advanceTimersByTimeAsync(100);
    scene.setPhase('night');
    await vi.advanceTimersByTimeAsync(100);
    expect(pixels(scene)[0]).toBe(token('void-0'));
    expect(vi.getTimerCount()).toBe(0);
  });

  it('brings out the stars and the planets as it darkens, all of them by night', () => {
    const scene = settledScene();
    const seen = (['golden', 'blue', 'night'] as const).map((phase) => {
      scene.setPhase(phase, { cut: true });
      scene.paint();
      return { stars: world(scene).look.stars, planets: world(scene).look.planets };
    });
    expect(seen.map((s) => s.stars)).toEqual([0, expect.any(Number), 1]);
    expect(seen[1]!.stars).toBeGreaterThan(0);
    expect(seen[0]!.planets).toBeLessThan(seen[1]!.planets);
    expect(seen[2]!.planets).toBe(1);
  });

  it('leaves the cast in its own colours at night, and lights it warm at sunset', () => {
    const scene = settledScene();
    scene.setPhase('night', { cut: true });
    scene.paint();
    const night = { ...world(scene).look.sprite };
    expect(night.s).toBe(token('alien-skin'));
    scene.setPhase('golden', { cut: true });
    scene.paint();
    const golden = world(scene).look.sprite;
    expect(golden.s).not.toBe(night.s);
    // The eyes make their own light.
    expect(golden.e).toBe(night.e);
  });

  it('keeps shooting stars and the passing saucer for the night, and does not fire them all at once when it falls', async () => {
    const scene = settledScene();
    scene.setReduced(false);
    for (const phase of ['golden', 'blue'] as const) {
      scene.setPhase(phase, { cut: true });
      let busy = false;
      for (let t = 0; t < 90_000; t += 200) {
        await vi.advanceTimersByTimeAsync(200);
        busy ||= Boolean(world(scene).meteor || world(scene).flyby);
      }
      expect(busy, phase).toBe(false);
    }
    const dark = performance.now();
    scene.setPhase('night', { cut: true });
    let meteorAt = Infinity;
    let flybyAt = Infinity;
    while (performance.now() < dark + 90_000) {
      await vi.advanceTimersByTimeAsync(FRAME);
      if (world(scene).meteor && meteorAt === Infinity) meteorAt = performance.now();
      if (world(scene).flyby && flybyAt === Infinity) flybyAt = performance.now();
    }
    expect(meteorAt).toBeGreaterThan(dark + 1000);
    expect(flybyAt).toBeGreaterThan(dark + 1000);
    expect(meteorAt).toBeLessThan(Infinity);
    expect(flybyAt).toBeLessThan(Infinity);
  });
});

describe('the ship', () => {
  const LAMPS = ['off', 'live', 'zero', 'low', 'mid', 'max', 'off'] as const;
  const COLOUR = { off: 'lamp-off', live: 'phos', zero: 'warn-soft', low: 'ok', mid: 'ok', max: 'rare' } as const;
  const rim = (scene: Scene) => {
    const { W, saucer } = world(scene);
    const back = pixels(scene);
    return RIM_LIGHTS.map((x) => back[(saucer.y + RIM_Y) * W + saucer.x + x]);
  };

  it('keeps the round\'s score on its rim, the live lamp lit steady under reduced motion', () => {
    const scene = settledScene();
    scene.setProgress(LAMPS);
    scene.paint();
    expect(rim(scene)).toEqual(LAMPS.map((lamp) => token(COLOUR[lamp])));
  });

  it('goes back to the score after a show over all seven lamps', async () => {
    const scene = settledScene();
    scene.setReduced(false);
    scene.setProgress(LAMPS);
    scene.rimMode('party');
    await vi.advanceTimersByTimeAsync(FRAME * 2);
    expect(world(scene).rim).toBe('party');
    scene.calm();
    expect(world(scene).rim).toBe('progress');
  });

  it('blinks its outer lamps amber between prompts after sunset, not at sunset', async () => {
    const scene = settledScene();
    scene.setReduced(false);
    scene.setProgress(['low', 'mid', 'max', 'off', 'off', 'off', 'off']);
    const outer = async () => {
      const seen = new Set<number>();
      for (let i = 0; i < 2; i++) {
        const next = (Math.floor(performance.now() / AMBIENT.hazardBlink) + 1) * AMBIENT.hazardBlink + AMBIENT.hazardBlink / 2;
        await vi.advanceTimersByTimeAsync(next - performance.now());
        seen.add(rim(scene)[6]!);
      }
      return seen;
    };
    scene.setPhase('golden', { cut: true });
    expect(await outer()).toEqual(new Set([world(scene).look.lampOff]));
    scene.setPhase('blue', { cut: true });
    expect(await outer()).toContain(token('hazard'));
  });

  it('lands on legs it folds down, lets its ramp down, and the alien walks down it to the ground', async () => {
    const scene = settledScene();
    scene.setReduced(false);
    scene.prepareArrival();
    scene.arrive();
    await vi.advanceTimersByTimeAsync(ARRIVAL.saucerEnter + FRAME);
    expect(world(scene).saucer.legs).toBe(0);
    expect(world(scene).saucer.ramp).toBe(0);
    let climbed = 0;
    while (performance.now() < ARRIVAL.alienOut + 100) {
      await vi.advanceTimersByTimeAsync(FRAME);
      climbed = Math.max(climbed, world(scene).alien.ramp);
    }
    expect(climbed).toBe(RAMP.length);
    await vi.advanceTimersByTimeAsync(ARRIVAL.done);
    expect(world(scene).saucer.legs).toBe(SAUCER_H - 23);
    expect(world(scene).saucer.ramp).toBe(RAMP.length);
    expect(world(scene).alien.ramp).toBe(0);
    expect(world(scene).alien.x).toBe(world(scene).alien.homeX);
  });

  it('climbs the ramp to board, and folds ramp and legs away as it leaves', async () => {
    const scene = settledScene();
    scene.setReduced(false);
    scene.complete();
    let climbed = 0;
    while (performance.now() < COMPLETION.hatchClose) {
      await vi.advanceTimersByTimeAsync(FRAME);
      climbed = Math.max(climbed, world(scene).alien.ramp);
    }
    expect(climbed).toBe(RAMP.length);
    await vi.advanceTimersByTimeAsync(COMPLETION.handoff);
    expect(world(scene).alien.visible).toBe(false);
    expect(world(scene).saucer.ramp).toBe(0);
    expect(world(scene).saucer.legs).toBe(0);
  });
});

describe('the alien', () => {
  it('keeps every new pose the old alien\'s size', () => {
    for (const frame of ['cheerC', 'note', 'facepalm', 'tapA', 'tapB', 'climbA', 'climbB'] as const) {
      expect(ALIEN[frame], frame).toHaveLength(ALIEN_H);
      for (const row of ALIEN[frame]) expect(row, frame).toHaveLength(ALIEN_W);
      expect(ALIEN[frame].join(''), frame).toMatch(/^[.ksSewbBpq#]+$/);
    }
  });

  it('lifts a boot to tap and to climb', () => {
    const bottom = (frame: keyof typeof ALIEN) => ALIEN[frame][ALIEN_H - 1]!;
    expect(bottom('tapA')).not.toBe(bottom('tapB'));
    expect(bottom('climbA')).not.toBe(bottom('idleA'));
    expect(bottom('climbB')).not.toBe(bottom('climbA'));
  });

  it('nods and then makes a note of it, facepalms, and cheers in three frames', async () => {
    const scene = settledScene();
    scene.setReduced(false);
    scene.react('nod');
    await vi.advanceTimersByTimeAsync(20);
    expect(world(scene).reaction?.frame).toBe('nod');
    expect(world(scene).reaction?.then?.frame).toBe('note');
    scene.react('facepalm');
    await vi.advanceTimersByTimeAsync(20);
    expect(world(scene).reaction?.frame).toBe('facepalm');
    scene.react('celebrate');
    await vi.advanceTimersByTimeAsync(20);
    expect(world(scene).reaction?.cycle).toEqual(['cheerA', 'cheerB', 'cheerC']);
  });

  it('taps its foot while it watches the clock, and stops after', () => {
    const scene = settledScene();
    scene.setReduced(false);
    scene.tapFoot(true);
    const frames = new Set([0, 1, 2, 3].map((k) => world(scene).restFrame(k * (AMBIENT.breath / 2) + 1)));
    expect(frames).toEqual(new Set(['tapA', 'tapB']));
    scene.tapFoot(false);
    expect(world(scene).restFrame(1)).not.toMatch(/^tap/);
  });

  it('never taps under reduced motion', () => {
    const scene = settledScene();
    scene.tapFoot(true);
    expect(world(scene).restFrame(1)).toBe('idleA');
  });
});
