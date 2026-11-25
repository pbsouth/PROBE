import { describe, expect, it } from 'vitest';
import { blendLight, lightPhase, mix, readLights } from './light';

describe('the evening light', () => {
  it('follows the prompt number: sunset, then blue hour, then night', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map((i) => lightPhase(i, 'prompt'))).toEqual(['golden', 'golden', 'blue', 'blue', 'blue', 'night', 'night']);
  });

  it('is night for the departure and the results, whatever the index', () => {
    expect(lightPhase(6, 'finish')).toBe('night');
    expect(lightPhase(6, 'results')).toBe('night');
    expect(lightPhase(0, 'results')).toBe('night');
  });

  it('opens a resumed round in the light of its next prompt', () => {
    expect(lightPhase(3, 'welcome')).toBe('blue');
    expect(lightPhase(0, 'ready')).toBe('golden');
  });

  it('wears the old night: the world\'s own tokens and the old scene\'s numbers', () => {
    // Each token reads back as its own number, however often it is asked for.
    const asked: string[] = [];
    const id = (token: string) => {
      if (!asked.includes(token)) asked.push(token);
      return asked.indexOf(token) + 1;
    };
    const lights = readLights(id);
    const { night } = lights;
    expect(night.sky).toEqual(['void-0', 'void-1', 'void-2', 'void-3', 'horizon'].map(id));
    expect([night.shadow, night.deep, night.haze, night.ridge, night.ridgeHi, night.hill]).toEqual(['void-3', 'void-0', 'haze', 'ridge', 'ridge-hi', 'hill'].map(id));
    expect({ glow: night.glow, lit: night.lit, soil: night.soil, stars: night.stars, planets: night.planets, tintBy: night.tintBy }).toEqual({
      glow: 0.3,
      lit: 0.5,
      soil: [0.27, 0.45],
      stars: 1,
      planets: 1,
      tintBy: 0,
    });
    // The two earlier lights read their own tokens.
    expect(asked).toContain('sky-golden-4');
    expect(asked).toContain('hill-blue');
  });

  it('brings the stars out and the planets up as it darkens', () => {
    const lights = readLights(() => 0xff000000);
    expect(lights.golden.stars).toBeLessThan(lights.blue.stars);
    expect(lights.blue.stars).toBeLessThan(lights.night.stars);
    expect(lights.golden.planets).toBeLessThan(lights.blue.planets);
    expect(lights.blue.planets).toBeLessThan(lights.night.planets);
  });

  it('blends colours channel by channel and numbers in proportion', () => {
    const lights = readLights(() => 0xff000000);
    const a = { ...lights.golden, hill: 0xff000000, stars: 0 };
    const b = { ...lights.golden, hill: 0xff204060, stars: 1 };
    const half = blendLight(a, b, 0.5);
    expect(half.hill).toBe(mix(0xff000000, 0xff204060, 0.5));
    expect(half.hill & 0xffffff).toBe(0x102030);
    expect(half.stars).toBe(0.5);
  });
});
