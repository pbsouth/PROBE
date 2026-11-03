import { useEffect, useMemo, useState } from 'react';
import { api, answerText, shortDate, THEMES, type Day, type Overview, type Summary } from './api';
import { PromptCard, StatusBadge, useJob, useToast } from './ui';

type Source = { date: string; index: number } | { pool: Summary };
type Changes = Record<string, string[]>;

/** Undo history for the Week page, kept for as long as the app is open so leaving the page does not lose it. */
let savedHistory: Changes[] = [];

export function Week({ overview, setOverview, openPrompt }: {
  overview: Overview;
  setOverview: (o: Overview) => void;
  openPrompt: (ref: string) => void;
}) {
  const toast = useToast();
  const [drag, setDrag] = useState<Source | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [history, setHistoryState] = useState<Changes[]>(savedHistory);
  const setHistory = (update: (h: Changes[]) => Changes[]) => setHistoryState((h) => (savedHistory = update(h)));
  const [busy, setBusy] = useState(false);
  const [poolOpen, setPoolOpen] = useState(false);
  const days = overview.days;
  const byDate = useMemo(() => new Map(days.map((d) => [d.date, d])), [days]);
  const verify = useJob(async (job) => {
    setOverview(await api<Overview>('GET', '/api/overview'));
    toast({ text: job.lines.filter((l) => l.trim()).at(-1) ?? 'Fact check finished.', tone: job.ok ? undefined : 'bad' });
  });
  // Matches verify --week: the days ahead, plus today when it has been changed here.
  const unchecked = days.filter((d) => !d.today || d.status === 'changed').flatMap((d) => d.prompts).filter((p) => p.check && p.check !== 'pass').length;

  const apply = async (changes: Changes, record = true) => {
    const before: Changes = Object.fromEntries(Object.keys(changes).map((d) => [d, byDate.get(d)?.refs ?? []]));
    setBusy(true);
    try {
      setOverview(await api<Overview>('PUT', '/api/days', { changes }));
      if (record) setHistory((h) => [...h.slice(-49), before]);
    } catch (e) {
      toast({ text: (e as Error).message, tone: 'bad' });
    } finally {
      setBusy(false);
    }
  };

  const undo = () => {
    const last = history.at(-1);
    if (!last) return;
    setHistory((h) => h.slice(0, -1));
    if (Object.values(last).some((refs) => refs.length !== 7)) {
      toast({ text: 'That change filled an empty day, which cannot be undone here.', tone: 'bad' });
      return;
    }
    apply(last, false);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'z' && !(e.target instanceof HTMLInputElement)) { e.preventDefault(); undo(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const kindAt = (date: string, index: number) => byDate.get(date)?.prompts[index]?.kind;
  const sourceKind = (s: Source) => ('pool' in s ? s.pool.kind : kindAt(s.date, s.index));

  /** What a drop onto (date, index) would do, or why it cannot happen. */
  const plan = (s: Source, date: string, index: number): Changes | string => {
    const target = byDate.get(date)!;
    if (target.locked) return 'This day has passed and cannot change.';
    if ('pool' in s) {
      if (s.pool.kind !== kindAt(date, index)) return `Drop ${s.pool.kind === 'rank' ? 'a rank prompt on a rank prompt' : 'an estimate on an estimate'}.`;
      return { [date]: target.refs.map((r, i) => (i === index ? s.pool.ref : r)) };
    }
    const from = byDate.get(s.date)!;
    if (s.date === date) {
      if (s.index === index) return {};
      const refs = [...from.refs];
      const [moved] = refs.splice(s.index, 1);
      refs.splice(index, 0, moved!);
      return { [date]: refs };
    }
    if (sourceKind(s) !== kindAt(date, index)) return 'Between days, swap a rank with a rank and an estimate with an estimate, so each day keeps 3 and 4.';
    const a = [...from.refs];
    const b = [...target.refs];
    [a[s.index], b[index]] = [b[index]!, a[s.index]!];
    return { [s.date]: a, [date]: b };
  };

  const drop = (date: string, index: number) => {
    setOver(null);
    if (!drag) return;
    const result = plan(drag, date, index);
    setDrag(null);
    if (typeof result === 'string') toast({ text: result, tone: 'bad' });
    else if (Object.keys(result).length) apply(result);
  };

  const fill = async () => {
    setBusy(true);
    try {
      const { picked, overview: next } = await api<{ picked: string[]; overview: Overview }>('POST', '/api/fill');
      setOverview(next);
      toast({ text: picked.length ? `Picked ${picked.length} day${picked.length === 1 ? '' : 's'}: ${picked.map(shortDate).join(', ')}.` : 'Every day this week is already written.' });
    } catch (e) {
      toast({ text: (e as Error).message, tone: 'bad' });
    } finally {
      setBusy(false);
    }
  };

  const empty = days.filter((d) => d.status === 'empty').length;
  const changed = days.filter((d) => d.status === 'changed').length;

  return (
    <div className="page" style={{ maxWidth: 'none', paddingRight: poolOpen ? 372 : 32 }}>
      <div className="page-head">
        <div>
          <h1>This week</h1>
          <p>
            Drag to reorder a day, drag onto another day to swap, or drag from the pool to replace. Changing today restarts anyone partway through it once you deploy.
            {changed > 0 && ` ${changed} day${changed === 1 ? ' is' : 's are'} saved but not deployed.`}
          </p>
        </div>
        <div className="row">
          <button type="button" className="btn ghost" onClick={undo} disabled={!history.length || busy}>Undo <span className="kbd">Cmd Z</span></button>
          {empty > 0 && <button type="button" className="btn" onClick={fill} disabled={busy}>Fill {empty} empty day{empty === 1 ? '' : 's'}</button>}
          <button
            type="button"
            className="btn"
            disabled={verify.running || !unchecked}
            onClick={() => verify.start('/api/verify', { week: true }).catch((e) => toast({ text: (e as Error).message, tone: 'bad' }))}
            title="Claude researches each prompt: answer, units and slider"
          >
            {verify.running ? 'Checking' : unchecked ? `Check week (${unchecked})` : 'Week verified'}
          </button>
          <button type="button" className="btn" onClick={() => setPoolOpen((o) => !o)} aria-pressed={poolOpen}>{poolOpen ? 'Hide pool' : 'Show pool'}</button>
        </div>
      </div>

      {verify.running && (
        <div className="notice info" style={{ marginBottom: 14 }}>
          Fact-checking with web research, a few prompts at a time. This takes a minute or two per prompt.
          {verify.job && <div style={{ marginTop: 4, fontSize: 12.5 }}>{verify.job.lines.filter((l) => /^\[|^Checking/.test(l)).at(-1)}</div>}
        </div>
      )}
      <div className="board" style={{ opacity: busy ? 0.7 : 1 }}>
        {days.map(column)}
      </div>

      {poolOpen && <Pool onDrag={(s) => setDrag(s ? { pool: s } : null)} openPrompt={openPrompt} />}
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
            {day.source && day.source !== 'written' && <StatusBadge status={day.source} />}
          </div>
          {day.problems.length > 0 && !day.locked && (
            <div className="problems">{day.problems.map((p) => <span key={p}>Mix: {p}</span>)}</div>
          )}
        </div>
        {day.status === 'empty' && <div className="slot-empty">Not written yet. Players would get a random draw.</div>}
        {day.prompts.map((p, index) => {
          const key = `${day.date}:${index}`;
          const isSource = drag && !('pool' in drag) && drag.date === day.date && drag.index === index;
          const verdict = drag && over === key ? plan(drag, day.date, index) : null;
          return (
            <PromptCard
              key={key}
              prompt={p}
              onOpen={() => openPrompt(p.ref)}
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
      </section>
    );
  }
}

function Pool({ onDrag, openPrompt }: { onDrag: (s: Summary | null) => void; openPrompt: (ref: string) => void }) {
  const [pool, setPool] = useState<Summary[] | null>(null);
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [theme, setTheme] = useState('');
  const [difficulty, setDifficulty] = useState('');
  useEffect(() => { api<Summary[]>('GET', '/api/pool').then(setPool); }, []);
  const shown = (pool ?? []).filter((p) =>
    (!kind || p.kind === kind) && (!theme || p.theme === theme) && (!difficulty || p.difficulty === difficulty)
    && (!q || `${p.question} ${answerText(p)} ${p.ref}`.toLowerCase().includes(q.toLowerCase())));
  return (
    <aside className="pool" aria-label="Unplayed prompts">
      <div className="pool-head">
        <strong>Pool <span className="muted" style={{ fontWeight: 500 }}>{pool ? `${shown.length} approved and unplayed` : ''}</span></strong>
        {pool && !pool.length && <span className="muted" style={{ fontSize: 12.5 }}>Empty: say yes to prompts in Review to fill it.</span>}
        <input className="input" placeholder="Search questions and answers" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="grid3">
          <select className="input" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Kind">
            <option value="">Any kind</option><option value="rank">Rank</option><option value="estimate">Estimate</option>
          </select>
          <select className="input" value={theme} onChange={(e) => setTheme(e.target.value)} aria-label="Theme">
            <option value="">Any theme</option>{THEMES.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <select className="input" value={difficulty} onChange={(e) => setDifficulty(e.target.value)} aria-label="Difficulty">
            <option value="">Any level</option><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option>
          </select>
        </div>
      </div>
      <div className="pool-list">
        {!pool && <span className="muted">Loading</span>}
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
