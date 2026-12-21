export interface CheckReport {
  ref: string; hash: string; at: string; question: string; verdict: 'pass' | 'fail';
  answer: { ok: boolean; note: string; correct?: string }; units: { ok: boolean; note: string };
  slider: { ok: boolean; note: string; suggestion?: string }; summary: string; sources: string[];
}
export const CHECKS_FILE: string;
export function researchDir(): string;
export function dropResearchDir(dir: string): void;
export function checkBrief(kind: 'rank' | 'estimate', prompt: unknown, mechanical: readonly string[]): string;
export function promptHash(prompt: unknown): string;
export function readChecks(file?: string): CheckReport[];
export function saveCheck(entry: CheckReport, file?: string): void;
export function latestChecks(checks?: readonly CheckReport[]): Map<string, CheckReport>;
export function checkState(ref: string, prompt: unknown, latest?: Map<string, CheckReport>): 'pass' | 'fail' | 'stale' | 'none';
export function unverified(refs: readonly string[], promptOf: (ref: string) => unknown, latest?: Map<string, CheckReport>): { ref: string; state: string }[];
