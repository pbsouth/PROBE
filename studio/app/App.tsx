import { useCallback, useEffect, useState } from 'react';
import { api, onServerStale, shortDate, type Overview } from './api';
import { Archive } from './Archive';
import { Deploy } from './Deploy';
import { Editor } from './Editor';
import { Review } from './Review';
import { useToast } from './ui';
import { Week } from './Week';

type Section = 'review' | 'week' | 'archive' | 'deploy';
const SECTIONS: [Section, string][] = [['review', 'Review'], ['week', 'Week'], ['archive', 'Archive'], ['deploy', 'Deploy']];

export function App() {
  const toast = useToast();
  const [section, setSection] = useState<Section>(() => {
    const saved = sessionStorage.getItem('studio-section');
    return SECTIONS.some(([id]) => id === saved) ? (saved as Section) : 'review';
  });
  const [overview, setOverview] = useState<Overview | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [stale, setStale] = useState(false);
  useEffect(() => onServerStale(() => setStale(true)), []);

  const reload = useCallback((refreshLive = false) => {
    api<Overview>('GET', `/api/overview${refreshLive ? '?refresh=1' : ''}`).then(setOverview).catch((e) => toast({ text: e.message, tone: 'bad' }));
  }, [toast]);

  useEffect(() => { reload(true); }, [reload]);
  useEffect(() => { sessionStorage.setItem('studio-section', section); }, [section]);
  useEffect(() => {
    const onFocus = () => reload();
    window.addEventListener('focus', onFocus);
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey)) return;
      const n = Number(e.key);
      if (n >= 1 && n <= SECTIONS.length) { e.preventDefault(); setSection(SECTIONS[n - 1]![0]); }
    };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('focus', onFocus); window.removeEventListener('keydown', onKey); };
  }, [reload]);

  const changed = useCallback(() => { reload(); setVersion((v) => v + 1); }, [reload]);
  const closeEditor = useCallback(() => setEditing(null), []);
  const onCounts = useCallback(() => reload(), [reload]);

  const ahead = overview?.days.filter((d) => !d.today) ?? [];
  const live = ahead.filter((d) => d.status === 'live').length;
  // Days a deploy would change: saved here and different from the site. Empty and draft days are simply closed.
  const pending = overview?.days.filter((d) => d.status === 'changed' || d.status === 'closing' || (d.today && d.status === 'draft')).length ?? 0;
  const open = ahead.filter((d) => d.status === 'live' || d.status === 'changed').length;
  const sum = (status: string) => (overview ? Object.values(overview.ideas[status] ?? {}).reduce((a, b) => a + b, 0) : 0);
  const inbox = sum('new');
  const approved = sum('keep');
  const counts: Record<Section, string> = {
    review: overview ? `${inbox} / ${approved}` : '',
    week: overview ? `${open}/${ahead.length}` : '',
    archive: overview?.archive ? `${overview.archive.days} days` : '',
    deploy: pending ? `${pending} to deploy` : '',
  };
  const lastLive = [...ahead].reverse().find((d) => d.status === 'live');

  return (
    <div className="shell">
      <nav className="side" aria-label="Sections">
        <div className="titlebar" aria-hidden="true" />
        <div className="brand">
          <span className="brand-mark">P</span>
          <span>PROBE Studio<small>probedaily.com</small></span>
        </div>
        {SECTIONS.map(([id, label]) => (
          <button key={id} type="button" className="nav" aria-current={section === id ? 'page' : undefined} onClick={() => setSection(id)}>
            {label}<span className="count">{counts[id]}</span>
          </button>
        ))}
        <div className="side-foot">
          {overview ? (
            <>
              <span>{live === ahead.length ? `All ${ahead.length} days ahead are live.` : `${live} of ${ahead.length} days ahead are live${pending ? `, ${pending} change${pending === 1 ? '' : 's'} waiting to deploy` : ''}. Days without 7 prompts are closed.`}</span>
              <span>{lastLive ? `Live through ${shortDate(lastLive.date)}.` : 'No future day is live yet.'}</span>
              <span>{overview.pool.days > 0 ? `Ready holds about ${overview.pool.days} days of prompts.` : 'Ready is short of a full day: write up ideas in Review.'}</span>
              {!overview.live.ok && <span style={{ color: 'var(--bad)' }}>Live site unreadable.</span>}
            </>
          ) : <span>Loading</span>}
        </div>
      </nav>
      <main className="main">
        {stale && (
          <div className="notice bad" role="alert" style={{ position: 'fixed', top: 14, left: '50%', transform: 'translateX(-50%)', zIndex: 40, width: 'min(620px, 90vw)', boxShadow: 'var(--shadow-lg)', background: 'linear-gradient(var(--bad-soft), var(--bad-soft)), var(--panel)', border: '1px solid var(--bad)' }}>
            PROBE Studio was updated while it was open, so its server is running old code and some buttons will fail. Quit PROBE Studio (Cmd Q) and open it again.
          </div>
        )}
        {!overview ? <div className="page muted">Loading</div>
          : section === 'review' ? <Review onCounts={onCounts} openPrompt={setEditing} version={version} />
            : section === 'week' ? <Week overview={overview} setOverview={setOverview} openPrompt={setEditing} version={version} />
                : section === 'archive' ? <Archive overview={overview} openPrompt={setEditing} />
                  : <Deploy overview={overview} reload={reload} />}
      </main>
      {editing && <Editor key={editing} promptRef={editing} onClose={closeEditor} onChanged={changed} onOpen={setEditing} />}
    </div>
  );
}
