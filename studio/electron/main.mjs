/**
 * PROBE Studio's window. Starts the local server (studio/server/index.mjs) with
 * the user's own node, waits for its address, and shows the app. Closing the
 * window quits the app and stops the server. While a write-up runs, it asks
 * first. While a publish runs, it stays open until the publish ends, and it
 * stays open after a publish that failed.
 *
 * Apps opened from the Dock get a bare PATH, so the user's login-shell PATH is
 * borrowed first: the server needs node, npm, git and firebase.
 */
import { app, BrowserWindow, dialog, Menu, nativeTheme, shell } from 'electron';
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { missedReads, quitLater, quitOffer, sameOrigin, unfinished } from './helpers.mjs';

const REPO = fileURLToPath(new URL('../..', import.meta.url));
const SERVER = join(REPO, 'studio/server/index.mjs');

function loginPath() {
  const shellPath = process.env.SHELL || '/bin/zsh';
  const probe = spawnSync(shellPath, ['-ilc', 'printf "%s" "$PATH"'], { encoding: 'utf8', timeout: 5000 });
  const found = probe.status === 0 ? probe.stdout.trim().split('\n').at(-1) : '';
  return [found, '/opt/homebrew/bin', '/usr/local/bin', process.env.PATH].filter(Boolean).join(':');
}

let server = null;
let window = null;
/** The server's address with its token, once it is up. */
let studioUrl = null;

/** ~/Library/Logs/PROBE Studio/studio.log: what to read when the app will not open. */
function log(line) {
  try {
    const dir = app.getPath('logs');
    mkdirSync(dir, { recursive: true });
    appendFileSync(join(dir, 'studio.log'), `${new Date().toISOString()} ${line}\n`);
  } catch {
    // logging must never stop the app
  }
}

function startServer() {
  return new Promise((resolve, reject) => {
    const env = { ...process.env, PATH: loginPath(), ELECTRON_RUN_AS_NODE: undefined };
    server = spawn('node', [SERVER], { cwd: REPO, env });
    let output = '';
    const timer = setTimeout(() => reject(new Error(`The Studio server did not start within 60 seconds.\n\n${output.slice(-2000)}`)), 60_000);
    server.stdout.on('data', (chunk) => {
      output += chunk;
      const ready = output.match(/STUDIO_READY (\S+)/);
      if (ready) {
        log(`server ready at ${ready[1]} (repo ${REPO})`);
        clearTimeout(timer);
        resolve(ready[1]);
      }
    });
    server.stderr.on('data', (chunk) => { output += chunk; log(String(chunk).trimEnd()); });
    server.on('error', (error) => { clearTimeout(timer); reject(new Error(`Could not run node: ${error.message}. Is Node.js installed?`)); });
    server.on('exit', (code) => {
      clearTimeout(timer);
      // A server that is gone has no work to wait for.
      work = IDLE;
      if (window && !app.isQuitting) {
        dialog.showErrorBox('PROBE Studio stopped', `The Studio server exited (code ${code}).\n\n${output.slice(-2000)}`);
        app.quit();
      } else {
        reject(new Error(`The Studio server exited (code ${code}).\n\n${output.slice(-2000)}`));
      }
    });
  });
}

function menu() {
  return Menu.buildFromTemplate([
    { role: 'appMenu' },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }],
    },
    { role: 'windowMenu' },
  ]);
}

const IDLE = { deploying: false, deployFailed: false, writing: 0 };
/**
 * The work the server had in hand when it was last asked. A quit must be held
 * or let through at once, with no time to ask, so this is kept up to date by
 * watchWork. It can be two seconds old: a quit in the first two seconds of a
 * publish is not held.
 */
let work = IDLE;
/** The reads in a row that the server did not answer. */
let missed = 0;
/** Set by "Quit when the publish ends". */
let quitAfterDeploy = false;
let quitConfirmed = false;
let quitAsking = false;

/** Asks the server what a quit would cut off or hide. Keeps the last answer when it cannot be asked. */
async function readWork() {
  if (!studioUrl) return;
  const { origin, searchParams } = new URL(studioUrl);
  const ask = async (path) => {
    const res = await fetch(`${origin}${path}`, { headers: { 'x-studio-token': searchParams.get('t') ?? '' }, signal: AbortSignal.timeout(2000) });
    return res.ok ? res.json() : {};
  };
  let silent = false;
  try {
    const [{ job }, writer] = await Promise.all([ask('/api/jobs/latest/deploy'), ask('/api/writer')]);
    work = unfinished({ job }, writer);
    missed = 0;
  } catch {
    // The next turn asks again.
    ({ missed, silent } = missedReads(missed, false));
  }
  if (silent) {
    // A server that stopped answering cannot say that its publish ended. The editor can quit by hand again.
    work = IDLE;
    quitAfterDeploy = false;
    return;
  }
  if (!quitAfterDeploy || quitAsking) return;
  const next = quitLater(work);
  if (next === 'wait') return;
  quitAfterDeploy = false;
  if (next === 'stay') {
    // The publish failed: the window stays, in front, to show why.
    window?.show();
    return;
  }
  quitConfirmed = true;
  app.quit();
}

/** Reads the server's work every two seconds, one question at a time. */
function watchWork() {
  let asking = false;
  setInterval(() => {
    if (asking) return;
    asking = true;
    readWork().finally(() => { asking = false; });
  }, 2000);
}

/**
 * Holds a quit or a window close while a publish or a write-up runs, and asks
 * the editor. Returns whether it held it. With nothing in progress it does
 * not touch the event, so a restart or a log out of the Mac is not cancelled.
 */
function holdQuit(event) {
  if (quitConfirmed) return false;
  const offer = quitOffer(work);
  if (!offer) return false;
  event.preventDefault();
  if (quitAsking) return true;
  quitAsking = true;
  const options = { type: 'warning', message: 'PROBE Studio is still working', detail: offer.detail, buttons: offer.buttons, defaultId: 0, cancelId: 0 };
  (window ? dialog.showMessageBox(window, options) : dialog.showMessageBox(options)).then(({ response }) => response === 1, () => false).then((agreed) => {
    quitAsking = false;
    if (!agreed) return;
    if (offer.quit === 'later') {
      // readWork quits when the deploy ends well, and keeps the window when it fails.
      quitAfterDeploy = true;
      return;
    }
    quitConfirmed = true;
    app.quit();
  });
  return true;
}

async function open() {
  const url = await startServer();
  studioUrl = url;
  watchWork();
  const local = new URL(url).origin;
  window = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 980,
    minHeight: 640,
    title: 'PROBE Studio',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 14 },
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0f1115' : '#f6f7f9',
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  // Links to anywhere but the Studio itself open in the browser.
  window.webContents.setWindowOpenHandler(({ url: target }) => {
    if (/^https?:/.test(target)) shell.openExternal(target);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event, target) => {
    if (!sameOrigin(target, local)) {
      event.preventDefault();
      if (/^https?:/.test(target)) shell.openExternal(target);
    }
  });
  window.on('close', holdQuit);
  window.on('closed', () => { window = null; app.quit(); });
  await window.loadURL(url);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.setName('PROBE Studio');
  app.on('second-instance', () => {
    if (window) {
      if (window.isMinimized()) window.restore();
      window.focus();
    }
  });
  app.on('before-quit', (event) => {
    if (holdQuit(event)) return;
    app.isQuitting = true;
    server?.kill('SIGTERM');
  });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(menu());
    return open();
  }).catch((error) => {
    log(`could not start: ${error.message}`);
    dialog.showErrorBox('PROBE Studio could not start', error.message);
    app.quit();
  });
}
