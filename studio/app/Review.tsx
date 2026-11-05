import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, answerText, THEMES, type Idea, type IdeaStatus, type Job, type Summary } from './api';
import { CheckBadge, KindBadge, StatusBadge, useToast } from './ui';

/** The line from idea to schedule: Inbox (unreviewed), Approved (kept, to write up), Ready (sourced prompts to drag into days). */
type Stage = 'inbox' | 'approved' | 'ready' | 'passed';
type Undo = { id: string; status: IdeaStatus; note?: string };
type Step = { step: 'WRITING' | 'FIXING' | 'CHECKING' | 'READY' | 'FAILED'; text: string };

/** A stable mix, so neighbouring ideas come from different writers rather than one lens in a row. */
const mix = (id: string) => {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** Where each idea in a write-up job has got to, from the job's own lines. */
function stepsOf(job: Job | null): Map<string, Step> {
  const steps = new Map<string, Step>();
  for (const line of job?.lines ?? []) {
    const m = /^\[(.+?)\] (WRITING|FIXING|CHECKING|READY|FAILED)\s?(.*)$/.exec(line);
    if (m) steps.set(m[1]!, { step: m[2] as Step['step'], text: m[3] ?? '' });
  }
  return steps;
}

export function Review({ onCounts, openPrompt, version }: {
  onCounts: () => void;
  openPrompt: (ref: string) => void;
  version: number;
}) {
  const toast = useToast();
  const [stage, setStage] = useState<Stage>(() => (sessionStorage.getItem('studio-stage') as Stage) || 'inbox');
  useEffect(() => { sessionStorage.setItem('studio-stage', stage); }, [stage]);
  const [ideas, setIdeas] = useState<Idea[] | null>(null);
  const [ready, setReady] = useState<Summary[] | null>(null);
  const [job, setJob] = useState<Job | null>(null);

  const loadIdeas = useCallback(() => api<Idea[]>('GET', '/api/ideas').then(setIdeas).catch((e) => toast({ text: e.message, tone: 'bad' })), [toast]);
  const loadReady = useCallback(() => api<Summary[]>('GET', '/api/pool').then(setReady).catch((e) => toast({ text: e.message, tone: 'bad' })), [toast]);
  useEffect(() => { loadIdeas(); }, [loadIdeas]);
  useEffect(() => { loadReady(); }, [loadReady, version]);
  // Pick up a write-up that is still running from before this page opened.
  useEffect(() => { api<{ job: Job | null }>('GET', '/api/jobs/latest/writeup').then((r) => setJob(r.job)).catch(() => {}); }, []);

  // Follow a running write-up, refreshing the lists as ideas reach Ready.
  const seen = useRef(0);
  useEffect(() => {
    if (!job || job.done) return;
    const timer = window.setTimeout(async () => {
      const next = await api<Job>('GET', `/api/jobs/${job.id}`).catch(() => null);
      if (!next) return;
      const landed = next.lines.filter((l) => / (READY|FAILED) /.test(l)).length;
      if (landed !== seen.current || next.done) {
        seen.current = landed;
        loadIdeas();
        loadReady();
        onCounts();
      }
      setJob(next);
      if (next.done) toast({ text: next.lines.filter((l) => l.trim()).at(-1) ?? 'Write-up finished.', tone: next.ok ? undefined : 'bad' });
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [job, loadIdeas, loadReady, onCounts, toast]);

  const save = useCallback(async (id: string, fields: Partial<Idea>) => {
    setIdeas((list) => list?.map((i) => (i.id === id ? { ...i, ...fields } : i)) ?? null);
    try {
      await api('PATCH', `/api/ideas/${id}`, fields);
      onCounts();
    } catch (e) {
      toast({ text: `Not saved: ${(e as Error).message}`, tone: 'bad' });
      loadIdeas();
    }
  }, [onCounts, toast, loadIdeas]);

  const writeUp = async (ids: string[]) => {
    try {
      seen.current = 0;
      setJob(await api<Job>('POST', '/api/writeup', { ids }));
      toast({ text: `Writing up ${ids.length} idea${ids.length === 1 ? '' : 's'}. Each takes a few minutes: research, then a fact check.` });
    } catch (e) {
      toast({ text: (e as Error).message, tone: 'bad' });
    }
  };

  const count = (s: IdeaStatus) => (ideas ?? []).filter((i) => i.status === s).length;
  const stages: [Stage, string, number | string][] = [
    ['inbox', 'Inbox', count('new')],
    ['approved', 'Approved', count('keep')],
    ['ready', 'Ready', ready?.length ?? ''],
    ['passed', 'Passed', count('nope')],
  ];

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Review</h1>
          <p>Inbox: say yes or no to each idea. Approved: pick ideas and write them up as sourced, fact-checked prompts. Ready: drag them into days on the Week page.</p>
        </div>
      </div>
      <div className="tabs" role="tablist" aria-label="Stage" style={{ marginBottom: 16 }}>
        {stages.map(([id, label, n], i) => (
          <button key={id} type="button" role="tab" className="tab" aria-selected={stage === id} onClick={() => setStage(id)}>
            {i < 3 ? `${i + 1}. ` : ''}{label}<span className="count">{n}</span>
          </button>
        ))}
      </div>
      {!ideas ? <p className="muted">Loading</p>
        : stage === 'inbox' ? <Inbox ideas={ideas} save={save} />
          : stage === 'approved' ? <Approved ideas={ideas} save={save} job={job} writeUp={writeUp} onAdded={(idea) => { setIdeas((l) => [...(l ?? []), idea]); onCounts(); }} />
            : stage === 'ready' ? <Ready ready={ready} openPrompt={openPrompt} />
              : <Passed ideas={ideas} save={save} />}
    </div>
  );
}

function Filters({ kind, setKind, theme, setTheme }: { kind: string; setKind: (k: string) => void; theme: string; setTheme: (t: string) => void }) {
  return (
    <>
      <select className="input" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind">
        <option value="">All kinds</option><option value="rank">Rank</option><option value="estimate">Estimate</option><option value="raw">Your ideas</option>
      </select>
      <select className="input" value={theme} onChange={(e) => setTheme(e.target.value)} aria-label="Theme">
        <option value="">All themes</option>{THEMES.map((t) => <option key={t} value={t}>{t[0]!.toUpperCase() + t.slice(1)}</option>)}
      </select>
    </>
  );
}

function IdeaBody({ idea }: { idea: Idea }) {
  return (
    <>
      {idea.five ? (
        <ol className="five">{idea.five.map((n, i) => <li key={`${i}-${n}`}><b>{i + 1}</b>{n}</li>)}</ol>
      ) : idea.answer ? (
        <div className="big-answer">{idea.answer}</div>
      ) : null}
      {idea.hook && <p className="hook">{idea.hook}</p>}
    </>
  );
}

/** 1. Every idea nobody has said yes or no to, one at a time. */
function Inbox({ ideas, save }: { ideas: Idea[]; save: (id: string, fields: Partial<Idea>) => void }) {
  const [kind, setKind] = useState('');
  const [theme, setTheme] = useState('');
  const [undo, setUndo] = useState<Undo[]>([]);
  const [noting, setNoting] = useState(false);
  const [note, setNote] = useState('');
  const queue = useMemo(() => ideas.filter((i) => i.status === 'new' && (!kind || i.kind === kind) && (!theme || i.theme === theme))
    .sort((a, b) => mix(a.id) - mix(b.id)), [ideas, kind, theme]);
  const current = queue[0];
  const decided = ideas.length - ideas.filter((i) => i.status === 'new').length;

  const decide = useCallback((status: IdeaStatus, withNote?: string) => {
    if (!current) return;
    setUndo((u) => [...u.slice(-49), { id: current.id, status: current.status, ...(current.note && { note: current.note }) }]);
    save(current.id, { status, ...(withNote?.trim() && { note: withNote.trim() }) });
    setNoting(false);
    setNote('');
  }, [current, save]);

  const undoLast = useCallback(() => {
    const last = undo.at(-1);
    if (!last) return;
    setUndo((u) => u.slice(0, -1));
    save(last.id, { status: last.status, note: last.note ?? '' });
  }, [undo, save]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (document.querySelector('.drawer, .dialog')) return;
      if ((e.metaKey || e.ctrlKey) && e.key === 'z') { e.preventDefault(); undoLast(); return; }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'y' || e.key === 'ArrowRight') decide('keep');
      else if (k === 'n' || e.key === 'ArrowLeft') decide('nope');
      else if (k === 't') { e.preventDefault(); setNoting(true); }
      else if (k === 'u') undoLast();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [decide, undoLast]);

  return (
    <div className="review">
      <div className="row" style={{ alignSelf: 'stretch', justifyContent: 'flex-end' }}><Filters kind={kind} setKind={setKind} theme={theme} setTheme={setTheme} /></div>
      <div className="progress">
        <div className="row" style={{ justifyContent: 'space-between' }}>
          <span>{decided} of {ideas.length} reviewed</span>
          <span>{queue.length} left{kind || theme ? ' in this filter' : ''}</span>
        </div>
        <div className="bar"><i style={{ width: `${(decided / Math.max(1, ideas.length)) * 100}%` }} /></div>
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
            <IdeaBody idea={current} />
          </article>
          {noting ? (
            <form className="panel" style={{ width: 'min(640px, 100%)', padding: 12, display: 'grid', gap: 8 }} onSubmit={(e) => { e.preventDefault(); decide('keep', note); }}>
              <textarea
                className="input"
                autoFocus
                style={{ minHeight: 60 }}
                placeholder="What to change in the write-up, e.g. make it top 5 by revenue"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); decide('keep', note); }
                  if (e.key === 'Escape') { setNoting(false); setNote(''); }
                }}
              />
              <div className="row" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn ghost small" onClick={() => { setNoting(false); setNote(''); }}>Cancel</button>
                <button type="submit" className="btn primary small">Yes, with this note <span className="kbd">Enter</span></button>
              </div>
            </form>
          ) : (
            <div className="decide">
              <button type="button" className="btn big no" onClick={() => decide('nope')}>No <span className="kbd">N</span></button>
              <button type="button" className="btn big" onClick={() => setNoting(true)}>Yes, with a note <span className="kbd">T</span></button>
              <button type="button" className="btn big primary" onClick={() => decide('keep')}>Yes <span className="kbd">Y</span></button>
            </div>
          )}
          <button type="button" className="btn ghost small" onClick={undoLast} disabled={!undo.length}>Undo last <span className="kbd">U</span></button>
        </>
      ) : (
        <div className="panel empty" style={{ width: 'min(640px, 100%)' }}>
          <h2>Inbox empty</h2>
          <p>{kind || theme ? 'Nothing left in this filter.' : 'Ask Claude for more ideas.'}</p>
        </div>
      )}
    </div>
  );
}

