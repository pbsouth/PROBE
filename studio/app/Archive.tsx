import { useEffect, useMemo, useState } from 'react';
import { api, fullDate, playedAnswer, shortDate, THEMES, type ArchivedDay, type Overview, type PlayedPrompt } from './api';
import { KindBadge, StatusBadge, useToast } from './ui';

type Row = PlayedPrompt & { dates: string[]; random: boolean };

export function Archive({ overview, openPrompt }: { overview: Overview; openPrompt: (ref: string) => void }) {
  const toast = useToast();
  const [days, setDays] = useState<ArchivedDay[] | null>(null);
  const [view, setView] = useState<'days' | 'prompts'>('days');
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [theme, setTheme] = useState('');

  useEffect(() => {
    api<ArchivedDay[]>('GET', '/api/history').then(setDays).catch((e) => toast({ text: e.message, tone: 'bad' }));
  }, [toast, overview.archive.days]);

  /** Every prompt ever played, once, as it was first played, with every date it ran. */
  const rows = useMemo(() => {
    const byRef = new Map<string, Row>();
    for (const d of [...(days ?? [])].reverse()) {
      for (const p of d.prompts) {
        const row = byRef.get(p.ref);
        if (row) row.dates.push(d.date);
        else byRef.set(p.ref, { ...p, dates: [d.date], random: d.source === 'random draw' });
      }
    }
    return [...byRef.values()].sort((a, b) => b.dates.at(-1)!.localeCompare(a.dates.at(-1)!));
  }, [days]);

  const match = (p: PlayedPrompt) =>
    (!kind || p.kind === kind) && (!theme || p.theme === theme)
    && (!q || `${p.ref} ${p.question} ${playedAnswer(p)}`.toLowerCase().includes(q.toLowerCase()));
  const shownDays = (days ?? []).filter((d) => !q && !kind && !theme ? true : d.prompts.some(match));
  const shownRows = rows.filter(match);
  const repeats = rows.filter((r) => r.dates.length > 1).length;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Archive</h1>
          <p>
            Every day that has started and every prompt players have seen, kept exactly as it was played, even if the prompt is edited or retired later.
            It records itself each time the Studio opens.
          </p>
        </div>
        <div className="tabs" role="tablist">
          <button type="button" role="tab" className="tab" aria-selected={view === 'days'} onClick={() => setView('days')}>By day<span className="count">{overview.archive.days}</span></button>
          <button type="button" role="tab" className="tab" aria-selected={view === 'prompts'} onClick={() => setView('prompts')}>Every prompt played<span className="count">{overview.archive.prompts}</span></button>
        </div>
      </div>

      {overview.archive.error && <div className="notice bad" style={{ marginBottom: 14 }}>Could not record today: {overview.archive.error}. It will be recorded the next time the live site can be read.</div>}
      {repeats > 0 && view === 'prompts' && (
        <div className="notice" style={{ marginBottom: 14 }}>{repeats} prompt{repeats === 1 ? ' was' : 's were'} played more than once, all on random-draw days. Deploying a week ahead prevents that.</div>
      )}

      <div className="row" style={{ marginBottom: 14 }}>
        <input className="input" style={{ flex: '1 1 260px' }} placeholder="Search questions, answers or refs" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind">
          <option value="">Any kind</option><option value="rank">Rank</option><option value="estimate">Estimate</option>
        </select>
        <select className="input" value={theme} onChange={(e) => setTheme(e.target.value)} aria-label="Theme">
          <option value="">Any theme</option>{THEMES.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </div>

      {!days && <p className="muted">Loading</p>}

      {days && view === 'days' && (
        <div className="list">
          {!shownDays.length && <div className="panel empty"><h2>Nothing matches</h2></div>}
          {shownDays.map((d) => (
            <div key={d.date} className="panel" style={{ padding: '14px 16px' }}>
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                <strong>{fullDate(d.date)} <span className="muted" style={{ fontWeight: 500 }}>Day {d.day}</span></strong>
                <StatusBadge status={d.source} />
              </div>
              {d.source === 'closed' && <p className="muted" style={{ margin: 0 }}>Closed for maintenance: nothing was scheduled.</p>}
              <ol style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 3 }}>
                {d.prompts.map((p) => (
                  <li key={p.ref} style={{ opacity: q || kind || theme ? (match(p) ? 1 : 0.4) : 1 }}>
                    <button type="button" className="btn ghost small" style={{ height: 'auto', padding: '2px 4px', fontWeight: 500 }} onClick={() => openPrompt(p.ref)}>{p.question}</button>
                    <span className="muted" style={{ fontSize: 12.5 }}> {playedAnswer(p)}</span>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      )}

      {days && view === 'prompts' && (
        <div className="panel" style={{ overflow: 'hidden' }}>
          <table className="table">
            <thead><tr><th>Prompt, as played</th><th>Kind</th><th>Theme</th><th>Played</th></tr></thead>
            <tbody>
              {shownRows.map((r) => (
                <tr key={r.ref} className="click" onClick={() => openPrompt(r.ref)}>
                  <td>
                    <div className="q">{r.question} <span className="ref">{r.ref}</span></div>
                    <div className="a">{playedAnswer(r)}</div>
                  </td>
                  <td><KindBadge kind={r.kind} /></td>
                  <td>{r.theme}<div className="muted" style={{ fontSize: 12 }}>{r.difficulty}</div></td>
                  <td style={{ whiteSpace: 'nowrap' }}>
                    {r.dates.map(shortDate).join(', ')}
                    {r.dates.length > 1 && <div><span className="badge warn">Played {r.dates.length} times</span></div>}
                  </td>
                </tr>
              ))}
              {!shownRows.length && <tr><td colSpan={4} className="muted">Nothing matches.</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
