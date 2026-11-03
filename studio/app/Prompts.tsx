import { useEffect, useState } from 'react';
import { api, answerText, fullDate, shortDate, THEMES, type ArchivedDay, type PromptRow } from './api';
import { KindBadge, StatusBadge, useToast } from './ui';

export function Prompts({ openPrompt, version }: { openPrompt: (ref: string) => void; version: number }) {
  const toast = useToast();
  const [tab, setTab] = useState<'all' | 'history'>('all');
  const [rows, setRows] = useState<PromptRow[] | null>(null);
  const [days, setDays] = useState<ArchivedDay[] | null>(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [kind, setKind] = useState('');
  const [theme, setTheme] = useState('');

  useEffect(() => {
    api<PromptRow[]>('GET', '/api/prompts').then(setRows).catch((e) => toast({ text: e.message, tone: 'bad' }));
    api<ArchivedDay[]>('GET', '/api/history').then(setDays).catch(() => setDays([]));
  }, [toast, version]);

  const shown = (rows ?? []).filter((r) =>
    (!status || r.status === status) && (!kind || r.kind === kind) && (!theme || r.theme === theme)
    && (!q || `${r.ref} ${r.question} ${answerText(r)}`.toLowerCase().includes(q.toLowerCase())));
  const counts = (s: string) => (rows ?? []).filter((r) => r.status === s).length;
  const when = (r: PromptRow) => {
    const u = r.uses.find((x) => x.as === 'today') ?? r.uses.find((x) => x.as === 'scheduled') ?? r.uses.at(-1);
    return u ? shortDate(u.date) : '';
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Prompts</h1>
          <p>Every prompt ever written, with where it has been used. Played and retired prompts stay here for good.</p>
        </div>
        <div className="tabs" role="tablist">
          <button type="button" role="tab" className="tab" aria-selected={tab === 'all'} onClick={() => setTab('all')}>All prompts<span className="count">{rows?.length ?? ''}</span></button>
          <button type="button" role="tab" className="tab" aria-selected={tab === 'history'} onClick={() => setTab('history')}>Play history<span className="count">{days?.length ?? ''}</span></button>
        </div>
      </div>

      {tab === 'all' && (
        <>
          <div className="row" style={{ marginBottom: 14 }}>
            <input className="input" style={{ flex: '1 1 260px' }} placeholder="Search by question, answer or ref" value={q} onChange={(e) => setQ(e.target.value)} />
            <select className="input" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
              <option value="">Any status</option>
              {['unplayed', 'scheduled', 'today', 'played', 'retired'].map((s) => <option key={s} value={s}>{s[0]!.toUpperCase() + s.slice(1)} ({counts(s)})</option>)}
            </select>
            <select className="input" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind">
              <option value="">Any kind</option><option value="rank">Rank</option><option value="estimate">Estimate</option>
            </select>
            <select className="input" value={theme} onChange={(e) => setTheme(e.target.value)} aria-label="Theme">
              <option value="">Any theme</option>{THEMES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <div className="panel" style={{ overflow: 'hidden' }}>
            <table className="table">
              <thead><tr><th>Prompt</th><th>Kind</th><th>Theme</th><th>Status</th><th>Date</th></tr></thead>
              <tbody>
                {!rows && <tr><td colSpan={5} className="muted">Loading</td></tr>}
                {shown.map((r) => (
                  <tr key={r.ref} className="click" onClick={() => openPrompt(r.ref)}>
                    <td>
                      <div className="q">{r.question} <span className="ref">{r.ref}</span></div>
                      <div className="a">{answerText(r)}</div>
                    </td>
                    <td><KindBadge kind={r.kind} /></td>
                    <td>{r.theme}<div className="muted" style={{ fontSize: 12 }}>{r.difficulty}</div></td>
                    <td><StatusBadge status={r.status} /></td>
                    <td className="muted" style={{ whiteSpace: 'nowrap' }}>{when(r)}{r.uses.filter((u) => u.as === 'played').length > 1 && ` +${r.uses.filter((u) => u.as === 'played').length - 1}`}</td>
                  </tr>
                ))}
                {rows && !shown.length && <tr><td colSpan={5} className="muted">No prompts match.</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === 'history' && (
        <div className="list">
          {days && !days.length && <div className="panel empty"><h2>No history yet</h2><p>Days are recorded here once they start.</p></div>}
          {(days ?? []).map((d) => (
            <div key={d.date} className="panel" style={{ padding: '14px 16px' }}>
              <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                <strong>{fullDate(d.date)} <span className="muted" style={{ fontWeight: 500 }}>Day {d.day}</span></strong>
                <StatusBadge status={d.source} />
              </div>
              <ol style={{ margin: 0, paddingLeft: 20, display: 'grid', gap: 3 }}>
                {d.prompts.map((p) => (
                  <li key={p.ref}>
                    <button type="button" className="btn ghost small" style={{ height: 'auto', padding: '2px 4px', fontWeight: 500 }} onClick={() => openPrompt(p.ref)}>{p.question}</button>
                    <span className="muted" style={{ fontSize: 12.5 }}> {p.kind === 'rank' ? p.five?.map((f) => f.name).join(', ') : `${p.answer} ${p.unit}`}</span>
                  </li>
                ))}
              </ol>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
