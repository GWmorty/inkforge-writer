import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, shell } from 'electron';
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
import { DiagnosticLogger, type LogLevel } from './logger';
import { PromptStoreService } from './promptStore';
import { LocalStorageService } from './storage';
import type { PromptPreset } from '../src/types/prompts';

const isSmokeTest = process.env.INKFORGE_SMOKE_TEST === '1';

if (isSmokeTest) {
  const smokeDir = join(tmpdir(), `inkforge-smoke-${process.pid}`);
  mkdirSync(smokeDir, { recursive: true });
  app.setPath('userData', smokeDir);
}

let mainWindow: BrowserWindow | null = null;
let storage: LocalStorageService;
let aiConfig: AiConfigService;
let promptStore: PromptStoreService;
let logger: DiagnosticLogger;
const llmClient = new LlmClientService();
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

function startSmokeMockLlmServer(): Promise<{ server: Server; baseUrl: string }> {
  return new Promise((resolve) => {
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
          const parsed = JSON.parse(body || '{}') as { stream?: boolean };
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
      resolve({ server, baseUrl: `http://127.0.0.1:${port}/v1` });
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
    show: !isSmokeTest,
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
      backgroundThrottling: !isSmokeTest,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  Menu.setApplicationMenu(null);

  win.once('ready-to-show', () => {
    if (!isSmokeTest) {
      win.show();
    }
  });

  if (isSmokeTest) {
    win.webContents.on('did-finish-load', async () => {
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
          await window.inkforge.deleteProject(created.id);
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
          await clickLabel('收藏作品');
          const favorites = await window.inkforge.research('list');
          if (favorites[0]?.name !== '烟测样本') throw Error('research save');
          await clickLabel('黄金三章');
          const chaptersArea = document.querySelector('.rs-input');
          if (chaptersArea?.value !== '' || !document.querySelector('.rs-progress')) throw Error('expected empty chapter input');
          const chaptersText = [1,2,3,4].map(n=>'第'+n+'章 测试\\n'+('第'+n+'天，风吹过了城门。').repeat(30)).join('\\n');
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(chaptersArea, chaptersText);
          chaptersArea.dispatchEvent(new Event('input',{bubbles:true}));
          await clickLabel('简介');
          if (!document.querySelector('.rs-source')?.value.includes('测试用')) throw Error('research transfer');
          await clickLabel('黄金三章');
          if (!document.querySelector('.rs-progress')?.textContent.includes('3 / 3') ||
              !document.querySelector('.rs-input')?.value.includes('第4章')) throw Error('opening preview');
          const oldTheme = document.documentElement.dataset.theme;
          const surfaces = new Set();
          for (const theme of ['dark','light','sepia']) {
            document.documentElement.dataset.theme = theme;
            await clickLabel('一键拆解黄金三章');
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
          await clickLabel('写作台');
          await clickLabel('选材拆书');
          await clickLabel('历史记录');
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
          await clickLabel('写作台');
          await clickLabel('选材拆书');
          await clickLabel('选题收藏');
          await clickLabel('烟测灵感');
          await clickLabel('使用此选题建书');
          if (!Array.from(document.querySelectorAll('.wizard-shell textarea'))
              .some(el => el.value.includes(idea.idea))) throw Error('wizard seed');

          // Step 3 AI settings & SSE streaming test
          const aiSettings = await window.inkforge.getAiSettings();
          const mockProfile = {
            id: 'prof-smoke',
            name: 'Smoke Mock',
            provider: 'custom',
            baseUrl: ${JSON.stringify(mock.baseUrl)},
            apiKey: 'sk-smoke',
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

          const streamResult = await new Promise((resolve, reject) => {
            const reqId = 'smoke-stream-1';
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
              profileId: 'prof-smoke',
              messages: [{ role: 'user', content: '写一句夜景' }]
            });
          });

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
            promptSavedOk: reloadedPrompts.length === savedPrompts.length && reloadedPrompts.some((p) => p.id === 'preset-smoke'),
            logsOk: logsAfter.some((l) => l.scope === 'smoke')
          };
        })()`);

        console.log(JSON.stringify({ smoke: 'ok', snapshots: true, research: true, opening: true, confirmationThemes: 3, comparison: true, ...result }));
        const ok =
          result.hasRoot &&
          result.seededCount >= 1 &&
          result.reloadedMatch &&
          result.aiProfileSaved &&
          result.fetchedModelCount === 2 &&
          result.testOk &&
          result.streamContentOk &&
          result.streamReasoningOk &&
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

    if (!isSmokeTest && details.reason !== 'clean-exit' && !win.isDestroyed()) {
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
import { collect, stopCollection } from './ranking/service';
import type { Study, Operation } from '../src/types/research';

function registerIpcHandlers(): void {
  const research = new ResearchStore(storage.getDataDir());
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

  ipcMain.handle('ai:startStream', (event, input: StreamRequestInput) => {
    const profile = aiConfig.resolveProfile(input.profileId);
    const sender = event.sender;

    if (!profile) {
      sender.send('ai:streamError', {
        requestId: input.requestId,
        error: '尚未配置任何 AI 模型，请先点击顶部「模型配置」添加接口。',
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
}

app.whenReady().then(() => {
  storage = new LocalStorageService(app.getPath('userData'));
  logger = new DiagnosticLogger(storage.getDataDir());
  llmClient.setLogger(logger);
  aiConfig = new AiConfigService(storage.getDataDir());
  if (isSmokeTest) {
    const timestamp = new Date().toISOString();
    aiConfig.save({ activeProfileId: 'dialog-test', analysisProfileId: null, profiles: [{
      id: 'dialog-test', name: '本地测试模型', model: 'mock-flash', provider: 'custom',
      baseUrl: 'http://127.0.0.1:1', apiKey: 'mock', temperature: 0.5, topP: 1,
      maxTokens: 4096, createdAt: timestamp, updatedAt: timestamp,
    }] });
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
