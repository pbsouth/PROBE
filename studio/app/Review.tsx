import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, answerText, THEMES, type Idea, type IdeaStatus } from './api';
import { PromptReview } from './PromptReview';
import { KindBadge, StatusBadge, useToast } from './ui';

type Tab = 'new' | 'keep' | 'nope';
type Undo = { id: string; status: IdeaStatus };

/** A stable mix, so neighbouring ideas come from different writers rather than one lens in a row. */
const mix = (id: string) => {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** Two queues: rough ideas, and the written prompts that only enter the pool with a yes. */
export function Review({ onCounts, openPrompt, counts, version }: {
  onCounts: () => void;
  openPrompt: (ref: string) => void;
  counts: { ideas: number; prompts: number };
  version: number;
}) {
  const [mode, setMode] = useState<'ideas' | 'prompts'>(() => (sessionStorage.getItem('studio-review') as 'ideas' | 'prompts') || 'prompts');
  useEffect(() => { sessionStorage.setItem('studio-review', mode); }, [mode]);
  const switcher = (
    <div className="tabs" role="tablist" aria-label="What to review" style={{ marginBottom: 12 }}>
      <button type="button" role="tab" className="tab" aria-selected={mode === 'prompts'} onClick={() => setMode('prompts')}>Prompts<span className="count">{counts.prompts}</span></button>
      <button type="button" role="tab" className="tab" aria-selected={mode === 'ideas'} onClick={() => setMode('ideas')}>Ideas<span className="count">{counts.ideas}</span></button>
    </div>
  );
  return mode === 'prompts'
    ? <PromptReview switcher={switcher} onCounts={onCounts} openPrompt={openPrompt} version={version} />
    : <IdeasReview switcher={switcher} onCounts={onCounts} />;
}

function IdeasReview({ onCounts, switcher }: { onCounts: () => void; switcher: ReactNode }) {
  const toast = useToast();
  const [ideas, setIdeas] = useState<Idea[] | null>(null);
  const [tab, setTab] = useState<Tab>('new');
  const [kind, setKind] = useState('');
  const [theme, setTheme] = useState('');
  const [undo, setUndo] = useState<Undo[]>([]);
  const [draft, setDraft] = useState('');

  useEffect(() => {
    api<Idea[]>('GET', '/api/ideas').then(setIdeas).catch((e) => toast({ text: e.message, tone: 'bad' }));
  }, [toast]);

  const matches = useCallback((i: Idea) => (!kind || i.kind === kind) && (!theme || i.theme === theme), [kind, theme]);
  const queue = useMemo(() => (ideas ?? []).filter((i) => i.status === 'new' && matches(i)).sort((a, b) => mix(a.id) - mix(b.id)), [ideas, matches]);
  const count = (s: IdeaStatus[]) => (ideas ?? []).filter((i) => s.includes(i.status)).length;
  const current = queue[0];

  const save = useCallback(async (id: string, fields: Partial<Idea>) => {
    setIdeas((list) => list?.map((i) => (i.id === id ? { ...i, ...fields } : i)) ?? null);
    try {
      await api('PATCH', `/api/ideas/${id}`, fields);
      onCounts();
    } catch (e) {
      toast({ text: `Not saved: ${(e as Error).message}`, tone: 'bad' });
      api<Idea[]>('GET', '/api/ideas').then(setIdeas);
    }
  }, [onCounts, toast]);

  const decide = useCallback((status: IdeaStatus) => {
    if (!current) return;
    setUndo((u) => [...u.slice(-49), { id: current.id, status: current.status }]);
    save(current.id, { status });
  }, [current, save]);

  const undoLast = useCallback(() => {
    const last = undo.at(-1);
    if (!last) return;
    setUndo((u) => u.slice(0, -1));
    save(last.id, { status: last.status });
    setTab('new');
  }, [undo, save]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (document.querySelector('.drawer, .dialog')) return;
      if ((e.metaKey || e.ctrlKey) && e.key === 'z') { e.preventDefault(); undoLast(); return; }
      if (e.metaKey || e.ctrlKey || e.altKey || tab !== 'new') return;
      const k = e.key.toLowerCase();
      if (k === 'y' || e.key === 'ArrowRight') decide('keep');
      else if (k === 'n' || e.key === 'ArrowLeft') decide('nope');
      else if (k === 'u') undoLast();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [decide, undoLast, tab]);

  const addIdea = async () => {
    if (!draft.trim()) return;
    try {
      const idea = await api<Idea>('POST', '/api/ideas', { q: draft });
      setIdeas((list) => [...(list ?? []), idea]);
      setDraft('');
      onCounts();
      toast({ text: 'Saved to Kept.' });
    } catch (e) {
      toast({ text: (e as Error).message, tone: 'bad' });
    }
  };

  if (!ideas) return <div className="page">{switcher}<p className="muted">Loading ideas</p></div>;
  const total = ideas.length;
  const decided = total - count(['new']);
  const listed = ideas.filter((i) => (tab === 'keep' ? ['keep', 'promoted'].includes(i.status) : i.status === tab) && matches(i));

  return (
    <div className="page">
      <div className="page-head">
        <div>
          {switcher}
          <h1>Review ideas</h1>
          <p>Yes keeps an idea for writing up. No passes on it. Nothing here is fact-checked yet.</p>
        </div>
        <div className="row">
          <select className="input" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind">
            <option value="">All kinds</option>
            <option value="rank">Rank</option>
            <option value="estimate">Estimate</option>
          </select>
          <select className="input" value={theme} onChange={(e) => setTheme(e.target.value)} aria-label="Theme">
            <option value="">All themes</option>
            {THEMES.map((t) => <option key={t} value={t}>{t[0]!.toUpperCase() + t.slice(1)}</option>)}
          </select>
          <div className="tabs" role="tablist">
            {([['new', 'To review', ['new']], ['keep', 'Kept', ['keep', 'promoted']], ['nope', 'Passed', ['nope']]] as const).map(([id, label, s]) => (
              <button key={id} type="button" role="tab" className="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
                {label}<span className="count">{count([...s])}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {tab === 'new' && (
        <div className="review">
          <div className="progress">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span>{decided} of {total} reviewed</span>
              <span>{queue.length} left{kind || theme ? ' in this filter' : ''}</span>
            </div>
            <div className="bar"><i style={{ width: `${(decided / Math.max(1, total)) * 100}%` }} /></div>
          </div>
          {current ? (
            <>
              <article className="idea-card panel" aria-live="polite">
                <div className="meta">
                  <KindBadge kind={current.kind} />
                  {current.theme && <span>{current.theme}</span>}
                  {current.difficulty && <span>{current.difficulty}</span>}
                  {current.lens && <span>{current.lens.replace(/-/g, ' ')}</span>}
                  {current.shaky && <span className="badge warn">Unverified facts</span>}
                </div>
                <h2 className="idea-q">{current.q}</h2>
                {current.five ? (
                  <ol className="five">{current.five.map((n, i) => <li key={n}><b>{i + 1}</b>{n}</li>)}</ol>
                ) : current.answer ? (
                  <div className="big-answer">{current.answer}</div>
                ) : null}
                {current.hook && <p className="hook">{current.hook}</p>}
              </article>
              <div className="decide">
                <button type="button" className="btn big no" onClick={() => decide('nope')}>No <span className="kbd">N</span></button>
                <button type="button" className="btn big primary" onClick={() => decide('keep')}>Yes <span className="kbd">Y</span></button>
              </div>
              <button type="button" className="btn ghost small" onClick={undoLast} disabled={!undo.length}>Undo last <span className="kbd">U</span></button>
            </>
          ) : (
            <div className="panel empty" style={{ width: 'min(640px, 100%)' }}>
              <h2>All caught up</h2>
              <p>{kind || theme ? 'Nothing left in this filter.' : 'Ask Claude for more ideas, or write up your keeps.'}</p>
            </div>
          )}
        </div>
      )}

      {tab !== 'new' && (
        <div className="list">
          {tab === 'keep' && (
            <form className="panel row" style={{ padding: 12 }} onSubmit={(e) => { e.preventDefault(); addIdea(); }}>
              <input className="input" style={{ flex: 1 }} placeholder="Add an idea of your own" value={draft} onChange={(e) => setDraft(e.target.value)} />
              <button type="submit" className="btn" disabled={!draft.trim()}>Add</button>
            </form>
          )}
          {tab === 'keep' && listed.some((i) => i.status === 'keep') && (
            <div className="notice info">Kept ideas become playable after Claude checks the facts. Ask it to "write up my keeps".</div>
          )}
          {!listed.length && <div className="panel empty"><h2>Nothing here yet</h2><p>Ideas land here as you review them.</p></div>}
          {listed.map((i) => (
            <div key={i.id} className="list-row panel">
              <div>
                <div className="meta" style={{ marginBottom: 6 }}>
                  <KindBadge kind={i.kind} />
                  {i.theme && <span>{i.theme}</span>}
                  {i.status === 'promoted' && <StatusBadge status="written" />}
                  {i.ref && <span className="ref">{i.ref}</span>}
                  {i.reason && <span>Passed: {i.reason}</span>}
                </div>
                <h3>{i.q}</h3>
                <div className="muted">{answerText(i)}</div>
                {tab === 'keep' && i.status === 'keep' && (
                  <textarea
                    className="input"
                    style={{ marginTop: 10, width: '100%', minHeight: 44 }}
                    placeholder="Note for the write-up (what to change, why you like it)"
                    defaultValue={i.note ?? ''}
                    onBlur={(e) => { if ((i.note ?? '') !== e.target.value.trim()) save(i.id, { note: e.target.value.trim() }); }}
                  />
                )}
              </div>
              {i.status !== 'promoted' && (
                <div className="actions">
                  {tab === 'keep' ? (
                    <button type="button" className="btn small" onClick={() => save(i.id, { status: 'nope' })}>Pass</button>
                  ) : (
                    <button type="button" className="btn small" onClick={() => save(i.id, { status: 'keep' })}>Keep</button>
                  )}
                  <button type="button" className="btn small ghost" onClick={() => save(i.id, { status: 'new' })}>Back to review</button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
