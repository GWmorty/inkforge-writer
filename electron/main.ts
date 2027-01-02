import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, shell } from 'electron';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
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

interface AutomationModule {
  attachSmokeTest: (win: BrowserWindow, storage: LocalStorageService) => void;
  runScreenshotCapture: (
    win: BrowserWindow,
    outputDir: string,
    storage: LocalStorageService
  ) => Promise<void>;
  writeCaptureWritingStats: (dataDir: string) => void;
}

function loadAutomationModule(): AutomationModule {
  try {
    // 保持为运行时加载，避免被 esbuild 打包进正式版 main.cjs
    const modulePath = './automation.cjs';
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require(modulePath) as AutomationModule;
  } catch (err) {
    console.error(
      '[automation] 无法加载 dist-electron/automation.cjs（仅开发/测试构建包含自动化模块）:',
      err
    );
    app.exit(1);
    throw err;
  }
}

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
    const automation = loadAutomationModule();
    automation.attachSmokeTest(win, storage);
  }

  if (isCaptureMode) {
    const automation = loadAutomationModule();
    // 截图模式：首帧加载完成后种入演示数据、重载页面并逐张截图
    win.webContents.once('did-finish-load', () => {
      void automation.runScreenshotCapture(win, captureOutputDir, storage);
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
import { LocalLibraryStore } from './localLibraryStore';
import { ResearchStore } from './researchStore';
import { WritingStatsStore } from './statsStore';
import { collect, stopCollection } from './ranking/service';
import type { Study, Operation } from '../src/types/research';

function registerIpcHandlers(): void {
  const research = new ResearchStore(storage.getDataDir());
  const localLibrary = new LocalLibraryStore(storage.getDataDir());
  const writingStats = new WritingStatsStore(storage.getDataDir());
  ipcMain.handle('local-library:run', (event, op: string, arg1?: unknown, arg2?: unknown) => {
    if (event.sender !== mainWindow?.webContents) throw Error('Invalid local-library sender');
    if (op === 'loadIndex') return localLibrary.loadIndex();
    if (op === 'saveIndex') {
      localLibrary.saveIndex(arg1);
      return { ok: true };
    }
    if (op === 'putBook') {
      if (typeof arg1 !== 'string' || typeof arg2 !== 'string') throw Error('Invalid putBook args');
      localLibrary.putBook(arg1, arg2);
      return { ok: true };
    }
    if (op === 'getBook') {
      if (typeof arg1 !== 'string') throw Error('Invalid getBook id');
      return localLibrary.getBook(arg1);
    }
    if (op === 'deleteBook') {
      if (typeof arg1 !== 'string') throw Error('Invalid deleteBook id');
      localLibrary.deleteBook(arg1);
      return { ok: true };
    }
    throw Error('Invalid local-library request');
  });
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
    storage.saveProjectAsync(project)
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
    loadAutomationModule().writeCaptureWritingStats(storage.getDataDir());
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
