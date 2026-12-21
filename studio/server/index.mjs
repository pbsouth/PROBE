#!/usr/bin/env node
/**
 * PROBE Studio's local server: the JSON API over studio.mjs, the app's UI, and
 * deploy jobs. It listens on 127.0.0.1 only and answers the API only with the
 * token printed at start, because it can edit the repo and deploy the site.
 *
 *   node studio/server/index.mjs          random port and token; prints STUDIO_READY <url>
 *   node studio/server/index.mjs --port 5180 --token dev   a fixed port and token
 *
 * This is the live Studio: it deploys the site and spends Claude usage. To try
 * the screens in a browser, run the sandbox (studio/server/sandbox.mjs) instead.
 */
import { spawn } from 'node:child_process';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { openGame, ROOT } from '../../scripts/game.mjs';
import { createLock } from '../../scripts/writeup.mjs';
import { createStudio, StudioError } from './studio.mjs';
import { createWriter } from './writer.mjs';

const APP_ROOT = fileURLToPath(new URL('../app', import.meta.url));
const MAX_BODY = 1_000_000;

/**
 * A fingerprint of the server's own code (studio/server and scripts). The
 * window reloads its screens from disk, but this process keeps the code it
 * started with, so after an update the two can disagree. Each response says
 * when they do, and the app asks to be reopened.
 */
export function codeFingerprint(root = ROOT) {
  const hash = createHash('sha256');
  for (const dir of ['studio/server', 'scripts']) {
    for (const name of readdirSync(join(root, dir)).filter((n) => n.endsWith('.mjs')).sort()) {
      const { mtimeMs, size } = statSync(join(root, dir, name));
      hash.update(`${dir}/${name}:${mtimeMs}:${size};`);
    }
  }
  return hash.digest('hex').slice(0, 16);
}
const STARTED_WITH = codeFingerprint();
const stale = () => { try { return codeFingerprint() !== STARTED_WITH; } catch { return false; } };

