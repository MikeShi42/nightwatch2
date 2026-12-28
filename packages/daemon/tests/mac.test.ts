import { parseSleepLog } from '@nightwatch/daemon';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { startAtLogin } from '../src/login.ts';

test('the login item is one macOS accepts, and can be taken away', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'nw-login-'));
  const path = join(folder, 'app.nightwatch.daemon.plist');
  startAtLogin(true, folder, ['/Applications/Night & Watch', '/x/daemon.mjs']);
  const read = execFileSync('plutil', ['-convert', 'json', '-o', '-', path], {
    encoding: 'utf8',
  });
  expect(JSON.parse(read)).toMatchObject({
    ProgramArguments: ['/Applications/Night & Watch', '/x/daemon.mjs'],
    RunAtLoad: true,
  });
  startAtLogin(false, folder);
  expect(existsSync(path)).toBe(false);
  await rm(folder, { recursive: true });
});

test('short wakes in the night still count as one sleep', () => {
  const log = [
    "2026-12-28 23:04:00 -0800 Sleep               \tEntering Sleep state due to 'Clamshell Sleep':TCPKeepAlive=active Using AC (Charge:100%)",
    '2026-12-29 01:10:00 -0800 DarkWake            \tDarkWake from Deep Idle [CDNPB] : due to rtc/Maintenance',
    "2026-12-29 01:10:45 -0800 Sleep               \tEntering Sleep state due to 'Maintenance Sleep':TCPKeepAlive=active",
    '2026-12-29 07:42:00 -0800 Wake                \tWake from Deep Idle [CDNVA] : due to lid/HID Activity',
  ].join('\n');
  expect(parseSleepLog(log, 0)).toEqual([
    {
      start: Date.parse('2026-12-28T23:04:00-08:00'),
      end: Date.parse('2026-12-29T07:42:00-08:00'),
      lidClosed: true,
    },
  ]);
});