const STEP_LABEL: Record<Step['step'], [string, string]> = {
  WRITING: ['accent', 'Researching'],
  FIXING: ['warn', 'Fixing'],
  CHECKING: ['accent', 'Fact-checking'],
  READY: ['good', 'In Ready'],
  FAILED: ['bad', 'Write-up failed'],
};

/** 2. Kept ideas, waiting to be written up as real prompts. */
function Approved({ ideas, save, job, writeUp, onAdded }: {
  ideas: Idea[];
  save: (id: string, fields: Partial<Idea>) => void;
  job: Job | null;
  writeUp: (ids: string[]) => void;
  onAdded: (idea: Idea) => void;
}) {
  const toast = useToast();
  const [kind, setKind] = useState('');
  const [theme, setTheme] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [draft, setDraft] = useState('');
  const steps = stepsOf(job);
  const running = job !== null && !job.done;
  const listed = ideas.filter((i) => i.status === 'keep' && (!kind || i.kind === kind) && (!theme || i.theme === theme));
  const inJob = (id: string) => running && steps.has(id) && !['READY', 'FAILED'].includes(steps.get(id)!.step);
  const waiting = running ? (job?.args ?? []).filter((a) => !a.startsWith('--') && !/^\d+$/.test(a) && !steps.has(a)) : [];
  const choosable = listed.filter((i) => !inJob(i.id) && !waiting.includes(i.id));
  const chosen = [...picked].filter((id) => choosable.some((i) => i.id === id));
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const counts = { rank: chosen.filter((id) => ideas.find((i) => i.id === id)?.kind === 'rank').length, estimate: chosen.filter((id) => ideas.find((i) => i.id === id)?.kind === 'estimate').length };

  const addIdea = async () => {
    if (!draft.trim()) return;
    try {
      onAdded(await api<Idea>('POST', '/api/ideas', { q: draft }));
      setDraft('');
      toast({ text: 'Added to Approved.' });
    } catch (e) {
      toast({ text: (e as Error).message, tone: 'bad' });
    }
  };

  return (
    <div className="list">
      <div className="panel row" style={{ padding: 12, justifyContent: 'space-between' }}>
        <div className="row">
          <button type="button" className="btn small ghost" onClick={() => setPicked(chosen.length === choosable.length ? new Set() : new Set(choosable.map((i) => i.id)))} disabled={!choosable.length}>
            {chosen.length && chosen.length === choosable.length ? 'Select none' : `Select all ${choosable.length}`}
          </button>
          <span className="muted">{chosen.length ? `${chosen.length} picked: ${counts.rank} rank, ${counts.estimate} estimate. A day takes 3 and 4.` : 'Pick ideas to write up.'}</span>
        </div>
        <div className="row">
          <Filters kind={kind} setKind={setKind} theme={theme} setTheme={setTheme} />
          <button
            type="button"
            className="btn primary"
            disabled={!chosen.length || running}
            title={running ? 'A write-up is running. Wait for it to finish.' : 'Claude researches sources, writes each prompt and fact-checks it'}
            onClick={() => { writeUp(chosen); setPicked(new Set()); }}
          >
            {running ? 'Writing up...' : `Write up${chosen.length ? ` (${chosen.length})` : ''}`}
          </button>
        </div>
      </div>
      {running && (
        <div className="notice info">
          {(() => { const n = (job?.args ?? []).filter((a) => !a.startsWith('--') && !/^\d+$/.test(a)).length; return n === 1 ? 'Writing up 1 idea.' : `Writing up ${n} ideas, three at a time.`; })()} Each takes a few minutes: web research, then a fact check. Finished ones move to Ready.
        </div>
      )}
      <form className="panel row" style={{ padding: 12 }} onSubmit={(e) => { e.preventDefault(); addIdea(); }}>
        <input className="input" style={{ flex: 1 }} placeholder="Add an idea of your own" value={draft} onChange={(e) => setDraft(e.target.value)} />
        <button type="submit" className="btn" disabled={!draft.trim()}>Add</button>
      </form>
      {!listed.length && <div className="panel empty"><h2>Nothing approved</h2><p>Say yes to ideas in the Inbox and they land here.</p></div>}
      {listed.map((i) => {
        const step = steps.get(i.id) ?? (waiting.includes(i.id) ? { step: 'WRITING' as const, text: 'Waiting its turn' } : undefined);
        const busy = inJob(i.id) || waiting.includes(i.id);
        return (
          <div key={i.id} className="list-row panel" style={{ gridTemplateColumns: 'auto 1fr auto' }}>
            <input type="checkbox" aria-label={`Pick ${i.q}`} checked={picked.has(i.id) && !busy} disabled={busy} onChange={() => toggle(i.id)} style={{ marginTop: 4 }} />
            <div>
              <div className="meta" style={{ marginBottom: 6 }}>
                <KindBadge kind={i.kind} />
                {i.theme && <span>{i.theme}</span>}
                {i.difficulty && <span>{i.difficulty}</span>}
                {i.shaky && <span className="badge warn">Unverified facts</span>}
                {step && <span className={`badge ${STEP_LABEL[step.step][0]}`} title={step.text}>{STEP_LABEL[step.step][1]}</span>}
              </div>
              <h3>{i.q}</h3>
              <div className="muted">{answerText(i)}</div>
              {step?.step === 'FAILED' && <div className="notice bad" style={{ marginTop: 8 }}>{step.text}</div>}
              <textarea
                className="input"
                style={{ marginTop: 10, width: '100%', minHeight: 44 }}
                placeholder="Note for the write-up (what to change, why you like it)"
                defaultValue={i.note ?? ''}
                disabled={busy}
                onBlur={(e) => { if ((i.note ?? '') !== e.target.value.trim()) save(i.id, { note: e.target.value.trim() }); }}
              />
            </div>
            <div className="actions">
              <button type="button" className="btn small" disabled={busy} onClick={() => save(i.id, { status: 'nope' })}>Pass</button>
              <button type="button" className="btn small ghost" disabled={busy} onClick={() => save(i.id, { status: 'new' })}>Back to inbox</button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** How far Ready goes: whole days of 3 rank and 4 estimate prompts, and what is short. */
function Health({ ready }: { ready: Summary[] }) {
  const ranks = ready.filter((p) => p.kind === 'rank').length;
  const estimates = ready.length - ranks;
  const days = Math.min(Math.floor(ranks / 3), Math.floor(estimates / 4));
  const needRanks = (days + 1) * 3 - ranks;
  const needEstimates = (days + 1) * 4 - estimates;
  const verified = ready.filter((p) => p.check === 'pass').length;
  const easy = ready.filter((p) => p.difficulty === 'easy').length;
  const group = (themes: string[]) => ready.filter((p) => themes.includes(p.theme)).length;
  const groups: [string, number][] = [
    ['Fun (culture, sports, everyday)', group(['culture', 'sports', 'everyday'])],
    ['Science (space, science, nature, body)', group(['space', 'science', 'nature', 'body'])],
    ['World (history, geography, records)', group(['history', 'geography', 'records'])],
  ];
  return (
    <div className="panel" style={{ padding: 14, display: 'grid', gap: 8 }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <strong>{days === 0 ? 'Not a full day yet' : `Enough for ${days} full day${days === 1 ? '' : 's'}`}</strong>
        <span className="muted">{ranks} rank, {estimates} estimate. {verified} of {ready.length} verified.</span>
      </div>
      <div className="muted" style={{ fontSize: 13 }}>
        For {days === 0 ? 'a first' : 'one more'} day: {[needRanks > 0 && `${needRanks} more rank`, needEstimates > 0 && `${needEstimates} more estimate${needEstimates === 1 ? '' : 's'}`].filter(Boolean).join(' and ') || 'nothing more'}.
        {' '}Each day wants something fun, some science, some world, and at least one easy prompt ({easy} easy in Ready).
      </div>
      <div className="row">
        {groups.map(([label, n]) => <span key={label} className={`badge ${n ? '' : 'warn'}`}>{label}: {n}</span>)}
      </div>
    </div>
  );
}

/** 3. Written, sourced prompts: drag them into days on the Week page. */
function Ready({ ready, openPrompt }: { ready: Summary[] | null; openPrompt: (ref: string) => void }) {
  if (!ready) return <p className="muted">Loading</p>;
  return (
    <div className="list">
      <Health ready={ready} />
      <div className="notice info">Open a prompt to edit it. Drag prompts into days from the Ready panel on the Week page. A deploy only takes prompts that pass their fact check.</div>
      {!ready.length && <div className="panel empty"><h2>Nothing ready</h2><p>Write up ideas from Approved and they land here.</p></div>}
      {ready.map((p) => (
        <div key={p.ref} className="list-row panel click" role="button" tabIndex={0} onClick={() => openPrompt(p.ref)} onKeyDown={(e) => { if (e.key === 'Enter') openPrompt(p.ref); }}>
          <div>
            <div className="meta" style={{ marginBottom: 6 }}>
              <KindBadge kind={p.kind} /><span>{p.theme}</span><span>{p.difficulty}</span><span className="ref">{p.ref}</span>
              <CheckBadge state={p.check} summary={p.checkSummary} />
            </div>
            <h3>{p.question}</h3>
            <div className="muted">{answerText(p)}</div>
            {p.source && <div className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>Source: {p.source}{p.asOf ? ` (${p.asOf})` : ''}</div>}
            {p.checkSummary && <div style={{ fontSize: 12.5, marginTop: 4 }}>Fact check: {p.checkSummary}</div>}
            {!!p.checkSources?.length && (
              <div className="row" style={{ fontSize: 12, marginTop: 4, gap: 10 }}>
                {p.checkSources.slice(0, 4).map((u) => (
                  <a key={u} href={u} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} style={{ overflowWrap: 'anywhere' }}>{u.replace(/^https?:\/\/(www\.)?/, '').slice(0, 48)}</a>
                ))}
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function Passed({ ideas, save }: { ideas: Idea[]; save: (id: string, fields: Partial<Idea>) => void }) {
  const listed = ideas.filter((i) => i.status === 'nope');
  return (
    <div className="list">
      {!listed.length && <div className="panel empty"><h2>Nothing passed</h2><p>Ideas you say no to land here.</p></div>}
      {listed.map((i) => (
        <div key={i.id} className="list-row panel">
          <div>
            <div className="meta" style={{ marginBottom: 6 }}>
              <KindBadge kind={i.kind} />{i.theme && <span>{i.theme}</span>}{i.status === 'promoted' && <StatusBadge status="written" />}
            </div>
            <h3>{i.q}</h3>
            <div className="muted">{answerText(i)}</div>
          </div>
          <div className="actions">
            <button type="button" className="btn small" onClick={() => save(i.id, { status: 'keep' })}>Approve</button>
            <button type="button" className="btn small ghost" onClick={() => save(i.id, { status: 'new' })}>Back to inbox</button>
          </div>
        </div>
      ))}
    </div>
  );
}
