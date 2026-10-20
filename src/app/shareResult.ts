/**
 * Hands the share text to the platform: the share sheet on touch devices
 * that have one, otherwise the clipboard.
 */
export type ShareResult = 'shared' | 'copied' | 'cancelled' | 'failed';

export interface ShareEnv {
  readonly share?: (data: { text: string }) => Promise<void>;
  readonly writeText?: (text: string) => Promise<void>;
  /** Touch-first device: prefer the share sheet. */
  readonly coarse: boolean;
}

export function browserShareEnv(): ShareEnv {
  const nav = typeof navigator === 'undefined' ? undefined : navigator;
  return {
    share: nav?.share ? (data) => nav.share(data) : undefined,
    writeText: nav?.clipboard?.writeText ? (text) => nav.clipboard.writeText(text) : undefined,
    coarse: typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches,
  };
}

export async function shareResult(text: string, env: ShareEnv = browserShareEnv()): Promise<ShareResult> {
  if (env.coarse && env.share) {
    try {
      await env.share({ text });
      return 'shared';
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') return 'cancelled';
      // Fall through to the clipboard.
    }
  }
  if (env.writeText) {
    try {
      await env.writeText(text);
      return 'copied';
    } catch {
      return 'failed';
    }
  }
  return 'failed';
}

export const SHARE_TOAST: Record<ShareResult, string | null> = {
  shared: 'Result shared',
  copied: 'Result copied',
  cancelled: null,
  failed: 'Could not share',
};
