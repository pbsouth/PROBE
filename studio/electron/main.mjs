/**
 * PROBE Studio's window. Starts the local server (studio/server/index.mjs) with
 * the user's own node, waits for its address, and shows the app. Closing the
 * window quits the app and stops the server. While a publish or a write-up
 * runs, it asks first.
 *
 * Apps opened from the Dock get a bare PATH, so the user's login-shell PATH is
 * borrowed first: the server needs node, npm, git and firebase.
 */
import { app, BrowserWindow, dialog, Menu, nativeTheme, shell } from 'electron';
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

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

/** Work the server has in hand that a quit would cut off or hide. Nothing when it cannot be asked. */
async function unfinishedWork() {
  if (!studioUrl) return { deploying: false, writing: 0 };
  const { origin, searchParams } = new URL(studioUrl);
  const ask = async (path) => {
    const res = await fetch(`${origin}${path}`, { headers: { 'x-studio-token': searchParams.get('t') ?? '' }, signal: AbortSignal.timeout(2000) });
    return res.ok ? res.json() : {};
  };
  try {
    const [{ job }, writer] = await Promise.all([ask('/api/jobs/latest/deploy'), ask('/api/writer')]);
    return { deploying: Boolean(job && !job.done), writing: (writer.active?.length ?? 0) + (writer.waiting?.length ?? 0) };
  } catch {
    return { deploying: false, writing: 0 };
  }
}

let quitConfirmed = false;
let quitAsking = false;

/**
 * Holds a quit or a window close until the editor has been asked about work
 * in progress. The server lets a running publish finish after the window is
 * gone, but then nobody sees how it ended.
 */
function holdQuit(event) {
  if (quitConfirmed) return;
  event.preventDefault();
  if (quitAsking) return;
  quitAsking = true;
  (async () => {
    const { deploying, writing } = await unfinishedWork();
    if (!deploying && !writing) return true;
    const detail = [
      deploying && 'A publish is running. It will finish if you quit, but you will not see whether it worked.',
      writing && `${writing} write-up${writing === 1 ? ' is' : 's are'} in progress. Quitting loses that work, and the ideas go back to the Queue.`,
    ].filter(Boolean).join('\n\n');
    const options = { type: 'warning', message: 'PROBE Studio is still working', detail, buttons: ['Keep open', 'Quit'], defaultId: 0, cancelId: 0 };
    const { response } = await (window ? dialog.showMessageBox(window, options) : dialog.showMessageBox(options));
    return response === 1;
  })().catch(() => true).then((quit) => {
    quitAsking = false;
    if (!quit) return;
    quitConfirmed = true;
    app.quit();
  });
}

async function open() {
  const url = await startServer();
  studioUrl = url;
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
    // Compared as origins: a look-alike such as http://127.0.0.1:5180@evil.example starts with the same text.
    let same = false;
    try { same = new URL(target).origin === local; } catch { /* not a URL: blocked */ }
    if (!same) {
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
    holdQuit(event);
    if (!quitConfirmed) return;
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
