/**
 * Which prompts the editor has said yes to. Only approved prompts are in the
 * pool the week is planned from, and live deploys refuse days holding any
 * other. A no keeps a prompt out of the pool without retiring it, so the
 * game's own random fallback (and so today's puzzle) never changes.
 *
 *   archive/approvals.json   { "r15": { "verdict": "yes", "at": "2026-11-03T..." }, ... }
 *
 * A prompt written up from an idea the editor kept counts as approved too:
 * they already said yes to it in the idea pile.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const APPROVALS_FILE = join(ROOT, 'archive/approvals.json');

export function readApprovals(file = APPROVALS_FILE) {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
}

/** Record a yes or no for a ref, or clear it with null. Returns the new map. */
export function setApproval(ref, verdict, file = APPROVALS_FILE) {
  if (!/^[re]\d+$/.test(ref)) throw new Error(`not a prompt ref: ${ref}`);
  if (verdict !== null && verdict !== 'yes' && verdict !== 'no') throw new Error(`unknown verdict ${verdict}`);
  const approvals = readApprovals(file);
  if (verdict === null) delete approvals[ref];
  else approvals[ref] = { verdict, at: new Date().toISOString() };
  const sorted = Object.fromEntries(Object.keys(approvals).sort((a, b) => a[0].localeCompare(b[0]) || Number(a.slice(1)) - Number(b.slice(1))).map((k) => [k, approvals[k]]));
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(`${file}.${process.pid}.tmp`, `${JSON.stringify(sorted, null, 2)}\n`);
  renameSync(`${file}.${process.pid}.tmp`, file);
  return sorted;
}

/** 'yes' | 'no' | 'pending' for one ref; a promoted idea's prompt counts as yes. */
export function reviewState(ref, approvals, ideas = []) {
  const own = approvals[ref]?.verdict;
  if (own) return own;
  return ideas.some((i) => i.status === 'promoted' && i.ref === ref) ? 'yes' : 'pending';
}

export function approvedRefs(approvals, ideas = []) {
  const refs = new Set(Object.entries(approvals).filter(([, a]) => a.verdict === 'yes').map(([r]) => r));
  for (const i of ideas) if (i.status === 'promoted' && i.ref && approvals[i.ref]?.verdict !== 'no') refs.add(i.ref);
  return refs;
}
