export const DATA_FILES: readonly string[];
export const HORIZON: number;
export function buildEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
export function blockingChanges(porcelain: string): string[];
export function keepToday(schedule: Record<string, string[]>, today: string, playing: string[]): Record<string, string[]>;
type Exec = (command: string, args: string[], options?: { capture?: boolean; timeout?: number }) => { ok: boolean; out: string };
export function parseArgs(argv: readonly string[]): { dry: boolean; preview: string | undefined; message: string | undefined };
export function checkoutProblem(exec?: Exec): string | null;
export function liveReadProblem(live: { ok: boolean; error?: string; dates?: Record<string, string[]> }, run: { dry: boolean; preview: string | undefined }): string | null;
export function commitData(message: string, exec?: Exec): boolean;
export function commitRecord(today: string, exec?: Exec): boolean;
export function recordWentLive(input: {
  live: { ok: boolean; error?: string; dates: Record<string, string[]>; closes?: boolean } | undefined;
  today: string;
  schedule: Record<string, readonly string[]>;
  open: () => Promise<{ load: () => Promise<unknown>; close: () => Promise<unknown> }>;
  sync?: (input: any) => { recorded?: { date: string; day?: number; source?: string }[]; revised?: unknown[]; corrected?: unknown[]; error?: string };
}): Promise<string[]>;
