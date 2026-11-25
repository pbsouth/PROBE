import { describe, expect, it } from 'vitest';
import {
  BELLY_LAMPS,
  BELLY_Y,
  DISH,
  DISH_FRAMES,
  EMITTER,
  HATCH_W,
  HATCH_X,
  HATCH_Y0,
  HATCH_Y1,
  LAMP_W,
  LEGS,
  RAMP,
  RIM_LIGHTS,
  RIM_Y,
  SAUCER,
  SAUCER_H,
  SAUCER_MINI,
  SAUCER_SQUASH,
  SAUCER_STRETCH,
  SAUCER_W,
  STRETCH_RISE,
} from './ship';

describe('the ship', () => {
  it('is 72 by 26 in every pose, in known colours', () => {
    for (const sprite of [SAUCER, SAUCER_SQUASH, SAUCER_STRETCH]) {
      expect(sprite).toHaveLength(SAUCER_H);
      for (const row of sprite) { expect(row).toHaveLength(SAUCER_W); expect(row).toMatch(/^[.klhmMndDgr]+$/); }
    }
    expect([SAUCER_W, SAUCER_H]).toEqual([72, 26]);
  });
  it('carries seven rim lamps and three belly lamps, symmetric about its middle', () => {
    expect(RIM_LIGHTS).toHaveLength(7);
    expect(BELLY_LAMPS).toHaveLength(3);
    // Each lamp is LAMP_W pixels wide from its x: its last pixel and its mirror's first sum to 71.
    for (const xs of [RIM_LIGHTS, BELLY_LAMPS]) {
      xs.forEach((x, i) => expect(x + LAMP_W - 1 + xs[xs.length - 1 - i]!).toBe(SAUCER_W - 1));
    }
    expect(EMITTER.x).toBe(36);
    expect(HATCH_X + HATCH_W / 2).toBe(36);
  });
  it('sets every lamp on its hull, evenly along the rim', () => {
    const gaps = RIM_LIGHTS.slice(1).map((x, i) => x - RIM_LIGHTS[i]!);
    expect(new Set(gaps).size).toBe(1);
    for (const x of RIM_LIGHTS) for (let k = 0; k < LAMP_W; k++) expect(SAUCER[RIM_Y]![x + k]).not.toBe('.');
    for (const x of BELLY_LAMPS) for (let k = 0; k < LAMP_W; k++) expect(SAUCER[BELLY_Y]![x + k]).not.toBe('.');
  });
  it('opens its ramp below the rim and clear of the belly lamps, down to the ground', () => {
    expect(HATCH_Y0).toBeGreaterThan(RIM_Y);
    expect(HATCH_Y0).toBeGreaterThan(BELLY_Y);
    expect(RAMP).toHaveLength(SAUCER_H - 1 - HATCH_Y1);
    expect(RAMP).toHaveLength(4);
    for (const row of RAMP) { expect(row).toHaveLength(SAUCER_W); expect(row).toMatch(/^[.klhmMr]+$/); }
    // Wide enough at its foot to hide the middle leg's.
    const foot = RAMP[RAMP.length - 1]!;
    expect(foot.slice(LEGS[1]![0], LEGS[1]![1] + 1)).not.toContain('.');
  });
  it('keeps its rim and belly rows whole in every pose, a row higher on the stretch', () => {
    expect(STRETCH_RISE).toBe(1);
    for (const row of [RIM_Y, RIM_Y + 1, BELLY_Y, HATCH_Y1]) {
      expect(SAUCER_SQUASH[row]).toBe(SAUCER[row]);
      expect(SAUCER_STRETCH[row - STRETCH_RISE]).toBe(SAUCER[row]);
    }
    // The stretch keeps the dome's top and its feet where the rest pose has them.
    expect(SAUCER_STRETCH[0]).toBe(SAUCER[0]);
    expect(SAUCER_STRETCH[SAUCER_H - 1]).toBe(SAUCER[SAUCER_H - 1]);
  });
  it('stands on three feet on its bottom row', () => {
    expect(LEGS).toHaveLength(3);
    for (const [x0, x1] of LEGS) expect(SAUCER[SAUCER_H - 1]!.slice(x0, x1 + 1)).toMatch(/^[kM]+$/);
  });
  it('turns its dish in four frames and keeps the small ship its size', () => {
    expect(DISH).toEqual({ x: 50, y: 0 });
    expect(DISH_FRAMES).toHaveLength(4);
    for (const frame of DISH_FRAMES) expect([frame[0]!.length, frame.length]).toEqual([7, 5]);
    expect(new Set(DISH_FRAMES.map((f) => f.join('\n'))).size).toBe(4);
    expect([SAUCER_MINI[0]!.length, SAUCER_MINI.length]).toEqual([21, 9]);
  });
});
