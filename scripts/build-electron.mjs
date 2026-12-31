import { build } from 'esbuild';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

const outDir = resolve(process.cwd(), 'dist-electron');
mkdirSync(outDir, { recursive: true });

const sharedConfig = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  external: ['electron'],
  sourcemap: true,
};

await Promise.all([
  build({
    ...sharedConfig,
    entryPoints: [resolve(process.cwd(), 'electron/main.ts')],
    outfile: resolve(outDir, 'main.cjs'),
  }),
  build({
    ...sharedConfig,
    entryPoints: [resolve(process.cwd(), 'electron/preload.ts')],
    outfile: resolve(outDir, 'preload.cjs'),
  }),
]);

console.log('[build-electron] Built dist-electron/main.cjs and dist-electron/preload.cjs');
