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
  return { deploying: Boolean(job && !job.done), writing: (writer.active?.length ?? 0) + (writer.waiting?.length ?? 0) };
}

/** What a quit would cut off or hide, as the text of the question. Empty when there is nothing. */
export function quitWarning({ deploying, writing }) {
  return [
    deploying && 'A publish is running. It will finish if you quit, but you will not see whether it worked.',
    writing && `${writing} write-up${writing === 1 ? ' is' : 's are'} in progress. Quitting loses that work, and the ideas go back to the Queue.`,
  ].filter(Boolean).join('\n\n');
}
