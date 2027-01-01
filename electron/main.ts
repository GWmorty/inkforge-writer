import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, shell } from 'electron';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  AiSettings,
  DeslopCheckInput,
  DeslopNormalizeInput,
  ModelProfile,
  StreamRequestInput,
} from '../src/types/ai';
import type {
  AiDraft,
  CreateProjectInput,
  ExportFileInput,
  ExportFileResult,
  ImportedTextFile,
  ProjectData,
} from '../src/types/models';
import { AiConfigService } from './aiConfig';
import { checkDeslop, normalizeDeslop } from './deslop/engine';
import { getFreeModeState, initFreeMode, setFreeModeEnabled } from './freeMode';
import { LlmClientService } from './llm';
import { runScreenshotCapture, writeCaptureWritingStats } from './screenshotCapture';
import { DiagnosticLogger, type LogLevel } from './logger';
import { ProfileSnapshotStore } from './profileSnapshot';
import { PromptStoreService } from './promptStore';
import { LocalStorageService } from './storage';
import type { PromptPreset } from '../src/types/prompts';

const isSmokeTest = process.env.INKFORGE_SMOKE_TEST === '1';
// 截图模式：用临时 userData 种入虚构演示数据并自动截取 README 界面图，不触碰用户真实数据目录
const isCaptureMode = process.env.INKFORGE_CAPTURE === '1';
const captureOutputDir = process.env.INKFORGE_CAPTURE_DIR
  ? process.env.INKFORGE_CAPTURE_DIR
  : join(process.cwd(), 'docs', 'screenshots');
// 烟测与截图模式都使用临时数据目录，且不弹出阻塞式窗控交互
const isAutomationMode = isSmokeTest || isCaptureMode;

if (isAutomationMode) {
  const automationDir = join(
    tmpdir(),
    `inkforge-${isCaptureMode ? 'capture' : 'smoke'}-${process.pid}`
  );
  mkdirSync(automationDir, { recursive: true });
  app.setPath('userData', automationDir);
}

let mainWindow: BrowserWindow | null = null;
let closeFlushPending = false;
let closeApproved = false;
let flushReady = false;
let storage: LocalStorageService;
let aiConfig: AiConfigService;
let promptStore: PromptStoreService;
let logger: DiagnosticLogger;
const llmClient = new LlmClientService();
const profileSnapshots = new ProfileSnapshotStore();
const activeStreamRequestIds = new Set<string>();

type WindowThemeMode = 'dark' | 'light' | 'sepia';

const WINDOW_THEME_COLORS: Record<
  WindowThemeMode,
  { surface: string; symbol: string; bg: string; native: 'dark' | 'light' }
> = {
  dark: { surface: '#1c1f26', symbol: '#eceef2', bg: '#15171c', native: 'dark' },
  sepia: { surface: '#f7f2e7', symbol: '#2e261d', bg: '#efe9dc', native: 'light' },
  light: { surface: '#ffffff', symbol: '#1b2029', bg: '#f4f5f7', native: 'light' },
};

function applyWindowTheme(win: BrowserWindow | null, mode: WindowThemeMode): void {
  const palette = WINDOW_THEME_COLORS[mode] ?? WINDOW_THEME_COLORS.dark;
  nativeTheme.themeSource = palette.native;
  if (!win || win.isDestroyed()) return;
  try {
    win.setBackgroundColor(palette.bg);
    if (process.platform === 'win32' || process.platform === 'linux') {
      win.setTitleBarOverlay({
        color: palette.surface,
        symbolColor: palette.symbol,
        height: 47,
      });
    }
  } catch {
    // Ignore on platforms that don't support dynamic titleBarOverlay
  }
}

function startSmokeMockLlmServer(): Promise<{
  server: Server;
  baseUrl: string;
  models: string[];
}> {
  return new Promise((resolve) => {
    const models: string[] = [];
    const server = createServer((req, res) => {
      if (req.url === '/v1/models' && req.method === 'GET') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: [{ id: 'mock-deepseek-v3' }, { id: 'mock-deepseek-r1' }] }));
        return;
      }

      if (req.url === '/v1/chat/completions' && req.method === 'POST') {
        let body = '';
        req.on('data', (chunk) => {
          body += chunk;
        });
        req.on('end', () => {
          const parsed = JSON.parse(body || '{}') as { stream?: boolean; model?: string };
          if (typeof parsed.model === 'string') {
            models.push(parsed.model);
          }
          if (parsed.stream) {
            res.writeHead(200, {
              'Content-Type': 'text/event-stream; charset=utf-8',
              'Cache-Control': 'no-cache',
              Connection: 'keep-alive',
            });
            const frames = [
              { choices: [{ delta: { reasoning_content: '构思开篇氛围…' } }] },
              { choices: [{ delta: { content: '夜雨初歇，' } }] },
              { choices: [{ delta: { content: '青石巷灯火微明。' }, finish_reason: 'stop' }] },
            ];
            for (const f of frames) {
              res.write(`data: ${JSON.stringify(f)}\n\n`);
            }
            res.write('data: [DONE]\n\n');
            res.end();
          } else {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(
              JSON.stringify({
                choices: [{ message: { content: '连接成功' } }],
              })
            );
          }
        });
        return;
      }

      res.writeHead(404);
      res.end('Not found');
    });

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({ server, baseUrl: `http://127.0.0.1:${port}/v1`, models });
    });
  });
}

