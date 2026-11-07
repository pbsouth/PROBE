export const FILES: { rank: string; estimate: string; lexicon: string };
export function quote(text: string): string;
export function number(n: number): string;
export function serialize(kind: 'rank' | 'estimate', prompt: object): string;
export function findEntry(text: string, id: number): { start: number; end: number } | null;
export function withPrompt(text: string, kind: 'rank' | 'estimate', prompt: { id: number }): string;
export function writePrompt(kind: 'rank' | 'estimate', prompt: { id: number }, files?: typeof FILES, options?: { create?: boolean }): void;
export function withLexiconNames(text: string, category: string, names: readonly string[]): string;
export function addLexiconNames(category: string, names: readonly string[], files?: typeof FILES): void;
