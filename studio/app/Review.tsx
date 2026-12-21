import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, answerText, shortDate, THEMES, type Idea, type IdeaStatus, type Overview, type Summary, type UsageRow, type UsageSum, type UsageTotals, type WriterState, type WriteStep } from './api';
import { formatSeconds, formatTokens, formatUsd, writeEstimate } from './format';
import { daySlots, pickLimit } from './slots';
import { needText } from './status';
import { FAILURE_GROUPS, failureGroup, plainFailure, type FailureGroup } from './failures';
import { activate, CheckBadge, DaySlots, KindBadge, useAsk, useToast } from './ui';
import { spreadOrder } from './order';
import { listTurns } from './turns';
import { mulberry32 } from '../../src/game/random';

/** The site a source link points at, without www. */
const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };
import { listQuestion } from '../../scripts/according.mjs';

/**
 * The one job left to the editor: say yes or no to ideas. Every yes is
 * researched, written, fact-checked and put on the next open day by itself
 * (the server's write-up queue), so this page is the pile, what is being
 * written, and what came of it.
 */
type Tab = 'ideas' | 'ready';
type Undo = { id: string; status: IdeaStatus };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function Review({ overview, writer, refreshWriter, onCounts, openPrompt, version }: {
  overview: Overview;
  writer: WriterState | null;
  refreshWriter: () => void;
  onCounts: () => void;
  openPrompt: (ref: string) => void;
  /** Bumped when a write-up lands or a prompt changes, so the lists reload. */
  version: number;
}) {
  const toast = useToast();
  const [tab, setTab] = useState<Tab>(() => (sessionStorage.getItem('studio-stage') === 'ready' ? 'ready' : 'ideas'));
  useEffect(() => { sessionStorage.setItem('studio-stage', tab); }, [tab]);
  const [ideas, setIdeas] = useState<Idea[] | null>(null);
  const [ready, setReady] = useState<Summary[] | null>(null);
  // A list read before a yes or no must not arrive after it and undo it on screen.
  const ideasTurns = useRef(listTurns()).current;
  const loadIdeas = useCallback((): Promise<void> => {
    const take = ideasTurns.read();
    return api<Idea[]>('GET', '/api/ideas').then((list) => {
      const what = take();
      if (what === 'use') setIdeas(list);
      if (what === 'again') return loadIdeas();
    }).catch((e) => toast({ text: e.message, tone: 'bad' }));
  }, [toast, ideasTurns]);
  const loadReady = useCallback(() => api<Summary[]>('GET', '/api/pool').then(setReady).catch((e) => toast({ text: e.message, tone: 'bad' })), [toast]);
  useEffect(() => { loadIdeas(); loadReady(); }, [loadIdeas, loadReady, version]);
  // Claude may refill the pile while the window is in the background.
  useEffect(() => {
    const onFocus = () => { loadIdeas(); loadReady(); };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [loadIdeas, loadReady]);

  const save = useCallback(async (id: string, status: IdeaStatus) => {
    const saved = ideasTurns.change();
    setIdeas((list) => list?.map((i) => (i.id === id ? { ...i, status, failed: undefined } : i)) ?? null);
    let ok = true;
    try {
      await api('PATCH', `/api/ideas/${id}`, { status });
      onCounts();
      refreshWriter();
    } catch (e) {
      ok = false;
      toast({ text: `Not saved: ${(e as Error).message}`, tone: 'bad' });
    }
    // Reads the list again after a save that failed, or when a read was dropped for this decision.
    if (saved(ok)) loadIdeas();
  }, [onCounts, refreshWriter, toast, loadIdeas, ideasTurns]);

  const inbox = (ideas ?? []).filter((i) => i.status === 'new').length;
  // The Queue's ticks, kept here so Pick a day for me can tick what it picks.
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const reloadIdeas = () => { loadIdeas(); onCounts(); };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Ideas</h1>
          <p>Say yes or no. Yeses wait in the Queue until you write them up.</p>
        </div>
        <div className="tabs" role="tablist" aria-label="View">
          <button type="button" role="tab" className="tab" aria-selected={tab === 'ideas'} onClick={() => setTab('ideas')}>Ideas<span className="count">{ideas ? inbox : ''}</span></button>
          <button type="button" role="tab" className="tab" aria-selected={tab === 'ready'} onClick={() => setTab('ready')}>Ready<span className="count">{ready?.length ?? ''}</span></button>
        </div>
      </div>
      {!ideas ? <p className="muted">Loading</p>
        : tab === 'ready' ? <Ready ready={ready} openPrompt={openPrompt} />
          : (
            <div className="ideas">
              <Inbox ideas={ideas} save={save} overview={overview} writer={writer} />
              <div className="ideas-side">
                <QueuePanel ideas={ideas} writer={writer} selected={selected} setSelected={setSelected} save={save} refreshWriter={refreshWriter} reload={reloadIdeas} />
                <NextDay overview={overview} ideas={ideas} writer={writer} onPicked={(ids) => { setSelected(new Set(ids)); reloadIdeas(); refreshWriter(); }} />
                <Writing ideas={ideas} ready={ready ?? []} writer={writer} save={save} refreshWriter={refreshWriter} reload={reloadIdeas} openPrompt={openPrompt} />
              </div>
            </div>
          )}
    </div>
  );
}

