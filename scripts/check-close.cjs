// Run after npm run build with electron scripts/check-close.cjs.
const { app } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { setTimeout: wait } = require('node:timers/promises');

const root = fs.mkdtempSync(join(tmpdir(), 'inkforge-close-'));
app.setPath('userData', root);
delete process.env.INKFORGE_SMOKE_TEST;
delete process.env.VITE_DEV_SERVER_URL;
const watchdog = setTimeout(() => app.exit(1), 20000);
let readyToClose = false;
app.once('browser-window-created', (_, win) => {
  win.once('show', () => win.hide());
  win.once('closed', () => {
    clearTimeout(watchdog);
    if (readyToClose) console.log('PASS double close blocked on failure, retry persisted, clean close');
    app.exit(readyToClose ? 0 : 1);
  });
  win.webContents.once('did-finish-load', async () => {
    try {
      const run = source => win.webContents.executeJavaScript(source);
      await wait(500);
      await run(`Array.from(document.querySelectorAll('button')).find(b => b.textContent.trim() === '写作')?.click(); true`);
      await wait(300);
      const dir = join(root, 'inkforge-data', 'projects');
      const file = join(dir, fs.readdirSync(dir).find(n => n.endsWith('.json')));
      // 让测试库中的临时文件路径不可写，触发真实的原子写入失败。
      const blocked = file + '.tmp';
      fs.mkdirSync(blocked);
      await run(`(() => {
        const area = document.querySelector('textarea.editor-textarea');
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(area, '未保存的测试正文');
        area.dispatchEvent(new Event('input', { bubbles: true }));
      })()`);
      win.close();
      win.close();
      await wait(1800);
      assert.equal(await run("document.querySelector('dialog[open]')?.textContent.includes('作品未能保存')"), true);
      assert.equal(await run("document.querySelector('textarea.editor-textarea').value"), '未保存的测试正文');
      fs.rmdirSync(blocked);
      await run(`Array.from(document.querySelectorAll('dialog[open] button')).find(b => b.textContent.includes('重新保存')).click()`);
      for (let n = 0; n < 40 && !fs.readFileSync(file, 'utf8').includes('未保存的测试正文'); n++) await wait(50);
      assert.ok(fs.readFileSync(file, 'utf8').includes('未保存的测试正文'));
      readyToClose = true;
      win.close();
    } catch (err) {
      console.error(err);
      app.exit(1);
    }
  });
});
require('../dist-electron/main.cjs');
