// Run with electron scripts/check-writing.cjs after building. Only uses an isolated data directory.
const { app } = require('electron');
const fs = require('node:fs');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { createServer } = require('node:http');
const { once } = require('node:events');
const root = fs.mkdtempSync(join(tmpdir(), 'inkforge-writing-'));
app.setPath('userData', root);
delete process.env.INKFORGE_SMOKE_TEST;
delete process.env.VITE_DEV_SERVER_URL;
let calls = 0;
const server = createServer(async (req, res) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  const prompt = JSON.parse(body).messages.map(m => m.content).join(' ');
  calls++;
  const content = prompt.includes('基于这批笔记') ? JSON.stringify({
    rules: '用信息差制造悬念', topics: [1,2,3].map(i => ({
      title: '原创方案' + i, genre: '悬疑', tags: '推理、都市', idea: '调查一封来信', evidence: '叙事节奏', risk: '避免雷同'
    }))
  }) : prompt.includes('累计笔记') ? '开篇设问，中段揭示线索。' :
    calls === 1 ? JSON.stringify({beats: ['发现来信','走出车站'],endHook:'再来一封'}) : '正文验证成功。';
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  setTimeout(() => res.end('data: ' + JSON.stringify({choices:[{delta:{content},finish_reason:'stop'}]}) + '\n\ndata: [DONE]\n\n'), 400);
});
const watchdog = setTimeout(() => app.exit(1), 45000);
async function testUI() {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const find = async (fn, label) => {
    for (let i = 0; i < 100; i++) {
      const el = fn();
      if (el) return el;
      await wait(40);
    }
    throw Error('missing ' + label + ' ' + document.querySelector('.inline-error')?.textContent);
  };
  const $ = selector => document.querySelector(selector);
  const button = label => [...document.querySelectorAll('button')].find(b =>
    b.getClientRects().length && !b.matches(':disabled') && b.textContent.trim().startsWith(label));
  const click = async label => {
    const b = await find(() => button(label), label);
    b.scrollIntoView({ block: 'nearest' });
    b.click();
    await wait(90);
  };
  await click('写作');
  if ($('.editor-tabs')) throw Error('editor tabs still present');
  await click('章节规划');
  await click('后续大纲');
  await click('手动加章');
  await click('精细拆写');
  await click('AI 拆细纲');
  await find(() => $('.beat-row-item'), 'beats');
  await click('按纲从头生成本章');
  await click('任务中心');
  if (!$('.task-center-popover')?.textContent.includes('精细拆写')) throw Error('fine write not registered');
  $('.task-center-close').click();
  $('.sidebar-left .doc-item').click();
  await wait(800);
  if ($('.beats-preview-box')) throw Error('draft shown on wrong chapter');
  await click('任务中心');
  await click('查看结果');
  const apply = await find(() => button('覆盖写入本章'), 'apply');
  const area = $('textarea.editor-textarea');
  if (area.value.includes('正文验证成功')) throw Error('auto applied before user confirmation');
  const api = window.inkforge;
  const projectId = (await api.listProjects())[0].id;
  const before = await api.loadProject(projectId);
  const target = before.chapters.find(c => c.beatsDraft?.content.includes('正文验证成功'));
  if (!target) throw Error('draft missing on disk');
  apply.scrollIntoView({block:'center'});
  await wait(120);
  for (const el of document.querySelectorAll('.beats-preview-box, .beats-preview-head, .beats-preview-head .beats-inline-controls')) {
    if (el.scrollWidth > el.clientWidth + 2) throw Error('draft toolbar overflow ' + el.className);
  }
  const rect = apply.getBoundingClientRect();
  if (!apply.contains(document.elementFromPoint(rect.x+rect.width/2, rect.y+rect.height/2)))
    throw Error('apply button clipped ' + JSON.stringify(rect));
  apply.click();
  await wait(600);
  const saved = await api.loadProject(projectId);
  if (!area.value.includes('正文验证成功') || saved.chapters.find(c => c.id === target.id)?.content !== '正文验证成功。'
    || saved.chapters.some(c => c.beatsDraft || (c.id !== target.id && c.content.includes('正文验证成功')))) throw Error('writeback failed');
  if (!(await api.listSnapshots(projectId, target.id)).length) throw Error('missing snapshot');
  await click('末尾接着续写');
  await click('追加到正文末尾');
  await wait(600);
  if ((await api.loadProject(projectId)).chapters.find(c => c.id === target.id)?.content !== '正文验证成功。\n\n正文验证成功。') throw Error('append failed');
  await click('选材拆书');
  await click('批量研读');
  const input = $('.rs-batch input[type=file]');
  const dt = new DataTransfer();
  for (const [name,text] of [['甲.txt','甲'.repeat(12500)],['乙.md','乙的故事'],['重复.txt','乙的故事']])
    dt.items.add(new File([text],name));
  input.files = dt.files;
  input.dispatchEvent(new Event('change',{bubbles:true}));
  await find(() => document.querySelectorAll('.batch-book').length === 2, 'books');
  await click('全文研读');
  await click('研读并生成方案');
  await click('开始研读');
  await find(() => document.querySelectorAll('.rs-batch .rs-topic').length === 3, 'three topics');
  for (const el of document.querySelectorAll('.rs-batch, .rs-batch section, .research nav')) {
    if (el.scrollWidth > el.clientWidth + 2) throw Error('library overflow ' + el.className + ' ' + el.scrollWidth + '/' + el.clientWidth);
  }
  await click('写作');
  await click('选材拆书');
  if (!button('使用此选题建书')) throw Error('report lost on navigation');
  await click('使用此选题建书');
  await find(() => $('dialog[open]'), 'wizard');
  if (![...document.querySelectorAll('dialog[open] textarea')].some(el => el.value.includes('原创方案1')) &&
      !$('dialog[open]').textContent.includes('原创方案1')) throw Error('wizard seed missing');
}
async function testLibraryAfterReload() {
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const click = async label => {
    for (let n = 0; n < 80; n++) {
      const button = [...document.querySelectorAll('button')].find(el =>
        el.getClientRects().length && !el.matches(':disabled') && el.textContent.trim() === label);
      if (button) { button.click(); await wait(70); return; }
      await wait(50);
    }
    throw Error('missing ' + label);
  };
  await click('选材拆书');
  await click('批量研读');
  await wait(200);
  if (document.querySelectorAll('.batch-book').length !== 2 ||
      document.querySelectorAll('.rs-batch .rs-topic').length !== 3) throw Error('library reload failed');
  await click('研读并生成方案');
  await click('开始研读');
  await wait(700);
  if (document.querySelectorAll('.rs-batch section:nth-child(2) button').length < 5)
    throw Error('cached report not generated');
  const dt = new DataTransfer();
  for (let i = 0; i < 7; i++) dt.items.add(new File(['第' + i + '本的故事'], '样本' + i + '.txt'));
  const input = document.querySelector('.rs-batch input[type=file]');
  input.files = dt.files;
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await wait(400);
  await click('研读并生成方案');
  await click('开始研读');
  await wait(500);
  await click('暂停研读');
  await wait(500);
  if (!document.querySelector('.rs-batch')?.textContent.includes('已暂停')) throw Error('pause failed');
  await click('研读并生成方案');
  await click('开始研读');
  for (let i = 0; i < 100 && !document.querySelector('.rs-batch section:last-child')?.textContent.includes('9 本'); i++)
    await wait(100);
  if (!document.querySelector('.rs-batch section:last-child')?.textContent.includes('9 本')) throw Error('resume failed');
}
app.once('browser-window-created', (_, win) => {
  win.webContents.setBackgroundThrottling(false);
  if (process.env.INKFORGE_CHECK_UI === '1') win.setSize(1060, 710);
  win.once('show', () => win.hide());
  win.webContents.once('did-finish-load', async () => {
    try {
      await new Promise(r => setTimeout(r, 450));
      await win.webContents.executeJavaScript(`(async () => {
        const api = window.inkforge;
        const profile = {id:'test', name:'test', provider:'custom', apiKey:crypto.randomUUID(),
          model:'test', baseUrl:'http://127.0.0.1:${server.address().port}/v1', temperature:0.7, topP:1,
          maxTokens:4096, createdAt:new Date().toISOString(), updatedAt:new Date().toISOString()};
        await api.saveAiSettings({...await api.getAiSettings(), profiles:[profile],activeProfileId:'test',analysisProfileId:'test'});
      })()`);
      const ready = once(win.webContents, 'did-finish-load');
      win.reload();
      await ready;
      await win.webContents.executeJavaScript('(' + testUI.toString() + ')()');
      if (calls !== 7) throw Error('unexpected mock calls: ' + calls);
      const next = once(win.webContents, 'did-finish-load');
      win.reload();
      await next;
      await win.webContents.executeJavaScript('(' + testLibraryAfterReload.toString() + ')()');
      if (calls !== 19) throw Error('unexpected cache or pause call count: ' + calls);
      console.log('PASS library reload, cached reuse, pause, resume, nine-book merge');
      console.log('PASS outline, beats, task navigation, draft persistence, replace, append, snapshot, import, dedup, full reading, wizard');
      clearTimeout(watchdog);
      app.exit(0);
    } catch (err) {
      console.error('calls',calls,err);
      app.exit(1);
    }
  });
});
server.listen(0,'127.0.0.1', () => require('../dist-electron/main.cjs'));