/** Ideas being written, by kind, counting the ones still waiting their turn. */
function inflight(ideas: Idea[], writer: WriterState | null) {
  const ids = new Set([...(writer?.active.map((a) => a.id) ?? []), ...(writer?.waiting ?? [])]);
  const coming = ideas.filter((i) => ids.has(i.id) || (i.status === 'keep' && !i.failed));
  return { rank: coming.filter((i) => i.kind === 'rank').length, estimate: coming.filter((i) => i.kind === 'estimate').length, total: coming.length };
}

/** Which kind the next open day is shorter of, once the ideas being written are counted. */
function shortKind(overview: Overview, ideas: Idea[], writer: WriterState | null): 'rank' | 'estimate' | null {
  const next = overview.next;
  if (!next) return null;
  const coming = inflight(ideas, writer);
  const rank = (next.needRanks - overview.rates.rank * coming.rank) / 3;
  const estimate = (next.needEstimates - overview.rates.estimate * coming.estimate) / 4;
  if (rank <= 0 && estimate <= 0) return null;
  return rank >= estimate ? 'rank' : 'estimate';
}

/** The next day with nothing on it, what it still needs, and a way to have the Studio choose. */
function NextDay({ overview, ideas, writer, onPicked }: { overview: Overview; ideas: Idea[]; writer: WriterState | null; onPicked: (ids: string[]) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const next = overview.next;
  const coming = inflight(ideas, writer);
  const filled = overview.days.filter((d) => !d.today && d.refs.length === 7).length;
  const ahead = overview.days.filter((d) => !d.today).length;

  const pick = async () => {
    setBusy(true);
    try {
      const { picked } = await api<{ picked: Idea[] }>('POST', '/api/ideas/pick');
      const ranks = picked.filter((i) => i.kind === 'rank').length;
      toast({
        text: picked.length
          ? `Said yes to ${plural(picked.length, 'idea')} for you (${ranks} rank, ${picked.length - ranks} estimate) and ticked them in the Queue. Press Write up to start.`
          : 'The Queue and Ready already cover the next day.',
      });
      onPicked(picked.map((i) => i.id));
    } catch (e) {
      toast({ text: (e as Error).message, tone: 'bad' });
    } finally {
      setBusy(false);
    }
  };

  // Verified prompts Ready holds for the day, and the picked ideas being written now, by kind.
  const held = next ? [...Array<{ kind: string }>(next.ranks).fill({ kind: 'rank' }), ...Array<{ kind: string }>(next.estimates).fill({ kind: 'estimate' })] : [];
  const writingIds = new Set([...(writer?.active.map((a) => a.id) ?? []), ...(writer?.waiting ?? [])]);
  const writingNow = ideas.filter((i) => writingIds.has(i.id));
  const slots = daySlots(held, { rank: writingNow.filter((i) => i.kind === 'rank').length, estimate: writingNow.filter((i) => i.kind === 'estimate').length });
  const pct = (r: number) => `${Math.round(r * 100)}%`;
  return (
    <section className="panel side-panel" aria-label="Next open day">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <strong>{next ? `Next open day: ${shortDate(next.date)}` : 'The week is full'}</strong>
        <span className="muted" style={{ fontSize: 12.5 }}>{filled} of {ahead} days ahead filled</span>
      </div>
      {next && <DaySlots slots={slots} />}
      {!next ? <span className="muted">Every day in the week ahead has its 7 prompts. More yeses go to the days after.</span>
        : next.needRanks || next.needEstimates ? <span>Needs {needText({ prompts: held })}.</span>
          : next.gaps.length ? <span>Ready has enough prompts for it, but not a good mix yet. It needs {next.gaps.join(', ')}.</span>
            : <span>Has enough verified prompts; it fills when the next write-up lands.</span>}
      {next && (
        <span className="muted">
          {coming.total > 0 && `${plural(coming.total, 'yes', 'yeses')} in the queue or being written (${coming.rank} rank, ${coming.estimate} estimate). `}
          About {pct(overview.rates.rank)} of rank and {pct(overview.rates.estimate)} of estimate write-ups pass.
        </span>
      )}
      <div className="row">
        <button type="button" className="btn" onClick={pick} disabled={busy || !next} title="The Studio says yes to enough ideas for one more day, on the themes Ready is short of">
          {busy ? 'Picking' : 'Pick a day for me'}
        </button>
        <span className="muted" style={{ fontSize: 12.5 }}>Up to {pickLimit(overview.rates)} ideas at a time.</span>
      </div>
    </section>
  );
}

function Filters({ kind, setKind, theme, setTheme }: { kind: string; setKind: (k: string) => void; theme: string; setTheme: (t: string) => void }) {
  return (
    <>
      <select className="input" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind">
        <option value="">All kinds</option><option value="rank">Rank</option><option value="estimate">Estimate</option>
      </select>
      <select className="input" value={theme} onChange={(e) => setTheme(e.target.value)} aria-label="Theme">
        <option value="">All themes</option>{THEMES.map((t) => <option key={t} value={t}>{t[0]!.toUpperCase() + t.slice(1)}</option>)}
      </select>
    </>
  );
}

/**
 * Every idea nobody has said yes or no to, one at a time, in a shuffled order
 * that keeps ideas from the same lens, theme or source apart. The kind the
 * next day is short of comes first.
 */
function Inbox({ ideas, save, overview, writer }: {
  ideas: Idea[];
  save: (id: string, status: IdeaStatus) => void;
  overview: Overview;
  writer: WriterState | null;
}) {
  const [kind, setKind] = useState('');
  const [theme, setTheme] = useState('');
  const [undo, setUndo] = useState<Undo[]>([]);
  const [currentId, setCurrentId] = useState<string | null>(null);
  // A new shuffle each time the page opens; the order holds still while it stays open.
  const [seed] = useState(() => Math.floor(Math.random() * 2 ** 32));
  const prefer = kind ? null : shortKind(overview, ideas, writer);
  const queue = useMemo(() => {
    // The cards just decided, so the next one is unlike them too.
    const shown = undo.slice(-2).flatMap((u) => ideas.filter((i) => i.id === u.id));
    const left = ideas.filter((i) => i.status === 'new' && (!kind || i.kind === kind) && (!theme || i.theme === theme));
    return spreadOrder(left, mulberry32(seed), { first: prefer ? (i) => i.kind === prefer : undefined, after: shown });
  }, [ideas, kind, theme, prefer, seed, undo]);
  // The card on screen stays put while the queue reorders behind it.
  const current = queue.find((i) => i.id === currentId) ?? queue[0];
  useEffect(() => { if (current && current.id !== currentId) setCurrentId(current.id); }, [current, currentId]);
  const decided = ideas.length - ideas.filter((i) => i.status === 'new').length;

  const decide = useCallback((status: IdeaStatus) => {
    if (!current) return;
    setUndo((u) => [...u.slice(-49), { id: current.id, status: current.status }]);
    setCurrentId(null);
    save(current.id, status);
  }, [current, save]);

  const undoLast = useCallback(() => {
    const last = undo.at(-1);
    if (!last) return;
    setUndo((u) => u.slice(0, -1));
    setCurrentId(last.id);
    save(last.id, last.status);
  }, [undo, save]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // A held key decides one idea, not one for each repeat.
      if (e.repeat) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (document.querySelector('.drawer, .dialog')) return;
      if ((e.metaKey || e.ctrlKey) && e.key === 'z') { e.preventDefault(); undoLast(); return; }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'y' || e.key === 'ArrowRight') decide('keep');
      else if (k === 'n' || e.key === 'ArrowLeft') decide('nope');
      else if (k === 'u') undoLast();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [decide, undoLast]);

  return (
    <div className="review">
      <div className="row" style={{ alignSelf: 'stretch', justifyContent: 'space-between' }}>
        <span className="muted" style={{ fontSize: 12.5 }}>{prefer ? `Showing ${prefer} ideas first: the next day is shorter of them.` : ''}</span>
        <div className="row"><Filters kind={kind} setKind={setKind} theme={theme} setTheme={setTheme} /></div>
      </div>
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
            </div>
            <h2 className="idea-q">{current.q}</h2>
          </article>
          <div className="decide">
            <button type="button" className="btn big no" onClick={() => decide('nope')}>No <span className="kbd">N</span></button>
            <button type="button" className="btn big primary" onClick={() => decide('keep')}>Yes <span className="kbd">Y</span></button>
          </div>
          <button type="button" className="btn ghost small" onClick={undoLast} disabled={!undo.length}>Undo last <span className="kbd">U</span></button>
        </>
      ) : (
        <div className="panel empty" style={{ width: 'min(640px, 100%)' }}>
          <h2>No ideas left</h2>
          <p>{kind || theme ? 'Nothing left in this filter.' : 'Ask Claude for more ideas.'}</p>
        </div>
      )}
    </div>
  );
}

