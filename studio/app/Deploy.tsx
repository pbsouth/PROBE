import { useEffect, useRef, useState } from 'react';
import { api, fullDate, type Job, type Overview } from './api';
import { StatusBadge, useAsk, useJob } from './ui';

/** Counts of `publishAsk` already answered, so coming back to this page does not ask again. */
let answered = 0;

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
  const pending = ahead.filter((d) => d.status !== 'live');
  const fresh = overview.days.filter((d) => d.status === 'changed').length;
  const todayDay = overview.days.find((d) => d.today);
  const todayChanged = todayDay?.status === 'changed';
  const unchecked = ahead.flatMap((d) => d.prompts.filter((p) => p.check && p.check !== 'pass').map((p) => ({ ...p, date: d.date })));

  // The site still runs the first build, which draws a random old puzzle on unwritten days.
  const firstNewBuild = overview.live.ok && !overview.live.closes;

  useEffect(() => { logRef.current?.scrollTo(0, logRef.current.scrollHeight); }, [job?.lines.length]);

  const start = async (mode: 'dry' | 'preview' | 'live') => {
    if (mode === 'live') {
      const changed = pending.filter((d) => d.status === 'changed').map((d) => fullDate(d.date));
      const empty = pending.filter((d) => d.status === 'empty' || d.status === 'draft').map((d) => fullDate(d.date));
      const body = [
        todayChanged ? "Today's puzzle changes for everyone. Anyone partway through it will start the new one." : todayDay?.status === 'empty' ? 'Today stays closed: nothing is filled for it.' : "Today's puzzle stays as players have it.",
        changed.length ? `Goes live: ${changed.join(', ')}.` : todayChanged ? '' : 'No day has changed since the last publish.',
        empty.length ? `Closed for maintenance (not filled): ${empty.join(', ')}.` : '',
        firstNewBuild ? 'This is the first publish since the old puzzles were deleted. Until now a day with nothing written showed a random old puzzle; from now on it shows Closed for maintenance, starting today.' : '',
        'Checks run first. If any fails, nothing is published.',
      ].filter(Boolean).join('\n\n');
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
          <button type="button" className="btn ghost" onClick={() => reload(true)} disabled={running}>Recheck live site</button>
          <button type="button" className="btn ghost" onClick={() => start('dry')} disabled={running}>Run checks only</button>
          <button type="button" className="btn ghost" onClick={() => start('preview')} disabled={running}>Make a test link</button>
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
        {overview.days.map((d) => (
          <div key={d.date}>
            <strong>{fullDate(d.date)}</strong>
            <StatusBadge status={d.status} />
            <span className="muted">
              {d.status === 'draft' ? (d.today ? `Draft: ${d.refs.length} of 7 prompts. Players keep today's live puzzle until it is full.` : `Draft: ${d.refs.length} of 7 prompts. Closed for maintenance until it is full.`)
                : d.status === 'empty' ? (d.today ? 'Closed for maintenance today. It fills from the next verified prompts; publish to open it.' : 'Closed for maintenance. It fills as your yeses are written up.')
                : d.status === 'today' ? `Players are on it now${d.source && d.source !== 'written' ? ` (${d.source})` : ''}. Publishing keeps it.`
                : d.today ? 'Today, changed here and not on the site yet. Publishing restarts anyone partway through it.'
                : d.status === 'live' ? 'On the site.'
                  : d.status === 'changed' ? 'Filled here, not on the site yet.'
                    : ''}
            </span>
          </div>
        ))}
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
