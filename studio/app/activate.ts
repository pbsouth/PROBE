/**
 * Props that make a row or card act as a button: focusable, run on click,
 * Enter or Space (Space without scrolling the page).
 */
export function activate(run: () => void) {
  return {
    role: 'button' as const,
    tabIndex: 0 as const,
    onClick: () => run(),
    onKeyDown: (e: { key: string; preventDefault: () => void; target?: unknown; currentTarget?: unknown }) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      // A button inside the row (such as its x) handles its own keys.
      if (e.target !== e.currentTarget) return;
      e.preventDefault();
      run();
    },
  };
}
