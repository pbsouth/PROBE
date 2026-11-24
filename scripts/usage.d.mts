export interface UsageRow { at: string; idea?: string; ref?: string; q?: string; step: 'write' | 'fix' | 'check'; model: string; costUsd: number; inputTokens: number; outputTokens: number; searches: number; seconds: number }
export interface UsageSum { runs: number; costUsd: number; tokens: number }
export interface UsageTotals { today: UsageSum; week: UsageSum; all: UsageSum; perPuzzle: number | null; tokensPerPuzzle: number | null; models: { write: string; check: string }; recent: UsageRow[] }
export const USAGE_FILE: string;
export const MODELS: { write: string; check: string };
export function isSignInError(text: unknown): boolean;
export function usageOf(reply: unknown): Omit<UsageRow, 'at' | 'idea' | 'ref' | 'step'>;
export function readUsage(file?: string): UsageRow[];
export function recordUsage(entry: UsageRow, file?: string): void;
export function usageTotals(rows?: readonly UsageRow[], now?: Date): UsageTotals;
