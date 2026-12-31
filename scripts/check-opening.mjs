import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import electron from 'electron';
const dir = mkdtempSync(join(tmpdir(), 'inkforge-trial-'));
const bundle = await build({
  stdin: {
    contents: `
import {app} from 'electron'
import {readOpening} from './electron/ranking/trial'
app.setPath('userData',__dirname)
app.on('window-all-closed',()=>{})
app.whenReady().then(async()=>{
for(const url of ["https://www.qidian.com/book/1035420986/","https://fanqienovel.com/page/7654593151348247614","https://www.qimao.com/shuku/195958/","https://www.jjwxc.net/onebook.php?novelid=11056001"]){
 const result=await readOpening(url)
 console.log(url,result.chapters.map(c=>[c.no,c.body.length]),result.reason)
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
process.exitCode = spawnSync(electron, [script], { stdio: 'inherit', timeout: 200000 }).status ?? 1;
