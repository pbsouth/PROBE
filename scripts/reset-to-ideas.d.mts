export function planReset(input: {
  schedule: Record<string, string[]>;
  retired: Record<string, string>;
  days: { date: string; source: string; refs: string[] }[];
  refs: string[];
  today: string;
}): { pinned: string[]; retiring: string[]; schedule: Record<string, string[]>; retired: Record<string, string> };
