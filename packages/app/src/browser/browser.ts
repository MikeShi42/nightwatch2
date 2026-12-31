import { isPublic, pageAddress } from '@nightwatch/daemon/web/address';
import { measurePage } from '@nightwatch/daemon/web/measure';
import { readPage, readResults, sendForm } from '@nightwatch/daemon/web/page';
import type {
  BrowserReply,
  BrowserRequest,
  Drawing,
  Flaw,
  Look,
  WebPage,
} from '@nightwatch/daemon/web';
import { app, BrowserWindow, session, type Session } from 'electron';
import {
  claimPageFrames,
  servePageFrames,
  start as frameStart,
} from '../main/page-frame.ts';

/*
 * A browser without a window, a dock icon, cookies that last, or any tie to
 * the user's own browser. The daemon starts it, and it ends with the daemon.
 */
const OPEN_LIMIT = 25_000;
const QUIET = 700;
const SETTLE_LIMIT = 4000;
const DRAW_LIMIT = 15_000;
/** Longer pages are measured to here, and pictures stop sooner. */
const TALLEST = 5000;
const TALLEST_PICTURE = 1400;
/** Tests serve their pages from this machine. */
const allowed = new Set((process.env.NIGHTWATCH_WEB_TEST ?? '').split(','));
const searchPage =
  process.env.NIGHTWATCH_WEB_SEARCH ?? 'https://html.duckduckgo.com/html/';

claimPageFrames();
app.setActivationPolicy('prohibited');
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.on('window-all-closed', () => undefined);

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
let blocked = '';
/** What the site last answered for the page itself. */
let status = 0;

/** A public name can still point inside the user's network. */
async function mayReach(web: Session, address: string): Promise<boolean> {
  const url = new URL(address);
  if (!/^(https?|wss?):$/.test(url.protocol))
    return ['data:', 'blob:', 'about:'].includes(url.protocol);
  if (allowed.has(url.host)) return true;
  try {
    const { endpoints } = await web.resolveHost(url.hostname);
    return (
      endpoints.length > 0 && endpoints.every(({ address: ip }) => isPublic(ip))
    );
  } catch {
    return false;
  }
}

/** Forgets everything between one piece of work and the next. */
function openWindow() {
  const web = session.fromPartition(`web-${String(Math.random())}`);
  web.webRequest.onBeforeRequest((details, answer) => {
    void mayReach(web, details.url).then(may => {
      if (!may && details.resourceType === 'mainFrame')
        blocked = 'That address can’t be reached, or isn’t on the public web.';
      answer({ cancel: !may });
    });
  });
  web.webRequest.onHeadersReceived((details, answer) => {
    const type = Object.entries(details.responseHeaders ?? {}).find(
      ([name]) => name.toLowerCase() === 'content-type',
    )?.[1][0];
    if (details.resourceType === 'mainFrame') status = details.statusCode;
    const page = !type || /html|text\/plain|json|xml/i.test(type);
    if (details.resourceType === 'mainFrame' && !page)
      blocked = 'That is a file, not a page. Files can’t be opened yet.';
    answer({ cancel: details.resourceType === 'mainFrame' && !page });
  });
  web.setPermissionRequestHandler((_page, _permission, answer) => {
    answer(false);
  });
  web.setPermissionCheckHandler(() => false);
  web.on('will-download', event => {
    event.preventDefault();
  });
  const window = new BrowserWindow({
    show: false,
    width: 1280,
    height: 1600,
    webPreferences: {
      session: web,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      images: false,
      autoplayPolicy: 'user-gesture-required',
    },
  });
  const page = window.webContents;
  page.setAudioMuted(true);
  page.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
  page.setWindowOpenHandler(() => ({ action: 'deny' }));
  page.setUserAgent(
    page.getUserAgent().replace(/ (Electron|@?nightwatch\S*)\/\S+/gi, ''),
  );
  page.on('will-prevent-unload', event => {
    event.preventDefault();
  });
  return window;
}

const inPage = (window: BrowserWindow, code: string) =>
  window.webContents.executeJavaScriptInIsolatedWorld(7, [
    { code },
  ]) as Promise<unknown>;

/** Many pages fill themselves in after they load. */
async function settle(window: BrowserWindow) {
  const until = Date.now() + SETTLE_LIMIT;
  let size = -1;
  let same = 0;
  for (;;) {
    const now = await inPage(
      window,
      'document.body ? document.body.innerText.length : 0',
    ).catch(() => 0);
    same = now === size ? same + 1 : 0;
    // A near-empty page is more likely still on its way.
    if (same >= (Number(now) > 200 ? 1 : 2) || Date.now() > until) return;
    size = Number(now);
    await pause(QUIET);
  }
}

async function load(window: BrowserWindow, url: string) {
  blocked = '';
  status = 0;
  const loaded = window.loadURL(pageAddress(url)).then(
    () => 'loaded',
    (error: unknown) => {
      // A page that sends the visitor on ends the first load early.
      if ((error as { code?: string }).code === 'ERR_ABORTED' && !blocked)
        return 'loaded';
      throw new Error(blocked || 'The page didn’t open.');
    },
  );
  const shown = await Promise.race([
    loaded,
    pause(OPEN_LIMIT).then(() => 'slow'),
  ]);
  loaded.catch(() => undefined);
  // Slow extras don't matter if the page itself is there.
  if (shown === 'slow' && !window.webContents.getURL())
    throw new Error('The page took too long.');
  await settle(window);
  // Checked last, since some sites let a visitor in after a first refusal.
  if (status >= 400)
    throw new Error(`The site answered with an error (${status}).`);
}

