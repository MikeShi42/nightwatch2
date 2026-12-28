/**
 * Makes Nightwatch.app from the last build, for this Mac. There is no
 * certificate to sign it with, so other Macs will warn about it.
 */
import { packager } from '@electron/packager';
import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, URL } from 'node:url';

const at = path => fileURLToPath(new URL(`../${path}`, import.meta.url));
const built = at('packages/app/dist');
if (!existsSync(join(built, 'main.cjs'))) throw new Error('Build it first.');
const { version, devDependencies } = JSON.parse(
  readFileSync(at('package.json'), 'utf8'),
);
const work = mkdtempSync(join(tmpdir(), 'nw-package-'));
try {
  // Everything is bundled already, so the app is the build and nothing else.
  const app = join(work, 'app');
  cpSync(built, app, { recursive: true, verbatimSymlinks: true });
  writeFileSync(
    join(app, 'package.json'),
    JSON.stringify({ name: 'nightwatch', version, main: 'main.cjs' }),
  );
  const icons = join(work, 'icon.iconset');
  mkdirSync(icons);
  for (const size of [16, 32, 128, 256, 512])
    for (const scale of [1, 2])
      execFileSync('sips', [
        ...['-s', 'format', 'png', '-z', `${size * scale}`, `${size * scale}`],
        ...[at('scripts/icon.svg'), '--out'],
        join(icons, `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`),
      ]);
  execFileSync('iconutil', ['-c', 'icns', icons]);
  const [folder] = await packager({
    dir: app,
    // Elsewhere to try a build without touching the app in use.
    out: process.env.OUT ?? at('dist'),
    overwrite: true,
    platform: 'darwin',
    arch: process.arch,
    electronVersion: devDependencies.electron,
    name: 'Nightwatch',
    appBundleId: 'app.nightwatch',
    appCategoryType: 'public.app-category.productivity',
    icon: join(work, 'icon.icns'),
    // The daemon, model server and sandbox run from these files directly.
    asar: false,
    prune: false,
    quiet: true,
  });
  const made = join(folder, 'Nightwatch.app');
  // An identity of its own on this Mac, so macOS will start it.
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', made], {
    stdio: 'ignore',
  });
  execFileSync('codesign', ['--verify', '--deep', '--strict', made]);
  console.log(made);
} finally {
  rmSync(work, { recursive: true, force: true });
}
