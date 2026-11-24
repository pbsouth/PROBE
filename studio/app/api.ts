/** The Studio server's API, typed. The token arrives once in the URL and lives for the window. */

const token = (() => {
  const fromUrl = new URLSearchParams(location.search).get('t');
  if (fromUrl) {
    sessionStorage.setItem('studio-token', fromUrl);
    history.replaceState(null, '', location.pathname);
    return fromUrl;
  }
  return sessionStorage.getItem('studio-token') ?? '';
})();

/** Set once the server says its code changed on disk since it started: it must be restarted. */
let serverStale = false;
const staleListeners = new Set<() => void>();
export function onServerStale(listen: () => void) {
  if (serverStale) listen();
  staleListeners.add(listen);
  return () => { staleListeners.delete(listen); };
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method,
    headers: { 'x-studio-token': token, ...(body !== undefined && { 'content-type': 'application/json' }) },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  if (res.headers.get('x-studio-stale') === '1' && !serverStale) {
    serverStale = true;
    for (const listen of staleListeners) listen();
  }
  const data = await res.json().catch(() => ({ error: res.statusText }));
  if (!res.ok) throw new Error(data.error ?? res.statusText);
  return data as T;
}

export type Kind = 'rank' | 'estimate';
export type Theme = 'geography' | 'space' | 'science' | 'nature' | 'body' | 'history' | 'culture' | 'sports' | 'everyday' | 'records';
export type Difficulty = 'easy' | 'medium' | 'hard';
export const THEMES: Theme[] = ['geography', 'space', 'science', 'nature', 'body', 'history', 'culture', 'sports', 'everyday', 'records'];
export const DIFFICULTIES: Difficulty[] = ['easy', 'medium', 'hard'];

export interface Summary {
  ref: string;
  kind: Kind;
  theme: Theme;
  difficulty: Difficulty;
  question: string;
  qualifier?: string;
  answer: string[] | string;
  retired?: string | true;
  missing?: true;
  check?: CheckState;
  checkSummary?: string;
  checkSources?: string[];
  source?: string;
  asOf?: string;
  /** Players have already had it (a played day, or today's live lineup). */
  seen?: true;
}

export type CheckState = 'pass' | 'fail' | 'stale' | 'none';

export interface FactCheck {
  at: string;
  verdict: 'pass' | 'fail';
  answer: { ok: boolean; note: string; correct?: string };
  units: { ok: boolean; note: string };
  slider: { ok: boolean; note: string; suggestion?: string };
  summary: string;
  sources: string[];
}

export type DayStatus = 'today' | 'live' | 'changed' | 'draft' | 'empty';

export interface Day {
  date: string;
  day: number;
  refs: string[];
  prompts: Summary[];
  problems: string[];
  status: DayStatus;
  source?: string;
  locked: boolean;
  today?: boolean;
  /** Today only: what players have now, when a deploy would change it. */
  live?: string[];
}

export interface IdeaCounts {
  [status: string]: { rank: number; estimate: number; raw: number };
}

export interface Overview {
  today: string;
  horizon: number;
  days: Day[];
  live: { ok: boolean; error?: string; checkedAt?: string; closes?: boolean };
  /** Ready: written prompts on no day yet. `unverified` of them have not passed their fact check. */
  pool: { ranks: number; estimates: number; days: number; unverified: number };
  /** The next day with nothing on it, what verified prompts Ready has for it and what it still lacks. Null when the week is full. */
  next: { date: string; open: number; ranks: number; estimates: number; needRanks: number; needEstimates: number; gaps: string[] } | null;
  ideas: IdeaCounts;
  archive: { days: number; prompts: number; recorded: string[]; error?: string };
}

export type IdeaStatus = 'new' | 'keep' | 'nope' | 'promoted';

export interface Idea {
  id: string;
  kind: Kind | 'raw';
  q: string;
  five?: string[];
  answer?: string;
  hook?: string;
  theme?: string;
  difficulty?: string;
  lens?: string;
  status: IdeaStatus;
  note?: string;
  /** Why the last write-up of this idea failed. */
  failed?: string;
  /** The Studio said yes to it for the editor (Pick a day for me). */
  picked?: boolean;
  decidedAt?: number;
  shaky?: boolean;
  source?: string;
  ref?: string;
  reason?: string;
}

