import react from '@vitejs/plugin-react';
import { build } from 'esbuild';
import { randomUUID } from 'node:crypto';
import { cpSync, existsSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, URL } from 'node:url';
import { build as buildPages } from 'vite';

const at = path => fileURLToPath(new URL(`../${path}`, import.meta.url));
const out = at('packages/app/dist');
rmSync(out, { recursive: true, force: true });

const node = {
  bundle: true,
  platform: 'node',
  target: 'node24',
  logLevel: 'warning',
  external: ['electron'],
  // How the app knows that the background program is from the same build.
  define: { 'process.env.NIGHTWATCH_BUILD': JSON.stringify(randomUUID()) },
};
await Promise.all([
  build({
    ...node,
    format: 'cjs',
    entryPoints: {
      main: at('packages/app/src/main/main.ts'),
      preload: at('packages/app/src/main/preload.ts'),
      browser: at('packages/app/src/browser/browser.ts'),
    },
    outdir: out,
    outExtension: { '.js': '.cjs' },
  }),
  build({
    ...node,
    format: 'esm',
    splitting: true,
    entryPoints: {
      daemon: at('packages/daemon/src/main.ts'),
      mcp: at('packages/daemon/src/mcp.ts'),
      'data-query': at('packages/daemon/src/made/data-query.ts'),
    },
    outdir: out,
    outExtension: { '.js': '.mjs' },
    chunkNames: 'daemon/[name]-[hash]',
    plugins: [
      {
        name: 'nightwatch-model-providers',
        setup(build) {
          // The daemon registers its own providers with Flue.
          build.onResolve(
            { filter: /^@earendil-works\/pi-ai\/providers\/all$/ },
            args => ({ path: args.path, namespace: 'nightwatch-models' }),
          );
          build.onLoad(
            { filter: /.*/, namespace: 'nightwatch-models' },
            () => ({ contents: 'export const builtinProviders = () => [];' }),
          );
        },
      },
    ],
    // Some packages inside still call require().
    banner: {
      js: "import { createRequire as nwRequire } from 'node:module'; const require = nwRequire(import.meta.url);",
    },
  }),
  // Pi's sandbox for code agents write. It starts a thread from this file.
  build({
    ...node,
    format: 'esm',
    stdin: {
      contents: "import '@earendil-works/pi-codemode/worker';",
      resolveDir: at('packages/daemon'),
    },
    outfile: `${out}/codemode-worker.mjs`,
  }),
  build({
    bundle: true,
    minify: true,
    format: 'iife',
    platform: 'browser',
    target: 'chrome150',
    logLevel: 'warning',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
    loader: { '.woff2': 'dataurl', '.woff': 'empty' },
    entryPoints: [
      at('packages/app/src/frame/frame.tsx'),
      at('packages/app/src/frame/frame.css'),
    ],
    outdir: `${out}/frame`,
  }),
  buildPages({
    configFile: false,
    root: at('packages/app/src/renderer'),
    base: './',
    logLevel: 'warn',
    plugins: [react()],
    build: { outDir: `${out}/renderer`, emptyOutDir: true },
  }),
]);

cpSync(at('packages/app/src/frame/frame.html'), `${out}/frame/frame.html`);
// Agents read these, to copy and change.
cpSync(at('packages/components/library'), `${out}/library`, {
  recursive: true,
});
cpSync(at('packages/daemon/skills'), `${out}/skills`, { recursive: true });
const sandbox = createRequire(
  realpathSync(at('packages/daemon/node_modules/@earendil-works/pi-codemode')) +
    '/package.json',
);
cpSync(sandbox.resolve('quickjs-wasi/quickjs.wasm'), `${out}/quickjs.wasm`);

// Only the model server and its libraries, not the archive's other tools.
const llama = at('vendor/llama');
if (existsSync(llama)) {
  for (const name of readdirSync(llama))
    if (
      /^(llama-server|LICENSE|lib(?!llama-(?!server|common)).+\.dylib)$/.test(
        name,
      )
    )
      cpSync(`${llama}/${name}`, `${out}/llama/${name}`, {
        verbatimSymlinks: true,
      });
} else console.warn('No llama.cpp. Run `pnpm fetch-llama` to include it.');
