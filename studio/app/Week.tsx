import { useEffect, useMemo, useRef, useState } from 'react';
import { api, answerText, shortDate, THEMES, type Day, type Overview, type Summary } from './api';
import { daySlots } from './slots';
import { needText } from './status';
import { DaySlots, PromptCard, StatusBadge, useJob, useToast } from './ui';

type Source = { date: string; index: number } | { pool: Summary };
type Changes = Record<string, string[]>;

/** Undo history for the Week page, kept for as long as the app is open so leaving the page does not lose it. */
let savedHistory: Changes[] = [];

export function Week({ overview, setOverview, openPrompt, version, onFindIdeas }: {
  overview: Overview;
  setOverview: (o: Overview) => void;
  openPrompt: (ref: string) => void;
  /** Go to the Ideas page, from an empty day. */
  onFindIdeas: () => void;
  /** Bumped when a prompt changes elsewhere (the Editor), so Ready reloads. */
  version: number;
}) {
  const toast = useToast();
  const [drag, setDrag] = useState<Source | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [history, setHistoryState] = useState<Changes[]>(savedHistory);
  const setHistory = (update: (h: Changes[]) => Changes[]) => setHistoryState((h) => (savedHistory = update(h)));
  const [busy, setBusyState] = useState(false);
  // A ref as well, so a second drop before the first save lands is refused rather than built on stale days.
  const busyRef = useRef(false);
  const setBusy = (b: boolean) => { busyRef.current = b; setBusyState(b); };
  const [poolOpen, setPoolOpen] = useState(true);
  const [poolVersion, setPoolVersion] = useState(0);
  const days = overview.days;
  const byDate = useMemo(() => new Map(days.map((d) => [d.date, d])), [days]);
  // A drag from a day names a place in it, which may hold another prompt once the days have reloaded.
  useEffect(() => { setDrag((d) => (d && !('pool' in d) ? null : d)); }, [days]);
  const verify = useJob(async (job) => {
    setOverview(await api<Overview>('GET', '/api/overview'));
    setPoolVersion((v) => v + 1);
    toast({ text: job.lines.filter((l) => l.trim()).at(-1) ?? 'Fact check finished.', tone: job.ok ? undefined : 'bad' });
  }, 'verify', (job) => job.args.includes('--week'));
  // Matches verify --week: the days ahead, plus today when it has been changed here.
  const unchecked = days.filter((d) => !d.today || d.status === 'changed').flatMap((d) => d.prompts).filter((p) => p.check && p.check !== 'pass').length;

  /** Save day changes. Returns whether they saved. */
  const apply = async (changes: Changes, record = true) => {
    if (busyRef.current) return false;
    const before: Changes = Object.fromEntries(Object.keys(changes).map((d) => [d, byDate.get(d)?.refs ?? []]));
    setBusy(true);
    try {
      // `before` is what this change was built on: the server refuses it if a day has changed since.
      setOverview(await api<Overview>('PUT', '/api/days', { changes, before }));
      setPoolVersion((v) => v + 1);
      if (record) setHistory((h) => [...h.slice(-49), before]);
      return true;
    } catch (e) {
      toast({ text: (e as Error).message, tone: 'bad' });
      // The week shown may be out of date, so it is read again.
      api<Overview>('GET', '/api/overview').then(setOverview).catch(() => {});
      return false;
    } finally {
      setBusy(false);
    }
  };

  const undo = async () => {
    const last = history.at(-1);
    if (!last || busyRef.current) return;
    // Only drop the step once it has been undone, so a failed undo can be tried again.
    if (await apply(last, false)) setHistory((h) => h.slice(0, -1));
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!((e.metaKey || e.ctrlKey) && e.key === 'z')) return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (document.querySelector('.drawer, .dialog')) return;
      e.preventDefault();
      undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const LIMIT = { rank: 3, estimate: 4 } as const;
  /** Why a day's refs would break the 3 rank and 4 estimate shape, or null. */
  const tooMany = (date: string, refs: string[], extraKind?: string, extraRef?: string) => {
    const kinds = refs.map((r) => (r === extraRef ? extraKind : kindOfRef(r)));
    for (const k of ['rank', 'estimate'] as const) {
      if (kinds.filter((x) => x === k).length > LIMIT[k]) return `${shortDate(date)} already has ${LIMIT[k]} ${k === 'rank' ? 'rank prompts' : 'estimates'}.`;
    }
    return null;
  };
  const kindOfRef = (ref: string) => (ref.startsWith('r') ? 'rank' : 'estimate');

  /** What a drop onto (date, index) would do, or why it cannot happen. Index null is an open slot. */
  const plan = (s: Source, date: string, index: number | null): Changes | string => {
    const target = byDate.get(date)!;
    if (target.locked) return 'This day has passed and cannot change.';
    if ('pool' in s) {
      const refs = index === null ? [...target.refs, s.pool.ref] : target.refs.map((r, i) => (i === index ? s.pool.ref : r));
      return tooMany(date, refs, s.pool.kind, s.pool.ref) ?? { [date]: refs };
    }
    const from = byDate.get(s.date)!;
    const moving = from.refs[s.index]!;
    if (s.date !== date && from.prompts[s.index]?.seen) return 'Players have already had this prompt, so it cannot move to another day.';
    if (s.date !== date && index !== null && target.prompts[index]?.seen) return 'Players have already had that prompt, so it cannot move to another day.';
    if (s.date === date) {
      const refs = [...from.refs];
      refs.splice(s.index, 1);
      refs.splice(index === null ? refs.length : index, 0, moving);
      return refs.join(' ') === from.refs.join(' ') ? {} : { [date]: refs };
    }
    const a = [...from.refs];
    const b = [...target.refs];
    if (index === null) {
      a.splice(s.index, 1);
      b.push(moving);
    } else {
      [a[s.index], b[index]] = [b[index]!, a[s.index]!];
    }
    return tooMany(s.date, a) ?? tooMany(date, b) ?? { [s.date]: a, [date]: b };
  };

  const remove = (date: string, index: number) => {
    const day = byDate.get(date)!;
    apply({ [date]: day.refs.filter((_, i) => i !== index) });
  };

  const drop = (date: string, index: number | null) => {
    setOver(null);
    if (!drag || busyRef.current) return;
    const result = plan(drag, date, index);
    setDrag(null);
    if (typeof result === 'string') toast({ text: result, tone: 'bad' });
    else if (Object.keys(result).length) apply(result);
  };

  const fill = async () => {
    if (busyRef.current) return;
    setBusy(true);
    try {
      const { picked, overview: next } = await api<{ picked: string[]; overview: Overview }>('POST', '/api/fill');
      setOverview(next);
      setPoolVersion((v) => v + 1);
      toast({ text: picked.length ? `Picked ${picked.length} day${picked.length === 1 ? '' : 's'}: ${picked.map(shortDate).join(', ')}.` : 'Every day this week is already written.' });
    } catch (e) {
      toast({ text: (e as Error).message, tone: 'bad' });
    } finally {
      setBusy(false);
    }
  };

  const empty = days.filter((d) => d.status === 'empty' && !d.today).length;

  return (
    <div className="week">
    <div className="page week-main">
      <div className="page-head">
        <div>
          <h1>This week</h1>
          <p>
            Days fill by themselves as write-ups are verified. Drag prompts to change a day.
          </p>
        </div>
        <div className="row">
          <button type="button" className="btn ghost" onClick={undo} disabled={!history.length || busy}>Undo <span className="kbd">Cmd Z</span></button>
          {empty > 0 && overview.pool.days > 0 && <button type="button" className="btn" onClick={fill} disabled={busy} title="Pick balanced days from Ready">Fill {Math.min(empty, overview.pool.days)} empty day{Math.min(empty, overview.pool.days) === 1 ? '' : 's'}</button>}
          <button
            type="button"
            className="btn"
            disabled={verify.running || !unchecked}
            onClick={() => verify.start('/api/verify', { week: true }).catch((e) => toast({ text: (e as Error).message, tone: 'bad' }))}
            title="Claude researches each prompt: answer, units and slider"
          >
            {verify.running ? 'Checking' : unchecked ? `Check week (${unchecked})` : 'Week verified'}
          </button>
          <button type="button" className="btn" onClick={() => setPoolOpen((o) => !o)} aria-pressed={poolOpen}>{poolOpen ? 'Hide Ready' : 'Show Ready'}</button>
        </div>
      </div>

      {verify.running && (
        <div className="notice info" style={{ marginBottom: 14 }}>
          Fact-checking with web research, a few prompts at a time. This takes a minute or two per prompt.
          {verify.job && <div style={{ marginTop: 4, fontSize: 12.5 }}>{verify.job.lines.filter((l) => /^\[|^Checking/.test(l)).at(-1)}</div>}
        </div>
      )}
      <div className="board-wrap">
        <div className="board" style={{ opacity: busy ? 0.7 : 1 }}>
          {days.map(column)}
        </div>
      </div>
    </div>
      {poolOpen && <Pool reloadKey={`${poolVersion}:${version}`} onDrag={(s) => setDrag(s ? { pool: s } : null)} openPrompt={openPrompt} />}
    </div>
  );

  function column(day: Day) {
    return (
      <section key={day.date} className={`col ${day.locked ? 'locked' : ''}`} aria-label={shortDate(day.date)}>
        <div className="col-head panel">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <strong>{shortDate(day.date)}</strong>
            <span className="muted" style={{ fontSize: 12 }}>Day {day.day}</span>
          </div>
          <div className="row">
            {day.today && day.status !== 'today' && <StatusBadge status="today" />}
            <StatusBadge status={day.status} />
            {day.source && day.source !== 'written' && day.source !== 'closed' && day.prompts.length === 0 && <StatusBadge status={day.source} />}
          </div>
          <DaySlots slots={daySlots(day.prompts)} />
          {day.problems.length > 0 && !day.locked && (
            <div className="problems">{day.problems.map((p) => <span key={p}>Mix: {p}</span>)}</div>
          )}
          {day.today && day.live && day.live.join(' ') !== day.refs.join(' ') && (
            <div className={`notice ${day.refs.length === 7 ? 'bad' : ''}`} style={{ fontSize: 12.5 }}>
              {day.refs.length === 7 ? 'Publishing swaps the puzzle players are on now.' : "Players keep today's live puzzle until this one has all 7."}
              {' '}<button type="button" className="btn ghost small" onClick={() => apply({ [day.date]: day.live! })} disabled={busy}>Put back today's live puzzle</button>
            </div>
          )}
        </div>
        {day.prompts.map((p, index) => {
          const key = `${day.date}:${index}`;
          const isSource = drag && !('pool' in drag) && drag.date === day.date && drag.index === index;
          const verdict = drag && over === key ? plan(drag, day.date, index) : null;
          return (
            <PromptCard
              key={key}
              prompt={p}
              onOpen={() => openPrompt(p.ref)}
              {...(!day.locked && { onRemove: () => remove(day.date, index), removeLabel: p.seen ? 'Take out of today (players have had it, so it does not go back to Ready)' : 'Back to Ready' })}
              className={`${isSource ? 'dragging' : ''} ${over === key ? `over ${typeof verdict === 'string' ? 'no-drop' : ''}` : ''}`}
              dragProps={{
                draggable: !day.locked,
                title: day.locked ? 'Live now' : answerText(p),
                onDragStart: (e: React.DragEvent) => { e.dataTransfer.effectAllowed = 'move'; setDrag({ date: day.date, index }); },
                onDragEnd: () => { setDrag(null); setOver(null); },
                onDragOver: (e: React.DragEvent) => { if (drag) { e.preventDefault(); setOver(key); } },
                onDragLeave: () => setOver((o) => (o === key ? null : o)),
                onDrop: (e: React.DragEvent) => { e.preventDefault(); drop(day.date, index); },
              }}
            />
          );
        })}
        {!day.locked && day.prompts.length < 7 && (() => {
          const key = `${day.date}:open`;
          const verdict = drag && over === key ? plan(drag, day.date, null) : null;
          return (
            <div
              className={`slot-open ${over === key ? `over ${typeof verdict === 'string' ? 'no-drop' : ''}` : ''}`}
              onDragOver={(e) => { if (drag) { e.preventDefault(); setOver(key); } }}
              onDragLeave={() => setOver((o) => (o === key ? null : o))}
              onDrop={(e) => { e.preventDefault(); drop(day.date, null); }}
            >
              {day.prompts.length === 0 ? (
                <>
                  <span>Closed for maintenance. Needs {needText(day)}.</span>
                  <button type="button" className="btn small" onClick={onFindIdeas}>Find ideas</button>
                </>
              ) : `Drop here: ${needText(day)} to go`}
            </div>
          );
        })()}
        {!day.locked && day.prompts.length > 0 && day.status !== 'live' && day.status !== 'today' && (
          <button type="button" className="btn ghost small" onClick={() => apply({ [day.date]: [] })} disabled={busy}>Clear day</button>
        )}
      </section>
    );
  }
}

function Pool({ reloadKey, onDrag, openPrompt }: {
  /** Changes when Ready may have changed. The list reloads and the search and filters stay. */
  reloadKey: string;
  onDrag: (s: Summary | null) => void;
  openPrompt: (ref: string) => void;
}) {
  const [pool, setPool] = useState<Summary[] | null>(null);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [theme, setTheme] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api<Summary[]>('GET', '/api/pool').then(setPool).catch((e) => setError((e as Error).message)); }, [reloadKey]);
  const shown = (pool ?? []).filter((p) =>
    (!kind || p.kind === kind) && (!theme || p.theme === theme) && (!difficulty || p.difficulty === difficulty)
    && (!q || `${p.question} ${answerText(p)} ${p.ref}`.toLowerCase().includes(q.toLowerCase())));
  return (
    <aside className="pool" aria-label="Ready prompts">
      <div className="pool-head">
        <strong>Ready <span className="muted" style={{ fontWeight: 500 }}>{pool ? `${shown.length} written, not yet on a day` : ''}</span></strong>
        {pool && !pool.length && <span className="muted" style={{ fontSize: 12.5 }}>Empty: say yes to more ideas to fill it.</span>}
        <input className="input" placeholder="Search questions and answers" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="pool-filters">
          <select className="input" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind">
            <option value="">All kinds</option><option value="rank">Rank</option><option value="estimate">Estimate</option>
          </select>
          <select className="input" value={difficulty} onChange={(e) => setDifficulty(e.target.value)} aria-label="Difficulty">
            <option value="">All levels</option><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option>
          </select>
          <select className="input wide" value={theme} onChange={(e) => setTheme(e.target.value)} aria-label="Theme">
            <option value="">All themes</option>{THEMES.map((t) => <option key={t} value={t}>{t[0]!.toUpperCase() + t.slice(1)}</option>)}
          </select>
        </div>
      </div>
      <div className="pool-list">
        {!pool && <span className="muted">{error ?? 'Loading'}</span>}
        {shown.map((p) => (
          <PromptCard
            key={p.ref}
            prompt={p}
            onOpen={() => openPrompt(p.ref)}
            dragProps={{
              draggable: true,
              onDragStart: (e: React.DragEvent) => { e.dataTransfer.effectAllowed = 'copy'; onDrag(p); },
              onDragEnd: () => onDrag(null),
            }}
          />
        ))}
      </div>
    </aside>
  );
}
