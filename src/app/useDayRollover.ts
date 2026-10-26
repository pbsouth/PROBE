/**
 * Watches for midnight in New York. True once the calendar date is no longer
 * `today`: the day's round is over and tomorrow's is ready. Background tabs
 * may sleep through a timer, so returning to the page checks again.
 */
import { useEffect, useState } from 'react';
import { dateKey, msUntilMidnight } from '../game/schedule';

export function useDayRollover(today: string): boolean {
  const [rolled, setRolled] = useState(() => dateKey(new Date()) !== today);

  useEffect(() => {
    if (rolled) return;
    let timer = 0;
    const check = () => {
      window.clearTimeout(timer);
      const now = new Date();
      if (dateKey(now) !== today) {
        setRolled(true);
        return;
      }
      // A beat past midnight, so the new date has certainly begun.
      timer = window.setTimeout(check, msUntilMidnight(now) + 250);
    };
    check();
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    window.addEventListener('pageshow', check);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
      window.removeEventListener('pageshow', check);
    };
  }, [today, rolled]);

  return rolled;
}
