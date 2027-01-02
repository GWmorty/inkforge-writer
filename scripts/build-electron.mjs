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
  external: ['electron', './automation.cjs'],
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
  build({
    ...sharedConfig,
    external: ['electron'],
    entryPoints: [resolve(process.cwd(), 'electron/automation.ts')],
    outfile: resolve(outDir, 'automation.cjs'),
  }),
]);

console.log(
  '[build-electron] Built dist-electron/main.cjs, preload.cjs, and automation.cjs'
);
