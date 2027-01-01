#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outputDir = join(repoRoot, 'docs', 'screenshots');
const expected = [
  'workbench.png',
  'workspace-dark.png',
  'workspace-sepia.png',
  'quickplay-lobby.png',
  'quickplay-compare.png',
  'command-palette.png',
  'book-wizard.png',
  'research.png',
];

const isWindows = process.platform === 'win32';
const electronBin = isWindows
  ? join(repoRoot, 'node_modules', '.bin', 'electron.cmd')
  : join(repoRoot, 'node_modules', '.bin', 'electron');

const child = spawn(electronBin, ['.'], {
  cwd: repoRoot,
  env: {
    ...process.env,
    INKFORGE_CAPTURE: '1',
    INKFORGE_CAPTURE_DIR: outputDir,
  },
  stdio: 'inherit',
  shell: isWindows,
});

child.on('error', (err) => {
  console.error('[shots] 启动 Electron 失败:', err);
  process.exit(1);
});

child.on('exit', (code, signal) => {
  if (signal) {
    console.error(`[shots] Electron 被信号终止: ${signal}`);
    process.exit(1);
  }
  if (code !== 0) {
    console.error(`[shots] 截图进程退出码 ${code}`);
    process.exit(code ?? 1);
  }

  console.log('\n[shots] docs/screenshots 输出结果：');
  const files = existsSync(outputDir)
    ? readdirSync(outputDir).filter((name) => name.toLowerCase().endsWith('.png')).sort()
    : [];
  for (const name of expected) {
    if (!files.includes(name)) {
      console.error(`  ${name}  (缺失)`);
      continue;
    }
    const sizeKb = statSync(join(outputDir, name)).size / 1024;
    console.log(`  ${name}  ${sizeKb.toFixed(1)} KB`);
  }
  const extras = files.filter((name) => !expected.includes(name));
  for (const name of extras) {
    const sizeKb = statSync(join(outputDir, name)).size / 1024;
    console.log(`  ${name}  ${sizeKb.toFixed(1)} KB（额外）`);
  }
  process.exit(0);
});