/** Deploys and fact checks, run as child scripts and kept in memory while the app is open. */
export function createJobs({ scripts = { deploy: 'scripts/ship.mjs', verify: 'scripts/verify.mjs' } } = {}) {
  const jobs = new Map();
  const running = new Map();
  const finished = new Map();
  const children = new Map();
  const busy = { deploy: 'A deploy is already running.', verify: 'A fact check is already running.' };
  return {
    start(kind, args) {
      if (running.get(kind) && !running.get(kind).done) throw new StudioError(busy[kind], 409);
      const id = randomBytes(6).toString('hex');
      const job = { id, kind, args, lines: [], done: false, ok: null, startedAt: new Date().toISOString() };
      const child = spawn(process.execPath, [scripts[kind], ...args], { cwd: ROOT, env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' } });
      const take = (chunk) => job.lines.push(...String(chunk).replace(/\x1b\[[0-9;]*m/g, '').split('\n').filter((l, i, a) => l || i < a.length - 1));
      child.stdout.on('data', take);
      child.stderr.on('data', take);
      children.set(kind, child);
      finished.set(kind, new Promise((resolve) => {
        child.on('error', (error) => { job.lines.push(`Could not start: ${error.message}`); job.done = true; job.ok = false; resolve(); });
        child.on('close', (code) => { job.done = true; job.ok = code === 0; resolve(); });
      }));
      jobs.set(id, job);
      running.set(kind, job);
      return job;
    },
    get: (id) => jobs.get(id),
    latest: (kind) => running.get(kind) ?? null,
    /** Resolves once no job of this kind is running. */
    idle: (kind) => finished.get(kind) ?? Promise.resolve(),
    /** Ends a running job of this kind. Meant for a fact check, which can be run again. */
    stop(kind) {
      if (running.get(kind) && !running.get(kind).done) children.get(kind)?.kill('SIGTERM');
    },
  };
}

/** Stands in for the write-up queue where there is none (tests of the API alone). */
const NO_WRITER = { enqueue() {}, drop() {}, runNow() {}, setPaused() {}, pending: () => [], state: () => ({ paused: true, parallel: 0, active: [], waiting: [], recent: [] }) };

export function createHandler({ studio, jobs, token, port, writer = NO_WRITER, lock = (task) => Promise.resolve().then(task) }) {
  const hosts = () => new Set([`127.0.0.1:${port()}`, `localhost:${port()}`]);
  const sameToken = (given) => {
    const a = Buffer.from(String(given ?? ''));
    const b = Buffer.from(token);
    return a.length === b.length && timingSafeEqual(a, b);
  };

  async function body(req) {
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY) throw new StudioError('Request too large.', 413);
      chunks.push(chunk);
    }
    if (!chunks.length) return {};
    let data;
    try {
      data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      throw new StudioError('Request body is not JSON.');
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new StudioError('Request body must be a JSON object.');
    return data;
  }

  const deployRunning = () => { const job = jobs.latest?.('deploy'); return Boolean(job && !job.done); };
  /**
   * Every route that writes the puzzle files runs in the one queue the deploy
   * start and the write-ups use, so two saves never read the same old files
   * and a deploy starts only between saves. A save that waited behind a deploy
   * start is refused: the editor made it before the deploy, and it would land
   * during or after it.
   */
  const saving = (handle) => (...args) => {
    const before = jobs.latest?.('deploy')?.id;
    return lock(() => {
      if (deployRunning() || jobs.latest?.('deploy')?.id !== before) throw new StudioError('A deploy started first. Wait for it to finish, then try again.', 409);
      return handle(...args);
    });
  };

  const routes = [
    // A deploy records the archive itself, so the overview leaves it alone while one runs.
    ['GET', /^\/api\/overview$/, (_, q) => studio.overview({ refreshLive: q.get('refresh') === '1', record: !deployRunning() })],
    ['GET', /^\/api\/pool$/, () => studio.poolList()],
    ['GET', /^\/api\/history$/, () => studio.history()],
    ['GET', /^\/api\/prompts\/([re]\d+)$/, (m) => studio.prompt(m[1])],
    ['POST', /^\/api\/prompts\/([re]\d+)\/check$/, (m, _, b) => studio.checkDraft(m[1], b.prompt ?? {})],
    ['PUT', /^\/api\/prompts\/([re]\d+)$/, saving((m, _, b) => studio.savePrompt(m[1], b.prompt ?? {}, { addNames: b.addNames === true }))],
    ['POST', /^\/api\/prompts\/([re]\d+)\/retire$/, saving((m, _, b) => studio.retire(m[1], b.why))],
    ['POST', /^\/api\/prompts\/([re]\d+)\/rewrite$/, saving((m, _, b) => studio.rewrite(m[1], b.why))],
    ['PUT', /^\/api\/days$/, saving((_, __, b) => studio.saveDays(b.changes, { before: b.before }))],
    ['POST', /^\/api\/fill$/, saving(() => studio.fill())],
    ['POST', /^\/api\/lexicon$/, saving((_, __, b) => studio.addNames(b.category, b.names ?? []))],
    ['GET', /^\/api\/ideas$/, (_, q) => studio.ideas(q.get('status'))],
    // A yes only puts an idea in line. Nothing is written until the editor picks it (/api/writer/run).
    ['POST', /^\/api\/ideas$/, (_, __, b) => studio.addIdea(b.q)],
    // Yeses already in the queue count toward the day, so picking twice does not double up.
    ['POST', /^\/api\/ideas\/pick$/, async () => {
      const queued = studio.ideas('keep').filter((i) => !i.failed).map((i) => i.id);
      return { picked: await studio.pickIdeas({ inflight: [...new Set([...queued, ...writer.pending()])] }) };
    }],
    ['PATCH', /^\/api\/ideas\/([\w.~:@+-]+)$/, (m, _, b) => {
      const idea = studio.decide(m[1], b);
      if (idea.status !== 'keep') writer.drop(idea.id);
      return idea;
    }],
    ['GET', /^\/api\/writer$/, () => writer.state()],
    // Write up the kept ideas the editor picked, in that order; a failed one gets a fresh try.
    ['POST', /^\/api\/writer\/run$/, (_, __, b) => {
      const ids = Array.isArray(b.ids) ? b.ids.map(String) : [String(b.id ?? '')];
      if (ids.length > 200) throw new StudioError('That is too many at once.');
      for (const id of ids) writer.runNow(studio.decide(id, { status: 'keep' }).id);
      return writer.state();
    }],
    // Take picked ideas that have not started back out of line. They stay yeses.
    ['POST', /^\/api\/writer\/cancel$/, (_, __, b) => {
      for (const id of Array.isArray(b.ids) ? b.ids : []) writer.drop(String(id));
      return writer.state();
    }],
    // A deploy starts between saves, never in the middle of one (the same queue the saves above and the write-ups use).
    ['POST', /^\/api\/deploy$/, (_, __, b) => {
      const args = b.dry ? ['--dry'] : b.preview ? ['--preview', 'studio-test'] : [];
      if (b.message) args.push('--message', String(b.message).slice(0, 200));
      return lock(() => jobs.start('deploy', args));
    }],
    ['POST', /^\/api\/verify$/, (_, __, b) => {
      const refs = (Array.isArray(b.refs) ? b.refs : []).filter((r) => /^[re]\d+$/.test(r));
      const args = [...refs, ...(b.week ? ['--week'] : []), ...(b.force ? ['--force'] : []), '--parallel', '4'];
      if (!refs.length && !b.week) throw new StudioError('Name prompts to check, or the week.');
      return jobs.start('verify', args);
    }],
    ['GET', /^\/api\/jobs\/latest\/(deploy|verify)$/, (m) => ({ job: jobs.latest(m[1]) })],
    ['GET', /^\/api\/jobs\/(\w+)$/, (m) => jobs.get(m[1]) ?? Promise.reject(new StudioError('No such job.', 404))],
  ];

  return async function api(req, res) {
    const send = (status, data) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...(stale() && { 'x-studio-stale': '1' }) });
      res.end(JSON.stringify(data));
    };
    if (!hosts().has(req.headers.host)) return send(403, { error: 'Unknown host.' });
    if (req.headers.origin && !hosts().has(req.headers.origin.replace(/^https?:\/\//, ''))) return send(403, { error: 'Cross-site request refused.' });
    if (!sameToken(req.headers['x-studio-token'])) return send(401, { error: 'Missing or wrong Studio token. Reopen the app.' });
    const url = new URL(req.url, 'http://studio');
    // A deploy reads the puzzle files more than once, so nothing may change them until it ends.
    if (req.method !== 'GET' && deployRunning() && !/^\/api\/(ideas|writer)/.test(url.pathname)) {
      return send(409, { error: 'A deploy is running. Wait for it to finish, then try again.' });
    }
    for (const [method, pattern, handle] of routes) {
      const match = url.pathname.match(pattern);
      if (!match || req.method !== method) continue;
      try {
        return send(200, await handle(match, url.searchParams, ['POST', 'PUT', 'PATCH'].includes(method) ? await body(req) : {}));
      } catch (error) {
        const status = error instanceof StudioError ? error.status : 500;
        if (status === 500) console.error(error);
        return send(status, { error: error.message });
      }
    }
    return send(404, { error: stale() ? 'PROBE Studio was updated while it was open. Quit it and open it again.' : 'No such endpoint.' });
  };
}

const flag = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? undefined : process.argv[i + 1];
};

/** The token the API asks for: the one given with --token, or a random one. */
export function startToken(given) {
  if (given === undefined) return randomBytes(24).toString('hex');
  // An empty value would switch the check off, and a missing one reads the next flag as the token.
  if (given.length < 3 || given.startsWith('--')) throw new Error('--token needs a value of 3 or more characters.');
  return given;
}

async function main() {
  const token = startToken(flag('token'));
  const game = await openGame();
  const studio = createStudio({ game });
  const jobs = createJobs();
  // One save at a time, and none while a deploy runs: it reads the puzzle files more than once.
  const lock = createLock();
  const save = (task) => lock(async () => { await jobs.idle('deploy'); return task(); });
  const fillDays = () => save(() => studio.fill({ auto: true })).catch((error) => { console.error(error); return { picked: [] }; });
  const writer = createWriter({
    studio,
    game,
    lock: save,
    // Nothing is written until the editor picks it: every run costs Claude usage.
    paused: true,
    // A verified prompt goes onto the next open day by itself.
    onLanded: async (done) => (done.outcome === 'ready' ? { filled: (await fillDays()).picked } : {}),
  });
  let port = Number(flag('port') ?? 0);
  const api = createHandler({ studio, jobs, token, port: () => port, writer, lock });
  const { close } = await serveStudio({
    api,
    port,
    onListening(at) {
      port = at;
      console.log(`STUDIO_READY http://127.0.0.1:${port}/?t=${token}`);
      // Place what is already verified. Yeses wait for the editor to pick them.
      fillDays();
    },
  });
  // When the window quits, its end of these pipes closes. A write to them must not end the wait below.
  process.stdout.on('error', () => {});
  process.stderr.on('error', () => {});
  let stopping = false;
  const stop = async () => {
    // A second signal does not wait.
    if (stopping) process.exit(1);
    stopping = true;
    // A fact check can be run again. A deploy is left to finish: cut short, it can stop between its commit and the upload.
    jobs.stop('verify');
    await Promise.allSettled([close(), game.close()]);
    await jobs.idle('deploy');
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

/**
 * The HTTP server: the API under /api/ and the app's screens (through Vite)
 * for everything else, on 127.0.0.1 only. `onListening` gets the real port
 * (port 0 picks a free one). Used by the Studio and by the sandbox.
 */
export async function serveStudio({ api, port = 0, onListening = () => {}, cacheDir = `${ROOT}/node_modules/.vite-studio` }) {
  let at = port;
  const server = createServer();
  const { createServer: createVite } = await import('vite');
  const react = (await import('@vitejs/plugin-react')).default;
  const ui = await createVite({
    root: APP_ROOT,
    configFile: false,
    plugins: [react()],
    logLevel: 'warn',
    appType: 'spa',
    cacheDir,
    server: { middlewareMode: true, hmr: { server }, fs: { allow: [ROOT] } },
  });
  server.on('request', (req, res) => {
    if (req.url.startsWith('/api/')) return api(req, res);
    if (!new Set([`127.0.0.1:${at}`, `localhost:${at}`]).has(req.headers.host)) {
      res.writeHead(403).end();
      return;
    }
    ui.middlewares(req, res);
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  at = server.address().port;
  onListening(at);
  return {
    port: at,
    // Open keep-alive connections would hold a waited-on close, so it is not awaited.
    close: () => { server.close(); return ui.close(); },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