const STEP_LABEL: Record<WriteStep, [string, string]> = {
  WRITING: ['accent', 'Researching'],
  FIXING: ['warn', 'Fixing'],
  CHECKING: ['accent', 'Fact-checking'],
  READY: ['good', 'Ready'],
  FAILED: ['bad', 'Failed'],
};

const modelName = (id: string) => id.charAt(0).toUpperCase() + id.slice(1);
const RUN_STEP: Record<UsageRow['step'], string> = { write: 'Write', fix: 'Fix', check: 'Fact check' };

/**
 * The yeses waiting to be written. Nothing here is written until the editor
 * ticks it and presses Write up: each write-up costs Claude usage, so the
 * button says roughly how much.
 */
function QueuePanel({ ideas, writer, selected, setSelected, save, refreshWriter, reload }: {
  ideas: Idea[];
  writer: WriterState | null;
  selected: ReadonlySet<string>;
  setSelected: (s: ReadonlySet<string>) => void;
  save: (id: string, status: IdeaStatus) => void;
  refreshWriter: () => void;
  reload: () => void;
}) {
  const toast = useToast();
  const [draft, setDraft] = useState('');
  const busyIds = new Set([...(writer?.active.map((a) => a.id) ?? []), ...(writer?.waiting ?? [])]);
  const queue = ideas.filter((i) => i.status === 'keep' && !i.failed && !busyIds.has(i.id)).sort((a, b) => (a.decidedAt ?? 0) - (b.decidedAt ?? 0));
  const chosen = queue.filter((i) => selected.has(i.id));
  const allChosen = queue.length > 0 && chosen.length === queue.length;
  const estimate = writeEstimate(chosen.length, writer?.usage?.tokensPerPuzzle ?? null);

  const toggle = (id: string) => {
    const now = new Set(selected);
    if (!now.delete(id)) now.add(id);
    setSelected(now);
  };

  const writeChosen = async () => {
    const ids = chosen.map((i) => i.id);
    setSelected(new Set());
    try {
      await api('POST', '/api/writer/run', { ids });
      refreshWriter();
      reload();
    } catch (e) {
      toast({ text: (e as Error).message, tone: 'bad' });
    }
  };

  const addIdea = async () => {
    if (!draft.trim()) return;
    try {
      await api<Idea>('POST', '/api/ideas', { q: draft });
      setDraft('');
      toast({ text: 'Added to the queue.' });
      reload();
    } catch (e) {
      toast({ text: (e as Error).message, tone: 'bad' });
    }
  };

  return (
    <section className="panel side-panel" aria-label="Queue">
      <strong>Queue <span className="muted" style={{ fontWeight: 500 }}>{queue.length || ''}</span></strong>
      {writer?.notice && <div className="notice bad">{writer.notice}</div>}
      {!queue.length && <span className="muted">No yeses waiting. Each yes lands here, and nothing is written until you pick it.</span>}
      {queue.length > 1 && (
        <label className="mini-row pick-row">
          <input type="checkbox" checked={allChosen} onChange={() => setSelected(allChosen ? new Set() : new Set(queue.map((i) => i.id)))} />
          <span className="muted">Select all {queue.length}</span>
        </label>
      )}
      {queue.length > 0 && (
        <div className="queue-list">
          {queue.map((i) => (
            <div key={i.id} className="mini-row">
              <label className="mini-row pick-row" style={{ flex: 1 }}>
                <input type="checkbox" checked={selected.has(i.id)} onChange={() => toggle(i.id)} />
                <KindBadge kind={i.kind} />
                <span className="mini-q" title={i.q}>{listQuestion(i.q)}</span>
              </label>
              <button type="button" className="card-x" aria-label={`Say no to ${i.q}`} title="Say no after all" onClick={() => save(i.id, 'nope')}>×</button>
            </div>
          ))}
        </div>
      )}
      {queue.length > 0 && (
        <>
          <button type="button" className="btn primary" style={{ width: '100%' }} disabled={!chosen.length} onClick={writeChosen}>
            {chosen.length ? `Write up ${chosen.length}${estimate ? ` · ${estimate}` : ''}` : 'Tick the ones to write up'}
          </button>
          <span className="muted" style={{ fontSize: 12.5 }}>Each one is two or three Claude runs with web research, {writer?.parallel ?? 3} at a time.</span>
        </>
      )}
      <form className="row" onSubmit={(e) => { e.preventDefault(); addIdea(); }}>
        <input className="input" style={{ flex: 1, minWidth: 0 }} placeholder="Add an idea of your own" value={draft} onChange={(e) => setDraft(e.target.value)} />
        <button type="submit" className="btn" disabled={!draft.trim()}>Add</button>
      </form>
    </section>
  );
}

