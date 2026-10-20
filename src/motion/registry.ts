/**
 * Scopes group everything one sequence started (animations, timed beats,
 * temporary elements) so the whole sequence can be fast-forwarded to its end
 * state in one call when the player skips or interrupts.
 */

export interface Running {
  /** Jump to the end state, running anything still pending. */
  finish(): void;
  /** Drop it without running anything further. */
  cancel(): void;
}

export class Scope {
  private readonly running = new Set<Running>();
  private closed = false;

  constructor(readonly name: string) {}

  /** Registers work. In a scope that has already been finished, the work is finished at once. */
  add<T extends Running>(work: T): T {
    if (this.closed) work.finish();
    else this.running.add(work);
    return work;
  }

  remove(work: Running): void {
    this.running.delete(work);
  }

  get finished(): boolean {
    return this.closed;
  }

  get size(): number {
    return this.running.size;
  }

  /** Fast-forwards everything, including work that finishing itself schedules. */
  finishAll(): void {
    this.closed = true;
    for (let guard = 0; this.running.size && guard < 100; guard++) {
      const batch = [...this.running];
      this.running.clear();
      for (const work of batch) work.finish();
    }
  }

  cancelAll(): void {
    this.closed = true;
    const batch = [...this.running];
    this.running.clear();
    for (const work of batch) work.cancel();
  }
}

const channels = new Map<string, Scope>();

/**
 * A fresh scope on a named channel. Whatever the channel was running before
 * is fast-forwarded first, so a new beat never fights an old one.
 */
export function openScope(channel: string): Scope {
  channels.get(channel)?.finishAll();
  const scope = new Scope(channel);
  channels.set(channel, scope);
  return scope;
}

export function finishAll(scopeOrChannel: Scope | string): void {
  const scope = typeof scopeOrChannel === 'string' ? channels.get(scopeOrChannel) : scopeOrChannel;
  scope?.finishAll();
}

/** Runs `fn` after `ms`, or immediately when the scope is fast-forwarded. */
export function after(scope: Scope, ms: number, fn: () => void): Running {
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    window.clearTimeout(id);
    scope.remove(work);
    fn();
  };
  const work: Running = {
    finish: run,
    cancel: () => {
      done = true;
      window.clearTimeout(id);
      scope.remove(work);
    },
  };
  const id = window.setTimeout(run, Math.max(0, ms));
  return scope.add(work);
}

/** Runs `cleanup` when the scope finishes or is cancelled, e.g. to remove temporary elements. */
export function onEnd(scope: Scope, cleanup: () => void): void {
  let done = false;
  const run = () => {
    if (done) return;
    done = true;
    cleanup();
  };
  scope.add({ finish: run, cancel: run });
}
