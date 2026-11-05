import { useEffect, useState } from 'react';
import { api, answerText, shortDate, THEMES, type PromptRow } from './api';
import { KindBadge, StatusBadge, useToast } from './ui';

export function Prompts({ openPrompt, version }: { openPrompt: (ref: string) => void; version: number }) {
  const toast = useToast();
  const [rows, setRows] = useState<PromptRow[] | null>(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [kind, setKind] = useState('');
  const [theme, setTheme] = useState('');

  useEffect(() => {
    api<PromptRow[]>('GET', '/api/prompts').then(setRows).catch((e) => toast({ text: e.message, tone: 'bad' }));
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
          <p>Every prompt ever written ({rows?.length ?? '...'}), with where it has been used. The Archive shows each one as it was played.</p>
        </div>
      </div>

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
                <td>
                  <StatusBadge status={r.status} />
                  {r.status === 'unplayed' && r.review && (
                    <div style={{ marginTop: 4 }}><span className={`badge ${r.review === 'yes' ? 'good' : r.review === 'no' ? 'bad' : ''}`}>{r.review === 'yes' ? 'In Ready' : r.review === 'no' ? 'Left out' : 'Not in Ready'}</span></div>
                  )}
                </td>
                <td className="muted" style={{ whiteSpace: 'nowrap' }}>{when(r)}{r.uses.filter((u) => u.as === 'played').length > 1 && ` +${r.uses.filter((u) => u.as === 'played').length - 1}`}</td>
              </tr>
            ))}
            {rows && !shown.length && <tr><td colSpan={5} className="muted">No prompts match.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
