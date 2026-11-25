export const DATA_FILES: readonly string[];
export const HORIZON: number;
export function buildEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv;
export function blockingChanges(porcelain: string): string[];
export function keepToday(schedule: Record<string, string[]>, today: string, playing: string[]): Record<string, string[]>;
