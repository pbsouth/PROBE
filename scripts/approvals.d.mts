export type Verdict = 'yes' | 'no';
export type Approvals = Record<string, { verdict: Verdict; at: string }>;
export const APPROVALS_FILE: string;
export function readApprovals(file?: string): Approvals;
export function setApproval(ref: string, verdict: Verdict | null, file?: string): Approvals;
export function reviewState(ref: string, approvals: Approvals, ideas?: readonly { status: string; ref?: unknown }[]): Verdict | 'pending';
export function approvedRefs(approvals: Approvals, ideas?: readonly { status: string; ref?: unknown }[]): Set<string>;