/**
 * What became of each yes. Queue: waiting for the editor to pick it. In
 * progress: being researched, written and fact-checked. Complete: written.
 * Failed: could not be written, with why. Nothing starts until it is picked.
 */
function Writing({ ideas, ready, writer, save, refreshWriter, reload, openPrompt }: {
  ideas: Idea[];
  ready: Summary[];
  writer: WriterState | null;
  save: (id: string, status: IdeaStatus) => void;
  refreshWriter: () => void;
  reload: () => void;
  openPrompt: (ref: string) => void;
}) {
  const toast = useToast();
  const active = writer?.active ?? [];
  const busyIds = new Set([...active.map((a) => a.id), ...(writer?.waiting ?? [])]);
  const kept = ideas.filter((i) => i.status === 'keep');
  // Picked and waiting for one of the slots, in the order they will start.
  const next = (writer?.waiting ?? []).map((id) => kept.find((i) => i.id === id)).filter((i): i is Idea => !!i);
  const failed = kept.filter((i) => i.failed && !busyIds.has(i.id));
  const unverified = ready.filter((p) => p.check !== 'pass');
  const landed = (writer?.recent ?? []).filter((r) => r.outcome !== 'failed').slice(0, 8);

  const call = async (path: string, body: unknown) => {
    try {
      await api('POST', path, body);
      refreshWriter();
      reload();
    } catch (e) {
      toast({ text: (e as Error).message, tone: 'bad' });
    }
  };

  return (
    <>
      {(active.length > 0 || next.length > 0) && (
        <section className="panel side-panel" aria-label="In progress">
          <strong>In progress <span className="muted" style={{ fontWeight: 500 }}>{active.length + next.length}</span></strong>
          {active.map((a) => (
            <div key={a.id} className="mini-row">
              <span className={`badge ${STEP_LABEL[a.step][0]}`} title={a.text}>{STEP_LABEL[a.step][1]}</span>
              <span className="mini-q" title={a.q}>{listQuestion(a.q)}</span>
              {a.tokens ? <span className="muted run-num" title="Tokens used so far">{formatTokens(a.tokens)}</span> : null}
            </div>
          ))}
          {next.map((i) => (
            <div key={i.id} className="mini-row">
              <span className="badge">Next</span>
              <span className="mini-q" title={i.q}>{listQuestion(i.q)}</span>
              <button type="button" className="card-x" aria-label={`Take ${i.q} back out of line`} title="Back to the queue" onClick={() => call('/api/writer/cancel', { ids: [i.id] })}>×</button>
            </div>
          ))}
        </section>
      )}

      {landed.length > 0 && (
        <section className="panel side-panel" aria-label="Complete">
          <strong>Complete <span className="muted" style={{ fontWeight: 500 }}>{landed.length}</span></strong>
          {landed.map((r) => (
            <div key={`${r.id}:${r.at}`} className="mini-row click" {...activate(() => { if (r.ref) openPrompt(r.ref); })} title={r.text}>
              <span className={`badge ${r.outcome === 'ready' ? 'good' : 'warn'}`}>{r.outcome === 'ready' ? 'Verified' : 'Check failed'}</span>
              <span className="mini-q" title={r.q}>{listQuestion(r.q)}</span>
              {r.filled?.map((d) => <span key={d} className="badge accent">Filled {shortDate(d)}</span>)}
              {r.tokens ? <span className="muted run-num" title={`${r.tokens.toLocaleString("en-US")} tokens`}>{formatTokens(r.tokens)}</span> : null}
            </div>
          ))}
          <span className="muted" style={{ fontSize: 12.5 }}>Written since the Studio opened. Everything written is under Ready.</span>
        </section>
      )}


      {unverified.length > 0 && (
        <section className="panel side-panel" aria-label="Needs a look">
          <strong>Needs a look <span className="muted" style={{ fontWeight: 500 }}>{unverified.length}</span></strong>
          <span className="muted" style={{ fontSize: 12.5 }}>Written, but the fact check did not pass, so they are not put on a day. Open one to fix it and check again, or retire it.</span>
          {unverified.map((p) => (
            <div key={p.ref} className="mini-row click" {...activate(() => openPrompt(p.ref))} title={p.checkSummary}>
              <CheckBadge state={p.check} summary={p.checkSummary} />
              <span className="mini-q" title={p.question}>{listQuestion(p.question)}</span>
            </div>
          ))}
        </section>
      )}

      {failed.length > 0 && <Failed failed={failed} retry={(id) => call('/api/writer/run', { ids: [id] })} drop={(id) => save(id, 'nope')} reload={reload} />}

      {writer?.usage && <Usage usage={writer.usage} />}
    </>
  );
}

