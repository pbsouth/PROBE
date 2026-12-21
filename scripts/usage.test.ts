import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isSignInError, MODELS, readUsage, recordUsage, usageOf, usageTotals, type UsageRow } from './usage.mjs';

const row = (over: Partial<UsageRow>): UsageRow => ({ at: '2026-11-24T15:00:00Z', step: 'write', model: 'sonnet', costUsd: 0.1, inputTokens: 1000, outputTokens: 200, searches: 3, seconds: 60, ...over });

describe('Claude usage', () => {
  it('records a run as one more line, and leaves the lines before it as they are', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'usage-')), 'usage.jsonl');
    recordUsage(row({ idea: 'a' }), file);
    const first = readFileSync(file, 'utf8');
    recordUsage(row({ idea: 'b', step: 'check' }), file);
    expect(readFileSync(file, 'utf8').startsWith(first)).toBe(true);
    expect(readUsage(file).map((r) => r.idea)).toEqual(['a', 'b']);
  });

  it('reads what a run used out of its reply, cached tokens included', () => {
    const reply = {
      total_cost_usd: 0.4321, duration_ms: 95_400, modelUsage: { 'claude-sonnet-5-5': {} },
      usage: { input_tokens: 100, cache_creation_input_tokens: 2000, cache_read_input_tokens: 30_000, output_tokens: 900, server_tool_use: { web_search_requests: 4, web_fetch_requests: 2 } },
    };
    expect(usageOf(reply)).toEqual({ model: 'claude-sonnet-5-5', costUsd: 0.4321, inputTokens: 32_100, outputTokens: 900, searches: 6, seconds: 95 });
    expect(usageOf({})).toEqual({ model: '', costUsd: 0, inputTokens: 0, outputTokens: 0, searches: 0, seconds: 0 });
  });

  it('totals today, the week and everything, and averages over puzzles that reached their check', () => {
    const rows = [
      row({ idea: 'a' }), row({ idea: 'a', step: 'check', costUsd: 0.3 }),
      // Never reached a check: counted in the totals, not in the average per puzzle.
      row({ idea: 'b', costUsd: 0.2 }),
      row({ idea: 'c', at: '2026-11-20T15:00:00Z' }), row({ idea: 'c', at: '2026-11-20T15:05:00Z', step: 'check', costUsd: 0.5 }),
      row({ ref: 'e9', at: '2026-11-01T15:00:00Z', step: 'check', costUsd: 1 }),
    ];
    const totals = usageTotals(rows, new Date('2026-11-24T18:00:00Z'));
    expect(totals.today).toEqual({ runs: 3, costUsd: 0.6, tokens: 3600 });
    expect(totals.week).toMatchObject({ runs: 5, costUsd: 1.2 });
    expect(totals.all).toMatchObject({ runs: 6, costUsd: 2.2 });
    expect(totals.perPuzzle).toBe(0.5);
    expect(totals.tokensPerPuzzle).toBe(2400);
    expect(usageTotals([], new Date()).perPuzzle).toBeNull();
  });

  it('writes with a cheaper model than it checks with', () => {
    expect(MODELS).toEqual({ write: 'sonnet', check: 'fable' });
  });

  it('knows a signed-out failure from a real one', () => {
    expect(isSignInError('write-up: Failed to authenticate: this login reached its time limit')).toBe(true);
    expect(isSignInError('No reliable source for supermarket chili sales.')).toBe(false);
  });
});
