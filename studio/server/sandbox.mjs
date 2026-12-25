#!/usr/bin/env node
/**
 * A sandboxed PROBE Studio, for driving the app in a browser (Playwright) and
 * taking screenshots. It serves the real API and screens over this checkout's
 * files, so it reads and saves what the Studio does (the idea pile, the
 * schedule), but nothing here calls Claude or the host: write-ups and deploys
 * are simulated and say so.
 *
 *   node studio/server/sandbox.mjs [--port 5181]   prints SANDBOX_READY <url>; the token is "preview"
 */
import { randomBytes } from 'node:crypto';
import { openGame, ROOT } from '../../scripts/game.mjs';
import { createLock } from '../../scripts/writeup.mjs';
import { createHandler, serveStudio } from './index.mjs';
import { createStudio } from './studio.mjs';
import { createWriter } from './writer.mjs';

const TOKEN = 'preview';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Deploys and fact checks that print a few lines and succeed, without running anything. */
function simulatedJobs() {
  const jobs = new Map();
  const latest = new Map();
  return {
    start(kind, args) {
      const job = { id: randomBytes(6).toString('hex'), kind, args, lines: [], done: false, ok: null, startedAt: new Date().toISOString() };
      jobs.set(job.id, job);
      latest.set(kind, job);
      const lines = kind === 'deploy'
        ? ['== Checking the data', '== Running the tests', '== Building', args.includes('--dry') ? '== Dry run: nothing was deployed (sandbox)' : 'Live at https://probedaily.com (sandbox: nothing was deployed)']
        : ['Checking (sandbox: nothing was checked)'];
      (async () => {
        for (const line of lines) {
          await sleep(700);
          job.lines.push(line);
        }
        Object.assign(job, { done: true, ok: true });
      })();
      return job;
    },
    get: (id) => jobs.get(id),
    latest: (kind) => latest.get(kind) ?? null,
    idle: async () => {},
  };
}

/** A write-up that walks through its steps, reports some usage, then fails without writing anything. */
async function simulatedWriteUp({ idea, log, onUsage }) {
  log(`[${idea.id}] WRITING researching (sandbox)`);
  await sleep(4000);
  onUsage({ inputTokens: 41000, outputTokens: 5200, costUsd: 0.31, seconds: 8 });
  log(`[${idea.id}] CHECKING fact check (sandbox)`);
  await sleep(4000);
  log(`[${idea.id}] REVIEWING reviewing draft (sandbox)`);
  await sleep(2000);
  throw new Error('Sandbox: write-ups are simulated, so nothing was written.');
}

const flag = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
};

const game = await openGame();
const studio = createStudio({ game });
const lock = createLock();
// Nothing is recorded as failed: the idea goes back to the Queue as it was.
const writer = createWriter({ studio, game, lock, paused: true, recordFailure: () => {}, run: simulatedWriteUp });
let port = Number(flag('port') ?? 5181);
const api = createHandler({ studio, jobs: simulatedJobs(), token: TOKEN, port: () => port, writer, lock });
const { close } = await serveStudio({
  api,
  port,
  cacheDir: `${ROOT}/node_modules/.vite-studio-sandbox`,
  onListening(at) {
    port = at;
    console.log(`SANDBOX_READY http://127.0.0.1:${port}/?t=${TOKEN}`);
  },
});
const stop = async () => {
  await Promise.allSettled([close(), game.close()]);
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
