/**
 * The game's own modules, loaded through Vite so scripts and the Studio use the
 * same rules the site does. `load()` drops Vite's module cache first, so a
 * prompt or schedule edited a moment ago is what comes back.
 *
 *   const game = await openGame();
 *   const { daily, scheduler, calendar, round } = await game.load();
 *   await game.close();
 */
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));

const MODULES = {
  daily: '/src/data/daily.ts',
  scheduler: '/src/game/scheduler.ts',
  calendar: '/src/game/schedule.ts',
  round: '/src/game/round.ts',
  surveys: '/src/data/surveys.ts',
  estimates: '/src/data/estimates.ts',
  lexicon: '/src/data/lexicon.ts',
  match: '/src/game/match.ts',
};

export async function openGame() {
  const { createServer } = await import('vite');
  const server = await createServer({
    root: ROOT,
    appType: 'custom',
    logLevel: 'error',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  });
  const graph = server.environments?.ssr?.moduleGraph ?? server.moduleGraph;
  return {
    async load() {
      graph.invalidateAll();
      const names = Object.keys(MODULES);
      const loaded = await Promise.all(names.map((n) => server.ssrLoadModule(MODULES[n])));
      return Object.fromEntries(names.map((n, i) => [n, loaded[i]]));
    },
    close: () => server.close(),
  };
}
