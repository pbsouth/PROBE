import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { formatClock, isUrgent, PromptClock, secondsLeft, type ClockHost } from './clock';

/** The clock's host, wired to Vitest's fake timers and fake system time. */
const fake: ClockHost = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(0);
});

afterEach(() => vi.useRealTimers());

function run(deadline: number) {
  const ticks: number[] = [];
  const expired: number[] = [];
  const clock = new PromptClock({ onTick: (s) => ticks.push(s), onExpire: () => expired.push(Date.now()) }, fake);
  clock.start(deadline);
  return { clock, ticks, expired };
}

describe('PromptClock', () => {
  it('reports every second and calls time exactly at the deadline', () => {
    const { ticks, expired } = run(30_000);
    expect(ticks).toEqual([30]);
    vi.advanceTimersByTime(29_999);
    expect(ticks.at(-1)).toBe(1);
    expect(expired).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(expired).toEqual([30_000]);
    expect(ticks).toEqual(Array.from({ length: 31 }, (_, i) => 30 - i));
    vi.advanceTimersByTime(10_000);
    expect(expired).toHaveLength(1); // once only
  });

  it('lines its ticks up with whole seconds when started mid-second', () => {
    vi.setSystemTime(400);
    const { ticks } = run(3_000);
    expect(ticks).toEqual([3]);
    vi.advanceTimersByTime(600); // now 1000: two seconds left
    expect(ticks).toEqual([3, 2]);
  });

  it('samples time once per tick so a boundary cannot separate display and expiry', () => {
    const now = vi.fn().mockReturnValueOnce(999).mockReturnValue(1000);
    const onTick = vi.fn();
    const onExpire = vi.fn();
    const clock = new PromptClock({ onTick, onExpire }, { ...fake, now });
    clock.start(1000);
    expect(onTick).toHaveBeenLastCalledWith(1);
    expect(onExpire).not.toHaveBeenCalled();
    expect(now).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(onTick).toHaveBeenLastCalledWith(0);
    expect(onExpire).toHaveBeenCalledTimes(1);
    expect(now).toHaveBeenCalledTimes(2);
  });

  it('never calls time once stopped', () => {
    const { clock, expired } = run(5_000);
    vi.advanceTimersByTime(2_000);
    clock.stop();
    vi.advanceTimersByTime(10_000);
    expect(expired).toEqual([]);
  });

  it('calls time at once for a deadline already passed', () => {
    vi.setSystemTime(9_000);
    const { ticks, expired } = run(5_000);
    expect(ticks).toEqual([0]);
    expect(expired).toEqual([9_000]);
  });

  it('restarts cleanly toward a new deadline', () => {
    const { clock, expired } = run(5_000);
    vi.advanceTimersByTime(1_000);
    clock.start(Date.now() + 60_000);
    vi.advanceTimersByTime(10_000);
    expect(expired).toEqual([]);
    vi.advanceTimersByTime(50_000);
    expect(expired).toEqual([61_000]);
  });
});

describe('clock display', () => {
  it.each([
    [60, '1:00'],
    [59, '0:59'],
    [30, '0:30'],
    [9, '0:09'],
    [0, '0:00'],
    [-3, '0:00'],
  ])('%d seconds shows %s', (s, text) => {
    expect(formatClock(s)).toBe(text);
  });

  it('rounds partial seconds up and never goes negative', () => {
    expect(secondsLeft(30_000, 0)).toBe(30);
    expect(secondsLeft(30_000, 29_001)).toBe(1);
    expect(secondsLeft(30_000, 31_000)).toBe(0);
  });

  it('is urgent for the last five seconds', () => {
    expect([6, 5, 1, 0].map(isUrgent)).toEqual([false, true, true, true]);
  });
});
