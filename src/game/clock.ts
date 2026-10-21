/**
 * The prompt clock: counts down to a deadline, reports once a second on the
 * second, and calls time exactly once. Time and timers are injected, so it
 * is tested with a fake clock rather than real waiting.
 */

export interface ClockHost {
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(id: unknown): void;
}

export const browserClock: ClockHost = {
  now: () => Date.now(),
  setTimeout: (fn, ms) => window.setTimeout(fn, ms),
  clearTimeout: (id) => window.clearTimeout(id as number),
};

export interface ClockHandlers {
  /** Whole seconds left, rounded up: 30 for the whole first second. */
  onTick(secondsLeft: number): void;
  onExpire(): void;
}

/** Whole seconds left before `deadline`, rounded up, never negative. */
export function secondsLeft(deadline: number, now: number): number {
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}

/** The footer's display: 1:00 down to 0:00. */
export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** The last five seconds are drawn in the warning colour. */
export const URGENT_SECONDS = 5;

export function isUrgent(seconds: number): boolean {
  return seconds <= URGENT_SECONDS;
}

export class PromptClock {
  private timer: unknown = null;
  private deadline = 0;
  private running = false;

  constructor(
    private readonly handlers: ClockHandlers,
    private readonly host: ClockHost = browserClock,
  ) {}

  /** Starts (or restarts) counting toward `deadline`, reporting the current second at once. */
  start(deadline: number): void {
    this.stop();
    this.deadline = deadline;
    this.running = true;
    this.tick();
  }

  stop(): void {
    this.running = false;
    if (this.timer !== null) this.host.clearTimeout(this.timer);
    this.timer = null;
  }

  private tick = (): void => {
    if (!this.running) return;
    const now = this.host.now();
    const remaining = this.deadline - now;
    this.handlers.onTick(secondsLeft(this.deadline, now));
    if (remaining <= 0) {
      this.running = false;
      this.timer = null;
      this.handlers.onExpire();
      return;
    }
    // Wake on the next whole-second boundary before the deadline.
    const next = remaining % 1000 || 1000;
    this.timer = this.host.setTimeout(this.tick, next);
  };
}
