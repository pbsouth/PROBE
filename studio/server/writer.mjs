/**
 * The write-up queue. Every idea the editor says yes to is researched, written,
 * fact-checked and saved as a prompt by itself (scripts/writeup.mjs), a few at
 * a time, for as long as the Studio is open. Nobody presses Write up.
 *
 * A fresh yes waits a few seconds before it starts, so an undo costs nothing.
 * Paused, nothing new starts on its own, though one idea can still be started
 * by hand. Kept ideas that were never written (the Studio was closed, or it
 * was paused) are queued again when the Studio opens.
 */
import { readIdeas, updateIdea } from '../../scripts/ideas.mjs';
import { writeUp } from '../../scripts/writeup.mjs';

const STEP = /^\[(.+?)\] (WRITING|FIXING|CHECKING|READY|FAILED)\s?(.*)$/;
const RECENT = 30;

export function createWriter({
  studio,
  game,
  lock,
  parallel = 3,
  grace = 8000,
  paused = false,
  run = writeUp,
  ideas = readIdeas,
  recordFailure = updateIdea,
  /** Called with each finished write-up; what it returns is added to that entry. */
  onLanded = async () => ({}),
  onPause = () => {},
  now = Date.now,
}) {
  /** Ids in the order they will start. */
  const waiting = [];
  /** Ids still inside their grace period, with the timer that ends it. */
  const timers = new Map();
  /** Ids started by hand, which run even while paused. */
  const forced = new Set();
  const active = new Map();
  /** Finished write-ups, newest first. */
  const recent = [];
  let isPaused = paused;

  const known = (id) => waiting.includes(id) || timers.has(id) || active.has(id);
  // A failure is recorded only on an idea that is still kept: one undone mid-write goes back as it was.
  const failIfKept = (id, fields) => {
    if (ideas().find((i) => i.id === id)?.status === 'keep') recordFailure(id, fields);
  };

  function start(idea) {
    const entry = { id: idea.id, q: idea.q, kind: idea.kind, step: 'WRITING', text: '', startedAt: now() };
    active.set(idea.id, entry);
    const log = (line) => {
      const m = STEP.exec(line);
      if (m && m[1] === idea.id) Object.assign(entry, { step: m[2], text: m[3] ?? '' });
    };
    new Promise((resolve) => { resolve(run({ idea, studio, game, lock, log, recordFailure: failIfKept })); })
      .catch((error) => {
        Object.assign(entry, { step: 'FAILED', text: String(error.message) });
        try { failIfKept(idea.id, { failed: entry.text }); } catch { /* the idea went away */ }
        return false;
      })
      .then(async (result) => {
        active.delete(idea.id);
        const ready = entry.step === 'READY' ? /^(\S+) (PASS|FAIL|UNCHECKED)\s?(.*)$/.exec(entry.text) : null;
        const done = {
          id: idea.id, q: idea.q, kind: idea.kind, at: now(),
          outcome: !result ? 'failed' : result === true ? 'ready' : 'unverified',
          ...(ready && { ref: ready[1] }),
          text: ready ? ready[3] : entry.text,
        };
        try {
          Object.assign(done, await onLanded(done));
        } catch (error) {
          console.error(error);
        }
        recent.unshift(done);
        recent.length = Math.min(recent.length, RECENT);
        pump();
      });
  }

  function pump() {
    while (active.size < parallel) {
      const at = waiting.findIndex((id) => !isPaused || forced.has(id));
      if (at === -1) return;
      const [id] = waiting.splice(at, 1);
      forced.delete(id);
      const idea = ideas().find((i) => i.id === id);
      if (idea?.status === 'keep') start(idea);
    }
  }

  /** Queue a kept idea. `delay` is the grace period before it may start. */
  function enqueue(id, { delay = grace } = {}) {
    if (known(id)) return;
    if (delay > 0) {
      const timer = setTimeout(() => { timers.delete(id); waiting.push(id); pump(); }, delay);
      timer.unref?.();
      timers.set(id, timer);
    } else {
      waiting.push(id);
      pump();
    }
  }

  /** Take an idea out of the queue. One already being written runs to its end and is then discarded. */
  function drop(id) {
    clearTimeout(timers.get(id));
    timers.delete(id);
    forced.delete(id);
    const at = waiting.indexOf(id);
    if (at !== -1) waiting.splice(at, 1);
  }

  /** Start one idea next, paused or not. */
  function runNow(id) {
    if (active.has(id)) return;
    drop(id);
    forced.add(id);
    waiting.unshift(id);
    pump();
  }

  return {
    enqueue,
    drop,
    runNow,
    /** Queue every kept idea that has not been tried, oldest yes first. */
    resumeKept() {
      const kept = ideas().filter((i) => i.status === 'keep' && !i.failed).sort((a, b) => (a.decidedAt ?? 0) - (b.decidedAt ?? 0));
      for (const idea of kept) enqueue(idea.id, { delay: 0 });
    },
    setPaused(value) {
      isPaused = value === true;
      onPause(isPaused);
      if (!isPaused) pump();
    },
    /** Ids queued or being written. */
    pending: () => [...active.keys(), ...waiting, ...timers.keys()],
    state: () => ({ paused: isPaused, parallel, active: [...active.values()], waiting: [...waiting, ...timers.keys()], recent: [...recent] }),
  };
}