export interface Use {
  date: string;
  as: 'played' | 'today' | 'scheduled';
}

export interface Item {
  name: string;
  aliases: string[];
  value?: string;
  noise?: string[];
  alike?: string[];
}

export interface Prompt {
  id: number;
  question: string;
  qualifier?: string;
  unit?: string;
  theme: Theme;
  difficulty: Difficulty;
  source?: string;
  asOf?: string;
  category?: string;
  noise?: string[];
  items?: Item[];
  answer?: number;
  decimals?: number;
  min?: number;
  max?: number;
}

export interface Checks {
  problems: string[];
  missingNames: string[];
}

export interface PromptDetail extends Checks {
  ref: string;
  kind: Kind;
  prompt: Prompt;
  retired?: string;
  locked: string | null;
  uses: Use[];
  checkState: CheckState;
  factCheck?: FactCheck;
  options: { categories: string[] };
}

export interface PlayedPrompt {
  ref: string;
  kind: Kind;
  theme: Theme;
  difficulty: Difficulty;
  question: string;
  qualifier?: string;
  five?: { name: string; value?: string }[];
  answer?: number;
  unit?: string;
}

export interface ArchivedDay {
  date: string;
  day: number;
  source: 'written' | 'random draw' | 'closed';
  refs: string[];
  prompts: PlayedPrompt[];
  recordedAt: string;
}

export const playedAnswer = (p: PlayedPrompt) =>
  p.kind === 'rank' ? (p.five ?? []).map((f) => f.name).join(', ') : `${p.answer?.toLocaleString('en-US')} ${p.unit ?? ''}`.trim();

/** The write-up queue: every yes is researched, written and fact-checked by itself. */
export type WriteStep = 'WRITING' | 'FIXING' | 'CHECKING' | 'READY' | 'FAILED';
export interface Writing {
  id: string;
  q: string;
  kind: Kind | 'raw';
  step: WriteStep;
  text: string;
  startedAt: number;
  /** What its Claude runs have used so far, at API prices. */
  costUsd?: number;
  tokens?: number;
}
export interface Written {
  id: string;
  q: string;
  kind: Kind | 'raw';
  at: number;
  /** ready: verified and in Ready. unverified: written, but its fact check did not pass. failed: not written. */
  outcome: 'ready' | 'unverified' | 'failed';
  ref?: string;
  text: string;
  /** Days this prompt's arrival filled. */
  filled?: string[];
  costUsd?: number;
  tokens?: number;
}
export interface UsageSum { runs: number; costUsd: number; tokens: number }
/** One Claude run: writing a puzzle, fixing its draft, or fact-checking it. */
export interface UsageRow { at: string; idea?: string; ref?: string; q?: string; step: 'write' | 'fix' | 'check'; model: string; costUsd: number; inputTokens: number; outputTokens: number; searches: number; seconds: number }
/** What the Claude runs have used. Dollars are API prices: a measure of weight, not a bill. */
export interface UsageTotals { today: UsageSum; week: UsageSum; all: UsageSum; perPuzzle: number | null; tokensPerPuzzle: number | null; models: { write: string; check: string }; recent: UsageRow[] }
export interface WriterState {
  paused: boolean;
  /** Why the queue paused itself, if it did. */
  notice?: string | null;
  usage?: UsageTotals;
  parallel: number;
  active: Writing[];
  waiting: string[];
  recent: Written[];
}

export interface Job {
  id: string;
  kind: 'deploy' | 'verify';
  args: string[];
  lines: string[];
  done: boolean;
  ok: boolean | null;
}

const weekday = new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const longDay = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });

/** "Wed, Nov 4" for a YYYY-MM-DD key, read as a calendar date. */
export const shortDate = (key: string) => weekday.format(new Date(`${key}T12:00:00Z`));
export const fullDate = (key: string) => longDay.format(new Date(`${key}T12:00:00Z`));

export const answerText = (s: { kind: Kind | 'raw'; answer?: string[] | string; five?: string[] }) =>
  Array.isArray(s.answer) ? s.answer.join(', ') : s.five ? s.five.join(', ') : (s.answer ?? '');
