import { useEffect, useRef, useState } from 'react';
import { api, fullDate, shortDate, type Day, type Job, type Overview } from './api';
import { publishSummary, rangeText } from './status';
import { daySlots } from './slots';
import { DaySlots, StatusBadge, useAsk, useJob } from './ui';

/** Counts of `publishAsk` already answered, so coming back to this page does not ask again. */
let answered = 0;

/** One row per day, except a run of closed days ahead, which shares one row. */
function rows(days: Day[]) {
  const out: { days: Day[]; label: string }[] = [];
  for (const d of days) {
    const last = out.at(-1);
    if (!d.today && d.status === 'empty' && last && !last.days[0]!.today && last.days.at(-1)!.status === 'empty') last.days.push(d);
    else out.push({ days: [d], label: '' });
  }
  for (const row of out) {
    const d = row.days[0]!;
    row.label = row.days.length > 1 ? rangeText([[d.date, row.days.at(-1)!.date]]) : d.today ? `Today, ${shortDate(d.date)}` : shortDate(d.date);
  }
  return out;
}

/** What one day's row says about it. */
function dayText(d: Day) {
  const closedLive = d.source === 'closed';
  if (d.status === 'draft') return d.today && !closedLive ? `Draft: ${d.refs.length} of 7 prompts. Players keep today's live puzzle until it is full.` : `Draft: ${d.refs.length} of 7 prompts. Closed for maintenance until it is full.`;
  if (d.status === 'empty') return d.today ? 'Closed for maintenance today. It opens once it has 7 verified prompts and you publish.' : 'Closed for maintenance. It fills as your write-ups are verified.';
  if (d.status === 'today') return 'Players are on it now. Publishing keeps it.';
  if (d.today) return closedLive ? 'Filled here. Publishing opens it for players.' : 'Changed here, not on the site yet. Publishing swaps the puzzle players are on.';
  return d.status === 'live' ? 'On the site.' : 'Filled here, not on the site yet.';
}

export function Deploy({ overview, reload, publishAsk = 0 }: {
  overview: Overview;
  reload: (refreshLive?: boolean) => void;
  /** Bumped by the sidebar's Publish button: ask to go live straight away. */
  publishAsk?: number;
}) {
  const ask = useAsk();
  const { job, setJob, running } = useJob(() => reload(true), 'deploy');
  const [error, setError] = useState<string | null>(null);
  const logRef = useRef<HTMLPreElement>(null);
  const ahead = overview.days.filter((d) => !d.today);
  const fresh = overview.days.filter((d) => d.status === 'changed').length;
  const unchecked = ahead.flatMap((d) => d.prompts.filter((p) => p.check && p.check !== 'pass').map((p) => ({ ...p, date: d.date })));

  // The site still runs the first build, which draws a random old puzzle on unwritten days.
  const firstNewBuild = overview.live.ok && !overview.live.closes;

  useEffect(() => { logRef.current?.scrollTo(0, logRef.current.scrollHeight); }, [job?.lines.length]);

  const start = async (mode: 'dry' | 'preview' | 'live') => {
    if (mode === 'live') {
      const lines = publishSummary(overview);
      if (firstNewBuild) lines.splice(lines.length - 1, 0, 'This is the first publish since the old puzzles were deleted. Until now a day with nothing written showed a random old puzzle; from now on it shows Closed for maintenance, starting today.');
      const body = lines.join('\n\n');
      if (!(await ask({ title: 'Publish to probedaily.com?', body, confirm: 'Publish' }))) return;
    }
    setError(null);
    try {
      setJob(await api<Job>('POST', '/api/deploy', mode === 'dry' ? { dry: true } : mode === 'preview' ? { preview: true } : {}));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const startRef = useRef(start);
  startRef.current = start;
  useEffect(() => {
    if (publishAsk > answered && !running) startRef.current('live');
    answered = publishAsk;
  }, [publishAsk, running]);

  const preview = job?.lines.join('\n').match(/https:\/\/[\w-]+--[\w-]+\.web\.app/)?.[0];
  const result = job?.done ? (job.ok ? job.lines.filter((l) => /^(Live at|Deployed|Dry run)/.test(l) || /^== Dry run/.test(l)).at(-1)?.replace(/^== /, '') ?? 'Finished.' : job.lines.filter((l) => /Stopped:|failed/.test(l)).at(-1) ?? 'Stopped.') : null;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Publish</h1>
          <p>Puts every filled day on probedaily.com: checks the data, runs the tests, builds the site, commits the puzzle files and deploys. Today's puzzle stays as players have it unless you changed it. A day you have not filled shows Closed for maintenance.</p>
        </div>
        <div className="row">
          <button type="button" className="btn" onClick={() => reload(true)} disabled={running}>Recheck live site</button>
          <button type="button" className="btn" onClick={() => start('dry')} disabled={running}>Run checks only</button>
          <button type="button" className="btn" onClick={() => start('preview')} disabled={running}>Make a test link</button>
          <button type="button" className="btn primary" onClick={() => start('live')} disabled={running}>{running ? 'Working' : fresh ? `Publish ${fresh} day${fresh === 1 ? '' : 's'}` : 'Publish'}</button>
        </div>
      </div>

      {!overview.live.ok && <div className="notice bad" style={{ marginBottom: 14 }}>The live site could not be read ({overview.live.error}), so live status is unknown.</div>}
      {error && <div className="notice bad" style={{ marginBottom: 14 }}>{error}</div>}
      {unchecked.length > 0 && (
        <div className="notice bad" style={{ marginBottom: 14 }}>
          {unchecked.length} prompt{unchecked.length === 1 ? ' has' : 's have'} not passed a fact check, so publishing will stop. Run Check week on the Week page and fix any that fail.
          <div style={{ marginTop: 6, fontSize: 12.5 }}>{unchecked.slice(0, 8).map((p) => `${fullDate(p.date)}: ${p.question}`).join(' / ')}{unchecked.length > 8 ? ` and ${unchecked.length - 8} more` : ''}</div>
        </div>
      )}

      <div className="panel status-list" style={{ marginBottom: 20 }}>
        {rows(overview.days).map(({ days, label }) => {
          const d = days[0]!;
          return (
            <div key={d.date}>
              <strong>{label}</strong>
              <StatusBadge status={d.status} />
              <span className="muted">{days.length > 1 ? 'Closed for maintenance. These fill as your write-ups are verified.' : dayText(d)}</span>
              <DaySlots slots={daySlots(d.prompts)} />
            </div>
          );
        })}
      </div>

      {job && (
        <div className="list">
          {result && <div className={`notice ${job.ok ? 'good' : 'bad'}`}>{result}{preview && <> <a href={preview} target="_blank" rel="noreferrer">Open the test link</a></>}</div>}
          <pre className="log" ref={logRef} aria-live="polite">
            {job.lines.map((l, i) => <div key={i} className={l.startsWith('== ') ? 'step' : /Stopped|failed|Error/.test(l) ? 'err' : ''}>{l.replace(/^== /, '')}</div>)}
            {running && <div className="step">Working</div>}
          </pre>
        </div>
      )}
      {overview.live.checkedAt && <p className="muted" style={{ fontSize: 12 }}>Live site last read {new Date(overview.live.checkedAt).toLocaleTimeString()}.</p>}
    </div>
  );
}
