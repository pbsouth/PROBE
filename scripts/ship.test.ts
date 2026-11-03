import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import SCHEDULE from '../src/data/schedule.json';
import { formatSchedule } from './archive.mjs';
import { blockingChanges } from './ship.mjs';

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

describe('the schedule file', () => {
  it('is written one day per line, in date order', () => {
    expect(formatSchedule({ '2026-11-05': ['e2', 'r2'], '2026-11-04': ['e1', 'r1'] })).toBe(
      '{\n  "2026-11-04": ["e1", "r1"],\n  "2026-11-05": ["e2", "r2"]\n}\n',
    );
  });

  it('round-trips the real schedule unchanged', () => {
    expect(formatSchedule(SCHEDULE)).toBe(readFileSync('src/data/schedule.json', 'utf8'));
  });
});
