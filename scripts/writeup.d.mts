export const SCHEMA: object;
export function ideaForBrief(idea: object): string;
export function writeBrief(input: { idea: object; categories: string[]; existing: string[]; retired: Record<string, string> }): string;
export function askClaude(prompt: string, schema?: object, label?: string, options?: { model?: string; onUsage?: (usage: any) => void }): Promise<any>;
export function factCheckIssues(report: { verdict?: string; answer?: { ok?: boolean; note?: string; correct?: string }; units?: { ok?: boolean; note?: string }; slider?: { ok?: boolean; note?: string; suggestion?: string }; summary?: string } | null | undefined, kind: string): { problems: string[]; advice: string[] };
export function fixBrief(draft: { kind: string } & Record<string, unknown>, problems: string[], advice?: string[], options?: { report?: any }): string;
export function noCategoryReason(prompt: { category?: string; items?: { name?: string }[] }): string;
export function createLock(): <T>(task: () => Promise<T>) => Promise<T>;
export function writeUp(input: {
  idea: any; studio: any; game: any; lock: ReturnType<typeof createLock>; log: (line: string) => void;
  ask?: (prompt: string, schema?: object, label?: string, options?: { onUsage?: (usage: any) => void }) => Promise<any>;
  recordRun?: (row: any) => void;
  onUsage?: (row: any) => void;
  check?: (input: any) => Promise<any>;
  record?: (entry: any) => void;
  recordFailure?: (id: string, fields: Record<string, unknown>) => unknown;
}): Promise<boolean>;
