export const RESET_REASON: string;
export const SCHEMA: object;
export function ideaForBrief(idea: object): string;
export function writeBrief(input: { idea: object; categories: string[]; existing: string[]; retired: Record<string, string> }): string;
export function askClaude(prompt: string, schema?: object, label?: string): Promise<any>;
export function createLock(): <T>(task: () => Promise<T>) => Promise<T>;
export function writeUp(input: {
  idea: any; studio: any; game: any; lock: ReturnType<typeof createLock>; log: (line: string) => void;
  ask?: (prompt: string, schema?: object, label?: string) => Promise<any>;
  check?: (input: any) => Promise<any>;
  record?: (entry: any) => void;
  recordFailure?: (id: string, fields: Record<string, unknown>) => unknown;
}): Promise<boolean | 'unverified'>;
