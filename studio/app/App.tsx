import { useCallback, useEffect, useRef, useState } from 'react';
import { api, onServerStale, shortDate, type Overview, type WriterState } from './api';
import { Archive } from './Archive';
import { Deploy } from './Deploy';
import { Editor } from './Editor';
import { Review } from './Review';
import { useToast } from './ui';
import { Week } from './Week';

type Section = 'review' | 'week' | 'archive' | 'deploy';
const SECTIONS: [Section, string][] = [['review', 'Ideas'], ['week', 'Week'], ['archive', 'Archive'], ['deploy', 'Publish']];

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
  /** Bumped by the sidebar's Publish button: the Publish page opens and asks to go live. */
  const [publishAsk, setPublishAsk] = useState(0);

  // The write-up queue, followed from every page: often while it is working, now and then while it is idle.
  const [writer, setWriter] = useState<WriterState | null>(null);
  const refreshWriter = useCallback(() => { api<WriterState>('GET', '/api/writer').then(setWriter).catch(() => {}); }, []);
  useEffect(() => {
    let timer = 0;
    let stopped = false;
    const tick = async () => {
      let busy = false;
      try {
        const next = await api<WriterState>('GET', '/api/writer');
        if (stopped) return;
        setWriter(next);
        busy = next.active.length > 0 || (next.waiting.length > 0 && !next.paused);
      } catch {
        // the next tick tries again
      }
      if (!stopped) timer = window.setTimeout(tick, busy ? 2000 : 8000);
    };
    tick();
    return () => { stopped = true; window.clearTimeout(timer); };
  }, []);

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
  // Each write-up that lands changes Ready and may fill a day, so every list reloads.
  const landedAt = writer?.recent[0]?.at ?? 0;
  const seenLanded = useRef<number | null>(null);
  useEffect(() => {
    if (!writer) return;
    if (seenLanded.current !== null && landedAt !== seenLanded.current) changed();
    seenLanded.current = landedAt;
  }, [writer, landedAt, changed]);
  const closeEditor = useCallback(() => setEditing(null), []);
  const onCounts = useCallback(() => reload(), [reload]);

  const ahead = overview?.days.filter((d) => !d.today) ?? [];
  const live = ahead.filter((d) => d.status === 'live').length;
  // Days Publish would put on the site: full here and different from what is live. Empty and draft days are simply closed.
  const toPublish = overview?.days.filter((d) => d.status === 'changed') ?? [];
  const pending = toPublish.length;
  const open = ahead.filter((d) => d.status === 'live' || d.status === 'changed').length;
  const sum = (status: string) => (overview ? Object.values(overview.ideas[status] ?? {}).reduce((a, b) => a + b, 0) : 0);
  const inbox = sum('new');
  const writing = writer ? writer.active.length + (writer.paused ? 0 : writer.waiting.length) : 0;
  const counts: Record<Section, string> = {
    review: overview ? (writing ? `${writing} writing` : `${inbox} left`) : '',
    week: overview ? `${open}/${ahead.length}` : '',
    archive: overview?.archive ? `${overview.archive.days} days` : '',
    deploy: pending ? `${pending} new` : '',
  };
  const lastLive = [...ahead].reverse().find((d) => d.status === 'live');
  const publish = () => { setSection('deploy'); setPublishAsk((n) => n + 1); };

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
              <button type="button" className="btn primary" style={{ width: '100%' }} onClick={publish} disabled={!pending}>
                {pending ? `Publish ${pending} day${pending === 1 ? '' : 's'}` : 'Nothing new to publish'}
              </button>
              {pending > 0 && <span>{toPublish.map((d) => (d.today ? 'Today' : shortDate(d.date))).join(', ')}: filled here, not on the site yet.</span>}
              <span>{lastLive ? `Live through ${shortDate(lastLive.date)}.` : 'No day ahead is on the site yet.'} {live} of {ahead.length} days ahead are live. Days without 7 prompts are closed.</span>
              {writing > 0 && <span>{writing} idea{writing === 1 ? ' is' : 's are'} being written up.</span>}
              {writer?.paused && writer.waiting.length > 0 && <span style={{ color: 'var(--warn)' }}>Write-ups are paused: {writer.waiting.length} waiting.</span>}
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
          : section === 'review' ? <Review overview={overview} writer={writer} refreshWriter={refreshWriter} onCounts={onCounts} openPrompt={setEditing} version={version} />
            : section === 'week' ? <Week overview={overview} setOverview={setOverview} openPrompt={setEditing} version={version} />
                : section === 'archive' ? <Archive overview={overview} openPrompt={setEditing} />
                  : <Deploy overview={overview} reload={reload} publishAsk={publishAsk} />}
      </main>
      {editing && <Editor key={editing} promptRef={editing} onClose={closeEditor} onChanged={changed} onOpen={setEditing} />}
    </div>
  );
}
