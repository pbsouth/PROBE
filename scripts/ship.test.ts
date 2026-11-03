import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import * as calendar from '../src/game/schedule';
import SCHEDULE from '../src/data/schedule.json';
import { blockingChanges, HORIZON } from './ship.mjs';

describe('the ship guard', () => {
  it('lets puzzle data, the archive and tooling through', () => {
    const porcelain = [' M src/data/schedule.json', '?? archive/', ' M archive/ideas.jsonl', ' M .claude/skills/x.md', '?? studio/app/main.tsx'].join('\n');
    expect(blockingChanges(porcelain)).toEqual([]);
  });

  it('stops on anything that would change the build', () => {
    const porcelain = [' M src/app/App.tsx', '?? scripts/new.mjs', 'R  src/data/a.ts -> src/game/b.ts', ' M package.json'].join('\n');
    expect(blockingChanges(porcelain)).toEqual(['src/app/App.tsx', 'scripts/new.mjs', 'src/game/b.ts', 'package.json']);
  });
});

describe('tomorrow --fill', () => {
  it('picks every unwritten day through a week ahead', () => {
    const run = spawnSync('node', ['scripts/tomorrow.mjs', '--fill', '--dry'], { encoding: 'utf8' });
    expect(run.status).toBe(0);
    const today = calendar.dateKey(new Date());
    const week = Array.from({ length: HORIZON }, (_, i) => calendar.addDays(today, i + 1));
    const schedule: Record<string, unknown> = SCHEDULE;
    for (const date of week) {
      if (!schedule[date]) expect(run.stdout).toContain(`${date}: picked`);
    }
    expect(run.stdout).not.toContain(`${calendar.addDays(today, HORIZON + 1)}: picked`);
  }, 30_000);
});
