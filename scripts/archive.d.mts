export interface PlayedPrompt { ref: string; kind: 'rank' | 'estimate'; question: string; [key: string]: unknown }
export interface ArchivedDay { date: string; day: number; source: 'written' | 'random draw' | 'closed'; refs: string[]; prompts: PlayedPrompt[]; recordedAt: string; earlier?: { source: string; refs: string[]; prompts: PlayedPrompt[]; until: string }[] }
export interface Live { ok: boolean; dates: Record<string, string[]>; closes?: boolean; error?: string; checkedAt?: string }
export const CLOSED_SIGN: string;
export const RESET_REASON: string;
export function legacyDraw(game: any, date: string): any[] | null;
export const DAYS_FILE: string;
export const DEPLOYS_FILE: string;
export const SCHEDULE_FILE: string;
export function formatSchedule(schedule: Record<string, readonly string[]>): string;
export function readJsonl(file: string): any[];
export function writeJsonl(file: string, rows: readonly unknown[]): void;
export function readDays(file?: string): ArchivedDay[];
export function readDeploys(file?: string): any[];
export function appendDeploy(entry: object, file?: string): void;
export function playedRefs(days?: readonly ArchivedDay[]): Set<string>;
export function snapshot(spec: unknown): PlayedPrompt;
export function parseBundleSchedule(js: string): Record<string, string[]>;
export function fetchLive(site?: string): Promise<Live>;
export function syncArchive(input: {
  game: any; live: Live; today: string; schedule: Record<string, readonly string[]>;
  days?: ArchivedDay[]; dry?: boolean; now?: Date;
}): { recorded: ArchivedDay[]; corrected: { date: string; was: string[]; now: string[] | null }[]; revised?: ArchivedDay[]; schedule?: Record<string, string[]>; error?: string };
