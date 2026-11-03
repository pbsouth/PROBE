import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { approvedRefs, readApprovals, reviewState, setApproval } from './approvals.mjs';

const file = () => join(mkdtempSync(join(tmpdir(), 'approvals-')), 'approvals.json');

describe('prompt approvals', () => {
  it('records a yes or a no and clears it again', () => {
    const f = file();
    setApproval('r15', 'yes', f);
    setApproval('e74', 'no', f);
    expect(Object.keys(readApprovals(f))).toEqual(['e74', 'r15']);
    setApproval('r15', null, f);
    expect(readApprovals(f)).not.toHaveProperty('r15');
  });

  it('puts only yeses in the pool, counting prompts written from kept ideas', () => {
    const approvals = { r1: { verdict: 'yes' as const, at: '' }, r2: { verdict: 'no' as const, at: '' } };
    const ideas = [{ status: 'promoted', ref: 'e9' }, { status: 'promoted', ref: 'r2' }, { status: 'keep', ref: 'e10' }];
    expect([...approvedRefs(approvals, ideas)].sort()).toEqual(['e9', 'r1']);
    expect([reviewState('e9', approvals, ideas), reviewState('r2', approvals, ideas), reviewState('e10', approvals, ideas)]).toEqual(['yes', 'no', 'pending']);
  });

  it('refuses a bad ref or verdict', () => {
    expect(() => setApproval('x1', 'yes', file())).toThrow(/not a prompt ref/);
    expect(() => setApproval('r1', 'maybe' as never, file())).toThrow(/unknown verdict/);
  });
});