function createMainWindow(): BrowserWindow {
  const iconPath = join(__dirname, '../build/icon.png');
  nativeTheme.themeSource = 'dark';
  const win = new BrowserWindow({
    width: 1400,
    height: 880,
    minWidth: 1040,
    minHeight: 660,
    show: !isAutomationMode,
    // 截图模式优先隐藏窗口截图：允许隐藏状态下继续绘制，避免首帧空白（Electron 顶层选项）
    ...(isCaptureMode ? { paintWhenInitiallyHidden: true } : {}),
    title: '墨枢 · AI 写文助手',
    icon: existsSync(iconPath) ? iconPath : undefined,
    backgroundColor: '#15171c',
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#1c1f26',
      symbolColor: '#eceef2',
      height: 47,
    },
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      backgroundThrottling: !isAutomationMode,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  Menu.setApplicationMenu(null);

  // 仅在渲染进程确认写入成功后允许本次关闭。重复点击不能绕过保存。
  closeFlushPending = false;
  closeApproved = false;
  flushReady = false;
  win.on('close', (event) => {
    if (isAutomationMode || !flushReady || win.webContents.isCrashed()) return;
    if (closeApproved) {
      closeApproved = false;
      return;
    }
    event.preventDefault();
    if (closeFlushPending) return;
    closeFlushPending = true;
    win.webContents.send('app:request-flush');
  });
  win.webContents.on('did-start-navigation', (_event, _url, inPlace, mainFrame) => {
    if (!mainFrame || inPlace) return;
    flushReady = false;
    closeFlushPending = false;
    profileSnapshots.clear();
  });

  // 渲染进程 beforeunload 拦截（有运行中任务）时弹确认
  win.webContents.on('will-prevent-unload', (event) => {
    if (isAutomationMode) return;
    const choice = dialog.showMessageBoxSync(win, {
      type: 'question',
      buttons: ['继续等待', '仍然退出'],
      defaultId: 0,
      cancelId: 0,
      title: '墨枢',
      message: '有 AI 任务正在运行',
      detail: '退出后运行中的任务会中止，已保存的部分不受影响。确定退出吗？',
    });
    if (choice === 1) {
      event.preventDefault();
    } else {
      closeFlushPending = false;
    }
  });

  win.once('ready-to-show', () => {
    if (!isAutomationMode) {
      win.show();
    }
  });

  if (isSmokeTest) {
    win.webContents.on('did-finish-load', async () => {
      // 隐藏窗口下 Chromium 不派发 dialog 的原生 close 事件，烟测期间临时显示窗口（不抢焦点）
      win.showInactive();
      let mockServer: Server | null = null;
      try {
        const mock = await startSmokeMockLlmServer();
        mockServer = mock.server;

        const result = await win.webContents.executeJavaScript(`(async () => {
          const info = await window.inkforge.getAppInfo();
          const initialList = await window.inkforge.listProjects();
          const created = await window.inkforge.createProject({
            title: '烟测同人作品',
            kind: 'fanfic',
            description: '验证本地存储'
          });
          created.chapters[0].content = '本地写入验证成功。';
          await window.inkforge.saveProject(created);
          const reloaded = await window.inkforge.loadProject(created.id);
          const snapshotInput = { projectId: created.id, chapterId: created.chapters[0].id,
            title: '烟测', note: '', content: reloaded.chapters[0].content };
          const snapshots = await window.inkforge.createSnapshot(snapshotInput);
          const readBack = await window.inkforge.listSnapshots(created.id, snapshotInput.chapterId);
          if (!snapshots.length || readBack[0]?.content !== snapshotInput.content) throw Error('snapshot read');
          await window.inkforge.deleteSnapshot(created.id, snapshotInput.chapterId, snapshots[0].id);
          // AI 草稿存储往返测试
          const draftChapterId = created.chapters[0].id;
          const initialDrafts = await window.inkforge.listAiDrafts(created.id, draftChapterId);
          if (initialDrafts.length !== 0) throw Error('draft initial');
          const draftBaseTime = Date.now();
          const fakeDrafts = Array.from({ length: 25 }, (_, i) => ({
            id: 'draft-test-' + i,
            projectId: created.id,
            chapterId: draftChapterId,
            action: 'continue',
            mode: 'next_chapter',
            targetChapterNum: 2,
            title: '',
            content: '草稿内容 ' + i,
            instruction: '',
            modelName: 'mock-flash',
            profileName: 'mock',
            wordCount: 5,
            durationMs: 100,
            adopted: false,
            createdAt: new Date(draftBaseTime + i * 1000).toISOString()
          }));
          const savedDrafts = await window.inkforge.saveAiDrafts(created.id, draftChapterId, fakeDrafts);
          if (savedDrafts.length !== 20) throw Error('draft cap');
          if (savedDrafts[0].id !== 'draft-test-24' || savedDrafts[19].id !== 'draft-test-5')
            throw Error('draft order');
          for (let i = 1; i < savedDrafts.length; i++) {
            if (new Date(savedDrafts[i - 1].createdAt).getTime() < new Date(savedDrafts[i].createdAt).getTime())
              throw Error('draft sort');
          }
          const listedDrafts = await window.inkforge.listAiDrafts(created.id, draftChapterId);
          if (listedDrafts.length !== 20 || listedDrafts[0].id !== 'draft-test-24' || listedDrafts[19].id !== 'draft-test-5')
            throw Error('draft read back');
          await window.inkforge.saveAiDrafts(created.id, draftChapterId, []);
          const clearedDrafts = await window.inkforge.listAiDrafts(created.id, draftChapterId);
          if (clearedDrafts.length !== 0) throw Error('draft clear');
          const aiDraftStore = true;
          // 创作统计往返：正增量累计，负增量只更新基线不回减
          await window.inkforge.recordWritingStats('stats-smoke', 1000);
          await window.inkforge.recordWritingStats('stats-smoke', 1500);
          await window.inkforge.recordWritingStats('stats-smoke', 900);
          const writingStatsData = await window.inkforge.getWritingStats(7);
          if (
            !Array.isArray(writingStatsData.days) ||
            writingStatsData.days.length !== 7 ||
            (writingStatsData.days[writingStatsData.days.length - 1]?.chars ?? 0) < 500
          ) {
            throw Error('writing stats roundtrip: ' + JSON.stringify(writingStatsData));
          }
          const writingStats = true;
          // 保留 created，供后续创作指导规则冒烟验证使用
          const clickLabel = async label => {
            for (let n = 0; n < 40; n++) {
              const button = Array.from(document.querySelectorAll('button')).find(b =>
                b.textContent.trim() === label && !b.matches(':disabled'));
              if (button) {
                button.click();
                await new Promise(resolve => setTimeout(resolve, 60));
                return;
              }
              await new Promise(resolve => setTimeout(resolve, 50));
            }
            throw Error('Missing button ' + label);
          };
          await clickLabel('选材拆书');
          const area = document.querySelector('.research details textarea');
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(area, '烟测样本,测试作者,都市,1万收藏,一次测试用的故事简介');
          area.dispatchEvent(new Event('input', { bubbles: true }));
          await clickLabel('加入榜单');
          await new Promise(resolve => setTimeout(resolve, 650));
          const scanTable = document.querySelector('.research .rs-table');
          if (!scanTable || scanTable.querySelectorAll('tbody tr').length < 1)
            throw Error('research scan table');
          const filterLabels = Array.from(
            document.querySelectorAll('.research .rs-filter-row .rs-chip')
          ).map(b => b.textContent.trim());
          if (!filterLabels.includes('长篇') || !filterLabels.includes('短篇'))
            throw Error('research filter chips');
          if (!localStorage.getItem('inkforge.research.scan.v1'))
            throw Error('research scan persistence');
          const researchScanRedesign = true;
          const favBtn = document.querySelector('.research .rs-table .rs-fav-btn');
          if (!favBtn) throw Error('research favorite button');
          favBtn.click();
          let favorites = await window.inkforge.research('list');
          for (let n = 0; n < 20 && !favorites.length; n++) {
            await new Promise(resolve => setTimeout(resolve, 50));
            favorites = await window.inkforge.research('list');
          }
          if (favorites[0]?.name !== '烟测样本') throw Error('research save');
          await clickLabel('拆解');
          const wsBack = Array.from(document.querySelectorAll('.rs-workspace button')).find(b =>
            (b.textContent || '').includes('返回榜单'));
          if (!wsBack) throw Error('research workspace back button');
          const subChips = Array.from(
            document.querySelectorAll('.rs-subtabs .rs-chip')
          ).map(b => b.textContent.trim());
          if (!['作品简介', '黄金三章', '深度拆书', '历史报告'].every(t => subChips.includes(t)))
            throw Error('research workspace subtabs');
          if (!document.querySelector('.rs-ws-model')) throw Error('research workspace model row');
          const researchWorkspace = true;
          const chaptersArea = document.querySelector('.rs-input');
          if (chaptersArea?.value !== '' || !document.querySelector('.rs-check-list')) throw Error('expected empty chapter input');
          const chaptersText = [1,2,3,4].map(n=>'第'+n+'章 测试\\n'+('第'+n+'天，风吹过了城门。').repeat(30)).join('\\n');
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(chaptersArea, chaptersText);
          chaptersArea.dispatchEvent(new Event('input',{bubbles:true}));
          await clickLabel('作品简介');
          if (!document.querySelector('.rs-source')?.value.includes('测试用')) throw Error('research transfer');
          await clickLabel('黄金三章');
          if (!document.querySelector('.rs-check-list')?.textContent.includes('3 / 3') ||
              !document.querySelector('.rs-input')?.value.includes('第4章')) throw Error('opening preview');
          const oldTheme = document.documentElement.dataset.theme;
          const surfaces = new Set();
          for (const theme of ['dark','light','sepia']) {
            document.documentElement.dataset.theme = theme;
            await clickLabel('开始拆解黄金三章');
            await new Promise(resolve=>setTimeout(resolve,200));
            const dialog = document.querySelector('dialog[open]:has(.rs-confirm)');
            if (!dialog || dialog.querySelectorAll('li').length !== 3 ||
                !dialog.textContent.includes('mock-flash') || !dialog.textContent.includes('调用 4 次') ||
                dialog.textContent.includes('第4章') || dialog.scrollWidth > dialog.clientWidth + 1)
              throw Error('invalid research confirmation ' + theme);
            surfaces.add(getComputedStyle(dialog).backgroundColor);
            if (theme === 'dark') dialog.querySelector('.btn-secondary').click();
            if (theme === 'light') dialog.querySelector('.icon-btn').click();
            if (theme === 'sepia') dialog.close();
            for(let retry=0;retry<40 && document.querySelector('.rs-confirm');retry++)
              await new Promise(resolve=>setTimeout(resolve,50));
            if(document.querySelector('.rs-confirm')) throw Error('dialog remained mounted ' + theme);
            if ((await window.inkforge.research('list')).length !== 1)
              throw Error('cancelled analysis must not create a record');
          }
          if (surfaces.size !== 3) throw Error('research themes');
          document.documentElement.dataset.theme = oldTheme;
          await window.inkforge.research('delete', favorites[0].id);
          for (const suffix of ['甲','乙']) {
            const parts = [1,2,3].map(n => ({
              title:'第'+n+'章 测试', report:'烟测章节', anchor:'风吹过', emotion:n,
              hook:'谜题', payoff:'转折', clues:'线索',
              opening:{start:'开场',conflict:'冲突',conflictQuote:'风吹过',promise:'期待',
                turns:['转折'],questions:['疑点'],technique:'呼应'}
            }));
            await window.inkforge.research('save',{id:crypto.randomUUID(),mode:'黄金三章',
              short:false,date:new Date().toISOString(),complete:true,name:'开篇'+suffix,
              topics:[],books:[],source:chaptersText,chapterCount:3,report:'测试报告',brief:'',parts});
          }
          await clickLabel('写作');
          await clickLabel('选材拆书');
          await clickLabel('拆书库');
          await clickLabel('开篇甲');
          if (!document.querySelector('.rs-side mark')) throw Error('missing text evidence');
          await clickLabel('第2章 测试');
          if (!document.querySelector('.rs-side article')?.textContent.includes('第2天')) throw Error('opening chapter switch');
          for (let i=0;i<2;i++) {
            document.querySelectorAll('.rs-history input')[i].click();
            await new Promise(resolve=>setTimeout(resolve,120));
          }
          if (document.querySelectorAll('.rs-comparison > div').length !== 2) throw Error('comparison');
          const idea = { title: '烟测灵感', genre: '都市', tags: '测试', idea: '山间来信', risk: '', evidence: '' };
          await window.inkforge.research('save', { id: crypto.randomUUID(), mode: '选题', short: false,
            date: new Date().toISOString(), complete: true, name: idea.title, topics: [idea],
            books: [], source: '', report: '', brief: '', parts: [] });
          await clickLabel('写作');
          await clickLabel('选材拆书');
          await clickLabel('选题收藏');
          await clickLabel('烟测灵感');
          await clickLabel('使用此选题建书');
          if (!Array.from(document.querySelectorAll('.wizard-shell textarea'))
              .some(el => el.value.includes(idea.idea))) throw Error('wizard seed');

          // 耍一本页面切换验证：常驻挂载 + visible 切换不崩溃，回到页面进入大厅
          await clickLabel('耍一本');
          await new Promise(resolve => setTimeout(resolve, 300));
          await clickLabel('写作');
          await new Promise(resolve => setTimeout(resolve, 300));
          await clickLabel('耍一本');
          await new Promise(resolve => setTimeout(resolve, 300));
          const activeModeTab = document.querySelector('.topbar-mode-btn.active');
          if (!activeModeTab || !activeModeTab.textContent.includes('耍一本'))
            throw Error('quick play tab not active');
          if (!document.body.textContent.includes('随便来一本！'))
            throw Error('quick play lobby not rendered');
          const quickPlayViewToggle = true;

          // 右侧面板重归类与极简续写布局检查
          await clickLabel('写作');
          await new Promise(resolve => setTimeout(resolve, 300));
          const tabButtons = Array.from(document.querySelectorAll('.panel-tabs button'));
          if (!tabButtons.some(b => b.textContent.trim() === 'AI 创作'))
            throw Error('missing AI 创作 tab');
          for (const label of ['章节规划', '故事大纲', '世界记忆']) {
            if (!tabButtons.some(b => b.textContent.includes(label)))
              throw Error('missing panel tab ' + label);
          }
          const aiPanel = document.querySelector('.ai-panel');
          if (!aiPanel) throw Error('missing .ai-panel');
          const simplePanelText = aiPanel.textContent || '';
          if (!simplePanelText.includes('当前正在编辑'))
            throw Error('missing current chapter card');
          if (!simplePanelText.includes('已读取前文'))
            throw Error('missing context checklist');
          if (simplePanelText.includes('当前写作模型'))
            throw Error('model card should be hidden in simple mode');
          const advancedToggle = Array.from(
            aiPanel.querySelectorAll('button')
          ).find(b => (b.textContent || '').includes('高级选项'));
          if (!advancedToggle) throw Error('missing advanced toggle');
          advancedToggle.click();
          await new Promise(resolve => setTimeout(resolve, 200));
          if (!(aiPanel.textContent || '').includes('当前写作模型'))
            throw Error('model card should appear after expanding advanced');
          const aiPanelSimpleMode = true;

          // Step 3 AI settings & SSE streaming test
          const aiSettings = await window.inkforge.getAiSettings();
          const mockProfile = {
            id: 'prof-smoke',
            name: 'Smoke Mock',
            provider: 'custom',
            baseUrl: ${JSON.stringify(mock.baseUrl)},
            apiKey: crypto.randomUUID(), // 占位值：烟测走本地 mock 服务，不校验鉴权
            model: 'mock-deepseek-v3',
            temperature: 0.7,
            topP: 0.9,
            maxTokens: 256,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          };
          const savedAi = await window.inkforge.saveAiSettings({
            ...aiSettings,
            profiles: [...aiSettings.profiles, mockProfile],
            activeProfileId: 'prof-smoke'
          });
          const fetched = await window.inkforge.fetchModels(mockProfile);
          const tested = await window.inkforge.testModelConnection(mockProfile);

          const runStream = (reqId, input) => new Promise((resolve, reject) => {
            let chunks = '';
            let reasoning = '';
            const offChunk = window.inkforge.onAiStreamChunk((ev) => {
              if (ev.requestId === reqId) {
                chunks += ev.contentDelta;
                reasoning += ev.reasoningDelta;
              }
            });
            const offDone = window.inkforge.onAiStreamDone((ev) => {
              if (ev.requestId === reqId) {
                offChunk(); offDone(); offErr();
                resolve({ chunks, reasoning, doneContent: ev.content });
              }
            });
            const offErr = window.inkforge.onAiStreamError((ev) => {
              if (ev.requestId === reqId) {
                offChunk(); offDone(); offErr();
                reject(new Error(ev.error));
              }
            });
            window.inkforge.startAiStream({
              requestId: reqId,
              messages: [{ role: 'user', content: '写一句夜景' }],
              ...input
            });
          });
          const streamResult = await runStream('smoke-stream-1', { profileId: 'prof-smoke' });

          // 创作指导规则冒烟：拆解报告 → 应用到我正在写的作品 → 持久化 → 创作指导标签
          document.querySelectorAll('dialog[open]').forEach(d => d.close());
          await new Promise(resolve => setTimeout(resolve, 100));
          await clickLabel('选材拆书');
          await new Promise(resolve => setTimeout(resolve, 300));
          await clickLabel('拆书库');
          const exitCompareBtn = Array.from(document.querySelectorAll('button')).find(b =>
            (b.textContent || '').trim() === '退出对比');
          if (exitCompareBtn) {
            exitCompareBtn.click();
            await new Promise(resolve => setTimeout(resolve, 100));
          }
          await clickLabel('开篇甲');
          let applyEntry = null;
          for (let n = 0; n < 40; n++) {
            applyEntry = Array.from(document.querySelectorAll('button')).find(b =>
              (b.textContent || '').trim() === '应用到我正在写的作品');
            if (applyEntry) break;
            await new Promise(resolve => setTimeout(resolve, 50));
          }
          if (!applyEntry) throw Error('Missing button 应用到我正在写的作品');
          applyEntry.click();
          let applyDialog = null;
          for (let n = 0; n < 40; n++) {
            const dialog = document.querySelector('dialog[open]');
            if (dialog && (dialog.textContent || '').includes('目标作品')) {
              applyDialog = dialog;
              break;
            }
            await new Promise(resolve => setTimeout(resolve, 50));
          }
          if (!applyDialog) throw Error('apply dialog missing 目标作品');
          const targetSelect = applyDialog.querySelector('select');
          let selectedTarget = false;
          for (let n = 0; n < 40; n++) {
            if (targetSelect && Array.from(targetSelect.options).some(o => o.value === created.id)) {
              Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')
                .set.call(targetSelect, created.id);
              targetSelect.dispatchEvent(new Event('change', { bubbles: true }));
              selectedTarget = true;
              break;
            }
            await new Promise(resolve => setTimeout(resolve, 50));
          }
          if (!selectedTarget) throw Error('target project option missing');
          const previewBtn = Array.from(applyDialog.querySelectorAll('button')).find(b =>
            (b.textContent || '').trim() === '预览生成规则');
          if (!previewBtn) throw Error('Missing button 预览生成规则');
          previewBtn.click();
          const applyTextarea = applyDialog.querySelector('textarea');
          let previewContent = '';
          for (let n = 0; n < 80; n++) {
            const val = applyTextarea ? applyTextarea.value : '';
            if (val.trim()) {
              previewContent = val.trim();
              break;
            }
            await new Promise(resolve => setTimeout(resolve, 100));
          }
          if (!previewContent) throw Error('apply preview textarea empty');
          const confirmBtn = Array.from(applyDialog.querySelectorAll('button')).find(b =>
            (b.textContent || '').trim() === '确认应用');
          if (!confirmBtn) throw Error('Missing button 确认应用');
          confirmBtn.click();
          for (let n = 0; n < 40 && document.querySelector('dialog[open]'); n++) {
            await new Promise(resolve => setTimeout(resolve, 50));
          }
          let reloadedWithGuidance = null;
          for (let n = 0; n < 80; n++) {
            reloadedWithGuidance = await window.inkforge.loadProject(created.id);
            if ((reloadedWithGuidance.guidanceRules ?? []).length === 1) break;
            await new Promise(resolve => setTimeout(resolve, 100));
          }
          if ((reloadedWithGuidance.guidanceRules ?? []).length !== 1 ||
              reloadedWithGuidance.guidanceRules[0].enabled !== true)
            throw Error('guidance rule not persisted: ' +
              JSON.stringify(reloadedWithGuidance.guidanceRules));
          await clickLabel('写作');
          await new Promise(resolve => setTimeout(resolve, 200));
          const switcher = document.querySelector('.project-switcher-btn');
          if (!switcher) throw Error('missing project switcher');
          switcher.click();
          let createdCard = null;
          for (let n = 0; n < 40; n++) {
            createdCard = Array.from(document.querySelectorAll('.project-card-title'))
              .find(el => (el.textContent || '').trim() === '烟测同人作品');
            if (createdCard) break;
            await new Promise(resolve => setTimeout(resolve, 50));
          }
          if (!createdCard) throw Error('created project card missing');
          createdCard.closest('.project-card-main').click();
          await new Promise(resolve => setTimeout(resolve, 400));
          const outlineTabBtn = Array.from(document.querySelectorAll('.panel-tabs button'))
            .find(b => (b.textContent || '').includes('故事大纲'));
          if (!outlineTabBtn) throw Error('missing 故事大纲 tab');
          outlineTabBtn.click();
          let guidanceTabFound = false;
          for (let n = 0; n < 40; n++) {
            const btn = Array.from(document.querySelectorAll('button')).find(b =>
              (b.textContent || '').trim().startsWith('创作指导 (1)'));
            if (btn) {
              guidanceTabFound = true;
              break;
            }
            await new Promise(resolve => setTimeout(resolve, 50));
          }
          if (!guidanceTabFound) throw Error('missing 创作指导 (1) tab');
          const guidanceRules = true;

          // 模型配置快照固定验证
          const snap = await window.inkforge.createProfileSnapshot('prof-smoke');
          if (!snap || snap.model !== 'mock-deepseek-v3' || 'apiKey' in snap)
            throw Error('profile snapshot create');
          const switchedAi = await window.inkforge.saveAiSettings({
            ...savedAi,
            profiles: savedAi.profiles.map(p =>
              p.id === 'prof-smoke' ? { ...p, model: 'mock-deepseek-r1' } : p),
            activeProfileId: 'prof-smoke'
          });
          if (switchedAi.profiles.find(p => p.id === 'prof-smoke')?.model !== 'mock-deepseek-r1')
            throw Error('profile model switch');
          await runStream('smoke-stream-2', { profileSnapshotId: snap.snapshotId });
          await runStream('smoke-stream-3', { profileId: 'prof-smoke' });
          await window.inkforge.releaseProfileSnapshot(snap.snapshotId);
          const rejected = await runStream('smoke-stream-4', {
            profileSnapshotId: snap.snapshotId,
            profileId: 'prof-smoke'
          }).then(() => false, (err) => String(err).includes('快照已失效'));
          if (!rejected) throw Error('expired profile snapshot should fail');
          await window.inkforge.saveAiSettings(savedAi);
          const profileSnapshotPinned = true;

          // 按创作任务分配模型：持久化、非法键过滤与设置页区块
          const taskAssigned = await window.inkforge.saveAiSettings({
            ...savedAi,
            taskProfiles: { writing: 'prof-smoke' }
          });
          if (taskAssigned.taskProfiles?.writing !== 'prof-smoke')
            throw Error('taskProfiles save failed');
          const taskReloaded = await window.inkforge.getAiSettings();
          if (taskReloaded.taskProfiles?.writing !== 'prof-smoke')
            throw Error('taskProfiles reload failed');
          const taskSanitized = await window.inkforge.saveAiSettings({
            ...taskReloaded,
            taskProfiles: { bogus: 'x', writing: null }
          });
          if (taskSanitized.taskProfiles && 'bogus' in taskSanitized.taskProfiles)
            throw Error('taskProfiles kept bogus key');
          if (taskSanitized.taskProfiles?.writing != null)
            throw Error('taskProfiles writing null not preserved');
          const settingsBtn = document.querySelector('button[aria-label="打开偏好设置中心"]');
          if (!settingsBtn) throw Error('settings button missing');
          settingsBtn.click();
          await new Promise(resolve => setTimeout(resolve, 120));
          const modelNavBtn = Array.from(document.querySelectorAll('.settings-nav-item')).find(b =>
            (b.textContent || '').includes('模型配置'));
          if (modelNavBtn) modelNavBtn.click();
          let taskAssignBlock = null;
          for (let n = 0; n < 40; n++) {
            taskAssignBlock = document.querySelector('.model-task-assign');
            if (taskAssignBlock) break;
            await new Promise(resolve => setTimeout(resolve, 50));
          }
          if (!taskAssignBlock) throw Error('model task assign block missing');
          if (!(taskAssignBlock.textContent || '').includes('按创作任务分配模型'))
            throw Error('model task assign heading missing');
          if (taskAssignBlock.querySelectorAll('select').length !== 8)
            throw Error('model task assign select count');
          const taskModelAssignment = true;
          document.querySelectorAll('dialog[open]').forEach(d => d.close());
          await new Promise(resolve => setTimeout(resolve, 100));
          await window.inkforge.saveAiSettings(savedAi);

          // 工作台必须按记录 ID 打开未完成任务，不能自动触发模型请求。
          const resumeIds = [];
          for (const suffix of ['甲', '乙']) {
            const id = crypto.randomUUID();
            resumeIds.push(id);
            await window.inkforge.research('save', { id, mode: '黄金三章', short: false,
              date: new Date().toISOString(), complete: false, name: '断点测试' + suffix,
              topics: [], books: [], source: chaptersText, chapterCount: 3, report: '', brief: '', parts: [] });
          }
          // 工作台页面验证
          await clickLabel('工作台');
          await new Promise(resolve => setTimeout(resolve, 300));
          const wbText = document.body.textContent || '';
          for (const label of ['今天，想写点什么？', '新建作品', '一键开书', '扫榜找题材', '导入旧稿']) {
            if (!wbText.includes(label)) throw Error('workbench missing ' + label);
          }
          if (!wbText.includes('继续写作') && !wbText.includes('还没有作品')) {
            throw Error('workbench missing continue section');
          }
          if (
            !wbText.includes('启动时进入') ||
            !document.querySelector('.wb-startup-select')
          ) {
            throw Error('workbench missing startup select');
          }
          const resumeRow = Array.from(document.querySelectorAll('.wb-task-item')).find(
            row => row.textContent.includes('断点测试甲'));
          if (!resumeRow) throw Error('missing incomplete study');
          resumeRow.querySelector('button').click();
          for (let n = 0; n < 40; n++) {
            if (document.querySelector('.rs-history button[aria-pressed="true"]')) break;
            await new Promise(resolve => setTimeout(resolve, 50));
          }
          if (!document.querySelector('.rs-history button[aria-pressed="true"]')?.textContent.includes('断点测试甲') ||
              !Array.from(document.querySelectorAll('.research button')).some(b => b.textContent.trim() === '继续分析') ||
              document.querySelector('dialog[open]')) throw Error('workbench resume wrong study');
          for (const id of resumeIds) await window.inkforge.research('delete', id);
          const workbench = true;
          await clickLabel('写作');
          await new Promise(resolve => setTimeout(resolve, 200));

          // 第二批：Ctrl+K 全局搜索 + Ctrl+J 呼出 AI
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true }));
          let paletteInput = null;
          for (let n = 0; n < 40; n++) {
            const openDialog = document.querySelector('dialog[open]');
            paletteInput = openDialog && openDialog.querySelector('.cmdk-input');
            if (paletteInput) break;
            await new Promise(resolve => setTimeout(resolve, 50));
          }
          if (!paletteInput) throw Error('command palette input missing');
          if (!(paletteInput.placeholder || '').includes('搜索章节、角色、设定、伏笔、作品') &&
              !(document.body.textContent || '').includes('搜索章节、角色、设定、伏笔、作品'))
            throw Error('command palette placeholder missing');
          const currentTitleEl = document.querySelector('.editor-title-input');
          const currentTitle =
            (currentTitleEl && 'value' in currentTitleEl ? String(currentTitleEl.value) : '') || '雾夜';
          const probe = currentTitle.trim().slice(0, 3) || '章';
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(paletteInput, probe);
          paletteInput.dispatchEvent(new Event('input', { bubbles: true }));
          let searchItems = 0;
          for (let n = 0; n < 40; n++) {
            searchItems = document.querySelectorAll('dialog[open] .cmdk-item').length;
            if (searchItems > 0) break;
            await new Promise(resolve => setTimeout(resolve, 50));
          }
          if (searchItems < 1) throw Error('global search no results for ' + probe);
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          for (let n = 0; n < 40 && document.querySelector('dialog[open] .cmdk-root'); n++) {
            await new Promise(resolve => setTimeout(resolve, 50));
          }
          if (document.querySelector('dialog[open] .cmdk-root'))
            throw Error('command palette not closed');
          const globalSearch = true;

          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', ctrlKey: true, bubbles: true }));
          await new Promise(resolve => setTimeout(resolve, 200));
          const activePanelTab = document.querySelector('.panel-tab.active');
          if (!activePanelTab || !(activePanelTab.textContent || '').trim().includes('AI 创作'))
            throw Error('quick ai tab not active: ' + (activePanelTab ? activePanelTab.textContent : 'none'));
          const aiPromptInput = document.querySelector('.ai-prompt-input');
          if (!aiPromptInput || !(document.activeElement === aiPromptInput ||
              (aiPromptInput.contains && aiPromptInput.contains(document.activeElement)) ||
              ((document.activeElement && document.activeElement.className) || '').includes('ai-prompt-input')))
            throw Error('quick ai prompt not focused');
          const quickAi = true;

          // 任务中心入口 + 弹层验证
          const taskCenterBtn = Array.from(document.querySelectorAll('button')).find(b =>
            (b.textContent || '').includes('任务中心'));
          if (!taskCenterBtn) throw Error('Missing button 任务中心');
          taskCenterBtn.click();
          await new Promise(resolve => setTimeout(resolve, 120));
          const taskCenterPopover = document.querySelector('.task-center-popover');
          if (
            !taskCenterPopover ||
            !(
              taskCenterPopover.textContent.includes('暂无任务') ||
              taskCenterPopover.textContent.includes('进行中')
            )
          ) {
            throw Error('task center popover missing expected content');
          }
          const taskCenter = true;
          taskCenterBtn.click();
          await new Promise(resolve => setTimeout(resolve, 80));

          // 第三批：编辑器增强（目录切章 / 光标记忆 / 分屏）
          const editorEnhance = await (async () => {
            const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
            const newChapterBtn = Array.from(document.querySelectorAll('button')).find((b) => {
              const label = b.getAttribute('aria-label') || '';
              return label.startsWith('新建章节') || label.startsWith('新建文章');
            });
            if (!newChapterBtn) throw Error('missing new chapter button');
            newChapterBtn.click();
            for (let n = 0; n < 40 && document.querySelectorAll('.sidebar-left .doc-item').length < 2; n++) await sleep(50);
            if (document.querySelector('.editor-tab') || !document.querySelector('.editor-title-input'))
              throw Error('unexpected editor chapter navigation');

            // 光标记忆：切到另一章再切回，恢复 selectionStart === 5
            const docItems = Array.from(document.querySelectorAll('.sidebar-left .doc-item'));
            if (docItems.length < 2)
              throw Error('need two chapters for cursor memory: ' + docItems.length);
            docItems[0].click();
            await sleep(150);
            let textarea = document.querySelector('textarea.editor-textarea');
            if (!textarea) throw Error('missing editor textarea');
            if (textarea.value.length < 5) {
              const valueSetter = Object.getOwnPropertyDescriptor(
                HTMLTextAreaElement.prototype,
                'value'
              ).set;
              valueSetter.call(textarea, '光标记忆测试样本内容一二三四五六七八九十');
              textarea.dispatchEvent(new Event('input', { bubbles: true }));
              await sleep(120);
              textarea = document.querySelector('textarea.editor-textarea');
            }
            textarea.focus();
            textarea.setSelectionRange(5, 5);
            textarea.dispatchEvent(new KeyboardEvent('keyup', { key: 'a', bubbles: true }));
            await sleep(60);
            Array.from(document.querySelectorAll('.sidebar-left .doc-item'))[1].click();
            await sleep(150);
            Array.from(document.querySelectorAll('.sidebar-left .doc-item'))[0].click();
            await sleep(150);
            const restored = document.querySelector('textarea.editor-textarea');
            if (!restored || restored.selectionStart !== 5) {
              throw Error(
                'cursor position not restored: ' + (restored ? restored.selectionStart : 'none')
              );
            }

            // 分屏开关
            const findSplitBtn = () =>
              Array.from(document.querySelectorAll('button')).find(
                (b) => (b.textContent || '').trim() === '分屏'
              );
            const splitBtn = findSplitBtn();
            if (!splitBtn) throw Error('missing 分屏 button');
            splitBtn.click();
            await sleep(120);
            if (!document.querySelector('.editor-readonly'))
              throw Error('split readonly panel missing');
            const splitBtn2 = findSplitBtn();
            if (!splitBtn2) throw Error('missing 分屏 button after open');
            splitBtn2.click();
            await sleep(120);
            if (document.querySelector('.editor-readonly'))
              throw Error('split readonly panel not closed');
            return true;
          })();

          // v0.5.3 侧栏收起/展开按钮重布局：顶栏不再承载左栏/右栏/专注按钮
          const panelToggleLayout = await (async () => {
            const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
            const byLabel = (root, label) =>
              Array.from((root || document).querySelectorAll('button')).find(
                (b) => b.getAttribute('aria-label') === label
              );
            const hasLeft = () => Boolean(document.querySelector('.sidebar-left .sidebar-header'));
            const hasRight = () =>
              Boolean(document.querySelector('.sidebar-right:not(.is-collapsed-pane)'));
            const sidebarHeader = document.querySelector('.sidebar-left .sidebar-header');
            const panelTabs = document.querySelector('.sidebar-right .panel-tabs');
            const statusbar = document.querySelector('.statusbar');
            if (!sidebarHeader || !panelTabs || !statusbar)
              throw Error('missing sidebar header / panel tabs / statusbar');

            // 1) 顶栏内不再有左栏/右栏/专注按钮；四个模式按钮同一行
            const topbar = document.querySelector('.topbar');
            if (!topbar) throw Error('missing topbar');
            const stray = Array.from(topbar.querySelectorAll('button')).filter((b) => {
              const text =
                (b.getAttribute('aria-label') || '') + ' ' + (b.getAttribute('title') || '');
              return text.includes('左栏') || text.includes('右栏') || text.includes('专注');
            });
            if (stray.length) throw Error('topbar still holds panel/focus buttons: ' + stray.length);
            const modeBtns = Array.from(
              document.querySelectorAll('.topbar-mode-switch .topbar-mode-btn')
            );
            if (modeBtns.length !== 4) throw Error('mode buttons: ' + modeBtns.length);
            const tops = modeBtns.map((b) => Math.round(b.getBoundingClientRect().top));
            if (new Set(tops).size !== 1) throw Error('mode buttons wrapped: ' + tops.join(','));
            const switchRect = document
              .querySelector('.topbar-mode-switch')
              .getBoundingClientRect();
            if (switchRect.right > window.innerWidth)
              throw Error('mode switch overflows viewport: ' + switchRect.right);

            // 2) 收起按钮分别位于左栏头部与右侧面板标签行；两侧展开时不显示展开按钮
            const collapseLeft = byLabel(sidebarHeader, '收起左栏');
            const collapseRight = byLabel(panelTabs, '收起右栏');
            if (!collapseLeft) throw Error('missing 收起左栏 in sidebar header');
            if (!collapseRight) throw Error('missing 收起右栏 in panel tabs');
            if (byLabel(panelTabs, '收起左栏') || byLabel(sidebarHeader, '收起右栏'))
              throw Error('collapse buttons swapped');
            if (!hasLeft() || !hasRight()) throw Error('panels should be shown initially');
            if (document.querySelector('.editor-topline .pane-reopen-btn'))
              throw Error('reopen button visible while panels shown');

            // 3) 状态栏兜底：左栏开关在最左、专注 + 右栏开关在最右
            const sbLeft = byLabel(statusbar, '收起左栏');
            const sbRight = byLabel(statusbar, '收起右栏');
            const sbFocus = Array.from(statusbar.querySelectorAll('button')).find((b) =>
              (b.getAttribute('title') || '').includes('专注')
            );
            if (!sbLeft || !sbRight || !sbFocus)
              throw Error('missing statusbar fallback buttons');
            const leftBtns = statusbar.querySelectorAll('.statusbar-left button');
            const rightBtns = statusbar.querySelectorAll('.statusbar-right button');
            if (leftBtns[0] !== sbLeft) throw Error('left toggle is not first in statusbar-left');
            if (rightBtns[rightBtns.length - 1] !== sbRight)
              throw Error('right toggle is not last in statusbar-right');
            if (rightBtns[rightBtns.length - 2] !== sbFocus)
              throw Error('focus toggle is not second to last');

            // 4) 收起左栏 → 编辑区左上角出现「展开左栏」→ 点击恢复
            collapseLeft.click();
            await sleep(150);
            if (hasLeft()) throw Error('left sidebar still shown after collapse');
            const reopenLeft = byLabel(document.querySelector('.editor-topline'), '展开左栏');
            if (!reopenLeft) throw Error('missing 展开左栏 after collapse');
            const paneRect = document.querySelector('.editor-pane').getBoundingClientRect();
            const reopenLeftRect = reopenLeft.getBoundingClientRect();
            if (
              reopenLeftRect.left < paneRect.left - 1 ||
              reopenLeftRect.left > paneRect.left + 120 ||
              reopenLeftRect.top < paneRect.top - 1 ||
              reopenLeftRect.top > paneRect.top + 120
            ) {
              throw Error('reopen-left button not at editor top-left');
            }
            if (getComputedStyle(reopenLeft).opacity >= '1')
              throw Error('reopen button should be semi-transparent');
            reopenLeft.click();
            await sleep(150);
            if (!hasLeft()) throw Error('left sidebar not restored');
            if (document.querySelector('.editor-topline .pane-reopen-btn'))
              throw Error('reopen button still visible after restore');

            // 5) 收起右栏 → 编辑区右上角出现「展开右栏」→ 点击恢复
            const collapseRight2 = byLabel(
              document.querySelector('.sidebar-right .panel-tabs'),
              '收起右栏'
            );
            if (!collapseRight2) throw Error('missing 收起右栏 after left restore');
            collapseRight2.click();
            await sleep(150);
            if (hasRight()) throw Error('right panel still shown after collapse');
            const reopenRight = byLabel(document.querySelector('.editor-topline'), '展开右栏');
            if (!reopenRight) throw Error('missing 展开右栏 after collapse');
            const reopenRightRect = reopenRight.getBoundingClientRect();
            const paneRectRight = document
              .querySelector('.editor-pane')
              .getBoundingClientRect();
            if (
              reopenRightRect.right > paneRectRight.right + 1 ||
              reopenRightRect.right < paneRectRight.right - 120 ||
              reopenRightRect.top < paneRectRight.top - 1 ||
              reopenRightRect.top > paneRectRight.top + 120
            ) {
              throw Error(
                'reopen-right button not at editor top-right: ' +
                  JSON.stringify({ btn: reopenRightRect.right, pane: paneRectRight.right })
              );
            }
            reopenRight.click();
            await sleep(150);
            if (!hasRight()) throw Error('right panel not restored');

            // 6) 状态栏：专注模式同时收起两侧 → 退出专注恢复
            const sbFocus2 = Array.from(statusbar.querySelectorAll('button')).find((b) =>
              (b.getAttribute('aria-label') || '').includes('专注')
            );
            if (!sbFocus2) throw Error('missing statusbar focus button');
            sbFocus2.click();
            await sleep(150);
            if (hasLeft() || hasRight()) throw Error('focus mode did not collapse both panels');
            if (
              !byLabel(document.querySelector('.editor-topline'), '展开左栏') ||
              !byLabel(document.querySelector('.editor-topline'), '展开右栏')
            ) {
              throw Error('focus mode missing reopen buttons');
            }
            const exitFocus = byLabel(statusbar, '退出专注模式');
            if (!exitFocus) throw Error('missing 退出专注模式');
            exitFocus.click();
            await sleep(150);
            if (!hasLeft() || !hasRight()) throw Error('exit focus did not restore panels');
            return true;
          })();

          // v0.5.2 耍一本：计划结构化 / 变体分支 / 灵感来源 / 选题衔接
          const quickPlayVariants = await (async () => {
            const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
            const findBtnContaining = (text) =>
              Array.from(document.querySelectorAll('button')).find((b) =>
                ((b.textContent || '').trim()).includes(text)
              );
            await clickLabel('耍一本');
            await sleep(300);
            if (!document.querySelector('.quickplay-lobby')) {
              const again = findBtnContaining('再耍一本');
              if (!again) throw Error('quick play lobby missing');
              again.click();
              await sleep(300);
            }

            // 1) 四种灵感来源入口 + 自定义输入框
            const pills = Array.from(
              document.querySelectorAll('.quickplay-lobby .quickplay-pill')
            );
            const pillTexts = pills.map((el) => (el.textContent || '').trim());
            for (const label of [
              '抽一本热书做灵感',
              '纯 AI 自由脑洞',
              '从选题收藏抽一个',
              '自定主角与金手指',
            ]) {
              if (!pillTexts.includes(label)) throw Error('missing inspiration pill: ' + label);
            }
            const customPill = pills.find(
              (el) => (el.textContent || '').trim() === '自定主角与金手指'
            );
            customPill.click();
            await sleep(100);
            if (!document.querySelector('[aria-label="自定义主角"]'))
              throw Error('missing custom protagonist input');
            if (!document.querySelector('[aria-label="自定义金手指"]'))
              throw Error('missing custom golden finger input');
            const purePill = pills.find(
              (el) => (el.textContent || '').trim() === '纯 AI 自由脑洞'
            );
            purePill.click();
            await sleep(100);

            // 2) 纯 AI 开一本
            const rollBtn = findBtnContaining('随便来一本！');
            if (!rollBtn) throw Error('missing roll new book button');
            rollBtn.click();
            const readBooks = () => {
              try {
                const parsed = JSON.parse(
                  localStorage.getItem('inkforge.quickplay.books.v1') || '[]'
                );
                return Array.isArray(parsed) ? parsed : [];
              } catch {
                return [];
              }
            };
            let firstId = '';
            for (let i = 0; i < 200; i++) {
              const list = readBooks();
              const found = list.find(
                (b) =>
                  !b.variantOf &&
                  Array.isArray(b.chapters) &&
                  b.chapters.length >= 1
              );
              if (
                found &&
                document.querySelectorAll('.quickplay-book-card').length >= 1 &&
                !document.querySelector('.quickplay-streaming-footer')
              ) {
                firstId = found.id;
                break;
              }
              await sleep(100);
            }
            if (!firstId) throw Error('first quickplay book not generated');
            await sleep(150);

            // 3) 变体菜单：五项齐全、单章时分支禁用
            const openVariantMenu = async () => {
              await sleep(150);
              const btn = Array.from(document.querySelectorAll('button')).find(
                (b) => (b.textContent || '').trim() === '变体'
              );
              if (!btn) throw Error('missing variant button');
              btn.click();
              await sleep(150);
              const menu = document.querySelector('.quickplay-variant-menu');
              if (!menu) throw Error('missing variant menu');
              return menu;
            };
            const menu = await openVariantMenu();
            const menuText = menu.textContent || '';
            for (const label of [
              '换主角',
              '换金手指',
              '换世界',
              '重新生成开篇',
              '平行剧情分支',
            ]) {
              if (!menuText.includes(label)) throw Error('missing variant item: ' + label);
            }
            const branchBtn = Array.from(menu.querySelectorAll('button')).find((b) =>
              (b.textContent || '').includes('平行剧情分支')
            );
            if (!branchBtn || !branchBtn.disabled)
              throw Error('single-chapter branch should be disabled');
            const protagBtn = Array.from(menu.querySelectorAll('button')).find(
              (b) => (b.textContent || '').trim() === '换主角'
            );
            if (!protagBtn) throw Error('missing protagonist variant item');
            protagBtn.click();
            let variantId = '';
            for (let i = 0; i < 200; i++) {
              const list = readBooks();
              const found = list.find(
                (b) =>
                  b.variantOf === firstId &&
                  b.variationLabel === '换主角' &&
                  Array.isArray(b.chapters) &&
                  b.chapters.length >= 1
              );
              if (
                found &&
                document.querySelectorAll('.quickplay-book-card').length >= 2 &&
                !document.querySelector('.quickplay-streaming-footer')
              ) {
                variantId = found.id;
                break;
              }
              await sleep(100);
            }
            if (!variantId) throw Error('variant book not generated');
            if (!document.querySelector('.quickplay-variant-badge'))
              throw Error('missing variant badge');
            await sleep(150);

            // 4) 续写第 2 章后做平行分支
            const contBtn = findBtnContaining('接着看第');
            if (!contBtn) throw Error('missing continue button');
            contBtn.click();
            let chapterTwoReady = false;
            for (let i = 0; i < 200; i++) {
              const list = readBooks();
              const found = list.find((b) => b.id === variantId);
              if (
                found &&
                found.chapters.length >= 2 &&
                !document.querySelector('.quickplay-streaming-footer')
              ) {
                chapterTwoReady = true;
                break;
              }
              await sleep(100);
            }
            if (!chapterTwoReady) throw Error('variant chapter 2 not generated');
            await sleep(200);
            const menu2 = await openVariantMenu();
            const branchBtn2 = Array.from(menu2.querySelectorAll('button')).find((b) =>
              (b.textContent || '').includes('平行剧情分支')
            );
            if (!branchBtn2 || branchBtn2.disabled)
              throw Error('branch item should be enabled after chapter 2');
            branchBtn2.click();
            let branchReady = false;
            for (let i = 0; i < 200; i++) {
              const list = readBooks();
              const found = list.find(
                (b) =>
                  b.variantOf === variantId &&
                  b.branchFromChapterNo === 2 &&
                  Array.isArray(b.chapters) &&
                  b.chapters.length >= 3
              );
              if (found && !document.querySelector('.quickplay-streaming-footer')) {
                branchReady = true;
                break;
              }
              await sleep(100);
            }
            if (!branchReady) throw Error('branch book not generated');

            await clickLabel('写作');
            await sleep(300);
            return true;
          })();

          // v0.5.2 第二批：耍一本开篇对比 + 工作台创作统计页
          const compareAndStats = await (async () => {
            const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
            const findBtnByText = (text) =>
              Array.from(document.querySelectorAll('button')).find(
                (b) => ((b.textContent || '').trim()) === text
              );
            await clickLabel('耍一本');
            await sleep(300);
            let compareBtn = findBtnByText('开篇对比');
            if (!compareBtn) {
              const firstCard = document.querySelector('.quickplay-book-card');
              if (!firstCard) throw Error('compare: no book card');
              firstCard.click();
              await sleep(200);
              compareBtn = findBtnByText('开篇对比');
            }
            if (!compareBtn) throw Error('compare button missing');
            compareBtn.click();
            await sleep(200);
            if (!document.querySelector('.quickplay-compare-overlay'))
              throw Error('compare overlay missing');
            const cols = Array.from(
              document.querySelectorAll('.quickplay-compare-col')
            );
            if (cols.length !== 3) throw Error('compare columns: ' + cols.length);
            if (!(cols[0].textContent || '').includes('原作'))
              throw Error('compare root badge missing');
            for (let i = 0; i < cols.length; i++) {
              const h3 = cols[i].querySelector('h3');
              if (!h3 || !(h3.textContent || '').trim())
                throw Error('compare title missing: ' + i);
              const pick = Array.from(cols[i].querySelectorAll('button')).find((b) =>
                (b.getAttribute('aria-label') || '').startsWith('看这本：')
              );
              if (!pick) throw Error('compare pick button missing: ' + i);
            }
            const secondTitle = (cols[1].querySelector('h3').textContent || '').trim();
            const secondPick = Array.from(cols[1].querySelectorAll('button')).find(
              (b) => (b.getAttribute('aria-label') || '').startsWith('看这本：')
            );
            secondPick.click();
            await sleep(200);
            if (document.querySelector('.quickplay-compare-overlay'))
              throw Error('compare overlay should close after pick');
            const activeTitleEl = document.querySelector(
              '.quickplay-book-card.active .quickplay-book-card-title'
            );
            if (
              !activeTitleEl ||
              (activeTitleEl.textContent || '').trim() !== secondTitle
            )
              throw Error('compare picked book mismatch');
            const compareBtn2 = findBtnByText('开篇对比');
            if (!compareBtn2) throw Error('compare button missing after pick');
            compareBtn2.click();
            await sleep(200);
            const closeBtn = document.querySelector('[aria-label="关闭对比"]');
            if (!closeBtn) throw Error('compare close button missing');
            closeBtn.click();
            await sleep(150);
            if (document.querySelector('.quickplay-compare-overlay'))
              throw Error('compare overlay should close on close button');

            await clickLabel('工作台');
            await sleep(300);
            const statsEntry = document.querySelector('[aria-label="打开创作统计"]');
            if (!statsEntry) throw Error('stats entry missing');
            statsEntry.click();
            await sleep(300);
            if (!document.querySelector('.stats-panel'))
              throw Error('stats panel missing');
            const rangeBtns = Array.from(document.querySelectorAll('.stats-range-btn'));
            if (rangeBtns.length !== 3)
              throw Error('stats range buttons: ' + rangeBtns.length);
            const metricLabels = Array.from(
              document.querySelectorAll('.stats-metric-label')
            ).map((el) => (el.textContent || '').trim());
            for (const label of [
              '今日创作',
              '本周创作',
              '本月创作',
              '累计创作',
              '连续写作',
              '日均创作',
            ]) {
              if (!metricLabels.some((t) => t.includes(label)))
                throw Error('stats metric missing: ' + label);
            }
            if (document.querySelectorAll('.stats-chart-col').length !== 30)
              throw Error('stats 30-day chart count');
            const range90 = rangeBtns.find(
              (b) => (b.textContent || '').trim() === '近 90 天'
            );
            if (!range90) throw Error('stats 90 day button missing');
            range90.click();
            await sleep(300);
            if (document.querySelectorAll('.stats-chart-col').length !== 90)
              throw Error('stats 90-day chart count');
            const backBtn = document.querySelector('[aria-label="返回工作台"]');
            if (!backBtn) throw Error('stats back button missing');
            backBtn.click();
            await sleep(200);
            if (document.querySelector('.stats-panel'))
              throw Error('stats panel should close');
            if (!document.querySelector('.wb-stats'))
              throw Error('wb-stats missing after back');

            await clickLabel('写作');
            await sleep(300);
            return true;
          })();

          const prompts = await window.inkforge.listPrompts();
          const savedPrompts = await window.inkforge.savePrompts([
            ...prompts,
            {
              id: 'preset-smoke',
              name: '烟测模板',
              action: 'custom',
              description: '测试模板持久化',
              systemPrompt: 'sys',
              userPromptTemplate: '{{instruction}}',
              updatedAt: new Date().toISOString()
            }
          ]);
          const reloadedPrompts = await window.inkforge.listPrompts();
          await window.inkforge.setWindowTheme('dark');
          await window.inkforge.writeDiagnosticLog('info', 'smoke', 'smoke log verification');
          const logsAfter = await window.inkforge.getDiagnosticLogs(20);
          await window.inkforge.deleteProject(created.id);

          return {
            hasRoot: Boolean(document.getElementById('root')?.children.length),
            version: info.version,
            seededCount: initialList.length,
            reloadedMatch: reloaded.chapters[0].content === '本地写入验证成功。',
            aiProfileSaved: savedAi.activeProfileId === 'prof-smoke',
            fetchedModelCount: fetched.models.length,
            testOk: tested.ok && tested.reply === '连接成功',
            streamContentOk: streamResult.chunks === '夜雨初歇，青石巷灯火微明。',
            streamReasoningOk: streamResult.reasoning === '构思开篇氛围…',
            profileSnapshotPinned,
            quickPlayViewToggle,
            workbench,
            taskCenter,
            writingStats,
            researchScanRedesign,
            researchWorkspace,
            aiPanelSimpleMode,
            aiDraftStore,
            globalSearch,
            quickAi,
            editorEnhance,
            panelToggleLayout,
            quickPlayVariants,
            compareAndStats,
            guidanceRules,
            taskModelAssignment,
            promptSavedOk: reloadedPrompts.length === savedPrompts.length && reloadedPrompts.some((p) => p.id === 'preset-smoke'),
            logsOk: logsAfter.some((l) => l.scope === 'smoke')
          };
        })()`);

        const expectedSnapshotModels = ['mock-deepseek-v3', 'mock-deepseek-r1'];
        let snapshotModelsOk = false;
        for (
          let i = 0;
          i <= mock.models.length - expectedSnapshotModels.length && !snapshotModelsOk;
          i += 1
        ) {
          snapshotModelsOk = expectedSnapshotModels.every(
            (m, j) => mock.models[i + j] === m
          );
        }
        if (!snapshotModelsOk) {
          throw Error('profile snapshot models mismatch: ' + JSON.stringify(mock.models));
        }
        const profileSnapshotPinned = result.profileSnapshotPinned === true && snapshotModelsOk;

        console.log(JSON.stringify({ smoke: 'ok', snapshots: true, research: true, opening: true, confirmationThemes: 3, comparison: true, ...result, researchScanRedesign: result.researchScanRedesign === true, researchWorkspace: result.researchWorkspace === true, profileSnapshotPinned, workbench: result.workbench === true, writingStats: result.writingStats === true, taskModelAssignment: result.taskModelAssignment === true, globalSearch: result.globalSearch === true, quickAi: result.quickAi === true, editorEnhance: result.editorEnhance === true, panelToggleLayout: result.panelToggleLayout === true, quickPlayVariants: result.quickPlayVariants === true, compareAndStats: result.compareAndStats === true }));
        const ok =
          result.hasRoot &&
          result.seededCount >= 1 &&
          result.reloadedMatch &&
          result.aiProfileSaved &&
          result.fetchedModelCount === 2 &&
          result.testOk &&
          result.streamContentOk &&
          result.streamReasoningOk &&
          result.profileSnapshotPinned &&
          result.quickPlayViewToggle &&
          result.workbench === true &&
          result.writingStats === true &&
          result.researchScanRedesign &&
          result.researchWorkspace &&
          result.aiPanelSimpleMode &&
          result.aiDraftStore &&
          result.globalSearch === true &&
          result.quickAi === true &&
          result.editorEnhance === true &&
          result.panelToggleLayout === true &&
          result.quickPlayVariants === true &&
          result.compareAndStats === true &&
          result.guidanceRules === true &&
          result.taskCenter === true &&
          result.taskModelAssignment === true &&
          profileSnapshotPinned &&
          result.promptSavedOk &&
          result.logsOk;

        mockServer.close();
        try {
          rmSync(storage.getDataDir(), { recursive: true, force: true });
        } catch {
          // Ignore Windows Chromium locks
        }
        app.exit(ok ? 0 : 1);
      } catch (err) {
        console.error('[smoke] failed:', err);
        mockServer?.close();
        try {
          rmSync(storage.getDataDir(), { recursive: true, force: true });
        } catch {
          // Ignore cleanup errors
        }
        app.exit(1);
      }
    });

    win.webContents.on('did-fail-load', (_event, code, desc) => {
      console.error('[smoke] did-fail-load:', code, desc);
      try {
        rmSync(storage.getDataDir(), { recursive: true, force: true });
      } catch {
        // Ignore cleanup errors
      }
      app.exit(1);
    });
  }

  if (isCaptureMode) {
    // 截图模式：首帧加载完成后种入演示数据、重载页面并逐张截图
    win.webContents.once('did-finish-load', () => {
      void runScreenshotCapture(win, captureOutputDir, storage);
    });
    win.webContents.on('did-fail-load', (_event, code, desc) => {
      console.error('[capture] did-fail-load:', code, desc);
      try {
        rmSync(storage.getDataDir(), { recursive: true, force: true });
      } catch {
        // Ignore cleanup errors
      }
      app.exit(1);
    });
  }

  const devServerUrl = process.env.VITE_DEV_SERVER_URL;
  if (devServerUrl) {
    void win.loadURL(devServerUrl);
  } else {
    void win.loadFile(join(__dirname, '../dist/index.html'));
  }

  win.webContents.on('render-process-gone', (_event, details) => {
    logger?.error('renderer', 'Render process gone', {
      reason: details.reason,
      exitCode: details.exitCode,
    });
    for (const reqId of activeStreamRequestIds) {
      llmClient.cancelStream(reqId);
    }
    activeStreamRequestIds.clear();

    if (!isAutomationMode && details.reason !== 'clean-exit' && !win.isDestroyed()) {
      void dialog
        .showMessageBox(win, {
          type: 'error',
          title: '界面意外退出',
          message: `渲染进程意外退出（原因：${details.reason}）`,
          detail: '已自动中止进行中的模型请求并写入诊断日志。是否立即重新加载界面？',
          buttons: ['立即重新加载', '关闭窗口'],
          defaultId: 0,
          cancelId: 1,
        })
        .then(({ response }) => {
          if (win.isDestroyed()) return;
          if (response === 0) {
            win.reload();
          } else {
            win.close();
          }
        })
        .catch(() => {
          // Ignore dialog errors during shutdown
        });
    }
  });

  win.on('unresponsive', () => {
    logger?.warn('renderer', 'Window became unresponsive');
  });

  win.on('responsive', () => {
    logger?.info('renderer', 'Window became responsive again');
  });

  win.on('closed', () => {
    stopCollection();
    closeReading();
    mainWindow = null;
  });

  return win;
}

import { closeReading, openReader, readOpening, stopTrial } from './ranking/trial';
import { ResearchStore } from './researchStore';
import { WritingStatsStore } from './statsStore';
import { collect, stopCollection } from './ranking/service';
import type { Study, Operation } from '../src/types/research';

function registerIpcHandlers(): void {
  const research = new ResearchStore(storage.getDataDir());
  const writingStats = new WritingStatsStore(storage.getDataDir());
  ipcMain.handle('stats:record', (event, projectId: string, wordCount: number) => {
    if (event.sender !== mainWindow?.webContents) throw Error('Invalid stats sender');
    writingStats.recordSave(projectId, wordCount);
  });
  ipcMain.handle('stats:get', (event, days: number) => {
    if (event.sender !== mainWindow?.webContents) throw Error('Invalid stats sender');
    return { days: writingStats.getDays(days), streak: writingStats.getStreak() };
  });
  ipcMain.handle('research:run', (event, op: Operation, value: string | Study) => {
    if (event.sender !== mainWindow?.webContents) throw Error('Invalid research sender');
    if (op === 'list') return research.list();
    if (op === 'stop') { stopTrial(); return stopCollection(); }
    if (op === 'save' && typeof value === 'object') return research.save(value);
    if (typeof value === 'string') {
      if (op === 'reader') return openReader(value);
      if (op === 'trial') return readOpening(value);
      if (op === 'load') return research.load(value);
      if (op === 'delete') return research.delete(value);
      if (op === 'collect') return collect(value);
    }
    throw Error('Invalid research request');
  });
  ipcMain.on('app:flush-ready', (event) => {
    if (event.sender === mainWindow?.webContents) flushReady = true;
  });
  ipcMain.handle('app:flushed', (event, saved: boolean) => {
    if (!mainWindow || event.sender !== mainWindow.webContents || !closeFlushPending) return;
    closeFlushPending = false;
    if (saved !== true || mainWindow.isDestroyed()) return;
    closeApproved = true;
    mainWindow.close();
  });
  ipcMain.handle('app:getInfo', () => {
    return {
      name: '墨枢 · AI 写文助手',
      version: app.getVersion(),
      platform: process.platform,
      electronVersion: process.versions.electron,
      userDataPath: storage.getDataDir(),
    };
  });

  ipcMain.handle('window:setTheme', (_event, mode: WindowThemeMode) => {
    applyWindowTheme(mainWindow, mode);
    return { ok: true };
  });

  // Diagnostic logging IPC (privacy-scrubbed, safe to share for debugging)
  ipcMain.handle('logs:list', (_event, limit?: number) => logger.getRecent(limit ?? 300));
  ipcMain.handle(
    'logs:write',
    (
      _event,
      level: LogLevel,
      scope: string,
      message: string,
      meta?: Record<string, unknown> | string
    ) => {
      logger.log(level, scope, message, meta);
      return { ok: true };
    }
  );
  ipcMain.handle('logs:clear', () => {
    logger.clear();
    return { ok: true };
  });
  ipcMain.handle('logs:openDir', async () => {
    const dir = logger.getLogsDir();
    await shell.openPath(dir);
    return dir;
  });
  ipcMain.handle('logs:getBundleText', () => {
    const settings = aiConfig.load();
    return logger.buildDiagnosticBundleText({
      appVersion: app.getVersion(),
      platform: process.platform,
      electronVersion: process.versions.electron,
      profilesSummary: settings.profiles.map((p) => ({
        name: p.name,
        provider: p.provider,
        baseUrl: p.baseUrl,
        model: p.model,
        hasKey: Boolean(p.apiKey.trim()),
        maxTokens: p.maxTokens,
        isDefault: settings.activeProfileId === p.id,
        isAnalysis: settings.analysisProfileId === p.id,
      })),
    });
  });
  ipcMain.handle('logs:exportBundle', async (): Promise<ExportFileResult> => {
    const settings = aiConfig.load();
    const bundleText = logger.buildDiagnosticBundleText({
      appVersion: app.getVersion(),
      platform: process.platform,
      electronVersion: process.versions.electron,
      profilesSummary: settings.profiles.map((p) => ({
        name: p.name,
        provider: p.provider,
        baseUrl: p.baseUrl,
        model: p.model,
        hasKey: Boolean(p.apiKey.trim()),
        maxTokens: p.maxTokens,
        isDefault: settings.activeProfileId === p.id,
        isAnalysis: settings.analysisProfileId === p.id,
      })),
    });
    const stamp = new Date().toISOString().slice(0, 10);
    const options = {
      title: '导出诊断日志（已脱敏，不含 API Key 与书稿）',
      defaultPath: `墨枢诊断日志-v${app.getVersion()}-${stamp}.log`,
      filters: [
        { name: '日志文件 (*.log, *.txt)', extensions: ['log', 'txt'] },
      ],
    };
    const res = mainWindow
      ? await dialog.showSaveDialog(mainWindow, options)
      : await dialog.showSaveDialog(options);
    if (res.canceled || !res.filePath) {
      return { canceled: true };
    }
    writeFileSync(res.filePath, bundleText, 'utf-8');
    logger.info('app', 'Exported diagnostic log bundle');
    return { canceled: false, filePath: res.filePath };
  });

  ipcMain.handle('storage:openDataDir', async () => {
    const dir = storage.getDataDir();
    await shell.openPath(dir);
    return dir;
  });

  ipcMain.handle('storage:listProjects', () => storage.listProjects());
  ipcMain.handle('storage:loadProject', (_event, id: string) => storage.loadProject(id));
  ipcMain.handle('storage:createProject', (_event, input: CreateProjectInput) =>
    storage.createProject(input)
  );
  ipcMain.handle('storage:saveProject', (_event, project: ProjectData) =>
    storage.saveProject(project)
  );
  ipcMain.handle('storage:deleteProject', (_event, id: string) => {
    storage.deleteProject(id);
    return { ok: true };
  });

  ipcMain.handle('storage:importTextFile', async (): Promise<ImportedTextFile | null> => {
    const options = {
      title: '导入文本文件（支持 UTF-8 / GBK）',
      properties: ['openFile'] as Array<'openFile'>,
      filters: [
        { name: '文本文档 (*.txt, *.md)', extensions: ['txt', 'md', 'markdown'] },
        { name: '所有文件', extensions: ['*'] },
      ],
    };
    const res = mainWindow
      ? await dialog.showOpenDialog(mainWindow, options)
      : await dialog.showOpenDialog(options);

    if (res.canceled || res.filePaths.length === 0) {
      return null;
    }
    return storage.readTextFileFromPath(res.filePaths[0]);
  });

  ipcMain.handle(
    'storage:exportFile',
    async (_event, input: ExportFileInput): Promise<ExportFileResult> => {
      const ext = input.format === 'md' ? 'md' : 'txt';
      const safeName =
        input.defaultFileName.replace(/[<>:"/\\|?*]+/g, '_').trim() || '导出文稿';
      const defaultPath = safeName.endsWith(`.${ext}`) ? safeName : `${safeName}.${ext}`;

      const options = {
        title: `导出为 ${ext.toUpperCase()}`,
        defaultPath,
        filters:
          ext === 'md'
            ? [{ name: 'Markdown (*.md)', extensions: ['md'] }]
            : [{ name: '纯文本 (*.txt)', extensions: ['txt'] }],
      };

      const res = mainWindow
        ? await dialog.showSaveDialog(mainWindow, options)
        : await dialog.showSaveDialog(options);

      if (res.canceled || !res.filePath) {
        return { canceled: true };
      }

      writeFileSync(res.filePath, input.content, 'utf-8');
      return { canceled: false, filePath: res.filePath };
    }
  );

  // Step 3: Multi-model config & SSE streaming IPC
  ipcMain.handle('ai:getSettings', () => aiConfig.load());
  ipcMain.handle('ai:saveSettings', (_event, settings: AiSettings) => aiConfig.save(settings));
  ipcMain.handle('ai:fetchModels', (_event, profile: ModelProfile) =>
    llmClient.fetchModels(profile)
  );
  ipcMain.handle('ai:testConnection', (_event, profile: ModelProfile) =>
    llmClient.testConnection(profile)
  );
  ipcMain.handle('ai:createProfileSnapshot', (event, profileId?: string) => {
    if (event.sender !== mainWindow?.webContents) throw Error('Invalid profile snapshot sender');
    const profile = aiConfig.resolveProfile(profileId);
    if (!profile) return null;
    return profileSnapshots.create(profile);
  });
  ipcMain.handle('ai:releaseProfileSnapshot', (_event, snapshotId: string) =>
    profileSnapshots.release(snapshotId)
  );

  ipcMain.handle('ai:startStream', (event, input: StreamRequestInput) => {
    const profile = input.profileSnapshotId
      ? profileSnapshots.get(input.profileSnapshotId)
      : aiConfig.resolveProfile(input.profileId);
    const sender = event.sender;

    if (!profile) {
      sender.send('ai:streamError', {
        requestId: input.requestId,
        error: input.profileSnapshotId
          ? '任务模型快照已失效，请确认模型后重新启动任务。'
          : '尚未配置任何 AI 模型，请先点击顶部「模型配置」添加接口。',
      });
      return { started: false };
    }

    activeStreamRequestIds.add(input.requestId);
    void llmClient.streamChat(
      input.requestId,
      profile,
      input.messages,
      {
        temperature: input.temperature,
        topP: input.topP,
        maxTokens: input.maxTokens,
      },
      {
        onChunk: (contentDelta, reasoningDelta) => {
          if (!sender.isDestroyed()) {
            sender.send('ai:streamChunk', {
              requestId: input.requestId,
              contentDelta,
              reasoningDelta,
            });
          }
        },
        onDone: (result) => {
          activeStreamRequestIds.delete(input.requestId);
          if (!sender.isDestroyed()) {
            sender.send('ai:streamDone', {
              requestId: input.requestId,
              ...result,
            });
          }
        },
        onError: (error) => {
          activeStreamRequestIds.delete(input.requestId);
          if (!sender.isDestroyed()) {
            sender.send('ai:streamError', {
              requestId: input.requestId,
              error,
            });
          }
        },
      }
    );

    return { started: true, profileName: profile.name, model: profile.model };
  });

  ipcMain.handle('ai:cancelStream', (_event, requestId: string) => {
    activeStreamRequestIds.delete(requestId);
    return { canceled: llmClient.cancelStream(requestId) };
  });

  // Step 4: Custom prompt presets IPC
  ipcMain.handle('prompts:list', () => promptStore.list());
  ipcMain.handle('prompts:save', (_event, presets: PromptPreset[]) => promptStore.save(presets));
  ipcMain.handle('prompts:resetDefaults', () => promptStore.resetDefaults());

  // Free mode (DeepSeek prompt injection toggle)
  ipcMain.handle('free-mode:get', () => getFreeModeState());
  ipcMain.handle('free-mode:set', (_event, enabled: boolean) => {
    const next = setFreeModeEnabled(enabled);
    logger?.info('app', 'Free mode changed', { enabled: next.enabled, stored: next.stored });
    return next;
  });

  // Deslop detector (ported from oh-story MIT)
  ipcMain.handle('deslop:check', (_event, input: DeslopCheckInput) => checkDeslop(input));
  ipcMain.handle('deslop:normalize', (_event, input: DeslopNormalizeInput) =>
    normalizeDeslop(input)
  );

  // Step 6: Chapter snapshots IPC
  ipcMain.handle(
    'snapshots:list',
    (_event, projectId: string, chapterId: string) => storage.listSnapshots(projectId, chapterId)
  );
  ipcMain.handle(
    'snapshots:create',
    (
      _event,
      input: {
        projectId: string;
        chapterId: string;
        title: string;
        note: string;
        content: string;
      }
    ) => storage.createSnapshot(input)
  );
  ipcMain.handle(
    'snapshots:delete',
    (_event, projectId: string, chapterId: string, snapshotId: string) =>
      storage.deleteSnapshot(projectId, chapterId, snapshotId)
  );

  // AI 草稿版本 IPC（按项目 + 章节锚定）
  ipcMain.handle(
    'drafts:list',
    (event, projectId: string, chapterId: string) => {
      if (event.sender !== mainWindow?.webContents) throw Error('Invalid drafts sender');
      return storage.listAiDrafts(projectId, chapterId);
    }
  );
  ipcMain.handle(
    'drafts:save',
    (event, projectId: string, chapterId: string, drafts: AiDraft[]) => {
      if (event.sender !== mainWindow?.webContents) throw Error('Invalid drafts sender');
      return storage.saveAiDrafts(projectId, chapterId, drafts);
    }
  );
}

app.whenReady().then(() => {
  storage = new LocalStorageService(app.getPath('userData'));
  // 统计存储 WritingStatsStore 在 registerIpcHandlers() 中实例化并读取 writing-stats.json，
  // 因此演示统计数据必须在注册 IPC（首次 stats:* 调用）之前写入磁盘
  if (isCaptureMode) {
    writeCaptureWritingStats(storage.getDataDir());
  }
  logger = new DiagnosticLogger(storage.getDataDir());
  llmClient.setLogger(logger);
  aiConfig = new AiConfigService(storage.getDataDir());
  if (isSmokeTest) {
    const timestamp = new Date().toISOString();
    aiConfig.save({ activeProfileId: 'dialog-test', analysisProfileId: null, profiles: [{
      id: 'dialog-test', name: '本地测试模型', model: 'mock-flash', provider: 'custom',
      baseUrl: 'http://127.0.0.1:1', apiKey: randomUUID(), temperature: 0.5, topP: 1,
      maxTokens: 4096, createdAt: timestamp, updatedAt: timestamp,
    }] });
  } else if (isCaptureMode) {
    // 截图模式写入仅用于展示的占位模型配置（占位 apiKey，不包含任何真实凭据）
    const timestamp = new Date().toISOString();
    aiConfig.save({
      activeProfileId: 'capture-profile',
      analysisProfileId: null,
      profiles: [
        {
          id: 'capture-profile',
          name: 'DeepSeek',
          model: 'deepseek-chat',
          provider: 'custom',
          baseUrl: 'https://api.deepseek.com/v1',
          apiKey: randomUUID(), // 占位值：仅用于展示顶栏模型胶囊，不是真实凭据
          temperature: 1.0,
          topP: 1,
          maxTokens: 4096,
          createdAt: timestamp,
          updatedAt: timestamp,
        },
      ],
    });
  }
  promptStore = new PromptStoreService(storage.getDataDir());
  initFreeMode(storage.getDataDir());

  logger.info('app', 'InkForge started', {
    version: app.getVersion(),
    platform: process.platform,
    electron: process.versions.electron,
  });

  process.on('uncaughtException', (err) => {
    logger?.error('main', 'Uncaught exception', { message: err.message, stack: err.stack?.slice(0, 300) });
  });
  process.on('unhandledRejection', (reason) => {
    logger?.error('main', 'Unhandled rejection', { reason: String(reason) });
  });

  registerIpcHandlers();
  mainWindow = createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