/**
 * Write-ups that failed, grouped by why: no settled answer (trying again
 * rarely helps, so they can all be dropped at once), a broken format rule,
 * or something else. Folded to one line until opened.
 */
function Failed({ failed, retry, drop, reload }: { failed: Idea[]; retry: (id: string) => void; drop: (id: string) => void; reload: () => void }) {
  const ask = useAsk();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const groups = (['source', 'rule', 'other'] as FailureGroup[])
    .map((g) => [g, failed.filter((i) => failureGroup(i.failed ?? '') === g)] as const)
    .filter(([, list]) => list.length);
  const counts = { source: 'no settled answer', rule: 'broke a format rule', other: 'other' };

  const dropAll = async (list: readonly Idea[]) => {
    const yes = await ask({ title: `Drop ${list.length} ideas?`, body: 'None of them has a settled answer. They move to No and leave the Queue.', confirm: 'Drop', danger: true });
    if (!yes) return;
    try {
      for (const i of list) await api('PATCH', `/api/ideas/${i.id}`, { status: 'nope' });
      toast({ text: `Dropped ${plural(list.length, 'idea')}.` });
    } catch (e) {
      toast({ text: `Not all dropped: ${(e as Error).message}`, tone: 'bad' });
    }
    reload();
  };

  return (
    <section className="panel side-panel" aria-label="Could not be written">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <strong>Failed <span className="muted" style={{ fontWeight: 500 }}>{failed.length}</span></strong>
        <button type="button" className="btn ghost small" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{open ? 'Hide' : 'Show'}</button>
      </div>
      <span className="muted" style={{ fontSize: 12.5 }}>{groups.map(([g, list]) => `${list.length} ${counts[g]}`).join(', ')}.</span>
      {open && groups.map(([g, list]) => (
        <div key={g} className="fail-group">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span className="fail-title">{FAILURE_GROUPS[g].title} <span className="muted">{list.length}</span></span>
            {g === 'source' && list.length > 1 && <button type="button" className="btn small" onClick={() => dropAll(list)}>Drop all {list.length}</button>}
          </div>
          {FAILURE_GROUPS[g].note && <span className="muted" style={{ fontSize: 12.5 }}>{FAILURE_GROUPS[g].note}</span>}
          {list.map((i) => (
            <div key={i.id} className="fail-row">
              <div className="mini-q" title={i.q}>{listQuestion(i.q)}</div>
              <div className="fail-why" title={plainFailure(i.failed ?? '')}>{plainFailure(i.failed ?? '')}</div>
              <div className="row">
                <button type="button" className="btn small" onClick={() => retry(i.id)}>Try again</button>
                <button type="button" className="btn small ghost" onClick={() => drop(i.id)}>Drop</button>
              </div>
            </div>
          ))}
        </div>
      ))}
    </section>
  );
}

