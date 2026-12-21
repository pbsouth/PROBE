import { describe, expect, it } from 'vitest';
import { MISSED_READS, missedReads, quitLater, quitOffer, quitWarning, sameOrigin, unfinished } from '../electron/helpers.mjs';

describe('sameOrigin', () => {
  const studio = 'http://127.0.0.1:5180';

  it('accepts the Studio\'s own pages', () => {
    expect(sameOrigin('http://127.0.0.1:5180/', studio)).toBe(true);
    expect(sameOrigin('http://127.0.0.1:5180/week?t=abc#top', studio)).toBe(true);
  });

  it('refuses an address that only starts with the Studio\'s', () => {
    expect(sameOrigin('http://127.0.0.1:5180@evil.example/', studio)).toBe(false);
    expect(sameOrigin('http://127.0.0.1:5180.evil.example/', studio)).toBe(false);
    expect(sameOrigin('http://127.0.0.1:51800/', studio)).toBe(false);
  });

  it('refuses another port, scheme or host, and text that is not an address', () => {
    expect(sameOrigin('http://127.0.0.1:5181/', studio)).toBe(false);
    expect(sameOrigin('https://127.0.0.1:5180/', studio)).toBe(false);
    expect(sameOrigin('http://localhost:5180/', studio)).toBe(false);
    expect(sameOrigin('file:///etc/hosts', studio)).toBe(false);
    expect(sameOrigin('not an address', studio)).toBe(false);
    expect(sameOrigin('', studio)).toBe(false);
  });
});

describe('unfinished', () => {
  it('counts a deploy that has not ended, and the write-ups running or picked', () => {
    expect(unfinished({ job: { done: false } }, { active: [{ id: 'a' }], waiting: ['b', 'c'] })).toEqual({ deploying: true, deployFailed: false, writing: 3 });
  });

  it('finds nothing in a finished deploy, no deploy, or answers with fields missing', () => {
    const nothing = { deploying: false, deployFailed: false, writing: 0 };
    expect(unfinished({ job: { done: true, ok: true } }, { active: [], waiting: [] })).toEqual(nothing);
    expect(unfinished({ job: { done: true } }, {})).toEqual(nothing);
    expect(unfinished({ job: null }, {})).toEqual(nothing);
    expect(unfinished({}, {})).toEqual(nothing);
  });

  it('says when the last deploy ended in a failure, and only then', () => {
    expect(unfinished({ job: { done: true, ok: false } }, {}).deployFailed).toBe(true);
    expect(unfinished({ job: { done: false, ok: null } }, {}).deployFailed).toBe(false);
  });
});

describe('quitLater', () => {
  it('waits while the publish runs', () => {
    expect(quitLater({ deploying: true, deployFailed: false, writing: 0 })).toBe('wait');
  });

  it('quits when the publish ended well', () => {
    expect(quitLater({ deploying: false, deployFailed: false, writing: 0 })).toBe('quit');
  });

  it('stays open when the publish failed, so that the failure is seen', () => {
    expect(quitLater({ deploying: false, deployFailed: true, writing: 0 })).toBe('stay');
  });
});

describe('missedReads', () => {
  it('starts again from zero after a read that was answered', () => {
    expect(missedReads(3, true)).toEqual({ missed: 0, silent: false });
  });

  it('calls the server silent only after several reads in a row went unanswered', () => {
    let missed = 0;
    for (let i = 1; i < MISSED_READS; i += 1) {
      const next = missedReads(missed, false);
      expect(next.silent).toBe(false);
      missed = next.missed;
    }
    expect(missedReads(missed, false)).toEqual({ missed: MISSED_READS, silent: true });
  });
});

describe('quitWarning', () => {
  it('is empty when nothing is in progress', () => {
    expect(quitWarning({ deploying: false, writing: 0 })).toBe('');
  });

  it('names a running publish', () => {
    expect(quitWarning({ deploying: true, writing: 0 })).toMatch(/^A publish is running\./);
  });

  it('says the Studio stays open for a publish, not that the publish goes on without it', () => {
    const text = quitWarning({ deploying: true, writing: 0 });
    expect(text).toMatch(/stays open until it ends/);
    expect(text).not.toMatch(/if you quit/);
  });

  it('counts the write-ups in the singular and the plural', () => {
    expect(quitWarning({ deploying: false, writing: 1 })).toMatch(/^1 write-up is in progress\./);
    expect(quitWarning({ deploying: false, writing: 4 })).toMatch(/^4 write-ups are in progress\./);
  });

  it('gives both, each in its own paragraph', () => {
    expect(quitWarning({ deploying: true, writing: 2 }).split('\n\n')).toHaveLength(2);
  });
});

describe('quitOffer', () => {
  it('holds nothing when nothing is in progress', () => {
    expect(quitOffer({ deploying: false, writing: 0 })).toBeNull();
  });

  it('offers no quit during a publish, only a quit after it ends', () => {
    for (const writing of [0, 2]) {
      const offer = quitOffer({ deploying: true, writing });
      expect(offer?.buttons).toEqual(['Keep open', 'Quit when the publish ends']);
      expect(offer?.quit).toBe('later');
    }
  });

  it('offers a quit now when only write-ups are in progress', () => {
    const offer = quitOffer({ deploying: false, writing: 1 });
    expect(offer?.buttons).toEqual(['Keep open', 'Quit']);
    expect(offer?.quit).toBe('now');
  });
});
