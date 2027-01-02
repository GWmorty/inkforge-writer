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
} from './ai';
import type {
  AiDraft,
  ChapterSnapshot,
  CreateProjectInput,
  ExportFileInput,
  ExportFileResult,
  ImportedTextFile,
  ProjectData,
  ProjectSummary,
} from './models';
import type { PromptPreset } from './prompts';

export interface AppInfo {
  name: string;
  version: string;
  platform: string;
  electronVersion: string;
  userDataPath: string;
}

export interface WritingStatsDay {
  date: string;
  chars: number;
}

export interface WritingStatsResult {
  days: WritingStatsDay[];
  streak: number;
}

export interface DiagnosticLogEntry {
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  scope: string;
  message: string;
  meta?: string;
}

import type { ResearchBridge } from './research';
export interface LocalLibraryBridge {
  loadIndex: () => Promise<unknown | null>;
  saveIndex: (index: unknown) => Promise<void>;
  putBook: (id: string, text: string) => Promise<void>;
  getBook: (id: string) => Promise<string | null>;
  deleteBook: (id: string) => Promise<void>;
}
export interface InkForgeBridge extends ResearchBridge {
  localLibrary?: LocalLibraryBridge;
  getAppInfo: () => Promise<AppInfo>;
  setWindowTheme: (mode: 'dark' | 'light' | 'sepia') => Promise<{ ok: boolean }>;
  getDiagnosticLogs: (limit?: number) => Promise<DiagnosticLogEntry[]>;
  writeDiagnosticLog: (
    level: 'info' | 'warn' | 'error',
    scope: string,
    message: string,
    meta?: Record<string, unknown> | string
  ) => Promise<{ ok: boolean }>;
  clearDiagnosticLogs: () => Promise<{ ok: boolean }>;
  openLogsDir: () => Promise<string>;
  getDiagnosticBundleText: () => Promise<string>;
  exportDiagnosticLogs: () => Promise<ExportFileResult>;
  openDataDir: () => Promise<string>;
  listProjects: () => Promise<ProjectSummary[]>;
  loadProject: (id: string) => Promise<ProjectData>;
  createProject: (input: CreateProjectInput) => Promise<ProjectData>;
  saveProject: (project: ProjectData) => Promise<ProjectSummary>;
  deleteProject: (id: string) => Promise<{ ok: boolean }>;
  importTextFile: () => Promise<ImportedTextFile | null>;
  exportFile: (input: ExportFileInput) => Promise<ExportFileResult>;
  recordWritingStats: (projectId: string, wordCount: number) => Promise<void>;
  getWritingStats: (days: number) => Promise<WritingStatsResult>;

  getAiSettings: () => Promise<AiSettings>;
  saveAiSettings: (settings: AiSettings) => Promise<AiSettings>;
  fetchModels: (profile: ModelProfile) => Promise<FetchModelsResult>;
  testModelConnection: (profile: ModelProfile) => Promise<ConnectionTestResult>;
  createProfileSnapshot: (profileId?: string) => Promise<ProfileSnapshotResult | null>;
  releaseProfileSnapshot: (snapshotId: string) => Promise<void>;
  startAiStream: (
    input: StreamRequestInput
  ) => Promise<{ started: boolean; profileName?: string; model?: string }>;
  cancelAiStream: (requestId: string) => Promise<{ canceled: boolean }>;
  getFreeModeState: () => Promise<FreeModeState>;
  setFreeModeEnabled: (enabled: boolean) => Promise<FreeModeState>;
  deslopCheck: (input: DeslopCheckInput) => Promise<DeslopReport>;
  deslopNormalize: (input: DeslopNormalizeInput) => Promise<DeslopNormalizeResult>;
  onAiStreamChunk: (handler: (ev: StreamChunkEvent) => void) => () => void;
  onAiStreamDone: (handler: (ev: StreamDoneEvent) => void) => () => void;
  onAiStreamError: (handler: (ev: StreamErrorEvent) => void) => () => void;
  onRequestFlush: (handler: () => void) => () => void;
  notifyFlushed: (saved: boolean) => Promise<void>;

  listPrompts: () => Promise<PromptPreset[]>;
  savePrompts: (presets: PromptPreset[]) => Promise<PromptPreset[]>;
  resetDefaultPrompts: () => Promise<PromptPreset[]>;

  listSnapshots: (projectId: string, chapterId: string) => Promise<ChapterSnapshot[]>;
  createSnapshot: (input: {
    projectId: string;
    chapterId: string;
    title: string;
    note: string;
    content: string;
  }) => Promise<ChapterSnapshot[]>;
  deleteSnapshot: (
    projectId: string,
    chapterId: string,
    snapshotId: string
  ) => Promise<ChapterSnapshot[]>;

  listAiDrafts: (projectId: string, chapterId: string) => Promise<AiDraft[]>;
  saveAiDrafts: (
    projectId: string,
    chapterId: string,
    drafts: AiDraft[]
  ) => Promise<AiDraft[]>;
}

declare global {
  interface Window {
    inkforge?: InkForgeBridge;
  }
}

export {};
