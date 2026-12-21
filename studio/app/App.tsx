import { useCallback, useEffect, useRef, useState } from 'react';
import { api, onServerStale, shortDate, type Overview, type WriterState } from './api';
import { Archive } from './Archive';
import { Deploy } from './Deploy';
import { Editor } from './Editor';
import { Review } from './Review';
import { StatusStrip } from './StatusStrip';
import { publishableNotice, watchWriteUps } from './notices';
import { notify, useJob, useToast } from './ui';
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
        busy = next.active.length > 0 || next.waiting.length > 0;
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
  // The deploy is followed here, not on the Publish page, so it is followed from every page and its result is kept.
  const deploy = useJob(() => reload(true), 'deploy');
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
    // A window left open and in front gets no focus event, so "today" would stay on the old day past midnight.
    const onVisible = () => { if (document.visibilityState === 'visible') reload(); };
    document.addEventListener('visibilitychange', onVisible);
    const timer = window.setInterval(() => reload(), 5 * 60_000);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('visibilitychange', onVisible);
      window.clearInterval(timer);
    };
  }, [reload]);

  // Tell the editor when a batch of write-ups finishes or a day fills: a Mac notification while they are away, a toast while they look.
  const shown = useCallback((text: string) => toast({ text }), [toast]);
  const prevWriter = useRef<WriterState | null>(null);
  const batchSince = useRef<number | null>(null);
  useEffect(() => {
    if (!writer) return;
    const { since, notice } = watchWriteUps(batchSince.current, prevWriter.current, writer);
    batchSince.current = since;
    prevWriter.current = writer;
    if (notice) notify(notice, shown);
  }, [writer, shown]);
  const prevOverview = useRef<Overview | null>(null);
  useEffect(() => {
    if (!overview) return;
    const text = publishableNotice(prevOverview.current, overview);
    prevOverview.current = overview;
    if (text) notify(text, shown);
  }, [overview, shown]);

  const changed = useCallback(() => { reload(); setVersion((v) => v + 1); }, [reload]);
  // Each write-up that lands changes Ready and may fill a day, so every list reloads.
  // The days it filled can arrive after the write-up itself, so they count as a change too.
  const landed = writer ? writer.recent.map((r) => `${r.at}:${r.filled?.length ?? ''}`).join(' ') : '';
  const seenLanded = useRef<string | null>(null);
  useEffect(() => {
    if (!writer) return;
    if (seenLanded.current !== null && landed !== seenLanded.current) changed();
    seenLanded.current = landed;
  }, [writer, landed, changed]);
  const closeEditor = useCallback(() => setEditing(null), []);
  const onCounts = useCallback(() => reload(), [reload]);

  const ahead = overview?.days.filter((d) => !d.today) ?? [];
  // Days Publish would put on the site: full here and different from what is live. Empty and draft days are simply closed.
  const toPublish = overview?.days.filter((d) => d.status === 'changed') ?? [];
  const pending = toPublish.length;
  const open = ahead.filter((d) => d.status === 'live' || d.status === 'changed').length;
  const sum = (status: string) => (overview ? Object.values(overview.ideas[status] ?? {}).reduce((a, b) => a + b, 0) : 0);
  const inbox = sum('new');
  const writing = writer ? writer.active.length + writer.waiting.length : 0;
  const counts: Record<Section, string> = {
    review: overview ? (writing ? `${writing} writing` : `${inbox} left`) : '',
    week: overview ? `${open}/${ahead.length} filled` : '',
    archive: overview?.archive ? `${overview.archive.days} days` : '',
    deploy: pending ? `${pending} new` : '',
  };
  const publish = () => { setSection('deploy'); setPublishAsk((n) => n + 1); };
  const findIdeas = () => setSection('review');

  return (
    <div className="shell">
      <nav className="side" aria-label="Sections">
        <div className="titlebar" aria-hidden="true" />
        <div className="brand">
          <span className="brand-mark">P</span>
          <span>PROBE Studio<small>probedaily.com</small></span>
        </div>
        {SECTIONS.map(([id, label], i) => (
          <button key={id} type="button" className="nav" aria-current={section === id ? 'page' : undefined} onClick={() => setSection(id)} title={`⌘${i + 1}`} aria-keyshortcuts={`Meta+${i + 1}`}>
            {label}<span className="count">{counts[id]}</span>
          </button>
        ))}
        <div className="side-foot">
          {overview ? (
            <>
              <button type="button" className="btn primary" style={{ width: '100%' }} onClick={publish} disabled={!pending}>
                {pending ? `Publish ${pending} day${pending === 1 ? '' : 's'}` : 'Nothing new to publish'}
              </button>
              <span>{pending > 0 ? `${toPublish.map((d) => (d.today ? 'Today' : shortDate(d.date))).join(', ')}: filled here, not on the site yet.` : 'Nothing new since the last publish.'}</span>
            </>
          ) : <span>Loading</span>}
        </div>
      </nav>
      <main className="main">
        {overview && <StatusStrip overview={overview} onPublish={publish} onIdeas={findIdeas} />}
        {stale && (
          <div className="notice bad" role="alert" style={{ position: 'fixed', top: 14, left: '50%', transform: 'translateX(-50%)', zIndex: 40, width: 'min(620px, 90vw)', boxShadow: 'var(--shadow-lg)', background: 'linear-gradient(var(--bad-soft), var(--bad-soft)), var(--panel)', border: '1px solid var(--bad)' }}>
            PROBE Studio was updated while it was open, so its server is running old code and some buttons will fail. Quit PROBE Studio (Cmd Q) and open it again.
          </div>
        )}
        {!overview ? <div className="page muted">Loading</div>
          : section === 'review' ? <Review overview={overview} writer={writer} refreshWriter={refreshWriter} onCounts={onCounts} openPrompt={setEditing} version={version} />
            : section === 'week' ? <Week overview={overview} setOverview={setOverview} openPrompt={setEditing} version={version} onFindIdeas={findIdeas} />
                : section === 'archive' ? <Archive overview={overview} openPrompt={setEditing} />
                  : <Deploy overview={overview} reload={reload} deploy={deploy} publishAsk={publishAsk} />}
      </main>
      {editing && <Editor key={editing} promptRef={editing} onClose={closeEditor} onChanged={changed} onOpen={setEditing} />}
    </div>
  );
}
