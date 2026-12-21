export function commands(source: string): string[][];
export function blockedSwitch(
  command: string,
  cwd: string,
  isMain: (dir: string) => boolean,
  isRef: (dir: string, name: string) => boolean,
  env?: Record<string, string | undefined>,
): string | null;
export function isMainCheckout(dir: string): boolean;
export function isRef(dir: string, name: string): boolean;
export function offMain(branch: string | null, folder: string): string | null;
