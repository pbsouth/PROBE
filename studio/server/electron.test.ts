import { describe, expect, it } from 'vitest';
import { quitOffer, quitWarning, sameOrigin, unfinished } from '../electron/helpers.mjs';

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
    expect(unfinished({ job: { done: false } }, { active: [{ id: 'a' }], waiting: ['b', 'c'] })).toEqual({ deploying: true, writing: 3 });
  });

  it('finds nothing in a finished deploy, no deploy, or answers with fields missing', () => {
    expect(unfinished({ job: { done: true } }, { active: [], waiting: [] })).toEqual({ deploying: false, writing: 0 });
    expect(unfinished({ job: null }, {})).toEqual({ deploying: false, writing: 0 });
    expect(unfinished({}, {})).toEqual({ deploying: false, writing: 0 });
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
