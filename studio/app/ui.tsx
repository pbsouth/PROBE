import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { api, answerText, type CheckState, type Job, type Summary } from './api';
import { listQuestion } from '../../scripts/according.mjs';
import { activate } from './activate';
import { slotsLabel, type Slot } from './slots';

export { activate };

/** A day as seven small squares: three rank, then four estimate. */
export function DaySlots({ slots }: { slots: Slot[] }) {
  return (
    <span className="slots" role="img" aria-label={slotsLabel(slots)} title={slotsLabel(slots)}>
      {slots.map((s, i) => <i key={i} className={`slot ${s.kind} ${s.state}`} />)}
    </span>
  );
}

export function KindBadge({ kind }: { kind: string }) {
  const label = kind === 'rank' ? 'Rank' : kind === 'estimate' ? 'Estimate' : 'Your idea';
  return <span className={`badge ${kind}`}>{label}</span>;
}

const STATUS: Record<string, [string, string]> = {
  live: ['good', 'Live'],
  changed: ['warn', 'Not published'],
  empty: ['bad', 'Closed'],
  draft: ['warn', 'Draft'],
  closed: ['bad', 'Closed'],
  today: ['accent', 'Today'],
  played: ['', 'Played'],
  scheduled: ['accent', 'Scheduled'],
  unplayed: ['good', 'Unplayed'],
  retired: ['bad', 'Retired'],
  written: ['', 'Written'],
  'random draw': ['warn', 'Random draw'],
};

export function StatusBadge({ status }: { status: string }) {
  const [tone, label] = STATUS[status] ?? ['', status];
  return <span className={`badge ${tone}`}>{label}</span>;
}

const CHECK: Record<CheckState, [string, string, string]> = {
  pass: ['good', 'Verified', 'Passed its fact check'],
  fail: ['bad', 'Check failed', 'Failed its fact check: open it to see why'],
  stale: ['warn', 'Recheck', 'Edited since its fact check'],
  none: ['', 'Not checked', 'Not fact-checked yet'],
};

/** `quiet` shows nothing for a passed check: on busy lists, only the prompts that need a look are marked. */
export function CheckBadge({ state, summary, quiet = false }: { state?: CheckState; summary?: string; quiet?: boolean }) {
  if (!state || (quiet && state === 'pass')) return null;
  const [tone, label, title] = CHECK[state];
  return <span className={`badge ${tone}`} title={summary ? `${title}. ${summary}` : title}>{label}</span>;
}

/**
 * Start a server job (a deploy or a fact check) and follow it until it
 * finishes. With `kind`, a job of that kind already running when the page
 * opens is picked up again (only if `mine` accepts it). A failed poll is
 * retried; a job the server no longer knows (it restarted) is ended.
 */
