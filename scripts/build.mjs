import react from '@vitejs/plugin-react';
import { build } from 'esbuild';
import { rmSync } from 'node:fs';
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
};
await Promise.all([
  build({
    ...node,
    format: 'cjs',
    entryPoints: {
      main: at('packages/app/src/main/main.ts'),
      preload: at('packages/app/src/main/preload.ts'),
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
    },
    outdir: out,
    outExtension: { '.js': '.mjs' },
    chunkNames: 'daemon/[name]-[hash]',
    // Some packages inside still call require().
    banner: {
      js: "import { createRequire as nwRequire } from 'node:module'; const require = nwRequire(import.meta.url);",
    },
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
