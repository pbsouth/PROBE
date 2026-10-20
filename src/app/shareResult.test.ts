import { describe, expect, it, vi } from 'vitest';
import { SHARE_TOAST, shareResult } from './shareResult';

const abort = Object.assign(new Error('cancelled'), { name: 'AbortError' });

describe('shareResult', () => {
  it('uses the share sheet on touch devices', async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    expect(await shareResult('t', { share, writeText: vi.fn(), coarse: true })).toBe('shared');
    expect(share).toHaveBeenCalledWith({ text: 't' });
  });

  it('treats closing the sheet as a cancel, not a failure', async () => {
    const writeText = vi.fn();
    expect(await shareResult('t', { share: vi.fn().mockRejectedValue(abort), writeText, coarse: true })).toBe('cancelled');
    expect(writeText).not.toHaveBeenCalled();
  });

  it('falls back to the clipboard when the sheet fails or on desktop', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    expect(await shareResult('t', { share: vi.fn().mockRejectedValue(new Error('nope')), writeText, coarse: true })).toBe('copied');
    expect(await shareResult('t', { share: vi.fn(), writeText, coarse: false })).toBe('copied');
  });

  it('reports failure when nothing works', async () => {
    expect(await shareResult('t', { writeText: vi.fn().mockRejectedValue(new Error('denied')), coarse: false })).toBe('failed');
    expect(await shareResult('t', { coarse: false })).toBe('failed');
  });

  it('has a toast for every result but a cancel', () => {
    expect(SHARE_TOAST.cancelled).toBeNull();
    expect(SHARE_TOAST.copied).toBe('Result copied');
  });
});
