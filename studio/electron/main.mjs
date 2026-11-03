/**
 * PROBE Studio's window. Starts the local server (studio/server/index.mjs) with
 * the user's own node, waits for its address, and shows the app. Closing the
 * window quits the app and stops the server.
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

async function open() {
  const url = await startServer();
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
    if (!target.startsWith(local)) {
      event.preventDefault();
      if (/^https?:/.test(target)) shell.openExternal(target);
    }
  });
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
  app.on('before-quit', () => {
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
