import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type {
  AiSettings,
  ConnectionTestResult,
  DeslopCheckInput,
  DeslopNormalizeInput,
  DeslopNormalizeResult,
  DeslopReport,
  FetchModelsResult,
  FreeModeState,
  ModelProfile,
  ProfileSnapshotResult,
  StreamChunkEvent,
  StreamDoneEvent,
  StreamErrorEvent,
  StreamRequestInput,
} from '../src/types/ai';
import type {
  AiDraft,
  ChapterSnapshot,
  CreateProjectInput,
  ExportFileInput,
  ExportFileResult,
  ImportedTextFile,
  ProjectData,
  ProjectSummary,
} from '../src/types/models';
import type { PromptPreset } from '../src/types/prompts';

export interface AppInfo {
  name: string;
  version: string;
  platform: string;
  electronVersion: string;
  userDataPath: string;
}

contextBridge.exposeInMainWorld('inkforge', {
  research: (op: string, value?: unknown) => ipcRenderer.invoke('research:run', op, value),
  localLibrary: {
    loadIndex: (): Promise<unknown | null> => ipcRenderer.invoke('local-library:run', 'loadIndex'),
    saveIndex: (index: unknown): Promise<void> =>
      ipcRenderer.invoke('local-library:run', 'saveIndex', index).then(() => undefined),
    putBook: (id: string, text: string): Promise<void> =>
      ipcRenderer.invoke('local-library:run', 'putBook', id, text).then(() => undefined),
    getBook: (id: string): Promise<string | null> =>
      ipcRenderer.invoke('local-library:run', 'getBook', id),
    deleteBook: (id: string): Promise<void> =>
      ipcRenderer.invoke('local-library:run', 'deleteBook', id).then(() => undefined),
  },
  getAppInfo: (): Promise<AppInfo> => ipcRenderer.invoke('app:getInfo'),
  setWindowTheme: (mode: 'dark' | 'light' | 'sepia'): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('window:setTheme', mode),
  getDiagnosticLogs: (limit?: number) => ipcRenderer.invoke('logs:list', limit),
  writeDiagnosticLog: (
    level: 'info' | 'warn' | 'error',
    scope: string,
    message: string,
    meta?: Record<string, unknown> | string
  ): Promise<{ ok: boolean }> => ipcRenderer.invoke('logs:write', level, scope, message, meta),
  clearDiagnosticLogs: (): Promise<{ ok: boolean }> => ipcRenderer.invoke('logs:clear'),
  openLogsDir: (): Promise<string> => ipcRenderer.invoke('logs:openDir'),
  getDiagnosticBundleText: (): Promise<string> => ipcRenderer.invoke('logs:getBundleText'),
  exportDiagnosticLogs: (): Promise<ExportFileResult> => ipcRenderer.invoke('logs:exportBundle'),
  openDataDir: (): Promise<string> => ipcRenderer.invoke('storage:openDataDir'),
  listProjects: (): Promise<ProjectSummary[]> => ipcRenderer.invoke('storage:listProjects'),
  loadProject: (id: string): Promise<ProjectData> => ipcRenderer.invoke('storage:loadProject', id),
  createProject: (input: CreateProjectInput): Promise<ProjectData> =>
    ipcRenderer.invoke('storage:createProject', input),
  saveProject: (project: ProjectData): Promise<ProjectSummary> =>
    ipcRenderer.invoke('storage:saveProject', project),
  deleteProject: (id: string): Promise<{ ok: boolean }> =>
    ipcRenderer.invoke('storage:deleteProject', id),
  importTextFile: (): Promise<ImportedTextFile | null> =>
    ipcRenderer.invoke('storage:importTextFile'),
  exportFile: (input: ExportFileInput): Promise<ExportFileResult> =>
    ipcRenderer.invoke('storage:exportFile', input),

  // 每日创作统计
  recordWritingStats: (projectId: string, wordCount: number): Promise<void> =>
    ipcRenderer.invoke('stats:record', projectId, wordCount),
  getWritingStats: (
    days: number
  ): Promise<{ days: Array<{ date: string; chars: number }>; streak: number }> =>
    ipcRenderer.invoke('stats:get', days),

  // Multi-model AI & SSE streaming
  getAiSettings: (): Promise<AiSettings> => ipcRenderer.invoke('ai:getSettings'),
  saveAiSettings: (settings: AiSettings): Promise<AiSettings> =>
    ipcRenderer.invoke('ai:saveSettings', settings),
  fetchModels: (profile: ModelProfile): Promise<FetchModelsResult> =>
    ipcRenderer.invoke('ai:fetchModels', profile),
  testModelConnection: (profile: ModelProfile): Promise<ConnectionTestResult> =>
    ipcRenderer.invoke('ai:testConnection', profile),
  createProfileSnapshot: (profileId?: string): Promise<ProfileSnapshotResult | null> =>
    ipcRenderer.invoke('ai:createProfileSnapshot', profileId),
  releaseProfileSnapshot: (snapshotId: string): Promise<void> =>
    ipcRenderer.invoke('ai:releaseProfileSnapshot', snapshotId),
  startAiStream: (
    input: StreamRequestInput
  ): Promise<{ started: boolean; profileName?: string; model?: string }> =>
    ipcRenderer.invoke('ai:startStream', input),
  cancelAiStream: (requestId: string): Promise<{ canceled: boolean }> =>
    ipcRenderer.invoke('ai:cancelStream', requestId),

  // Free mode (DeepSeek prompt injection toggle)
  getFreeModeState: (): Promise<FreeModeState> => ipcRenderer.invoke('free-mode:get'),
  setFreeModeEnabled: (enabled: boolean): Promise<FreeModeState> =>
    ipcRenderer.invoke('free-mode:set', enabled),

  // Deslop detector / normalizer (ported from oh-story MIT)
  deslopCheck: (input: DeslopCheckInput): Promise<DeslopReport> =>
    ipcRenderer.invoke('deslop:check', input),
  deslopNormalize: (input: DeslopNormalizeInput): Promise<DeslopNormalizeResult> =>
    ipcRenderer.invoke('deslop:normalize', input),

  onAiStreamChunk: (handler: (ev: StreamChunkEvent) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, payload: StreamChunkEvent) => handler(payload);
    ipcRenderer.on('ai:streamChunk', listener);
    return () => ipcRenderer.removeListener('ai:streamChunk', listener);
  },
  onAiStreamDone: (handler: (ev: StreamDoneEvent) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, payload: StreamDoneEvent) => handler(payload);
    ipcRenderer.on('ai:streamDone', listener);
    return () => ipcRenderer.removeListener('ai:streamDone', listener);
  },
  onAiStreamError: (handler: (ev: StreamErrorEvent) => void): (() => void) => {
    const listener = (_e: IpcRendererEvent, payload: StreamErrorEvent) => handler(payload);
    ipcRenderer.on('ai:streamError', listener);
    return () => ipcRenderer.removeListener('ai:streamError', listener);
  },

  notifyFlushed: (saved: boolean): Promise<void> => ipcRenderer.invoke('app:flushed', saved),
  onRequestFlush: (handler: () => void): (() => void) => {
    const listener = () => handler();
    ipcRenderer.on('app:request-flush', listener);
    ipcRenderer.send('app:flush-ready');
    return () => ipcRenderer.removeListener('app:request-flush', listener);
  },

  // Prompt presets
  listPrompts: (): Promise<PromptPreset[]> => ipcRenderer.invoke('prompts:list'),
  savePrompts: (presets: PromptPreset[]): Promise<PromptPreset[]> =>
    ipcRenderer.invoke('prompts:save', presets),
  resetDefaultPrompts: (): Promise<PromptPreset[]> =>
    ipcRenderer.invoke('prompts:resetDefaults'),

  // Chapter snapshots
  listSnapshots: (projectId: string, chapterId: string): Promise<ChapterSnapshot[]> =>
    ipcRenderer.invoke('snapshots:list', projectId, chapterId),
  createSnapshot: (input: {
    projectId: string;
    chapterId: string;
    title: string;
    note: string;
    content: string;
  }): Promise<ChapterSnapshot[]> => ipcRenderer.invoke('snapshots:create', input),
  deleteSnapshot: (
    projectId: string,
    chapterId: string,
    snapshotId: string
  ): Promise<ChapterSnapshot[]> =>
    ipcRenderer.invoke('snapshots:delete', projectId, chapterId, snapshotId),

  // AI 草稿版本
  listAiDrafts: (projectId: string, chapterId: string): Promise<AiDraft[]> =>
    ipcRenderer.invoke('drafts:list', projectId, chapterId),
  saveAiDrafts: (
    projectId: string,
    chapterId: string,
    drafts: AiDraft[]
  ): Promise<AiDraft[]> => ipcRenderer.invoke('drafts:save', projectId, chapterId, drafts),
});
