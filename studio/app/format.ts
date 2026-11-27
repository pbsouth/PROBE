/** How the Studio writes token counts, run times and API-price dollars. */

/** 950, 66.6k, 113k, 11.5M. */
export function formatTokens(n: number): string {
  if (n < 1000) return String(Math.round(n));
  if (n < 1_000_000) return `${(n / 1000).toFixed(n >= 100_000 ? 0 : 1)}k`;
  return `${(n / 1_000_000).toFixed(1)}M`;
}

/** 29s, 2m 5s, 1h 2m. */
export function formatSeconds(s: number): string {
  const whole = Math.round(s);
  if (whole < 60) return `${whole}s`;
  if (whole < 3600) return `${Math.floor(whole / 60)}m ${whole % 60}s`;
  return `${Math.floor(whole / 3600)}h ${Math.floor((whole % 3600) / 60)}m`;
}

/** $0.28: what the same tokens would cost at API prices. */
export const formatUsd = (x: number) => `$${x.toFixed(2)}`;

/** What writing up `count` ideas is likely to use, from the average finished puzzle. Null when there is nothing to go on. */
export function writeEstimate(count: number, tokensPerPuzzle: number | null): string | null {
  if (!count || tokensPerPuzzle === null) return null;
  return `about ${formatTokens(count * tokensPerPuzzle)} tokens`;
}