export function useJob(onDone?: (job: Job) => void, kind?: Job['kind'], mine: (job: Job) => boolean = () => true) {
  const [job, setJob] = useState<Job | null>(null);
  const done = useRef(onDone);
  done.current = onDone;
  const accept = useRef(mine);
  accept.current = mine;
  useEffect(() => {
    if (!kind) return;
    api<{ job: Job | null }>('GET', `/api/jobs/latest/${kind}`)
      .then(({ job: latest }) => { if (latest && !latest.done && accept.current(latest)) setJob((j) => j ?? latest); })
      .catch(() => {});
  }, [kind]);
  useEffect(() => {
    if (!job || job.done) return;
    const timer = window.setTimeout(async () => {
      try {
        const next = await api<Job>('GET', `/api/jobs/${job.id}`);
        setJob(next);
        if (next.done) done.current?.(next);
      } catch (e) {
        if (/No such job|updated while it was open/.test((e as Error).message)) {
          const lost = { ...job, done: true, ok: false, lines: [...job.lines, 'The Studio restarted, so this job stopped. Start it again.'] };
          setJob(lost);
          done.current?.(lost);
        } else {
          setJob({ ...job }); // try again on the next tick
        }
      }
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [job]);
  const start = useCallback(async (path: string, body: unknown) => setJob(await api<Job>('POST', path, body)), []);
  return { job, setJob, start, running: job !== null && !job.done };
}

export function PromptCard({ prompt, onOpen, onRemove, removeLabel = 'Back to Ready', dragProps, className = '' }: {
  prompt: Summary;
  onOpen?: () => void;
  /** Shown as a small x: take the prompt out of its day. */
  onRemove?: () => void;
  removeLabel?: string;
  dragProps?: Record<string, unknown>;
  className?: string;
}) {
  if (prompt.missing) return <div className="card"><span className="ref">{prompt.ref}</span> missing from the catalog</div>;
  return (
    <div
      className={`card ${className}`}
      {...activate(() => onOpen?.())}
      {...dragProps}
    >
      <div className="meta">
        <KindBadge kind={prompt.kind} />
        <span>{prompt.theme}</span>
        <span>{prompt.difficulty}</span>
        {prompt.retired && <StatusBadge status="retired" />}
        <CheckBadge state={prompt.check} summary={prompt.checkSummary} quiet />
        {onRemove && (
          <button type="button" className="card-x" aria-label={removeLabel} title={removeLabel} onClick={(e) => { e.stopPropagation(); onRemove(); }}>×</button>
        )}
      </div>
      <div className="card-q" title={prompt.question}>{listQuestion(prompt.question)}</div>
      <div className="card-a" title={answerText(prompt)}>{answerText(prompt)}</div>
    </div>
  );
}

/**
 * Say something the editor should hear about: a Mac notification while the
 * window is in the background (asking for permission the first time), the
 * fallback (a toast) while they are looking at it or notifications are off.
 */
export function notify(text: string, fallback: (text: string) => void) {
  if (typeof Notification === 'undefined' || document.hasFocus()) {
    fallback(text);
    return;
  }
  const show = () => { new Notification('PROBE Studio', { body: text }); };
  if (Notification.permission === 'granted') show();
  else if (Notification.permission === 'default') Notification.requestPermission().then((p) => (p === 'granted' ? show() : fallback(text))).catch(() => fallback(text));
  else fallback(text);
}

/* Toasts */
type Toast = { text: string; tone?: 'bad'; action?: { label: string; run: () => void } };
const ToastContext = createContext<(t: Toast) => void>(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastHost({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<Toast | null>(null);
  const timer = useRef<number>();
  const show = useCallback((t: Toast) => {
    setToast(t);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setToast(null), t.tone === 'bad' ? 7000 : 4000);
  }, []);
  return (
    <ToastContext.Provider value={show}>
      {children}
      {toast && (
        <div className={`toast ${toast.tone ?? ''}`} role="status">
          <span>{toast.text}</span>
          {toast.action && <button type="button" onClick={() => { toast.action!.run(); setToast(null); }}>{toast.action.label}</button>}
        </div>
      )}
    </ToastContext.Provider>
  );
}

/* Dialogs: Electron has no window.prompt, so the app asks with its own. */
type Ask = { title: string; body?: string; input?: string; confirm: string; danger?: boolean };
const AskContext = createContext<(a: Ask) => Promise<string | null>>(async () => null);
export const useAsk = () => useContext(AskContext);

export function AskHost({ children }: { children: ReactNode }) {
  const [ask, setAsk] = useState<(Ask & { resolve: (v: string | null) => void }) | null>(null);
  const [value, setValue] = useState('');
  const titleId = useId();
  const open = useCallback((a: Ask) => new Promise<string | null>((resolve) => { setValue(''); setAsk({ ...a, resolve }); }), []);
  const close = (v: string | null) => { ask?.resolve(v); setAsk(null); };
  useEffect(() => {
    if (!ask) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  return (
    <AskContext.Provider value={open}>
      {children}
      {ask && (
        <>
          <div className="scrim dialog-scrim" onClick={() => close(null)} />
          <form
            className="dialog panel"
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            onSubmit={(e) => { e.preventDefault(); if (ask.input === undefined || value.trim()) close(ask.input === undefined ? 'yes' : value.trim()); }}
          >
            <h3 id={titleId}>{ask.title}</h3>
            {ask.body && <div className="muted" style={{ whiteSpace: 'pre-line' }}>{ask.body}</div>}
            {ask.input !== undefined && (
              <input className="input" autoFocus placeholder={ask.input} aria-label={ask.input} value={value} onChange={(e) => setValue(e.target.value)} />
            )}
            <div className="row" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn ghost" onClick={() => close(null)}>Cancel</button>
              <button type="submit" className={`btn ${ask.danger ? 'danger' : 'primary'}`} autoFocus={ask.input === undefined} disabled={ask.input !== undefined && !value.trim()}>
                {ask.confirm}
              </button>
            </div>
          </form>
        </>
      )}
    </AskContext.Provider>
  );
}
