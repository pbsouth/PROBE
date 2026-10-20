/**
 * Runs the prompt clock while a deadline is set and reports the seconds to
 * show. It shows the full time while a prompt prints in, counts down while
 * it is live, and holds its last value once the prompt closes.
 */
import { useEffect, useRef, useState } from 'react';
import { PromptClock } from '../game/clock';

export function usePromptClock(deadline: number | null, fullSeconds: number, promptKey: number, onExpire: () => void): number {
  const [seconds, setSeconds] = useState(fullSeconds);
  const expire = useRef(onExpire);
  expire.current = onExpire;

  // A new prompt starts from its full time.
  useEffect(() => setSeconds(fullSeconds), [promptKey, fullSeconds]);

  useEffect(() => {
    if (deadline === null) return;
    const clock = new PromptClock({ onTick: setSeconds, onExpire: () => expire.current() });
    clock.start(deadline);
    return () => clock.stop();
  }, [deadline]);

  return seconds;
}
