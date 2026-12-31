import { readdirSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

const RELEASE_DIR = join(process.cwd(), 'release');
const PINNED_VERSIONS = new Set(['0.1.0']);
const KEEP_LATEST_COUNT = 3;
const PORTABLE_RE = /-(\d+\.\d+\.\d+)-便携版\.exe$/;

function parseSemver(ver) {
  return ver.split('.').map((n) => Number.parseInt(n, 10) || 0);
}

function compareSemverDesc(a, b) {
  const pa = parseSemver(a.version);
  const pb = parseSemver(b.version);
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pb[i] - pa[i];
  }
  return b.mtimeMs - a.mtimeMs;
}

let files = [];
try {
  files = readdirSync(RELEASE_DIR);
} catch {
  console.log('[prune-releases] release directory not found, skipping.');
  process.exit(0);
}

const portableBuilds = files
  .map((name) => {
    const match = name.match(PORTABLE_RE);
    if (!match) return null;
    const fullPath = join(RELEASE_DIR, name);
    const stat = statSync(fullPath);
    return { name, fullPath, version: match[1], mtimeMs: stat.mtimeMs };
  })
  .filter(Boolean);

const pinned = portableBuilds.filter((b) => PINNED_VERSIONS.has(b.version));
const rotatable = portableBuilds
  .filter((b) => !PINNED_VERSIONS.has(b.version))
  .sort(compareSemverDesc);

const keptRotatable = rotatable.slice(0, KEEP_LATEST_COUNT);
const toRemove = rotatable.slice(KEEP_LATEST_COUNT);

for (const item of toRemove) {
  try {
    unlinkSync(item.fullPath);
    console.log(`[prune-releases] Removed old build: ${item.name}`);
  } catch (err) {
    console.warn(`[prune-releases] Failed to remove ${item.name}:`, err.message);
  }
  const blockmap = `${item.fullPath}.blockmap`;
  try {
    unlinkSync(blockmap);
  } catch {
    // Ignore if no blockmap exists
  }
}

console.log(
  `[prune-releases] Kept pinned (${pinned.map((p) => p.version).join(', ') || 'none'}) + latest ${keptRotatable.length} (${keptRotatable.map((k) => k.version).join(', ')})`
);
