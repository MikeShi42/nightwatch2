// Fetches the llama.cpp build that ships inside the app. Pinned, and checked
// before anything is unpacked. Run it once: `pnpm fetch-llama`.
import { Buffer } from 'node:buffer';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath, URL } from 'node:url';

// The commit tagged v1.2.0.
const build = 'b13368';
const sha256 =
  '615d610946ca893197d29d6fe4fced29db4a65aafc06c6883617902cdf8b066c';
const url = `https://github.com/ggml-org/llama.cpp/releases/download/${build}/llama-${build}-bin-macos-arm64.tar.gz`;

const folder = fileURLToPath(new URL('../vendor/llama', import.meta.url));
if (existsSync(`${folder}/${build}`)) {
  console.log(`llama.cpp ${build} is already here.`);
  process.exit(0);
}
const response = await globalThis.fetch(url);
if (!response.ok) throw new Error(`Download failed (${response.status}).`);
const archive = Buffer.from(await response.arrayBuffer());
const found = createHash('sha256').update(archive).digest('hex');
if (found !== sha256)
  throw new Error(`Checksum mismatch. Expected ${sha256}, got ${found}.`);
rmSync(folder, { recursive: true, force: true });
mkdirSync(folder, { recursive: true });
execFileSync('tar', ['-xzf', '-', '--strip-components=1', '-C', folder], {
  input: archive,
});
writeFileSync(`${folder}/${build}`, '');
console.log(`llama.cpp ${build} is ready.`);
