import { connectToDaemon, type DaemonClient } from '@nightwatch/daemon/client';
import { folders, sockets } from '@nightwatch/daemon/paths';
import type { ApiMethod, DaemonEvent } from '@nightwatch/shared';
import { app, BrowserWindow, dialog, ipcMain, protocol, shell } from 'electron';
import { spawn } from 'node:child_process';
import { mkdirSync, openSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  claimPageFrames,
  keepFramesInPlace,
  servePageFrames,
} from './page-frame.ts';

claimPageFrames();
void app.whenReady().then(() => {
  servePageFrames(protocol);
});
const { data } = folders();
// Each data folder is its own Nightwatch, with its own window.
app.setPath('userData', join(data, 'window'));
/** For tests: the whole app runs, but nothing appears or takes the focus. */
const hidden = process.env.NIGHTWATCH_HIDDEN === '1';
if (hidden) app.setActivationPolicy('prohibited');
let window: BrowserWindow | undefined;
let client: Promise<DaemonClient> | undefined;

/** Starts the background program. It outlives the app on purpose. */
function startDaemon() {
  mkdirSync(data, { recursive: true, mode: 0o700 });
  const log = openSync(join(data, 'daemon.log'), 'a', 0o600);
  spawn(process.execPath, [join(__dirname, 'daemon.mjs')], {
    detached: true,
    stdio: ['ignore', log, log],
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  }).unref();
}

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** After an update, the old background program makes way for the new one. */
async function replaceOldDaemon() {
  const running = await connectToDaemon(sockets(data).app).catch(() => null);
  if (!running) return;
  try {
    const { pid, build } = JSON.parse(
      readFileSync(join(data, 'daemon.json'), 'utf8'),
    ) as { pid: number; build?: string };
    if (build === process.env.NIGHTWATCH_BUILD) return;
    // It finishes what it is writing first. Work it had begun starts again.
    process.kill(pid, 'SIGTERM');
    for (let tries = 0; tries < 100; tries += 1) {
      await pause(100);
      const still = await connectToDaemon(sockets(data).app).catch(() => null);
      if (!still) return;
      still.close();
    }
  } catch {
    // It was started some other way, and is left alone.
  } finally {
    running.close();
  }
}
let checked: Promise<void> | undefined;

async function reachDaemon(): Promise<DaemonClient> {
  await (checked ??= replaceOldDaemon());
  const attempt = () =>
    connectToDaemon(sockets(data).app, {
      event(event: DaemonEvent) {
        window?.webContents.send('event', event);
      },
      closed() {
        client = undefined;
        window?.webContents.send('lost');
      },
    });
  try {
    return await attempt();
  } catch {
    startDaemon();
  }
  for (let tries = 0; tries < 150; tries += 1) {
    await pause(100);
    try {
      return await attempt();
    } catch {
      // Still starting.
    }
  }
  throw new Error('Nightwatch couldn’t start its background program.');
}

const daemon = () =>
  (client ??= reachDaemon().catch((error: unknown) => {
    client = undefined;
    throw error;
  }));

ipcMain.handle(
  'call',
  async (_event, method: ApiMethod, input: unknown): Promise<unknown> => {
    // Electron rewrites thrown errors, so the message travels as data.
    try {
      const call = (await daemon()).call as (
        method: ApiMethod,
        input?: unknown,
      ) => Promise<unknown>;
      return { result: await call(method, input) };
    } catch (error) {
      return { error: error instanceof Error ? error.message : String(error) };
    }
  },
);

ipcMain.handle('pick-folder', async (): Promise<string | null> => {
  if (!window) return null;
  // Other programs keep skills in hidden folders, such as ~/.claude/skills.
  const { canceled, filePaths } = await dialog.showOpenDialog(window, {
    message: 'Choose a folder that holds skills',
    buttonLabel: 'Use this folder',
    properties: ['openDirectory', 'showHiddenFiles'],
  });
  return canceled ? null : (filePaths[0] ?? null);
});

// The page can't say which folder, so it can't be used to open anything else.
ipcMain.handle('open-skills-folder', async (): Promise<string> => {
  const { own } = await (await daemon()).call('skills');
  return shell.openPath(own.replace(/^~(?=\/)/, app.getPath('home')));
});

function openWindow() {
  window = new BrowserWindow({
    width: 1340,
    height: 860,
    minWidth: 760,
    minHeight: 480,
    show: false,
    backgroundColor: '#000000',
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 18, y: 17 },
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      // A window that is never shown would otherwise stop drawing.
      backgroundThrottling: !hidden,
    },
  });
  if (!hidden) window.once('ready-to-show', () => window?.show());
  window.on('closed', () => {
    window = undefined;
  });
  const { webContents } = window;
  webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  keepFramesInPlace(webContents);
  webContents.on('will-navigate', event => {
    event.preventDefault();
  });
  webContents.session.setPermissionRequestHandler(
    (_contents, _name, answer) => {
      answer(false);
    },
  );
  // Set when the eval runner opens a finished run, so it can't pass for real.
  const { NIGHTWATCH_EVAL: name, NIGHTWATCH_EVAL_AGENT: agent } = process.env;
  void window.loadFile(join(__dirname, 'renderer/index.html'), {
    query: name ? { eval: name, agent: agent ?? 'main' } : {},
  });
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    window?.focus();
  });
  app.on('activate', () => {
    if (!window) openWindow();
  });
  // The daemon does the work, so nothing needs the app to stay open.
  app.on('window-all-closed', () => {
    app.quit();
  });
  void app.whenReady().then(openWindow);
} else {
  app.quit();
}
