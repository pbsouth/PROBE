#!/usr/bin/env node
/**
 * PROBE Studio's local server: the JSON API over studio.mjs, the app's UI, and
 * deploy jobs. It listens on 127.0.0.1 only and answers the API only with the
 * token printed at start, because it can edit the repo and deploy the site.
 *
 *   node studio/server/index.mjs          random port and token; prints STUDIO_READY <url>
 *   node studio/server/index.mjs --port 5180 --token dev   a fixed port and token, for the Browser pane
 */
import { spawn } from 'node:child_process';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { openGame, ROOT } from '../../scripts/game.mjs';
import { createStudio, StudioError } from './studio.mjs';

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
function createJobs() {
  const jobs = new Map();
  const running = new Map();
  const scripts = { deploy: 'scripts/ship.mjs', verify: 'scripts/verify.mjs', writeup: 'scripts/writeup.mjs' };
  const busy = { deploy: 'A deploy is already running.', verify: 'A fact check is already running.', writeup: 'A write-up is already running. Wait for it to finish.' };
  return {
    start(kind, args) {
      if (running.get(kind) && !running.get(kind).done) throw new StudioError(busy[kind], 409);
      const id = randomBytes(6).toString('hex');
      const job = { id, kind, args, lines: [], done: false, ok: null, startedAt: new Date().toISOString() };
      const child = spawn(process.execPath, [scripts[kind], ...args], { cwd: ROOT, env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' } });
      const take = (chunk) => job.lines.push(...String(chunk).replace(/\x1b\[[0-9;]*m/g, '').split('\n').filter((l, i, a) => l || i < a.length - 1));
      child.stdout.on('data', take);
      child.stderr.on('data', take);
      child.on('error', (error) => { job.lines.push(`Could not start: ${error.message}`); job.done = true; job.ok = false; });
      child.on('close', (code) => { job.done = true; job.ok = code === 0; });
      jobs.set(id, job);
      running.set(kind, job);
      return job;
    },
    get: (id) => jobs.get(id),
    latest: (kind) => running.get(kind) ?? null,
  };
}

export function createHandler({ studio, jobs, token, port }) {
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
    try {
      return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      throw new StudioError('Request body is not JSON.');
    }
  }

  const routes = [
    ['GET', /^\/api\/overview$/, (_, q) => studio.overview({ refreshLive: q.get('refresh') === '1' })],
    ['GET', /^\/api\/pool$/, () => studio.poolList()],
    ['GET', /^\/api\/history$/, () => studio.history()],
    ['GET', /^\/api\/prompts\/([re]\d+)$/, (m) => studio.prompt(m[1])],
    ['POST', /^\/api\/prompts\/([re]\d+)\/check$/, (m, _, b) => studio.checkDraft(m[1], b.prompt ?? {})],
    ['PUT', /^\/api\/prompts\/([re]\d+)$/, (m, _, b) => studio.savePrompt(m[1], b.prompt ?? {}, { addNames: b.addNames === true })],
    ['POST', /^\/api\/prompts\/([re]\d+)\/retire$/, (m, _, b) => studio.retire(m[1], b.why)],
    ['POST', /^\/api\/prompts\/([re]\d+)\/rewrite$/, (m, _, b) => studio.rewrite(m[1], b.why)],
    ['PUT', /^\/api\/days$/, (_, __, b) => studio.saveDays(b.changes)],
    ['POST', /^\/api\/fill$/, () => studio.fill()],
    ['POST', /^\/api\/lexicon$/, (_, __, b) => studio.addNames(b.category, b.names ?? [])],
    ['GET', /^\/api\/ideas$/, (_, q) => studio.ideas(q.get('status'))],
    ['POST', /^\/api\/ideas$/, (_, __, b) => studio.addIdea(b.q)],
    ['PATCH', /^\/api\/ideas\/([\w.~:@+-]+)$/, (m, _, b) => studio.decide(m[1], b)],
    ['POST', /^\/api\/deploy$/, (_, __, b) => {
      const args = b.dry ? ['--dry'] : b.preview ? ['--preview', 'studio-test'] : [];
      if (b.message) args.push('--message', String(b.message).slice(0, 200));
      return jobs.start('deploy', args);
    }],
    ['POST', /^\/api\/verify$/, (_, __, b) => {
      const refs = (Array.isArray(b.refs) ? b.refs : []).filter((r) => /^[re]\d+$/.test(r));
      const args = [...refs, ...(b.week ? ['--week'] : []), ...(b.force ? ['--force'] : []), '--parallel', '4'];
      if (!refs.length && !b.week) throw new StudioError('Name prompts to check, or the week.');
      return jobs.start('verify', args);
    }],
    ['POST', /^\/api\/writeup$/, (_, __, b) => {
      const ids = (Array.isArray(b.ids) ? b.ids : []).map(String).filter((id) => /^[\w.~:@+-]+$/.test(id));
      if (!ids.length) throw new StudioError('Pick kept ideas to write up.');
      return jobs.start('writeup', [...ids, '--parallel', '3']);
    }],
    ['GET', /^\/api\/jobs\/latest\/(deploy|verify|writeup)$/, (m) => ({ job: jobs.latest(m[1]) })],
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
    const deploying = jobs.latest?.('deploy');
    if (req.method !== 'GET' && deploying && !deploying.done && !url.pathname.startsWith('/api/ideas')) {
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

async function main() {
  const token = flag('token') ?? randomBytes(24).toString('hex');
  const game = await openGame();
  const studio = createStudio({ game });
  const jobs = createJobs();
  let port = Number(flag('port') ?? 0);
  const api = createHandler({ studio, jobs, token, port: () => port });

  const server = createServer();
  const { createServer: createVite } = await import('vite');
  const react = (await import('@vitejs/plugin-react')).default;
  const ui = await createVite({
    root: APP_ROOT,
    configFile: false,
    plugins: [react()],
    logLevel: 'warn',
    appType: 'spa',
    cacheDir: `${ROOT}/node_modules/.vite-studio`,
    server: { middlewareMode: true, hmr: { server }, fs: { allow: [ROOT] } },
  });
  server.on('request', (req, res) => {
    if (req.url.startsWith('/api/')) return api(req, res);
    if (!new Set([`127.0.0.1:${port}`, `localhost:${port}`]).has(req.headers.host)) {
      res.writeHead(403).end();
      return;
    }
    ui.middlewares(req, res);
  });
  server.listen(port, '127.0.0.1', () => {
    port = server.address().port;
    console.log(`STUDIO_READY http://127.0.0.1:${port}/?t=${token}`);
  });
  const stop = async () => {
    server.close();
    await Promise.allSettled([ui.close(), game.close()]);
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