/** What the Claude runs have used: three summary lines, and every run behind a button. */
function Usage({ usage }: { usage: UsageTotals }) {
  const [open, setOpen] = useState(false);
  const line = (label: string, sum: UsageSum) => (
    <>
      <span className="muted">{label}</span><span>{formatTokens(sum.tokens)} tokens</span><span className="muted">{plural(sum.runs, 'run')}</span><span>{formatUsd(sum.costUsd)}</span>
    </>
  );
  return (
    <section className="panel side-panel" aria-label="Claude usage">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <strong>Claude usage</strong>
        {usage.recent.length > 0 && (
          <button type="button" className="btn ghost small" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{open ? 'Hide runs' : 'Show runs'}</button>
        )}
      </div>
      <div className="usage-grid">
        {line('Today', usage.today)}
        {line('Last 7 days', usage.week)}
        <span className="muted">Per puzzle</span>
        {usage.tokensPerPuzzle === null ? <span style={{ gridColumn: 'span 3' }}>no data yet</span> : (
          <><span>{formatTokens(usage.tokensPerPuzzle)} tokens</span><span className="muted">on average</span><span>{usage.perPuzzle === null ? '' : formatUsd(usage.perPuzzle)}</span></>
        )}
      </div>
      {open && (
        <div className="run-list">
          <div className="run-row muted"><span>Run</span><span>Tokens</span><span>Time</span><span>Cost</span></div>
          {usage.recent.map((r) => (
            <div key={`${r.at}:${r.idea ?? r.ref}:${r.step}`} className="run-row" title={`${r.model}: ${r.inputTokens.toLocaleString('en-US')} tokens in, ${r.outputTokens.toLocaleString('en-US')} out`}>
              <span className="mini-q" title={r.q}><span className="muted">{RUN_STEP[r.step]}:</span> {r.q ? listQuestion(r.q) : r.ref ?? r.idea}</span>
              <span>{formatTokens(r.inputTokens + r.outputTokens)}</span>
              <span>{formatSeconds(r.seconds)}</span>
              <span>{formatUsd(r.costUsd)}</span>
            </div>
          ))}
        </div>
      )}
      <span className="muted" style={{ fontSize: 12.5 }}>
        {modelName(usage.models.write)} writes, {modelName(usage.models.check)} checks. Cost is what the same tokens would cost at API prices, not a bill.
      </span>
    </section>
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
        <strong>{days === 0 ? 'Not a full day yet' : `Enough for ${plural(days, 'more day')}`}</strong>
        <span className="muted">{ranks} rank, {estimates} estimate. {verified} of {ready.length} verified.</span>
      </div>
      <div className="muted" style={{ fontSize: 13 }}>
        For {days === 0 ? 'a' : 'one more'} day: {[needRanks > 0 && `${needRanks} more rank`, needEstimates > 0 && plural(needEstimates, 'more estimate')].filter(Boolean).join(' and ') || 'nothing more'}.
        {' '}Each day wants something fun, some science, some world, and at least one easy prompt ({easy} easy in Ready).
      </div>
      <div className="row">
        {groups.map(([label, n]) => <span key={label} className={`badge ${n ? '' : 'warn'}`}>{label}: {n}</span>)}
      </div>
    </div>
  );
}

