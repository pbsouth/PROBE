/**
 * The first render waits for the page's stylesheets. Safari can run the app
 * before its stylesheet arrives, and the scene reads its palette and pixel
 * unit from the tokens once, as it starts: without them it paints the whole
 * sky in its magenta fallback until the page is reloaded.
 */

/**
 * The longest the first render waits. A stylesheet that failed before the
 * check began never reports again; past this the page renders without it
 * rather than staying blank.
 */
export const STYLESHEET_WAIT = 10_000;

/** Settles once every stylesheet in the page has loaded or failed, or after `wait` ms. */
export function stylesheetsLoaded(root: ParentNode = document, wait = STYLESHEET_WAIT): Promise<void> {
  const pending = [...root.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].filter((link) => !link.sheet);
  if (!pending.length) return Promise.resolve();
  return new Promise((resolve) => {
    let left = pending.length;
    const timer = window.setTimeout(resolve, wait);
    const settle = () => {
      if (--left > 0) return;
      window.clearTimeout(timer);
      resolve();
    };
    for (const link of pending) {
      const once = () => {
        link.removeEventListener('load', once);
        link.removeEventListener('error', once);
        settle();
      };
      link.addEventListener('load', once);
      link.addEventListener('error', once);
    }
  });
}
