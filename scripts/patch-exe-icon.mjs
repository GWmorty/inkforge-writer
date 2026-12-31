import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const rootDir = process.cwd();
const pkg = JSON.parse(readFileSync(resolve(rootDir, 'package.json'), 'utf8'));
const productName = pkg.build?.productName || '墨枢写文助手';
const version = pkg.version || '0.3.0';

const iconPath = resolve(rootDir, 'build/icon.ico');
if (!existsSync(iconPath)) {
  console.error(`[patch-exe-icon] Icon file not found: ${iconPath}`);
  process.exit(1);
}

const rceditCandidates = [
  resolve(rootDir, 'node_modules/electron-winstaller/vendor/rcedit.exe'),
  resolve(rootDir, 'node_modules/rcedit/bin/rcedit-x64.exe'),
  resolve(rootDir, 'node_modules/rcedit/bin/rcedit.exe'),
];

const rceditPath = rceditCandidates.find((p) => existsSync(p));
if (!rceditPath) {
  console.error('[patch-exe-icon] rcedit.exe not found in node_modules.');
  process.exit(1);
}

const cliTargets = process.argv.slice(2).map((p) => resolve(rootDir, p));
const targets =
  cliTargets.length > 0
    ? cliTargets
    : [resolve(rootDir, 'release/win-unpacked', `${productName}.exe`)];

// Run rcedit inside an ASCII-only temp directory because older rcedit builds
// fail to open files when paths contain non-ASCII (e.g. Chinese) characters.
const stageDir = mkdtempSync(join(tmpdir(), 'inkforge-icon-'));
let patchedCount = 0;

try {
  const stagedRcedit = join(stageDir, 'rcedit.exe');
  const stagedIcon = join(stageDir, 'app.ico');
  copyFileSync(rceditPath, stagedRcedit);
  copyFileSync(iconPath, stagedIcon);

  for (let i = 0; i < targets.length; i++) {
    const exePath = targets[i];
    if (!existsSync(exePath)) {
      console.warn(`[patch-exe-icon] Skipping missing executable: ${exePath}`);
      continue;
    }

    const stagedExe = join(stageDir, `target-${i}.exe`);
    copyFileSync(exePath, stagedExe);

    execFileSync(
      stagedRcedit,
      [
        stagedExe,
        '--set-icon',
        stagedIcon,
        '--set-file-version',
        version,
        '--set-product-version',
        version,
        '--set-version-string',
        'ProductName',
        productName,
        '--set-version-string',
        'FileDescription',
        pkg.description || productName,
      ],
      { stdio: 'inherit' }
    );

    copyFileSync(stagedExe, exePath);
    patchedCount += 1;
    console.log(`[patch-exe-icon] Applied build/icon.ico to ${exePath}`);
  }
} finally {
  rmSync(stageDir, { recursive: true, force: true });
}

if (patchedCount === 0) {
  console.error('[patch-exe-icon] No target executable was patched.');
  process.exit(1);
}
