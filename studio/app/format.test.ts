import { describe, expect, it } from 'vitest';
import { formatSeconds, formatTokens, formatUsd, writeEstimate } from './format';

describe('formatTokens', () => {
  it('keeps small counts whole, thousands in k and millions in M', () => {
    expect(formatTokens(950)).toBe('950');
    expect(formatTokens(66_600)).toBe('66.6k');
    expect(formatTokens(113_000)).toBe('113k');
    expect(formatTokens(11_457_000)).toBe('11.5M');
  });
});

describe('formatSeconds', () => {
  it('reads as seconds, minutes and seconds, or hours and minutes', () => {
    expect(formatSeconds(29)).toBe('29s');
    expect(formatSeconds(125)).toBe('2m 5s');
    expect(formatSeconds(3720)).toBe('1h 2m');
  });
});

describe('formatUsd', () => {
  it('shows dollars to the cent', () => {
    expect(formatUsd(0.2763)).toBe('$0.28');
    expect(formatUsd(0)).toBe('$0.00');
    expect(formatUsd(12.4)).toBe('$12.40');
  });
});

describe('writeEstimate', () => {
  it('multiplies the average write-up by how many are ticked', () => {
    expect(writeEstimate(3, 201_000)).toBe('about 603k tokens');
  });
  it('says nothing with nothing ticked or no usage logged yet', () => {
    expect(writeEstimate(0, 201_000)).toBeNull();
    expect(writeEstimate(2, null)).toBeNull();
  });
});
