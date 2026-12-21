export const SCHEMA: object;
export function ideaForBrief(idea: object): string;
export function writeBrief(input: { idea: object; categories: string[]; existing: string[]; retired: Record<string, string> }): string;
export function askClaude(prompt: string, schema?: object, label?: string, options?: { model?: string; onUsage?: (usage: any) => void; signal?: AbortSignal }): Promise<any>;
export function fixBrief(draft: { kind: string } & Record<string, unknown>, problems: string[], advice?: string[]): string;
export function noCategoryReason(prompt: { category?: string; items?: { name?: string }[] }): string;
export function parseArgs(argv: readonly string[]): { ids: string[]; parallel: number };
export function createLock(): <T>(task: () => Promise<T>) => Promise<T>;
export function writeUp(input: {
  idea: any; studio: any; game: any; lock: ReturnType<typeof createLock>; log: (line: string) => void;
  ask?: (prompt: string, schema?: object, label?: string, options?: { onUsage?: (usage: any) => void }) => Promise<any>;
  recordRun?: (row: any) => void;
  onUsage?: (row: any) => void;
  check?: (input: any) => Promise<any>;
  record?: (entry: any) => void;
  recordFailure?: (id: string, fields: Record<string, unknown>) => unknown;
}): Promise<boolean | 'unverified'>;
