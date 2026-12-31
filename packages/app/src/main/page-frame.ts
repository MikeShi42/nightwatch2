import { protocol, type Protocol, type WebContents } from 'electron';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

const scheme = 'nightwatch-page';
/** Where a frame starts, and all it can ever load from. */
export const start = `${scheme}://frame/`;
/** Everything there is at that address. */
const files: Record<string, { file: string; type: string }> = {
  '/': { file: 'frame.html', type: 'text/html; charset=utf-8' },
  '/frame.js': { file: 'frame.js', type: 'text/javascript; charset=utf-8' },
  '/frame.css': { file: 'frame.css', type: 'text/css; charset=utf-8' },
};
/** Code may run, and nothing may be loaded or sent. */
const policy = [
  "default-src 'none'",
  `script-src ${start}frame.js 'unsafe-eval'`,
  `style-src ${start}frame.css 'unsafe-inline'`,
  'img-src data:',
  'font-src data:',
  "form-action 'none'",
  "base-uri 'none'",
  'sandbox allow-scripts',
].join('; ');

/** Has to happen before the app is ready. */
export function claimPageFrames() {
  protocol.registerSchemesAsPrivileged([
    { scheme, privileges: { standard: true, secure: true } },
  ]);
}

/** Gives frames their files, in the app's own window or any other session. */
export function servePageFrames(where: Protocol) {
  where.handle(scheme, async ({ url }) => {
    const { host, pathname } = new URL(url);
    const found = host === 'frame' ? files[pathname] : undefined;
    if (!found) return new Response(null, { status: 404 });
    return new Response(
      new Uint8Array(await readFile(join(__dirname, 'frame', found.file))),
      {
        headers: {
          'Content-Type': found.type,
          'Content-Security-Policy': policy,
          'X-DNS-Prefetch-Control': 'off',
        },
      },
    );
  });
}

/** A frame shows what the app put in it, and never goes anywhere else. */
export function keepFramesInPlace(contents: WebContents) {
  contents.on('will-frame-navigate', event => {
    if (event.isMainFrame) return;
    if (event.url !== start && event.url !== 'about:srcdoc')
      event.preventDefault();
  });
  contents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
}
