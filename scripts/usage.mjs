/**
 * Which Claude model does each job, and what every run used.
 *
 *   archive/usage.jsonl   one line per Claude run: when, which idea or prompt (and its question),
 *                         the step (write, fix, check), the model, tokens in and
 *                         out, web searches, seconds, and the cost at API prices
 *
 * Runs go through the `claude` command on this Mac, so they draw on its owner's
 * Claude plan. The dollar figure is what the same tokens would cost on the API:
 * a measure of how heavy a run was, not a bill.
 *
 *   PROBE_WRITER_MODEL / PROBE_CHECKER_MODEL   override the models below
 */
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { appendJsonl, readJsonl } from './archive.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const USAGE_FILE = join(ROOT, 'archive/usage.jsonl');

/** Writing is drafting from web research; checking is the gate before players see it, so it gets the stronger model. */
export const MODELS = {
  write: process.env.PROBE_WRITER_MODEL || 'sonnet',
  check: process.env.PROBE_CHECKER_MODEL || 'fable',
};

/** True when a run failed because the `claude` command is signed out: no idea is at fault. */
export const isSignInError = (text) => /failed to authenticate|claude auth login|login reached its time limit|not logged in|invalid api key/i.test(String(text));

const RECENT_RUNS = 30;
const num = (v) => (Number.isFinite(v) ? v : 0);

/** What one `claude -p --output-format json` reply says it used. */
export function usageOf(reply) {
  const u = reply?.usage ?? {};
  return {
    model: Object.keys(reply?.modelUsage ?? {}).join(', '),
    costUsd: num(reply?.total_cost_usd),
    inputTokens: num(u.input_tokens) + num(u.cache_creation_input_tokens) + num(u.cache_read_input_tokens),
    outputTokens: num(u.output_tokens),
    searches: num(u.server_tool_use?.web_search_requests) + num(u.server_tool_use?.web_fetch_requests),
    seconds: Math.round(num(reply?.duration_ms) / 1000),
  };
}

export const readUsage = (file = USAGE_FILE) => readJsonl(file);

/** Runs are recorded by the Studio and by the fact check command at once, so each is one added line. */
export function recordUsage(entry, file = USAGE_FILE) {
  appendJsonl(file, entry);
}

const sum = (rows) => ({
  runs: rows.length,
  costUsd: Math.round(rows.reduce((n, r) => n + num(r.costUsd), 0) * 100) / 100,
  tokens: rows.reduce((n, r) => n + num(r.inputTokens) + num(r.outputTokens), 0),
});

/** Totals for the Studio: today (local day), the last 7 days, and what one finished puzzle has cost on average. */
export function usageTotals(rows = readUsage(), now = new Date()) {
  const day = (d) => new Date(d).toLocaleDateString('en-CA');
  const today = day(now);
  const weekAgo = now.getTime() - 7 * 86_400_000;
  const puzzles = new Set(rows.filter((r) => r.step === 'check' && r.idea).map((r) => r.idea));
  const onPuzzles = rows.filter((r) => puzzles.has(r.idea));
  return {
    today: sum(rows.filter((r) => day(r.at) === today)),
    week: sum(rows.filter((r) => new Date(r.at).getTime() >= weekAgo)),
    all: sum(rows),
    perPuzzle: puzzles.size ? Math.round((sum(onPuzzles).costUsd / puzzles.size) * 100) / 100 : null,
    tokensPerPuzzle: puzzles.size ? Math.round(sum(onPuzzles).tokens / puzzles.size) : null,
    models: MODELS,
    // The latest runs, newest first: what each one used.
    recent: rows.slice(-RECENT_RUNS).reverse(),
  };
}
