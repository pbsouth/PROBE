/**
 * The parts of the window's logic that need no Electron, so they can be
 * tested with plain node. Used by main.mjs.
 */

/**
 * Whether `target` is a page of the Studio at `origin`. Compared as origins:
 * a look-alike such as http://127.0.0.1:5180@evil.example starts with the
 * same text.
 */
export function sameOrigin(target, origin) {
  try {
    return new URL(target).origin === origin;
  } catch {
    // Not a URL.
    return false;
  }
}

/** What the server's answers about its deploy job and its write-up queue say is still in hand. */
export function unfinished({ job } = {}, writer = {}) {
  return {
    deploying: Boolean(job && !job.done),
    deployFailed: Boolean(job && job.done && job.ok === false),
    writing: (writer.active?.length ?? 0) + (writer.waiting?.length ?? 0),
  };
}

/**
 * What "Quit when the publish ends" does with the server's latest answer:
 * 'wait' while the publish runs, 'quit' when it ended well, and 'stay' when
 * it failed, so that the window is still there to show the failure.
 */
export function quitLater({ deploying, deployFailed }) {
  if (deploying) return 'wait';
  return deployFailed ? 'stay' : 'quit';
}

/** How many reads in a row may go unanswered before the server counts as silent. */
export const MISSED_READS = 5;

/**
 * Counts the reads in a row that the server did not answer. A silent server
 * cannot say that its publish ended, so its last answer must not hold a quit
 * for good.
 */
export function missedReads(missed, answered) {
  const next = answered ? 0 : missed + 1;
  return { missed: next, silent: next >= MISSED_READS };
}

/** What a quit would cut off, as the text of the question. Empty when there is nothing. */
export function quitWarning({ deploying, writing }) {
  return [
    deploying && 'A publish is running. PROBE Studio stays open until it ends, so that you see whether it worked.',
    writing && `${writing} write-up${writing === 1 ? ' is' : 's are'} in progress. Quitting loses that work, and the ideas go back to the Queue.`,
  ].filter(Boolean).join('\n\n');
}

/**
 * What to ask before a quit: null when nothing is in progress. During a
 * publish there is no quit, only a quit after it ends well: the server outlives
 * the window until the deploy is done, and a Studio opened again in that
 * time would start a second server on the same files.
 */
export function quitOffer(work) {
  const detail = quitWarning(work);
  if (!detail) return null;
  return work.deploying
    ? { detail, buttons: ['Keep open', 'Quit when the publish ends'], quit: 'later' }
    : { detail, buttons: ['Keep open', 'Quit'], quit: 'now' };
}
