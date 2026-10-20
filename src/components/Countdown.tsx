import { useEffect, useState } from 'react';
import { msUntilMidnight } from '../game/schedule';

/** Hours, minutes and seconds until local midnight, ticking once a second. Only this text re-renders. */
export function Countdown({ className }: { className?: string }) {
  const [ms, setMs] = useState(() => msUntilMidnight(new Date()));
  useEffect(() => {
    const tick = () => setMs(msUntilMidnight(new Date()));
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, []);
  return (
    <time className={className} dateTime={`PT${Math.ceil(ms / 1000)}S`}>
      {formatClock(ms)}
    </time>
  );
}

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}
