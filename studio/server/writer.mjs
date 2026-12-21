/**
 * The write-up queue. A yes only puts an idea in line. The editor picks which
 * ones to write up (`runNow`), and those are researched, written, fact-checked
 * and saved as prompts (scripts/writeup.mjs), a few at a time. Nothing starts
 * by itself: the Studio runs it paused, and each run costs Claude usage.
 *
 * (`enqueue`, `resumeKept` and an unpaused queue are the automatic mode the
 * Studio used before 24 November 2026; they are kept for the command line.)
 */
import { readIdeas, updateIdea } from '../../scripts/ideas.mjs';
import { isSignInError, usageTotals } from '../../scripts/usage.mjs';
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
  /** Totals of what the Claude runs have used, for the Studio to show. */
  usage = usageTotals,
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
  /** Why the queue stopped itself, until it is resumed. */
  let notice = null;

  const known = (id) => waiting.includes(id) || timers.has(id) || active.has(id);
  // A failure is recorded only on an idea that is still kept: one undone mid-write goes back as it was.
  const failIfKept = (id, fields) => {
    if (ideas().find((i) => i.id === id)?.status === 'keep') recordFailure(id, fields);
  };

  function start(idea) {
    const entry = { id: idea.id, q: idea.q, kind: idea.kind, step: 'WRITING', text: '', startedAt: now(), costUsd: 0, tokens: 0 };
    const onUsage = (row) => { entry.costUsd += row.costUsd ?? 0; entry.tokens += (row.inputTokens ?? 0) + (row.outputTokens ?? 0); };
    active.set(idea.id, entry);
    const log = (line) => {
      const m = STEP.exec(line);
      if (m && m[1] === idea.id) Object.assign(entry, { step: m[2], text: m[3] ?? '' });
    };
    new Promise((resolve) => { resolve(run({ idea, studio, game, lock, log, recordFailure: failIfKept, onUsage })); })
      .catch((error) => {
        Object.assign(entry, { step: 'FAILED', text: String(error.message) });
        if (!isSignInError(entry.text)) try { failIfKept(idea.id, { failed: entry.text }); } catch { /* the idea went away */ }
        return false;
      })
      .then((result) => {
        active.delete(idea.id);
        const ready = entry.step === 'READY' ? /^(\S+) (PASS|FAIL|UNCHECKED)\s?(.*)$/.exec(entry.text) : null;
        const done = {
          id: idea.id, q: idea.q, kind: idea.kind, at: now(),
          outcome: !result ? 'failed' : result === true ? 'ready' : 'unverified',
          ...(ready && { ref: ready[1] }),
          text: ready ? ready[3] : entry.text,
          costUsd: Math.round(entry.costUsd * 100) / 100, tokens: entry.tokens,
        };
        // Signed out: every other idea would fail the same way, so stop and say why. The ideas stay yeses.
        if (!result && isSignInError(entry.text)) {
          notice = 'Claude is signed out on this Mac, so nothing can be written. Run "claude auth login" in a terminal, then pick them again.';
          if (!isPaused) { isPaused = true; onPause(true); }
          // The ones picked after it would fail the same way: they go back to being plain yeses.
          waiting.length = 0;
          forced.clear();
        }
        // Shown and the free place refilled first: the hook can wait a long time (a fill waits for a running deploy).
        recent.unshift(done);
        recent.length = Math.min(recent.length, RECENT);
        // state() hands out this same object, so what the hook returns shows when it arrives.
        Promise.resolve().then(() => onLanded(done)).then((extra) => Object.assign(done, extra)).catch((error) => console.error(error));
        pump();
      })
      // An error here (an idea pile that cannot be read) must not end the server as an unhandled rejection.
      .catch((error) => console.error(error));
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
      const timer = setTimeout(() => {
        timers.delete(id);
        waiting.push(id);
        try { pump(); } catch (error) { console.error(error); }
      }, delay);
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

  /** Write one idea up, paused or not: it starts as soon as there is room, after the ones picked before it. */
  function runNow(id) {
    if (active.has(id)) return;
    notice = null;
    drop(id);
    forced.add(id);
    waiting.push(id);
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
      if (!isPaused) notice = null;
      onPause(isPaused);
      if (!isPaused) pump();
    },
    /** Ids queued or being written. */
    pending: () => [...active.keys(), ...waiting, ...timers.keys()],
    state: () => ({ paused: isPaused, notice, parallel, active: [...active.values()], waiting: [...waiting, ...timers.keys()], recent: [...recent], usage: usage() }),
  };
}
