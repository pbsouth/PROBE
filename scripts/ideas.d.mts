export interface Idea { id: string; kind: 'rank' | 'estimate' | 'raw'; q: string; status: 'new' | 'keep' | 'nope' | 'promoted'; [key: string]: unknown }
export const IDEAS_FILE: string;
export const STATUSES: readonly string[];
export function readIdeas(file?: string): Idea[];
export function writeIdeas(ideas: readonly Idea[], file?: string): void;
export function updateIdea(id: string, fields: Record<string, unknown>, file?: string): Idea;
export function addIdeas(fresh: readonly Record<string, unknown>[], file?: string): Idea[];
export function stats(ideas: readonly Idea[]): Record<string, Record<string, number>>;
