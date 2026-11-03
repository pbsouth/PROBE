import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, answerText, THEMES, type CheckState, type Kind } from './api';
import { CheckBadge, KindBadge, useToast } from './ui';

type Verdict = 'yes' | 'no' | 'pending';
interface QueuedPrompt {
  ref: string;
  kind: Kind;
  theme: string;
  difficulty: string;
  question: string;
  qualifier?: string;
  answer: string[] | string;
  five?: { name: string; value?: string }[];
  value?: number;
  unit?: string;
  min?: number;
  max?: number;
  source?: string;
  asOf?: string;
  check?: CheckState;
  checkSummary?: string;
  review: Verdict;
}

const fmt = (n?: number) => (n === undefined ? '' : n.toLocaleString('en-US'));

export function PromptReview({ switcher, onCounts, openPrompt, version }: {
  switcher: ReactNode;
  onCounts: () => void;
  openPrompt: (ref: string) => void;
  version: number;
}) {
  const toast = useToast();
  const [items, setItems] = useState<QueuedPrompt[] | null>(null);
  const [tab, setTab] = useState<Verdict>('pending');
  const [kind, setKind] = useState('');
  const [theme, setTheme] = useState('');
  const [undo, setUndo] = useState<{ ref: string; was: Verdict }[]>([]);

  useEffect(() => {
    api<QueuedPrompt[]>('GET', '/api/review/prompts').then(setItems).catch((e) => toast({ text: e.message, tone: 'bad' }));
  }, [toast, version]);

  const matches = useCallback((p: QueuedPrompt) => (!kind || p.kind === kind) && (!theme || p.theme === theme), [kind, theme]);
  const queue = useMemo(() => (items ?? []).filter((p) => p.review === 'pending' && matches(p)), [items, matches]);
  const count = (v: Verdict) => (items ?? []).filter((p) => p.review === v).length;
  const current = queue[0];

  const save = useCallback(async (ref: string, verdict: Verdict) => {
    setItems((list) => list?.map((p) => (p.ref === ref ? { ...p, review: verdict } : p)) ?? null);
    try {
      await api('PATCH', `/api/review/prompts/${ref}`, { verdict: verdict === 'pending' ? null : verdict });
      onCounts();
    } catch (e) {
      toast({ text: `Not saved: ${(e as Error).message}`, tone: 'bad' });
      api<QueuedPrompt[]>('GET', '/api/review/prompts').then(setItems);
    }
  }, [onCounts, toast]);

  const decide = useCallback((verdict: 'yes' | 'no') => {
    if (!current) return;
    setUndo((u) => [...u.slice(-49), { ref: current.ref, was: current.review }]);
    save(current.ref, verdict);
  }, [current, save]);

  const undoLast = useCallback(() => {
    const last = undo.at(-1);
    if (!last) return;
    setUndo((u) => u.slice(0, -1));
    save(last.ref, last.was);
    setTab('pending');
  }, [undo, save]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (document.querySelector('.drawer, .dialog')) return;
      if ((e.metaKey || e.ctrlKey) && e.key === 'z') { e.preventDefault(); undoLast(); return; }
      if (e.metaKey || e.ctrlKey || e.altKey || tab !== 'pending') return;
      const k = e.key.toLowerCase();
      if (k === 'y' || e.key === 'ArrowRight') decide('yes');
      else if (k === 'n' || e.key === 'ArrowLeft') decide('no');
      else if (k === 'u') undoLast();
      else if (k === 'e' && current) openPrompt(current.ref);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [decide, undoLast, tab, current, openPrompt]);

  if (!items) return <div className="page">{switcher}<p className="muted">Loading prompts</p></div>;
  const total = items.length;
  const reviewed = total - count('pending');
  const listed = items.filter((p) => p.review === tab && matches(p));

  return (
    <div className="page">
      <div className="page-head">
        <div>
          {switcher}
          <h1>Review prompts</h1>
          <p>Only prompts you say yes to go into the pool the week is planned from. No keeps a prompt out without retiring it.</p>
        </div>
        <div className="row">
          <select className="input" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind">
            <option value="">All kinds</option><option value="rank">Rank</option><option value="estimate">Estimate</option>
          </select>
          <select className="input" value={theme} onChange={(e) => setTheme(e.target.value)} aria-label="Theme">
            <option value="">All themes</option>{THEMES.map((t) => <option key={t} value={t}>{t[0]!.toUpperCase() + t.slice(1)}</option>)}
          </select>
          <div className="tabs" role="tablist">
            {([['pending', 'To review'], ['yes', 'In the pool'], ['no', 'Left out']] as const).map(([id, label]) => (
              <button key={id} type="button" role="tab" className="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
                {label}<span className="count">{count(id)}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {tab === 'pending' && (
        <div className="review">
          <div className="progress">
            <div className="row" style={{ justifyContent: 'space-between' }}>
              <span>{reviewed} of {total} unplayed prompts reviewed</span>
              <span>{queue.length} left{kind || theme ? ' in this filter' : ''}</span>
            </div>
            <div className="bar"><i style={{ width: `${(reviewed / Math.max(1, total)) * 100}%` }} /></div>
          </div>
          {current ? (
            <>
              <article className="idea-card panel" aria-live="polite">
                <div className="meta">
                  <KindBadge kind={current.kind} />
                  <span>{current.theme}</span>
                  <span>{current.difficulty}</span>
                  <span className="ref">{current.ref}</span>
                  <CheckBadge state={current.check} summary={current.checkSummary} />
                </div>
                <h2 className="idea-q">{current.question}</h2>
                {current.qualifier && <div className="muted">Measured {current.qualifier.replace(/^by /i, 'by ')}</div>}
                {current.kind === 'rank' ? (
                  <ol className="five">
                    {(current.five ?? []).map((f, i) => (
                      <li key={f.name}><b>{i + 1}</b>{f.name}{f.value && <span className="muted">{f.value}{current.unit ? ` ${current.unit}` : ''}</span>}</li>
                    ))}
                  </ol>
                ) : (
                  <div>
                    <div className="big-answer">{fmt(current.value)} {current.unit}</div>
                    <div className="muted">Slider from {fmt(current.min)} to {fmt(current.max)}</div>
                  </div>
                )}
                {current.checkSummary && <p className="hook">Fact check: {current.checkSummary}</p>}
                {current.source && <div className="muted" style={{ fontSize: 12.5 }}>Source: {current.source}{current.asOf ? ` (${current.asOf})` : ''}</div>}
              </article>
              <div className="decide">
                <button type="button" className="btn big no" onClick={() => decide('no')}>No <span className="kbd">N</span></button>
                <button type="button" className="btn big primary" onClick={() => decide('yes')}>Yes <span className="kbd">Y</span></button>
              </div>
              <div className="row">
                <button type="button" className="btn ghost small" onClick={undoLast} disabled={!undo.length}>Undo last <span className="kbd">U</span></button>
                <button type="button" className="btn ghost small" onClick={() => openPrompt(current.ref)}>Edit first <span className="kbd">E</span></button>
              </div>
            </>
          ) : (
            <div className="panel empty" style={{ width: 'min(640px, 100%)' }}>
              <h2>All caught up</h2>
              <p>{kind || theme ? 'Nothing left in this filter.' : 'Every unplayed prompt has a yes or a no.'}</p>
            </div>
          )}
        </div>
      )}

      {tab !== 'pending' && (
        <div className="list">
          {!listed.length && <div className="panel empty"><h2>Nothing here yet</h2><p>Prompts land here as you review them.</p></div>}
          {listed.map((p) => (
            <div key={p.ref} className="list-row panel">
              <div>
                <div className="meta" style={{ marginBottom: 6 }}>
                  <KindBadge kind={p.kind} /><span>{p.theme}</span><span className="ref">{p.ref}</span>
                  <CheckBadge state={p.check} summary={p.checkSummary} />
                </div>
                <h3>{p.question}</h3>
                <div className="muted">{answerText({ kind: p.kind, answer: p.answer })}</div>
              </div>
              <div className="actions">
                <button type="button" className="btn small" onClick={() => save(p.ref, tab === 'yes' ? 'no' : 'yes')}>{tab === 'yes' ? 'Leave out' : 'Put in pool'}</button>
                <button type="button" className="btn small ghost" onClick={() => save(p.ref, 'pending')}>Back to review</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
