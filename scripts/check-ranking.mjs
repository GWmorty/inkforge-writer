import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import electron from 'electron';
const dir = mkdtempSync(join(tmpdir(), 'inkforge-ranking-'));
const bundle = await build({
  stdin: {
    contents: `
import {app} from 'electron'
import {collect} from './electron/ranking/service'
import {boards} from './src/types/research'
app.setPath('userData',__dirname)
app.on('window-all-closed',()=>{})
app.whenReady().then(async()=>{
for(const name of new Set(Object.keys(boards).map(k=>k.split(' · ')[0]))){
 const k=Object.keys(boards).find(k=>k.startsWith(name))
 try {const a=await collect(k);console.log(k,a.length,a.slice(0,2).map(b=>b.title),a.filter(b=>b.intro).length+' 条简介')}catch(e){console.log(k,String(e))}
}
app.exit()
})`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  platform: 'node',
  external: ['electron'],
  write: false,
});
const script = join(dir, 'check.cjs');
writeFileSync(script, bundle.outputFiles[0].contents);
process.exitCode = spawnSync(electron, [script], { stdio: 'inherit', timeout: 160000 }).status ?? 1;
