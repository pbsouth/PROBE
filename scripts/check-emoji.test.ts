import { describe, expect, it } from 'vitest';
import { findViolations } from './check-emoji.mjs';

// Written as escapes so this file stays plain ASCII.
const reasons = (text: string) => findViolations(text).map((v) => v.reason);

describe('findViolations', () => {
  it.each([
    ['grinning face', '\u{1F600}', 'emoji'],
    ['flag pair', '\u{1F1FA}\u{1F1F8}', 'emoji'],
    ['heart with emoji selector', '❤️', 'emoji'],
    ['check mark dingbat', '✓', 'miscellaneous symbols and dingbats'],
    ['black star', '★', 'miscellaneous symbols and dingbats'],
    ['right arrow', '→', 'arrows'],
    ['play triangle (emoji-capable shape)', '▶', 'emoji'],
    ['copyright sign (emoji-capable)', '©', 'emoji'],
    ['private use', '', 'private use'],
  ])('rejects %s', (_name, text, reason) => {
    expect(reasons(text)).toContain(reason);
  });

  it.each([
    ['ASCII', 'PROBE #12  Biggest countries [1][2][ ]'],
    ['accented Latin', 'São Paulo, Côte d’Ivoire, Åland'],
    ['superscript two', 'km²'],
    ['share cells: black and white squares', '■■□'],
    ['box drawing and blocks', '─│┌█░'],
    ['general punctuation', '— … ·'],
  ])('allows %s', (_name, text) => {
    expect(findViolations(text)).toEqual([]);
  });

  it('reports line and column', () => {
    const [hit] = findViolations('ok\nab\u{1F680}');
    expect(hit).toMatchObject({ line: 2, column: 3, codePoint: 'U+1F680' });
  });
});
