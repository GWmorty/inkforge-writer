import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, shell } from 'electron';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type {
  AiSettings,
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
          await window.inkforge.deleteProject(created.id);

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

        console.log(JSON.stringify({ smoke: 'ok', ...result }));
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

  win.on('closed', () => {
    mainWindow = null;
  });

  return win;
}

function registerIpcHandlers(): void {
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
          if (!sender.isDestroyed()) {
            sender.send('ai:streamDone', {
              requestId: input.requestId,
              ...result,
            });
          }
        },
        onError: (error) => {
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
    return { canceled: llmClient.cancelStream(requestId) };
  });

  // Step 4: Custom prompt presets IPC
  ipcMain.handle('prompts:list', () => promptStore.list());
  ipcMain.handle('prompts:save', (_event, presets: PromptPreset[]) => promptStore.save(presets));
  ipcMain.handle('prompts:resetDefaults', () => promptStore.resetDefaults());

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
  promptStore = new PromptStoreService(storage.getDataDir());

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
