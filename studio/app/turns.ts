/**
 * Keeps the reads of a list in step with the changes made to it on screen.
 *
 * A change shows at once and is saved after. A read that was on its way
 * during a change may hold the list from before it, so it is dropped, and the
 * list is read again when no change is still being saved.
 */
export function listTurns() {
  let reads = 0;
  let changes = 0;
  let saving = 0;
  let stale = false;
  return {
    /** Call when a read starts. The answer says what to do with its result: use it, skip it, or skip it and read again. */
    read(): () => 'use' | 'skip' | 'again' {
      const mine = ++reads;
      const before = changes;
      const clean = saving === 0;
      return () => {
        if (clean && before === changes) return mine === reads ? 'use' : 'skip';
        if (saving > 0) {
          stale = true;
          return 'skip';
        }
        // A newer read started after the change was saved, and it holds the change.
        return mine === reads ? 'again' : 'skip';
      };
    },
    /** Call when a change starts. Call the answer when the save ends: true means read the list again. */
    change(): (saved?: boolean) => boolean {
      changes += 1;
      saving += 1;
      return (saved = true) => {
        saving -= 1;
        if (!saved) stale = true;
        if (!stale || saving > 0) return false;
        stale = false;
        return true;
      };
    },
  };
}