/** Written, sourced prompts that are on no day yet. Verified ones are put on days by themselves. */
function Ready({ ready, openPrompt }: { ready: Summary[] | null; openPrompt: (ref: string) => void }) {
  if (!ready) return <p className="muted">Loading</p>;
  return (
    <div className="list">
      <Health ready={ready} />
      <div className="notice info">Verified prompts go onto the next open day by themselves, or drag them into days on the Week page. Open one to read its sources or edit it.</div>
      {!ready.length && <div className="panel empty"><h2>Nothing waiting</h2><p>Every written prompt is on a day. Say yes to more ideas.</p></div>}
      {ready.map((p) => (
        <div key={p.ref} className="list-row panel click" {...activate(() => openPrompt(p.ref))}>
          <div>
            <div className="meta" style={{ marginBottom: 6 }}>
              <KindBadge kind={p.kind} /><span>{p.theme}</span><span>{p.difficulty}</span><span className="ref">{p.ref}</span>
              <CheckBadge state={p.check} summary={p.checkSummary} />
            </div>
            <h2 className="list-title">{p.question}</h2>
            <div className="muted">{answerText(p)}</div>
            {p.source && <div className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>Source: {p.source}{p.asOf ? ` (${p.asOf})` : ''}</div>}
            {p.checkSummary && <div style={{ fontSize: 12.5, marginTop: 4 }}>Fact check: {p.checkSummary}</div>}
            {!!p.checkSources?.length && (
              <div className="row" style={{ fontSize: 12, marginTop: 4, gap: 10 }}>
                {p.checkSources.slice(0, 4).map((u) => (
                  <a key={u} href={u} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} title={u}>{host(u)}</a>
                ))}
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