const read = (window: BrowserWindow) =>
  inPage(window, `(${readPage.toString()})()`) as Promise<WebPage>;

/** Draws components in the frame the app uses, with nothing to reach from it. */
async function draw(drawing: Drawing): Promise<Look> {
  const { parts, code, scheme, colors, width, picture } = drawing;
  const own = session.fromPartition(`draw-${String(Math.random())}`);
  servePageFrames(own.protocol);
  own.webRequest.onBeforeRequest(({ url }, reply) => {
    reply({ cancel: !url.startsWith(frameStart) && !url.startsWith('data:') });
  });
  own.setPermissionRequestHandler((_page, _permission, reply) => {
    reply(false);
  });
  own.setPermissionCheckHandler(() => false);
  const window = new BrowserWindow({
    show: false,
    frame: false,
    enableLargerThanScreen: true,
    useContentSize: true,
    width,
    height: 800,
    backgroundColor: colors['--page'],
    webPreferences: {
      session: own,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  const page = window.webContents;
  page.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
  page.setWindowOpenHandler(() => ({ action: 'deny' }));
  page.on('will-navigate', event => {
    event.preventDefault();
  });
  const work = async (): Promise<Look> => {
    await window.loadURL(frameStart);
    const message = { blocks: parts, code, scheme, colors };
    const { errors, height } = (await inPage(
      window,
      `(async () => {
        const errors = [];
        window.addEventListener('message', ({ data }) => {
          if (typeof data?.error === 'string')
            errors.push({ component: String(data.component), error: data.error });
        });
        document.documentElement.style.background = ${JSON.stringify(colors['--page'])};
        window.postMessage(${JSON.stringify(message)}, '*');
        const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
        const page = document.getElementById('page');
        for (let tries = 0; tries < 60 && !page.childElementCount && !errors.length; tries++)
          await pause(50);
        await document.fonts.ready;
        // Parts can fill themselves in a moment after they appear.
        await pause(200);
        return { errors, height: Math.ceil(page.getBoundingClientRect().height) };
      })()`,
    )) as { errors: Look['errors']; height: number };
    if (errors.length) return { errors, flaws: [] };
    // Only what is inside the window can be measured.
    window.setContentSize(width, Math.min(Math.max(height, 40), TALLEST));
    await pause(100);
    const flaws = (await inPage(
      window,
      `(${measurePage.toString()})()`,
    )) as Flaw[];
    if (!picture) return { errors, flaws };
    const taken = await page.capturePage(
      {
        x: 0,
        y: 0,
        width,
        height: Math.min(Math.max(height, 40), TALLEST_PICTURE),
      },
      { stayHidden: true },
    );
    // A Mac's screen has twice the dots, and a model has no use for them.
    const image =
      taken.getSize().width > width ? taken.resize({ width }) : taken;
    return { errors, flaws, picture: image.toPNG().toString('base64') };
  };
  const drawn = work();
  drawn.catch(() => undefined);
  try {
    return await Promise.race([
      drawn,
      pause(DRAW_LIMIT).then(() => {
        throw new Error('It took too long to draw.');
      }),
    ]);
  } finally {
    // Code that never ends would keep it from closing.
    page.forcefullyCrashRenderer();
    window.destroy();
  }
}

async function answer(request: BrowserRequest): Promise<unknown> {
  if (request.do === 'draw') return draw(request.drawing);
  const window = openWindow();
  try {
    if (request.do === 'search') {
      await load(
        window,
        `${searchPage}?q=${encodeURIComponent(request.words)}`,
      );
      const found = (await inPage(
        window,
        `(${readResults.toString()})()`,
      )) as unknown[];
      if (!found.length) {
        const { text } = await read(window);
        if (!/no results|no more results/i.test(text))
          throw new Error('The search page isn’t answering right now.');
      }
      return found;
    }
    if (request.do === 'open') {
      await load(window, request.url);
      return await read(window);
    }
    await load(window, request.form.url);
    const gone = new Promise(resolve => {
      window.webContents.once('did-start-navigation', resolve);
    });
    const failed = await inPage(
      window,
      `(() => { try { (${sendForm.toString()})(${JSON.stringify(request.form)}); return ''; } catch (error) { return error.message; } })()`,
    );
    if (typeof failed === 'string' && failed) throw new Error(failed);
    await Promise.race([gone, pause(2000)]);
    if (window.webContents.isLoading())
      await Promise.race([
        new Promise<void>(resolve => {
          window.webContents.once('did-stop-loading', () => {
            resolve();
          });
        }),
        pause(OPEN_LIMIT),
      ]);
    await settle(window);
    return await read(window);
  } finally {
    window.destroy();
  }
}

// One page at a time. Agents are in no hurry, and the Mac is shared.
let line = app.whenReady();
process.on('message', (request: BrowserRequest) => {
  line = line.then(async () => {
    const reply: BrowserReply = await answer(request).then(
      value => ({ id: request.id, value }),
      (error: unknown) => ({
        id: request.id,
        error: error instanceof Error ? error.message : String(error),
      }),
    );
    process.send?.(reply);
  });
});
process.on('disconnect', () => {
  app.quit();
});
