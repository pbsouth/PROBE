export function splitAccording(q: string): { source: string; rest: string } | null;
export function openingProblems(q: string): string[];
export function listQuestion(q: string): string;
export function repairOpening(question: string, context?: { citation?: string; earlier?: string }): string | null;
