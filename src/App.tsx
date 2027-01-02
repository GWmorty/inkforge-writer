import { ModalDialog } from './components/ModalDialog';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  ArrowDown, ArrowUp, BookMarked, BookOpen, ChevronDown, ChevronRight, Feather,
  FilePlus2, FolderOpen, FolderPlus, ListChecks, ListTree, PanelLeftClose, PanelLeftOpen,
  PanelRightClose, PanelRightOpen, Pencil, ReplaceAll, ShieldCheck, Sparkles,
  Trash2, Type, Undo2, Users,
} from 'lucide-react';
import {
  AiStreamPanel,
  type EditorSelection,
  type PendingAiTrigger,
} from './components/AiStreamPanel';
import { AppDialogs } from './components/AppDialogs';
import { AppTopbar } from './components/AppTopbar';
import { AutoResizeTextarea } from './components/AutoResizeTextarea';
import { CommandPalette } from './components/CommandPalette';
import { SelectionToolbar, type SelectionToolbarAction } from './components/SelectionToolbar';
import { EditorStatusBar } from './components/EditorStatusBar';
import { BookOutlineHub } from './components/BookOutlineHub';
import {
  ChapterBeatsPanel,
  type BatchChapterCandidate,
} from './components/ChapterBeats/ChapterBeatsPanel';
import type { WizardDraftBannerInfo } from './components/ProjectDialog';
import { QuickPlayPage } from './components/QuickPlay/QuickPlayPage';
import type { SettingsCenterTab } from './components/SettingsCenterDialog';
import type { StoryBibleTab } from './components/StoryBible/StoryBibleModal';
import { WorldMemoryHub } from './components/WorldMemoryHub';
import type { AiSettings } from './types/ai';
import type { BookBible, StoryFact, WizardDraftState } from './types/bookCreation';
import type { AppInfo } from './types/electron';
import {
  createDefaultPromptPresets,
  mergeMissingBuiltInPrompts,
  type PromptPreset,
  type WritingActionKind,
} from './types/prompts';
import {
  readDefaultPromptsByAction,
  readGlobalWritingPreference,
  saveDefaultPromptsByAction,
  saveGlobalWritingPreference,
  type DefaultPromptsByAction,
  type GlobalWritingPreference,
  type PromptDefaultSlot,
} from './utils/promptIO';
import type { ImportedPromptPackPayload } from './utils/research/promptExtractor';
import {
  countTextWords, type Chapter, type CharacterRelation, type CharacterStateMilestone,
  type ForeshadowItem, type GuidanceRule, type LoreEntry, type OutlineBeat, type ProjectData,
  type ReferenceText, type StoryArcNode, type StoryBrief, type StyleGuardConfig, type Volume,
} from './types/models';
import {
  acknowledgeTask,
  cancelTask,
  dismissTask,
  getBackgroundJobsSnapshot,
  getRunningTaskCount,
  getTaskMeta,
  subscribeBackgroundJobs,
  type BackgroundJobState,
} from './utils/backgroundJobs';
import { installTaskNotifications } from './utils/taskNotifications';
import { useGlobalShortcuts } from './hooks/useGlobalShortcuts';
import { useProjectPersistence } from './hooks/useProjectPersistence';
import {
  FONT_SIZES,
  WORD_GOALS,
  makeLocalId,
  profileNeedsKey,
  readLocalPref,
  readStartupView,
} from './utils/appHelpers';
import type { AppView, FontStyle, RightTab, ThemeMode } from './types/app';
import { getEditorPosition, saveEditorPosition } from './utils/editorMemory';
import { getOrderedChapters } from './utils/promptBuilder';
import {
  computeActualLatestChapterNum,
  detectMaxChapterNumberInText,
  detectProjectLatestChapterNumber,
  splitTextIntoChapters,
} from './utils/bookAnalyzer';
import {
  buildProjectFromWizardDraft,
  clearWizardDraft,
  ensureProjectBookBible,
  formatChapterDisplayTitle,
  loadWizardDraft,
  syncBookBibleToProject,
} from './utils/briefBuilder';

import { ResearchPage } from './components/Research/ResearchPage';
import { WorkbenchPage } from './components/Workbench/WorkbenchPage';


export default function App() {
  const [theme, setTheme] = useState<ThemeMode>(() =>
    readLocalPref<ThemeMode>('inkforge.theme', 'dark')
  );
  const [fontSize, setFontSize] = useState<number>(() =>
    readLocalPref<number>('inkforge.fontSize', 16.5)
  );
  const [fontStyle, setFontStyle] = useState<FontStyle>(() =>
    readLocalPref<FontStyle>('inkforge.fontStyle', 'serif')
  );
  const [wordGoal, setWordGoal] = useState<number>(() =>
    readLocalPref<number>('inkforge.wordGoal', 2000)
  );
  const [showLeft, setShowLeft] = useState(true);
  const [showRight, setShowRight] = useState(true);
  const [appView, setAppView] = useState<AppView>(() => readStartupView());
  const [rightTab, setRightTab] = useState<RightTab>('ai');
  const [aiSubMode, setAiSubMode] = useState<'quick' | 'beats'>('quick');
  const [showChapterNotes, setShowChapterNotes] = useState(false);
  const [taskCenterOpen, setTaskCenterOpen] = useState(false);
  const [snapshotDialogOpen, setSnapshotDialogOpen] = useState(false);
  const [findReplaceOpen, setFindReplaceOpen] = useState(false);
  const [logicReviewOpen, setLogicReviewOpen] = useState(false);
  const [trashDialogOpen, setTrashDialogOpen] = useState(false);
  const [aiWritingBusyLabel, setAiWritingBusyLabel] = useState<string | null>(null);
  const [researchSeed, setResearchSeed] = useState<Partial<WizardDraftState>>();
  const [quickPlaySeed, setQuickPlaySeed] = useState<{
    title: string;
    idea: string;
    genre: string;
    tags: string;
  } | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardResumeDraft, setWizardResumeDraft] = useState(false);
  const [wizardDraftInfo, setWizardDraftInfo] = useState<WizardDraftBannerInfo | null>(() => {
    const saved = loadWizardDraft();
    if (!saved) return null;
    const title =
      saved.titleOptions.find((t) => t.id === saved.selectedTitleId)?.name ||
      saved.titleOptions[0]?.name ||
      undefined;
    return { step: saved.step, title, updatedAt: saved.updatedAt };
  });
  const [storyBibleOpen, setStoryBibleOpen] = useState(false);
  const [storyBibleTab, setStoryBibleTab] = useState<StoryBibleTab>('profile');
  const [batchModalRequestNonce, setBatchModalRequestNonce] = useState(0);
  const [outlineTabRequestNonce, setOutlineTabRequestNonce] = useState(0);

  const refreshWizardDraftInfo = useCallback(() => {
    const saved = loadWizardDraft();
    if (!saved) {
      setWizardDraftInfo(null);
      return;
    }
    const title =
      saved.titleOptions.find((t) => t.id === saved.selectedTitleId)?.name ||
      saved.titleOptions[0]?.name ||
      undefined;
    setWizardDraftInfo({ step: saved.step, title, updatedAt: saved.updatedAt });
  }, []);

  const allBgJobs = useSyncExternalStore(subscribeBackgroundJobs, getBackgroundJobsSnapshot);
  const runningBgJobs = useMemo(
    () => allBgJobs.filter((j) => j.running),
    [allBgJobs]
  );
  const taskCenterBadgeCount = useMemo(
    () => allBgJobs.filter((j) => j.running || (j.attention && !j.running)).length,
    [allBgJobs]
  );

  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [aiSettings, setAiSettings] = useState<AiSettings>({
    profiles: [],
    activeProfileId: null,
    analysisProfileId: null,
  });
  const [loading, setLoading] = useState(true);

  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);

  const [projectDialogOpen, setProjectDialogOpen] = useState(false);
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsCenterTab>('models');
  const [promptPresets, setPromptPresets] = useState<PromptPreset[]>(() =>
    createDefaultPromptPresets()
  );
  const [defaultPromptsByAction, setDefaultPromptsByAction] = useState<DefaultPromptsByAction>(
    () => readDefaultPromptsByAction()
  );
  const [globalWritingPref, setGlobalWritingPref] = useState<GlobalWritingPreference>(() =>
    readGlobalWritingPreference()
  );

  const handleChangeDefaultPrompt = useCallback(
    (slot: PromptDefaultSlot, presetId: string | null) => {
      setDefaultPromptsByAction((prev) => {
        const next: DefaultPromptsByAction = { ...prev };
        if (presetId) next[slot] = presetId;
        else delete next[slot];
        saveDefaultPromptsByAction(next);
        return next;
      });
      showToast(presetId ? '已更新该流程的默认提示词模板' : '已恢复为智能默认模板');
    },
    []
  );

  const handleChangeGlobalWritingPref = useCallback(
    (next: GlobalWritingPreference, quiet?: boolean) => {
      setGlobalWritingPref(next);
      saveGlobalWritingPreference(next);
      if (!quiet) {
        showToast(next.enabled ? '已更新并启用全局创作偏好' : '已暂停全局创作偏好');
      }
    },
    []
  );

  const [researchTabRequest, setResearchTabRequest] = useState<{
    tab: number;
    nonce: number;
  } | null>(null);

  const openSettingsCenter = useCallback((tab: SettingsCenterTab) => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  }, []);

  const handleOpenNovelPromptExtractor = useCallback(() => {
    setSettingsOpen(false);
    setAppView('research');
    setResearchTabRequest({ tab: 4, nonce: Date.now() });
  }, []);

  const handleImportExtractedPack = useCallback(
    async (payload: ImportedPromptPackPayload) => {
      if (payload.presets.length === 0) return;
      const merged = [...promptPresets, ...payload.presets];
      if (window.inkforge) {
        const saved = await window.inkforge.savePrompts(merged);
        setPromptPresets(saved);
      } else {
        setPromptPresets(merged);
      }
      if (payload.setAsDefaults) {
        setDefaultPromptsByAction((prev) => {
          const next: DefaultPromptsByAction = { ...prev };
          for (const preset of payload.presets) {
            if (preset.group === 'research') next.research = preset.id;
            else if (preset.group === 'wizard' || preset.action === 'outline') next.outline = preset.id;
            else if (preset.group === 'polish' || preset.action === 'rewrite') next.rewrite = preset.id;
            else if (preset.action === 'expand') next.expand = preset.id;
            else if (preset.action === 'continue') next.continue = preset.id;
            else next.custom = preset.id;
          }
          saveDefaultPromptsByAction(next);
          return next;
        });
      }
      if (payload.applyGlobalPref && payload.globalPrefText.trim()) {
        const nextPref: GlobalWritingPreference = {
          enabled: true,
          text: payload.globalPrefText.trim(),
          targets: {
            research: true,
            outline: true,
            writing: true,
            polish: true,
          },
        };
        setGlobalWritingPref(nextPref);
        saveGlobalWritingPreference(nextPref);
      }
      showToast(
        `已保存 ${payload.presets.length} 条提炼模板${payload.setAsDefaults ? '并设为各流程默认' : ''}`
      );
    },
    [promptPresets]
  );

  const [editorSelection, setEditorSelection] = useState<EditorSelection | null>(null);
  const [cursorOffset, setCursorOffset] = useState<number>(0);
  const [pendingAiTrigger, setPendingAiTrigger] = useState<PendingAiTrigger | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [aiFocusNonce, setAiFocusNonce] = useState(0);
  const [lastAiUndo, setLastAiUndo] = useState<{ chapterId: string; prevContent: string } | null>(
    null
  );

  const editorRef = useRef<HTMLTextAreaElement | null>(null);
  const pendingChapterRevealRef = useRef<{ chapterId: string; matchIndex: number } | null>(null);
  const lastEditorPosRef = useRef<{ projectId: string; chapterId: string } | null>(null);
  const editorCursorRef = useRef(0);
  const editorScrollRef = useRef({ scrollTop: 0, paneScrollTop: 0 });
  const [splitChapterId, setSplitChapterId] = useState<string | null>(null);
  const [todayWords, setTodayWords] = useState(0);
  const [editingVolumeId, setEditingVolumeId] = useState<string | null>(null);
  const [editingVolumeTitle, setEditingVolumeTitle] = useState('');

  const showToast = useCallback((msg: string) => {
    setToast({ id: Date.now() + Math.random(), text: msg });
  }, []);

  const handleProjectActivated = useCallback(
    (activated: ProjectData, via: 'select' | 'create' | 'promote' | 'delete') => {
      if (via === 'delete') return;
      try {
        localStorage.setItem('inkforge.lastProjectId', JSON.stringify(activated.id));
      } catch {
        // Ignore storage errors
      }
      if (via === 'promote') {
        setRightTab('ai');
        setAppView('editor');
        return;
      }
      setRightTab(activated.kind === 'fanfic' ? 'outline_hub' : 'ai');
    },
    []
  );

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    const schemeMeta = document.querySelector('meta[name="color-scheme"]');
    if (schemeMeta) {
      schemeMeta.setAttribute('content', theme === 'dark' ? 'dark' : 'light');
    }
    void window.inkforge?.setWindowTheme(theme);
    try {
      localStorage.setItem('inkforge.theme', JSON.stringify(theme));
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  // Capture renderer errors into local diagnostic logs + tag platform class for Windows titlebar overlay
  useEffect(() => {
    const onErr = (ev: ErrorEvent) => {
      void window.inkforge?.writeDiagnosticLog('error', 'renderer', ev.message || 'Window error', {
        source: ev.filename,
        line: ev.lineno,
      });
    };
    const onRej = (ev: PromiseRejectionEvent) => {
      void window.inkforge?.writeDiagnosticLog('error', 'renderer', 'Unhandled rejection', {
        reason: String(ev.reason),
      });
    };
    window.addEventListener('error', onErr);
    window.addEventListener('unhandledrejection', onRej);
    return () => {
      window.removeEventListener('error', onErr);
      window.removeEventListener('unhandledrejection', onRej);
    };
  }, []);

  useEffect(() => {
    if (appInfo?.platform === 'win32' || appInfo?.platform === 'linux') {
      document.body.classList.add('has-titlebar-overlay');
    } else {
      document.body.classList.remove('has-titlebar-overlay');
    }
  }, [appInfo?.platform]);

  useEffect(() => {
    try {
      localStorage.setItem('inkforge.fontSize', JSON.stringify(fontSize));
      localStorage.setItem('inkforge.fontStyle', JSON.stringify(fontStyle));
      localStorage.setItem('inkforge.wordGoal', JSON.stringify(wordGoal));
    } catch {
      // Ignore storage errors
    }
  }, [fontSize, fontStyle, wordGoal]);

  const {
    projects, setProjects, project, setProject, saveState, saveError, lastSavedAt, saveDialogOpen, setSaveDialogOpen,
    latestProjectRef, saveNewProject, scheduleAutoSave, flushPendingSave, flushForClose, mutateProject,
    applyBackgroundProjectPatch, selectProject: selectProjectBase,
    createProject: handleCreateProject, promoteQuickPlayBook: handlePromoteQuickPlayBook,
    deleteProject: handleDeleteProject, bootstrapProjects,
  } = useProjectPersistence({ showToast, onProjectActivated: handleProjectActivated });

  // 后台任务完成/失败系统通知（仅窗口未聚焦时提示）
  useEffect(() => {
    installTaskNotifications();
  }, []);

  // 关闭窗口前由主进程请求 flush 未保存修改
  useEffect(() => {
    return window.inkforge?.onRequestFlush(() => {
      void flushForClose().then((saved) => {
        void window.inkforge?.notifyFlushed(saved);
      });
    });
  }, [flushForClose]);

  // 有后台任务运行时拦截关闭，交给主进程弹确认
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (getRunningTaskCount() > 0) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  // Initial load from Electron local storage
  useEffect(() => {
    let cancelled = false;
    async function bootstrap() {
      try {
        if (window.inkforge) {
          const lastProjectId = readLocalPref<string>('inkforge.lastProjectId', '');
          const [info, loadedAiSettings, loadedPrompts] = await Promise.all([
            window.inkforge.getAppInfo(),
            window.inkforge.getAiSettings(),
            window.inkforge.listPrompts(),
            bootstrapProjects(() => cancelled, {
              preferProjectId: lastProjectId || undefined,
            }),
          ]);
          if (cancelled) return;
          setAppInfo(info);
          setAiSettings(loadedAiSettings);
          setPromptPresets(mergeMissingBuiltInPrompts(loadedPrompts));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void bootstrap();

    return () => {
      cancelled = true;
    };
  }, []);

  // 零作品且启动默认视图为写作时，自动落到工作台避免空白
  useEffect(() => {
    if (!loading && !project && projects.length === 0 && appView === 'editor') {
      setAppView('workbench');
    }
  }, [loading, project, projects.length, appView]);

  // 进入选材拆书时刷新作品列表与模型配置，确保刚在外部/磁盘更新的数据可见
  useEffect(() => {
    if (appView !== 'research' || !window.inkforge) return;
    let cancelled = false;
    void (async () => {
      try {
        const [list, savedSettings] = await Promise.all([
          window.inkforge!.listProjects(),
          window.inkforge!.getAiSettings(),
        ]);
        if (cancelled) return;
        setProjects(list);
        setAiSettings(savedSettings);
      } catch {
        // 刷新失败时沿用当前状态
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [appView]);

  // Global shortcuts: Ctrl+S save, Ctrl+Shift+S quick snapshot, Ctrl+\ focus mode
  const handleShortcutSnapshot = useCallback(() => {
    const curProj = latestProjectRef.current;
    const curCh =
      curProj?.chapters.find((c) => c.id === curProj.activeChapterId) ??
      curProj?.chapters[0];
    if (curProj && curCh && window.inkforge) {
      void window.inkforge
        .createSnapshot({
          projectId: curProj.id,
          chapterId: curCh.id,
          title: curCh.title,
          note: '快捷键快照 (Ctrl+Shift+S)',
          content: curCh.content,
        })
        .then(() => showToast('已保存章节快照（点击「快照」可随时回退）'));
    }
  }, [showToast]);

  const handleShortcutSave = useCallback(() => {
    if (latestProjectRef.current) {
      void flushPendingSave().then((saved) => {
        if (saved) showToast('已保存到本地');
      });
    }
  }, [flushPendingSave, showToast]);

  const handleShortcutToggleFocus = useCallback(() => {
    setShowLeft((prevLeft) => {
      const next = !prevLeft;
      setShowRight(next);
      return next;
    });
  }, []);

  const handleQuickAi = useCallback(() => {
    setAppView('editor');
    setShowRight(true);
    setRightTab('ai');
    setAiFocusNonce((n) => n + 1);
  }, []);

  const handleOpenSearch = useCallback(() => {
    setSearchOpen(true);
  }, []);

  const handleOpenFindReplace = useCallback(() => {
    if (!project) return;
    setAppView('editor');
    setFindReplaceOpen(true);
  }, [project]);

  useGlobalShortcuts({
    onSave: handleShortcutSave,
    onSnapshot: handleShortcutSnapshot,
    onToggleFocus: handleShortcutToggleFocus,
    onSearch: handleOpenSearch,
    onQuickAi: handleQuickAi,
    onFindReplace: handleOpenFindReplace,
  });

  // Keep rightTab valid when project kind changes
  useEffect(() => {
    if (!project) return;
    if (project.kind === 'article' && rightTab === 'world_hub') {
      setRightTab('ai');
    }
  }, [project, rightTab]);

  const sortedVolumes = useMemo(() => {
    if (!project) return [];
    return [...project.volumes].sort((a, b) => a.order - b.order);
  }, [project]);

  const activeChapter = useMemo(() => {
    if (!project || project.chapters.length === 0) return null;
    return (
      project.chapters.find((c) => c.id === project.activeChapterId) ??
      project.chapters[0]
    );
  }, [project]);

  const activeWordStats = useMemo(
    () => countTextWords(activeChapter?.content ?? ''),
    [activeChapter?.content]
  );

  const totalBookWords = useMemo(() => {
    if (!project) return 0;
    return project.chapters.reduce((sum, ch) => sum + countTextWords(ch.content).total, 0);
  }, [project]);

  const orderedChapters = useMemo(
    () => (project ? getOrderedChapters(project) : []),
    [project]
  );

  const splitOpen = splitChapterId !== null;
  const splitChapter = splitChapterId
    ? orderedChapters.find((c) => c.id === splitChapterId) ?? orderedChapters[0] ?? null
    : null;

  const toggleSplitView = () => {
    if (splitOpen) {
      setSplitChapterId(null);
      return;
    }
    if (orderedChapters.length === 0) return;
    const idx = orderedChapters.findIndex((c) => c.id === activeChapter?.id);
    const target = idx > 0 ? orderedChapters[idx - 1] : orderedChapters[0];
    setSplitChapterId(target?.id ?? null);
  };

  useEffect(() => {
    setSplitChapterId(null);
  }, [project?.id]);

  // 今日字数：挂载时与每次保存后刷新
  useEffect(() => {
    if (!window.inkforge) return;
    let cancelled = false;
    void window.inkforge
      .getWritingStats(1)
      .then((res) => {
        if (cancelled) return;
        const days = Array.isArray(res?.days) ? res.days : [];
        const lastDay = days[days.length - 1];
        setTodayWords(lastDay?.chars ?? 0);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [lastSavedAt]);

  const handleOpenChapter = useCallback(
    (chapterId: string) => {
      if (!project) return;
      if (!project.chapters.some((c) => c.id === chapterId)) return;
      if (activeChapter?.id !== chapterId) {
        mutateProject((prev) => ({ ...prev, activeChapterId: chapterId }));
      }
    },
    [project, activeChapter?.id, mutateProject]
  );

  const saveCurrentEditorPosition = useCallback(() => {
    if (!project || !activeChapter) return;
    saveEditorPosition(project.id, activeChapter.id, {
      cursor: editorCursorRef.current,
      scrollTop: editorScrollRef.current.scrollTop,
      paneScrollTop: editorScrollRef.current.paneScrollTop,
    });
  }, [project, activeChapter]);

  const handleSelectProject = useCallback(
    async (id: string) => {
      saveCurrentEditorPosition();
      return selectProjectBase(id);
    },
    [saveCurrentEditorPosition, selectProjectBase]
  );

  // 页面前往卸载/关闭前保存当前章节位置
  useEffect(() => {
    const onBeforeUnloadPos = () => {
      saveCurrentEditorPosition();
    };
    window.addEventListener('beforeunload', onBeforeUnloadPos);
    return () => window.removeEventListener('beforeunload', onBeforeUnloadPos);
  }, [saveCurrentEditorPosition]);

  // Volume & Chapter CRUD
  const handleAddVolume = () => {
    mutateProject((prev) => {
      const nextOrder = prev.volumes.length;
      const newVol: Volume = {
        id: makeLocalId('vol'),
        title: `第 ${nextOrder + 1} 卷`,
        order: nextOrder,
        collapsed: false,
      };
      return {
        ...prev,
        volumes: [...prev.volumes, newVol],
      };
    });
    showToast('已新建分卷');
  };

  const handleToggleVolume = (volId: string) => {
    mutateProject((prev) => ({
      ...prev,
      volumes: prev.volumes.map((v) =>
        v.id === volId ? { ...v, collapsed: !v.collapsed } : v
      ),
    }));
  };

  const handleCommitVolumeRename = (volId: string) => {
    const trimmed = editingVolumeTitle.trim();
    if (trimmed) {
      mutateProject((prev) => ({
        ...prev,
        volumes: prev.volumes.map((v) => (v.id === volId ? { ...v, title: trimmed } : v)),
      }));
    }
    setEditingVolumeId(null);
  };

  const handleDeleteVolume = (volId: string) => {
    if (!project || project.volumes.length <= 1) {
      showToast('至少需要保留一个分卷');
      return;
    }
    const fallbackVol = sortedVolumes.find((v) => v.id !== volId);
    if (!fallbackVol) return;

    mutateProject((prev) => {
      const remainingVols = prev.volumes
        .filter((v) => v.id !== volId)
        .map((v, idx) => ({ ...v, order: idx }));
      const movedChapters = prev.chapters.map((ch) =>
        ch.volumeId === volId ? { ...ch, volumeId: fallbackVol.id } : ch
      );
      return {
        ...prev,
        volumes: remainingVols,
        chapters: movedChapters,
      };
    });
    showToast('分卷已删除，卷内章节已移至相邻分卷');
  };

  const handleAddChapter = (volumeId: string, preset?: { title: string; content: string }) => {
    const now = new Date().toISOString();
    const newId = makeLocalId('ch');

    mutateProject((prev) => {
      const siblings = prev.chapters.filter((c) => c.volumeId === volumeId);
      const nextNum = prev.chapters.length + 1;
      const defaultTitle =
        prev.kind === 'article' ? `未命名文章 ${nextNum}` : `第 ${nextNum} 章`;
      const newChapter: Chapter = {
        id: newId,
        volumeId,
        title: preset?.title || defaultTitle,
        content: preset?.content ?? '',
        summary: '',
        notes: '',
        order: siblings.length,
        createdAt: now,
        updatedAt: now,
      };
      return {
        ...prev,
        chapters: [...prev.chapters, newChapter],
        activeChapterId: newId,
      };
    });
  };

  const handleUpdateActiveChapter = (patch: Partial<Chapter>) => {
    if (!activeChapter) return;
    const now = new Date().toISOString();
    mutateProject((prev) => ({
      ...prev,
      chapters: prev.chapters.map((c) =>
        c.id === activeChapter.id ? { ...c, ...patch, updatedAt: now } : c
      ),
    }));
  };

  const handleMoveChapter = (chapterId: string, direction: -1 | 1) => {
    mutateProject((prev) => {
      const target = prev.chapters.find((c) => c.id === chapterId);
      if (!target) return prev;

      const siblings = prev.chapters
        .filter((c) => c.volumeId === target.volumeId)
        .sort((a, b) => a.order - b.order);

      const idx = siblings.findIndex((c) => c.id === chapterId);
      const swapIdx = idx + direction;
      if (swapIdx < 0 || swapIdx >= siblings.length) return prev;

      const reordered = [...siblings];
      [reordered[idx], reordered[swapIdx]] = [reordered[swapIdx], reordered[idx]];
      const orderMap = new Map(reordered.map((ch, i) => [ch.id, i]));

      return {
        ...prev,
        chapters: prev.chapters.map((c) =>
          orderMap.has(c.id) ? { ...c, order: orderMap.get(c.id)! } : c
        ),
      };
    });
  };

  const handleDeleteChapter = (chapterId: string) => {
    if (!project || project.chapters.length <= 1) {
      showToast('作品至少保留一篇正文');
      return;
    }
    const target = project.chapters.find((c) => c.id === chapterId);
    if (!target) return;

    const now = new Date().toISOString();
    const deletedNum = detectMaxChapterNumberInText(target.title);
    let syncedLatestNum = 0;

    mutateProject((prev) => {
      const idx = prev.chapters.findIndex((c) => c.id === chapterId);
      const remaining = prev.chapters.filter((c) => c.id !== chapterId);
      const nextActive =
        prev.activeChapterId === chapterId
          ? remaining[Math.min(Math.max(0, idx - 1), remaining.length - 1)]?.id ??
            remaining[0]?.id
          : prev.activeChapterId;

      const remainingHasSameNum =
        deletedNum > 0 &&
        remaining.some((c) => detectMaxChapterNumberInText(c.title) === deletedNum);

      // Roll back matching outline beat to 'pending' so AI knows it needs to be written again
      const nextOutline = prev.outline.map((b) => {
        const linkedMatch = b.linkedChapterId === chapterId;
        const numMatch =
          deletedNum > 0 &&
          b.chapterNum === deletedNum &&
          !remainingHasSameNum &&
          b.status === 'written';
        if (linkedMatch || numMatch) {
          return {
            ...b,
            status: 'pending' as const,
            linkedChapterId: undefined,
            updatedAt: now,
          };
        }
        return b;
      });

      const actualLatest =
        computeActualLatestChapterNum(remaining, prev.references) || remaining.length;
      syncedLatestNum = actualLatest;

      const nextBrief = prev.storyBrief
        ? {
            ...prev.storyBrief,
            latestChapterNum: actualLatest,
            updatedAt: now,
          }
        : undefined;

      const nextTrash = [
        { ...target, deletedAt: now },
        ...(prev.deletedChapters ?? []).filter((d) => d.id !== target.id),
      ].slice(0, 30);

      return {
        ...prev,
        chapters: remaining,
        deletedChapters: nextTrash,
        activeChapterId: nextActive,
        outline: nextOutline,
        storyBrief: nextBrief,
      };
    });

    showToast(
      `已移入回收站「${target.title}」，最新进度已回退至第 ${syncedLatestNum} 章（可在左下角恢复）`
    );

    if (project) {
      if (splitChapterId === chapterId) {
        setSplitChapterId(null);
      }
    }
  };

  const handleRestoreDeletedChapter = (deletedId: string) => {
    const now = new Date().toISOString();
    let restoredTitle = '';

    mutateProject((prev) => {
      const trash = prev.deletedChapters ?? [];
      const found = trash.find((d) => d.id === deletedId);
      if (!found) return prev;
      restoredTitle = found.title;

      const { deletedAt: _deletedAt, ...chapterData } = found;
      const volExists = prev.volumes.some((v) => v.id === chapterData.volumeId);
      const targetVolId = volExists
        ? chapterData.volumeId
        : prev.volumes[prev.volumes.length - 1]?.id ?? prev.volumes[0]?.id ?? '';
      const siblings = prev.chapters.filter((c) => c.volumeId === targetVolId);
      const restoredChapter: Chapter = {
        ...chapterData,
        volumeId: targetVolId,
        order: siblings.length,
        updatedAt: now,
      };

      const nextChapters = [...prev.chapters, restoredChapter];
      const restoredNum = detectMaxChapterNumberInText(restoredChapter.title);
      const nextOutline = prev.outline.map((b) =>
        restoredNum > 0 && b.chapterNum === restoredNum && b.status !== 'written'
          ? { ...b, status: 'written' as const, linkedChapterId: restoredChapter.id, updatedAt: now }
          : b
      );

      const actualLatest =
        computeActualLatestChapterNum(nextChapters, prev.references) || nextChapters.length;

      const nextBrief = prev.storyBrief
        ? {
            ...prev.storyBrief,
            latestChapterNum: actualLatest,
            updatedAt: now,
          }
        : undefined;

      return {
        ...prev,
        chapters: nextChapters,
        deletedChapters: trash.filter((d) => d.id !== deletedId),
        activeChapterId: restoredChapter.id,
        outline: nextOutline,
        storyBrief: nextBrief,
      };
    });

    if (restoredTitle) {
      showToast(`已从回收站恢复「${restoredTitle}」`);
    }
  };

  const handlePermanentDeleteChapter = (deletedId: string) => {
    mutateProject((prev) => ({
      ...prev,
      deletedChapters: (prev.deletedChapters ?? []).filter((d) => d.id !== deletedId),
    }));
    showToast('已从回收站彻底删除');
  };

  const handleEmptyTrash = () => {
    mutateProject((prev) => ({
      ...prev,
      deletedChapters: [],
    }));
    showToast('已清空章节回收站');
  };

  // Import & Export handlers
  const handleImportAsChapter = async () => {
    if (!window.inkforge || !project) return;
    const imported = await window.inkforge.importTextFile();
    if (!imported) return;
    const targetVolId = activeChapter?.volumeId ?? sortedVolumes[0]?.id;
    if (!targetVolId) return;
    handleAddChapter(targetVolId, {
      title: imported.title,
      content: imported.content,
    });
    showToast(`已导入：${imported.fileName}`);
  };

  const handleImportAsNewProject = async () => {
    if (!window.inkforge) return;
    const imported = await window.inkforge.importTextFile();
    if (!imported) return;
    if (!(await flushPendingSave())) return;
    const base = await window.inkforge.createProject({
      title: imported.title || imported.fileName,
      kind: 'novel',
      description: '由导入旧稿创建',
    });
    const parts = splitTextIntoChapters(imported.content);
    const chapterParts =
      parts.length > 0
        ? parts
        : [
            {
              title: imported.title || imported.fileName || '第 1 章',
              content: imported.content,
            },
          ];
    const now = new Date().toISOString();
    const volId = base.volumes[0]?.id ?? '';
    const defaultChapterId = base.chapters[0]?.id;
    const chapters: Chapter[] = chapterParts.map((part, idx) => ({
      id: idx === 0 && defaultChapterId ? defaultChapterId : makeLocalId('ch'),
      volumeId: volId,
      title: part.title || `第 ${idx + 1} 章`,
      content: part.content,
      summary: '',
      notes: '',
      order: idx,
      createdAt: now,
      updatedAt: now,
    }));
    const populated: ProjectData = {
      ...base,
      chapters,
      activeChapterId: chapters[0]?.id ?? base.activeChapterId,
    };
    if (!(await saveNewProject(populated, 'create'))) return;
    setAppView('editor');
    showToast(`已导入 ${chapters.length} 章`);
  };

  const handleImportAsReference = async () => {
    if (!window.inkforge || !project) return;
    const imported = await window.inkforge.importTextFile();
    if (!imported) return;
    handleAddReference(imported.title, imported.content, imported.fileName);
    setRightTab('outline_hub');
    setShowRight(true);
    showToast(`已投喂参考原文：${imported.fileName}`);
  };

  const handleAddReference = (
    title: string,
    content: string,
    sourceFileName?: string
  ) => {
    const now = new Date().toISOString();
    const entry: ReferenceText = {
      id: makeLocalId('ref'),
      title,
      sourceFileName,
      content,
      createdAt: now,
      updatedAt: now,
    };
    mutateProject((prev) => ({
      ...prev,
      references: [entry, ...prev.references],
    }));
  };

  const handleUpdateReference = (id: string, patch: Partial<ReferenceText>) => {
    const now = new Date().toISOString();
    mutateProject((prev) => ({
      ...prev,
      references: prev.references.map((r) =>
        r.id === id ? { ...r, ...patch, updatedAt: now } : r
      ),
    }));
  };

  const handleDeleteReference = (id: string) => {
    mutateProject((prev) => ({
      ...prev,
      references: prev.references.filter((r) => r.id !== id),
    }));
    showToast('已删除参考原文');
  };

  // Step 5: Lorebook, Foreshadow, Chapter Summary, and Reference Analysis handlers
  const handleAddLore = (entry: Omit<LoreEntry, 'id' | 'updatedAt'>) => {
    const now = new Date().toISOString();
    mutateProject((prev) => ({
      ...prev,
      lore: [
        {
          ...entry,
          id: makeLocalId('lore'),
          updatedAt: now,
        },
        ...prev.lore,
      ],
    }));
    showToast(`已添加设定：${entry.name}`);
  };

  const handleUpdateLore = (id: string, patch: Partial<LoreEntry>) => {
    const now = new Date().toISOString();
    mutateProject((prev) => ({
      ...prev,
      lore: prev.lore.map((item) =>
        item.id === id ? { ...item, ...patch, updatedAt: now } : item
      ),
    }));
  };

  const handleDeleteLore = (id: string) => {
    mutateProject((prev) => ({
      ...prev,
      lore: prev.lore.filter((item) => item.id !== id),
    }));
    showToast('已删除设定词条');
  };

  const handleAddForeshadow = (title: string, detail: string, chapterId?: string) => {
    const now = new Date().toISOString();
    mutateProject((prev) => ({
      ...prev,
      foreshadows: [
        {
          id: makeLocalId('fs'),
          title,
          detail,
          chapterId,
          resolved: false,
          updatedAt: now,
        },
        ...prev.foreshadows,
      ],
    }));
    showToast('已记录伏笔');
  };

  const handleUpdateForeshadow = (id: string, patch: Partial<ForeshadowItem>) => {
    const now = new Date().toISOString();
    mutateProject((prev) => ({
      ...prev,
      foreshadows: prev.foreshadows.map((f) =>
        f.id === id ? { ...f, ...patch, updatedAt: now } : f
      ),
    }));
  };

  const handleDeleteForeshadow = (id: string) => {
    mutateProject((prev) => ({
      ...prev,
      foreshadows: prev.foreshadows.filter((f) => f.id !== id),
    }));
    showToast('已删除伏笔');
  };

  const handleUpdateChapterSummary = useCallback(
    (chapterId: string, summary: string) => {
      const now = new Date().toISOString();
      mutateProject((prev) => ({
        ...prev,
        chapters: prev.chapters.map((c) =>
          c.id === chapterId ? { ...c, summary, updatedAt: now } : c
        ),
      }));
    },
    [mutateProject]
  );

  const handleUpdateStoryBrief = useCallback(
    (patch: Partial<StoryBrief>) => {
      const now = new Date().toISOString();
      mutateProject((prev) => ({
        ...prev,
        storyBrief: {
          overview: patch.overview ?? prev.storyBrief?.overview ?? '',
          currentPath: patch.currentPath ?? prev.storyBrief?.currentPath ?? '',
          keyConflicts: patch.keyConflicts ?? prev.storyBrief?.keyConflicts ?? '',
          latestChapterNum:
            patch.latestChapterNum ?? prev.storyBrief?.latestChapterNum ?? prev.chapters.length,
          updatedAt: now,
        },
      }));
    },
    [mutateProject]
  );

  const handleUpdateOutline = useCallback(
    (nextOutline: OutlineBeat[]) => {
      mutateProject((prev) => ({
        ...prev,
        outline: nextOutline,
      }));
    },
    [mutateProject]
  );

  const handleUpdateStoryArcs = useCallback(
    (nextArcs: StoryArcNode[]) => {
      mutateProject((prev) => ({
        ...prev,
        storyArcs: nextArcs,
      }));
    },
    [mutateProject]
  );

  const handleUpdateRelations = useCallback(
    (nextRelations: CharacterRelation[]) => {
      mutateProject((prev) => ({
        ...prev,
        relations: nextRelations,
      }));
    },
    [mutateProject]
  );

  const handleUpdateStateTimeline = useCallback(
    (nextTimeline: CharacterStateMilestone[]) => {
      mutateProject((prev) => ({
        ...prev,
        stateTimeline: nextTimeline,
      }));
    },
    [mutateProject]
  );

  const handleUpdateGuidanceRules = useCallback(
    (next: GuidanceRule[]) => {
      mutateProject((prev) => ({
        ...prev,
        guidanceRules: next,
      }));
    },
    [mutateProject]
  );

  const handleConsumeOnceRules = useCallback(() => {
    mutateProject((prev) => ({
      ...prev,
      guidanceRules: (prev.guidanceRules ?? []).map((r) =>
        r.scope === 'once' && r.enabled
          ? { ...r, enabled: false, usedAt: new Date().toISOString() }
          : r
      ),
    }));
  }, [mutateProject]);

  const handleSaveStyleGuard = useCallback(
    (nextGuard: StyleGuardConfig) => {
      mutateProject((prev) => ({
        ...prev,
        styleGuard: nextGuard,
      }));
      showToast(
        nextGuard.enabled
          ? `去 AI 味配置已保存（黑名单 ${nextGuard.bannedPhrases.length} 词）`
          : '已关闭自动去 AI 味约束'
      );
    },
    [mutateProject, showToast]
  );

  const handleApplyCalibratedProject = useCallback(
    (nextProject: ProjectData, explanation: string) => {
      setProject(nextProject);
      scheduleAutoSave(nextProject);
      showToast(explanation);
    },
    [scheduleAutoSave, showToast]
  );

  const handleSplitImportChapters = useCallback(
    (parts: Array<{ title: string; content: string }>, sourceTitle: string) => {
      const now = new Date().toISOString();
      const targetVolTitle = `原著 · ${sourceTitle}`;
      let replacedEmpty = false;

      mutateProject((prev) => {
        // If project only has the initial blank placeholder chapter ("第一章 新的开始"), replace it cleanly!
        const isOnlyBlankDefault =
          prev.chapters.length === 1 && prev.chapters[0].content.trim().length === 0;

        // Avoid duplicating if the exact same source was already split-imported
        const existingSameVol = prev.volumes.find(
          (v) => v.title === targetVolTitle || v.title === `原著导入 · ${sourceTitle}`
        );

        const volId = existingSameVol?.id ?? makeLocalId('vol');
        const importedChapters: Chapter[] = parts.map((p, idx) => ({
          id: makeLocalId('ch'),
          volumeId: volId,
          title: p.title,
          content: p.content,
          summary: '',
          notes: '',
          order: idx,
          createdAt: now,
          updatedAt: now,
        }));
        const lastCh = importedChapters[importedChapters.length - 1];

        if (isOnlyBlankDefault) {
          replacedEmpty = true;
          return {
            ...prev,
            volumes: [
              {
                id: volId,
                title: targetVolTitle,
                order: 0,
                collapsed: false,
              },
            ],
            chapters: importedChapters,
            activeChapterId: lastCh?.id ?? prev.activeChapterId,
          };
        }

        if (existingSameVol) {
          return {
            ...prev,
            volumes: prev.volumes.map((v) =>
              v.id === existingSameVol.id ? { ...v, title: targetVolTitle } : v
            ),
            chapters: [
              ...prev.chapters.filter((c) => c.volumeId !== existingSameVol.id),
              ...importedChapters,
            ],
            activeChapterId: lastCh?.id ?? prev.activeChapterId,
          };
        }

        const newVol: Volume = {
          id: volId,
          title: targetVolTitle,
          order: prev.volumes.length,
          collapsed: false,
        };
        return {
          ...prev,
          volumes: [...prev.volumes, newVol],
          chapters: [...prev.chapters, ...importedChapters],
          activeChapterId: lastCh?.id ?? prev.activeChapterId,
        };
      });
      showToast(
        replacedEmpty
          ? `已导入 ${parts.length} 章原著并清除默认空白章，已定位到最新一章`
          : `已同步 ${parts.length} 章原著到左侧目录，并定位到最新一章`
      );
    },
    [mutateProject, showToast]
  );

  const handleWriteFromBeat = (beat: OutlineBeat) => {
    setRightTab('ai');
    setAiSubMode('quick');
    setShowRight(true);
    const configuredContinueId =
      defaultPromptsByAction.continue &&
      promptPresets.some((p) => p.id === defaultPromptsByAction.continue)
        ? defaultPromptsByAction.continue
        : undefined;
    setPendingAiTrigger({
      nonce: Date.now(),
      action: 'continue',
      presetId:
        configuredContinueId ??
        (project?.kind === 'fanfic' ? 'preset-fanfic-continue' : 'preset-novel-continue'),
      continueMode: 'next_chapter',
      outlineBeatId: beat.id,
      instruction: `严格按「第 ${beat.chapterNum} 章 · ${beat.title}」大纲推进剧情：${beat.goal}`,
      autoRun: false,
    });
    showToast(`已锁定第 ${beat.chapterNum} 章大纲，点击「生成第 ${beat.chapterNum} 章」即可开写`);
  };

  const handleApplyAsNewChapter = (
    title: string,
    content: string,
    beatId?: string,
    chapterNum?: number
  ) => {
    if (!project) return;
    const now = new Date().toISOString();
    const targetVolId = activeChapter?.volumeId ?? sortedVolumes[sortedVolumes.length - 1]?.id;
    if (!targetVolId) return;
    const newChId = makeLocalId('ch');

    mutateProject((prev) => {
      const siblings = prev.chapters.filter((c) => c.volumeId === targetVolId);
      const newChapter: Chapter = {
        id: newChId,
        volumeId: targetVolId,
        title: title.trim() || `第 ${chapterNum ?? prev.chapters.length + 1} 章`,
        content: content.trim(),
        summary: '',
        notes: beatId
          ? prev.outline.find((b) => b.id === beatId)?.goal ?? ''
          : '',
        order: siblings.length,
        createdAt: now,
        updatedAt: now,
      };

      const nextOutline = beatId
        ? prev.outline.map((b) =>
            b.id === beatId
              ? { ...b, status: 'written' as const, linkedChapterId: newChId, updatedAt: now }
              : b
          )
        : prev.outline;

      const nextBrief = prev.storyBrief
        ? {
            ...prev.storyBrief,
            latestChapterNum: Math.max(
              prev.storyBrief.latestChapterNum,
              chapterNum ?? prev.chapters.length + 1
            ),
            updatedAt: now,
          }
        : undefined;

      return {
        ...prev,
        chapters: [...prev.chapters, newChapter],
        activeChapterId: newChId,
        outline: nextOutline,
        storyBrief: nextBrief,
      };
    });

    showToast(`已创建并切换到「${title}」，下次续写将自动推进到下一章`);
  };

  const handleExport = async (
    defaultFileName: string,
    content: string,
    format: 'txt' | 'md'
  ) => {
    if (!window.inkforge) return;
    const res = await window.inkforge.exportFile({
      defaultFileName,
      content,
      format,
    });
    if (!res.canceled && res.filePath) {
      showToast(`已导出到：${res.filePath}`);
    }
  };

  const handleSaveAiSettings = async (next: AiSettings) => {
    if (!window.inkforge) return;
    const saved = await window.inkforge.saveAiSettings(next);
    setAiSettings(saved);
    showToast('多模型配置已保存到本地');
  };

  const handleQuickSelectProfile = async (profileId: string) => {
    if (!window.inkforge) return;
    const saved = await window.inkforge.saveAiSettings({
      ...aiSettings,
      activeProfileId: profileId,
    });
    setAiSettings(saved);
    const chosen = saved.profiles.find((p) => p.id === profileId);
    if (chosen) {
      showToast(`已切换模型：${chosen.name}`);
    }
  };

  const handleInsertGeneratedText = (text: string) => {
    if (!activeChapter) return;
    setLastAiUndo({ chapterId: activeChapter.id, prevContent: activeChapter.content });
    const sep = activeChapter.content.trim().length > 0 ? '\n\n' : '';
    handleUpdateActiveChapter({
      content: `${activeChapter.content}${sep}${text.trim()}`,
    });
    showToast('已追加到当前章节末尾（可一键撤回）');
  };

  const handleInsertAtCursor = (text: string) => {
    if (!activeChapter) return;
    setLastAiUndo({ chapterId: activeChapter.id, prevContent: activeChapter.content });
    const content = activeChapter.content;
    const pos = Math.min(Math.max(0, cursorOffset), content.length);
    const before = content.slice(0, pos);
    const after = content.slice(pos);
    const needsLeadingNewline = before.length > 0 && !before.endsWith('\n');
    const insertion = `${needsLeadingNewline ? '\n\n' : ''}${text.trim()}`;
    handleUpdateActiveChapter({
      content: `${before}${insertion}${after}`,
    });
    showToast('已插入到光标位置（可一键撤回）');
  };

  const handleReplaceSelection = (start: number, end: number, replacement: string) => {
    if (!activeChapter) return;
    setLastAiUndo({ chapterId: activeChapter.id, prevContent: activeChapter.content });
    const content = activeChapter.content;
    const safeStart = Math.min(Math.max(0, start), content.length);
    const safeEnd = Math.min(Math.max(safeStart, end), content.length);
    const nextContent = `${content.slice(0, safeStart)}${replacement.trim()}${content.slice(safeEnd)}`;
    handleUpdateActiveChapter({ content: nextContent });
    setEditorSelection(null);
    showToast('已替换选中段落（可一键撤回）');
  };

  const handleUndoLastAiApply = () => {
    if (!lastAiUndo || !activeChapter || lastAiUndo.chapterId !== activeChapter.id) return;
    handleUpdateActiveChapter({ content: lastAiUndo.prevContent });
    setLastAiUndo(null);
    showToast('已撤回上次 AI 写入');
  };

  const handleApplyToChapterNotes = (text: string) => {
    if (!activeChapter) return;
    const sep = activeChapter.notes.trim().length > 0 ? '\n\n' : '';
    handleUpdateActiveChapter({
      notes: `${activeChapter.notes}${sep}${text.trim()}`,
    });
    setShowChapterNotes(true);
    showToast('已写入「本章细纲」');
  };

  const handleSavePrompts = async (next: PromptPreset[]) => {
    if (!window.inkforge) {
      setPromptPresets(next);
      return;
    }
    const saved = await window.inkforge.savePrompts(next);
    setPromptPresets(saved);
    showToast('自定义提示词模板已保存');
  };

  const handleResetDefaultPrompts = async (): Promise<PromptPreset[]> => {
    const fullDefaults = createDefaultPromptPresets();
    if (!window.inkforge) {
      setPromptPresets(fullDefaults);
      return fullDefaults;
    }
    const saved = await window.inkforge.savePrompts(fullDefaults);
    setPromptPresets(saved);
    showToast('已重置全部内置提示词模板');
    return saved;
  };

  const handleCommitWizardProject = async (
    draft: WizardDraftState,
    openBeatsAfterCreate: boolean
  ) => {
    if (!window.inkforge) return;
    if (!(await flushPendingSave())) throw new Error('当前作品尚未保存，建书草稿已保留。');
    const chosenTitle =
      draft.titleOptions.find((t) => t.id === draft.selectedTitleId)?.name ||
      draft.titleOptions[0]?.name ||
      '未命名新书';
    const created = await window.inkforge.createProject({
      title: chosenTitle,
      kind: 'novel',
      description: draft.intro.trim(),
    });
    const populated = buildProjectFromWizardDraft(created, draft);
    if (!(await saveNewProject(populated, 'create'))) throw new Error('未能打开新书，建书草稿已保留。');
    if (researchSeed) setAppView('editor');
    setShowRight(true);
    setRightTab('ai');
    setAiSubMode(openBeatsAfterCreate ? 'beats' : 'quick');
    showToast(`新书《${populated.title}》建书完成，已自动挂载第 1 章简报与拍子`);
  };

  const handleUpdateBookBible = (nextBible: BookBible) => {
    mutateProject((prev) => syncBookBibleToProject(prev, nextBible));
  };

  const handleSaveBibleAndFacts = (nextBible: BookBible, nextFacts: StoryFact[]) => {
    mutateProject((prev) => syncBookBibleToProject(prev, nextBible, nextFacts));
    showToast('作品设定与状态台账已保存并同步');
  };

  const handleAppendStoryFacts = (newFacts: StoryFact[]) => {
    if (newFacts.length === 0) return;
    mutateProject((prev) => {
      const existing = prev.storyFacts ?? [];
      const payoffRefs = new Set(
        newFacts.filter((f) => f.kind === 'payoff' && f.refId).map((f) => f.refId!)
      );
      const updatedExisting = existing.map((f) =>
        payoffRefs.has(f.id) ? { ...f, resolved: true } : f
      );
      const merged = [...updatedExisting, ...newFacts];
      const bible = ensureProjectBookBible(prev);
      return syncBookBibleToProject(prev, bible, merged);
    });
    showToast(`已将 ${newFacts.length} 条本章状态与伏笔写入台账`);
  };

  const handleAppendBatchChapters = (
    volumeId: string,
    candidates: BatchChapterCandidate[]
  ) => {
    if (candidates.length === 0) return;
    mutateProject((prev) => {
      const now = new Date().toISOString();
      const bible = ensureProjectBookBible(prev);
      const targetVolId = prev.volumes.some((v) => v.id === volumeId)
        ? volumeId
        : (prev.volumes[0]?.id ?? 'vol-1');
      const existingVolChapters = prev.chapters.filter((c) => c.volumeId === targetVolId);
      const baseOrder = existingVolChapters.length;
      const baseNo = Math.max(detectProjectLatestChapterNumber(prev), prev.chapters.length);
      const defaultStageId = bible.volumes.find((v) => v.id === targetVolId)?.stages[0]?.id;
      const protagonistIds = bible.characters
        .filter((c) => c.role === 'protagonist')
        .map((c) => c.id);

      const newChapters: Chapter[] = [];
      const nextChapterPlans = { ...bible.chapterPlans };

      candidates.forEach((cand, idx) => {
        const chId = makeLocalId('ch');
        const chapterNo = baseNo + idx + 1;
        const cleanTitle = cand.title.trim() || `新章 ${chapterNo}`;
        const displayTitle = formatChapterDisplayTitle(chapterNo, cleanTitle);
        const matchedCharIds = bible.characters
          .filter(
            (c) =>
              cand.characterNames?.includes(c.name) ||
              (c.name && cand.summary.includes(c.name))
          )
          .map((c) => c.id);

        newChapters.push({
          id: chId,
          volumeId: targetVolId,
          title: displayTitle,
          content: '',
          summary: cand.summary.trim(),
          notes: cand.summary.trim(),
          order: baseOrder + idx,
          createdAt: now,
          updatedAt: now,
        });

        nextChapterPlans[chId] = {
          chapterId: chId,
          volumeId: targetVolId,
          stageId: defaultStageId,
          chapterNo,
          title: cleanTitle,
          summary: cand.summary.trim(),
          beats: [],
          endHook: '',
          characterIds: Array.from(new Set([...protagonistIds, ...matchedCharIds])),
          storylineIds: bible.storylines
            .filter((s) => s.lineType === 'main')
            .map((s) => s.id),
          targetWords: 2500,
          maxWords: 3000,
        };
      });

      const nextProject: ProjectData = {
        ...prev,
        chapters: [...prev.chapters, ...newChapters],
      };
      return syncBookBibleToProject(nextProject, {
        ...bible,
        chapterPlans: nextChapterPlans,
        updatedAt: Date.now(),
      });
    });
    showToast(`已批量新增 ${candidates.length} 章章纲并加入左侧目录`);
  };

  const handleApplyBeatsDraftToChapter = async (
    chapterId: string, content: string, mode: 'replace' | 'append'
  ) => {
    const target = latestProjectRef.current;
    const original = target?.chapters.find(c => c.id === chapterId);
    if (!window.inkforge || !target || !original || target.id !== project?.id || !content.trim())
      throw Error('请返回目标作品与章节后重试。');
    if (!(await flushPendingSave())) throw Error('请先保存当前修改。');
    await window.inkforge.createSnapshot({
      projectId: target.id, chapterId, title: original.title, note: '精细拆写写入前',
      content: original.content,
    });
    const next = mode === 'append' && original.content.trim()
      ? original.content + '\n\n' + content.trim() : content.trim();
    const current = latestProjectRef.current;
    if (current?.id !== target.id || current.activeChapterId !== chapterId ||
        current.chapters.find(c => c.id === chapterId) !== original)
      throw Error('章节或内容已经变化，请检查后再写入。');
    const updated = { ...original, content: next, updatedAt: new Date().toISOString(), beatsDraft: undefined };
    mutateProject(prev => ({ ...prev, chapters: prev.chapters.map(c => c.id === chapterId ? updated : c) }));
    if (!(await flushPendingSave())) {
      if (latestProjectRef.current?.id === target.id) mutateProject(prev => ({
        ...prev, chapters: prev.chapters.map(c => c === updated ? original : c)
      }));
      throw Error('保存失败，已保留草稿。');
    }
    setLastAiUndo({ chapterId, prevContent: original.content });
    showToast('已写入并保存「' + original.title + '」，可一键撤回');
  };

  const handleOpenBeatInBeats = (beat: OutlineBeat) => {
    if (!project) return;
    const now = new Date().toISOString();
    const existingCh =
      (beat.linkedChapterId
        ? project.chapters.find((c) => c.id === beat.linkedChapterId)
        : undefined) ??
      project.chapters.find((c) => detectMaxChapterNumberInText(c.title) === beat.chapterNum);

    if (existingCh) {
      mutateProject((prev) => {
        const bible = ensureProjectBookBible(prev);
        const existingPlan = bible.chapterPlans[existingCh.id];
        const nextPlan = {
          chapterId: existingCh.id,
          volumeId: existingCh.volumeId,
          stageId:
            existingPlan?.stageId ??
            bible.volumes.find((v) => v.id === existingCh.volumeId)?.stages[0]?.id,
          chapterNo: beat.chapterNum,
          title: existingPlan?.title || beat.title,
          summary: beat.goal || existingPlan?.summary || existingCh.summary,
          beats: existingPlan?.beats ?? [],
          endHook: existingPlan?.endHook ?? '',
          characterIds:
            existingPlan?.characterIds ??
            bible.characters.filter((c) => c.role === 'protagonist').map((c) => c.id),
          storylineIds:
            existingPlan?.storylineIds ??
            bible.storylines.filter((s) => s.lineType === 'main').map((s) => s.id),
          targetWords: existingPlan?.targetWords ?? 2500,
          maxWords: existingPlan?.maxWords ?? 3000,
        };
        const synced = syncBookBibleToProject(
          { ...prev, activeChapterId: existingCh.id },
          {
            ...bible,
            chapterPlans: { ...bible.chapterPlans, [existingCh.id]: nextPlan },
            updatedAt: Date.now(),
          }
        );
        return synced;
      });
      setShowRight(true);
      setRightTab('ai');
      setAiSubMode('beats');
      showToast(`已切换到第 ${beat.chapterNum} 章并带入大纲，可直接展开拍子出稿`);
      return;
    }

    const newChId = makeLocalId('ch');
    const targetVolId =
      activeChapter?.volumeId ?? sortedVolumes[sortedVolumes.length - 1]?.id ?? 'vol-1';
    const displayTitle = formatChapterDisplayTitle(beat.chapterNum, beat.title);

    mutateProject((prev) => {
      const siblings = prev.chapters.filter((c) => c.volumeId === targetVolId);
      const bible = ensureProjectBookBible(prev);
      const newChapter: Chapter = {
        id: newChId,
        volumeId: targetVolId,
        title: displayTitle,
        content: '',
        summary: beat.goal,
        notes: beat.goal,
        order: siblings.length,
        createdAt: now,
        updatedAt: now,
      };
      const nextOutline = prev.outline.map((b) =>
        b.id === beat.id ? { ...b, linkedChapterId: newChId, updatedAt: now } : b
      );
      const nextPlan = {
        chapterId: newChId,
        volumeId: targetVolId,
        stageId: bible.volumes.find((v) => v.id === targetVolId)?.stages[0]?.id,
        chapterNo: beat.chapterNum,
        title: beat.title,
        summary: beat.goal,
        beats: [],
        endHook: '',
        characterIds: bible.characters
          .filter((c) => c.role === 'protagonist')
          .map((c) => c.id),
        storylineIds: bible.storylines
          .filter((s) => s.lineType === 'main')
          .map((s) => s.id),
        targetWords: 2500,
        maxWords: 3000,
      };
      return syncBookBibleToProject(
        {
          ...prev,
          chapters: [...prev.chapters, newChapter],
          outline: nextOutline,
          activeChapterId: newChId,
        },
        {
          ...bible,
          chapterPlans: { ...bible.chapterPlans, [newChId]: nextPlan },
          updatedAt: Date.now(),
        }
      );
    });
    setShowRight(true);
    setRightTab('ai');
    setAiSubMode('beats');
    showToast(`已创建「${displayTitle}」并带入大纲到按纲精写`);
  };

  const syncEditorSelection = () => {
    const el = editorRef.current;
    if (!el) return;
    const start = el.selectionStart ?? 0;
    editorCursorRef.current = start;
    const end = el.selectionEnd ?? start;
    setCursorOffset(end);
    if (end - start >= 2) {
      setEditorSelection({
        start,
        end,
        text: el.value.slice(start, end),
      });
    } else {
      setEditorSelection(null);
    }
  };

  const handleOpenChapterFromSearch = (chapterId: string, matchIndex?: number) => {
    if (!project) return;
    const target = project.chapters.find((c) => c.id === chapterId);
    if (!target) return;

    const switchingChapter = activeChapter?.id !== chapterId;
    if (switchingChapter) {
      if (typeof matchIndex === 'number') {
        pendingChapterRevealRef.current = { chapterId, matchIndex };
      }
      mutateProject((prev) => ({
        ...prev,
        activeChapterId: chapterId,
      }));
    }
    setAppView('editor');

    if (typeof matchIndex === 'number') {
      window.requestAnimationFrame(() => {
        const el = editorRef.current;
        if (!el) return;
        const text = el.value;
        const pos = Math.min(Math.max(0, matchIndex), text.length);
        el.focus();
        el.selectionStart = pos;
        el.selectionEnd = pos;
        el.setSelectionRange(pos, pos);

        // textarea 自动增高、由 .editor-pane 滚动：按换行数估算行号定位
        const lineCount = text.slice(0, pos).split('\n').length - 1;
        const computed = window.getComputedStyle(el);
        const lineHeight = parseFloat(computed.lineHeight) || fontSize * 1.95;
        const estimatedTop = Math.max(0, lineCount * lineHeight);
        el.scrollTop = estimatedTop;
        const pane = el.closest('.editor-pane') as HTMLElement | null;
        if (pane) {
          pane.scrollTop = Math.max(0, estimatedTop - pane.clientHeight / 3);
        }
        editorScrollRef.current = {
          scrollTop: el.scrollTop,
          paneScrollTop: pane?.scrollTop ?? 0,
        };
        syncEditorSelection();
      });
    }
  };

  const handleOpenProjectFromSearch = (id: string) => {
    if (project?.id === id) {
      setAppView('editor');
      return;
    }
    void handleSelectProject(id).then((ok) => { if (ok) setAppView('editor'); });
  };

  const handleOpenWorldHubFromSearch = () => {
    setAppView('editor');
    setShowRight(true);
    setRightTab('world_hub');
  };

  const handleOpenOutlineHubFromSearch = () => {
    setAppView('editor');
    setShowRight(true);
    setRightTab('outline_hub');
  };

  // 正文 textarea 随内容自动增高，由外层 .editor-pane 统一滚动：
  // 避免内层 textarea 滚动条在底部留下「看似没显示完」的空白区。
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    const resize = () => {
      el.style.height = 'auto';
      el.style.height = `${Math.max(480, el.scrollHeight)}px`;
    };
    resize();
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [
    activeChapter?.id,
    activeChapter?.content,
    fontSize,
    fontStyle,
    showChapterNotes,
    showLeft,
    showRight,
  ]);

  // 切换章节/作品时保存上一章光标与滚动位置，并恢复当前章的记忆位置；
  // 搜索定位优先于记忆；无记忆时保持滚到顶部。
  useEffect(() => {
    if (!project || !activeChapter) return;
    const el = editorRef.current;
    const prev = lastEditorPosRef.current;
    if (prev && (prev.projectId !== project.id || prev.chapterId !== activeChapter.id)) {
      saveEditorPosition(prev.projectId, prev.chapterId, {
        cursor: editorCursorRef.current,
        scrollTop: editorScrollRef.current.scrollTop,
        paneScrollTop: editorScrollRef.current.paneScrollTop,
      });
    }
    lastEditorPosRef.current = { projectId: project.id, chapterId: activeChapter.id };
    editorCursorRef.current = 0;
    editorScrollRef.current = { scrollTop: 0, paneScrollTop: 0 };
    if (!el) return;
    const pendingReveal = pendingChapterRevealRef.current;
    if (pendingReveal && pendingReveal.chapterId === activeChapter.id) {
      pendingChapterRevealRef.current = null;
      return;
    }
    const pane = el.closest('.editor-pane') as HTMLElement | null;
    const saved = getEditorPosition(project.id, activeChapter.id);
    if (saved) {
      const cursor = Math.max(0, Math.min(saved.cursor, el.value.length));
      el.setSelectionRange(cursor, cursor);
      editorCursorRef.current = cursor;
      el.scrollTop = saved.scrollTop;
      if (pane) pane.scrollTop = saved.paneScrollTop;
      editorScrollRef.current = {
        scrollTop: saved.scrollTop,
        paneScrollTop: saved.paneScrollTop,
      };
      return;
    }
    el.scrollTop = 0;
    if (pane) pane.scrollTop = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeChapter?.id, project?.id]);

  const triggerSelectionAction = (
    action: WritingActionKind,
    presetId?: string,
    instruction?: string,
    autoRun = true
  ) => {
    setRightTab('ai');
    setShowRight(true);
    setPendingAiTrigger({
      nonce: Date.now(),
      action,
      presetId,
      instruction,
      autoRun,
    });
  };

  const handleSelectionToolbarAction = (
    action: SelectionToolbarAction,
    instruction?: string
  ) => {
    if (action === 'polish') {
      triggerSelectionAction(
        'rewrite',
        'preset-rewrite-polish',
        '润色这段文字，去除 AI 味与翻译腔，增强镜头感与动词张力。',
        true
      );
      return;
    }
    if (action === 'expand') {
      triggerSelectionAction(
        'rewrite',
        'preset-rewrite-expand',
        '保留原有剧情，扩写神态动作、感官细节与环境氛围。',
        true
      );
      return;
    }
    if (instruction) {
      triggerSelectionAction('rewrite', 'preset-rewrite-polish', instruction, true);
      return;
    }
    triggerSelectionAction('rewrite', 'preset-rewrite-polish', '', false);
  };

  const activeAiProfile = useMemo(
    () =>
      aiSettings.profiles.find((p) => p.id === aiSettings.activeProfileId) ??
      aiSettings.profiles[0] ??
      null,
    [aiSettings]
  );

  const activeAiNeedsKey = useMemo(() => {
    if (!activeAiProfile) return true;
    return profileNeedsKey(activeAiProfile);
  }, [activeAiProfile, profileNeedsKey]);

  const cycleFontSize = () => {
    const idx = FONT_SIZES.indexOf(fontSize);
    setFontSize(FONT_SIZES[(idx + 1) % FONT_SIZES.length]);
  };

  const cycleWordGoal = () => {
    const idx = WORD_GOALS.indexOf(wordGoal);
    setWordGoal(WORD_GOALS[(idx + 1) % WORD_GOALS.length]);
  };

  const isFocusMode = !showLeft && !showRight;
  const toggleFocusMode = () => {
    if (isFocusMode) {
      setShowLeft(true);
      setShowRight(true);
    } else {
      setShowLeft(false);
      setShowRight(false);
    }
  };

  const handleRestoreSnapshot = (content: string, note: string) => {
    if (!activeChapter) return;
    setLastAiUndo({ chapterId: activeChapter.id, prevContent: activeChapter.content });
    handleUpdateActiveChapter({ content });
    showToast(`已恢复快照「${note}」（可一键撤回）`);
  };

  const handleApplyReplaceChapter = (content: string, note: string) => {
    if (!activeChapter) return;
    setLastAiUndo({ chapterId: activeChapter.id, prevContent: activeChapter.content });
    handleUpdateActiveChapter({ content });
    showToast(note || '已用草稿替换当前章正文（可一键撤回）');
  };

  const goalPercent = Math.min(100, Math.round((activeWordStats.total / wordGoal) * 100));

  const [studyRequest, setStudyRequest] = useState<{ id: string } | null>(null);
  const [jobRequest, setJobRequest] = useState<BackgroundJobState | null>(null);
  const handleResumeStudy = (id: string) => {
    setStudyRequest({ id });
    setAppView('research');
  };

  const handleBgJobNavigate = async (job: BackgroundJobState) => {
    if (job.kind === 'library') {
      setStudyRequest({ id: 'local-library' });
      setAppView('research');
      return;
    }
    if (job.kind === 'research') {
      setAppView('research');
      return;
    }
    if (job.kind === 'quick_play') {
      setAppView('quick_play');
      return;
    }
    if (job.projectId && !(await handleSelectProject(job.projectId))) return;
    setAppView('editor');
    setShowRight(true);
    setJobRequest({ ...job });
    if (job.kind === 'fine_write') {
      const id = job.chapterId;
      if (!id || !latestProjectRef.current?.chapters.some(c => c.id === id)) {
        showToast('目标章节已移除，请检查回收站');
        return;
      }
      mutateProject(prev => ({ ...prev, activeChapterId: id }));
      setRightTab('ai');
      setAiSubMode('beats');
      return;
    }
    if (job.kind === 'outline_plan' && latestProjectRef.current?.kind !== 'article') {
      setRightTab('beats');
      setOutlineTabRequestNonce((n) => n + 1);
      return;
    }
    setRightTab(
      job.kind === 'relations' || job.kind === 'state_timeline'
        ? 'world_hub'
        : 'outline_hub'
    );
  };

  const handleGenerateNextChapter = (targetId: string) => {
    const targetKind =
      projects.find((p) => p.id === targetId)?.kind ?? project?.kind ?? 'novel';
    void (async () => {
      if (project?.id !== targetId) {
        if (!(await handleSelectProject(targetId))) return;
      }
      setAppView('editor');
      setShowRight(true);
      setRightTab('ai');
      setPendingAiTrigger({
        nonce: Date.now(),
        action: 'continue',
        presetId: targetKind === 'fanfic' ? 'preset-fanfic-continue' : 'preset-novel-continue',
        continueMode: 'next_chapter',
        autoRun: false,
      });
    })();
  };

  const handleOpenProjectFromWorkbench = (id: string) => {
    void handleSelectProject(id).then((ok) => { if (ok) setAppView('editor'); });
  };

  const handleOpenWizardFromWorkbench = (resume: boolean) => {
    setWizardResumeDraft(resume);
    setWizardOpen(true);
  };

  const [recoveryMessage, setRecoveryMessage] = useState('');
  const exportRecoveryCopy = async () => {
    const draft = latestProjectRef.current;
    if (!draft || !window.inkforge) return;
    try {
      const result = await window.inkforge.exportFile({
        defaultFileName: draft.title + '-正文备份',
        format: 'txt',
        content: getOrderedChapters(draft).map((ch) => ch.title + '\n' + ch.content).join('\n\n'),
      });
      if (!result.canceled) setRecoveryMessage('已导出正文副本，作品仍需重新保存。');
    } catch (err) {
      setRecoveryMessage('导出失败：' + String(err));
    }
  };
  const saveDialog = (
    <ModalDialog open={saveDialogOpen} title="作品未能保存" width="sm"
      onClose={() => { setSaveDialogOpen(false); setRecoveryMessage(''); }}
      footer={<>
        <button className="btn-secondary" onClick={() => setSaveDialogOpen(false)}>返回编辑</button>
        <button className="btn-secondary" onClick={() => void exportRecoveryCopy()}>导出正文副本</button>
        <button className="btn-primary" disabled={saveState === 'saving'} onClick={handleShortcutSave}>
          {saveState === 'saving' ? '正在保存…' : '重新保存'}
        </button>
      </>}>
      <p>《{project?.title}》的修改仍保留在编辑器中。请检查磁盘空间和写入权限后重试。</p>
      <p style={{ overflowWrap: 'anywhere' }}>{saveError}</p>
      {recoveryMessage && <p role="status">{recoveryMessage}</p>}
    </ModalDialog>
  );

  const hasAiKey = aiSettings.profiles.some((p) => !profileNeedsKey(p));

  if (loading) {
    return (
      <div className="loading-screen">
        <Feather size={26} />
        <p>正在加载本地作品库…</p>
      </div>
    );
  }

  if (!project) {
    return (
      <div className="app-shell">
        <AppTopbar
          view={{ appView, setAppView }}
          project={{ project: null, onOpenProjectDialog: () => setProjectDialogOpen(true) }}
          file={{
            onImportAsChapter: handleImportAsChapter,
            onImportAsNewProject: () => {
              void handleImportAsNewProject();
            },
            onOpenExportDialog: () => setExportDialogOpen(true),
          }}
          ai={{ aiSettings, activeAiProfile, activeAiNeedsKey, onQuickSelectProfile: handleQuickSelectProfile, onOpenModelSettings: () => openSettingsCenter('models') }}
          settings={{ settingsOpen, onOpenSettings: () => openSettingsCenter(settingsTab) }}
          taskCenter={{
            open: taskCenterOpen,
            onToggle: () => setTaskCenterOpen((v) => !v),
            onClose: () => setTaskCenterOpen(false),
            badgeCount: taskCenterBadgeCount,
            onView: (job) => {
              handleBgJobNavigate(job);
              setTaskCenterOpen(false);
            },
            onResume: (job) => {
              getTaskMeta(job.key)?.resume?.();
            },
            onStop: cancelTask,
            onAck: acknowledgeTask,
            onDismiss: dismissTask,
          }}
          onOpenSnapshot={() => setSnapshotDialogOpen(true)}
        />
        <WorkbenchPage
          visible={appView === 'workbench'}
          projects={projects}
          activeProjectId={null}
          hasAiKey={hasAiKey}
          wizardDraftInfo={wizardDraftInfo}
          runningJobs={runningBgJobs}
          onOpenProject={handleOpenProjectFromWorkbench}
          onOpenWizard={handleOpenWizardFromWorkbench}
          onOpenBlankProject={() => setProjectDialogOpen(true)}
          onGoResearch={() => setAppView('research')}
          onGoQuickPlay={() => setAppView('quick_play')}
          onImportDraft={() => {
            void handleImportAsNewProject();
          }}
          onGenerateNextChapter={handleGenerateNextChapter}
          onOpenAllProjects={() => setProjectDialogOpen(true)}
          onOpenSettings={(tab) => openSettingsCenter(tab)}
          onViewJob={handleBgJobNavigate}
          onResumeStudy={handleResumeStudy}
        />
        <ResearchPage studyRequest={studyRequest} onStudyHandled={setStudyRequest} initialTabRequest={researchTabRequest} visible={appView === 'research'} settings={aiSettings}
          presets={promptPresets}
          defaultPromptsByAction={defaultPromptsByAction}
          globalWritingPref={globalWritingPref}
          onOpenPromptManager={() => openSettingsCenter('prompts')}
          onImportExtractedPack={handleImportExtractedPack}
          onShowToast={showToast}
          projects={projects}
          currentProjectId={null}
          currentChapterId={null}
          onApplyProjectPatch={applyBackgroundProjectPatch}
          configure={() => openSettingsCenter('models')}
          onSelectAnalysisProfile={async (profileId) => {
            if (!window.inkforge) return;
            const saved = await window.inkforge.saveAiSettings({
              ...aiSettings,
              analysisProfileId: profileId,
            });
            setAiSettings(saved);
            const chosen = saved.profiles.find((p) => p.id === profileId);
            if (chosen) showToast(`已切换分析模型：${chosen.name}`);
          }}
          launch={(seed) => {
            setResearchSeed(seed);
            setWizardResumeDraft(false);
            setWizardOpen(true);
          }}
          onTryInQuickPlay={(seed) => {
            setQuickPlaySeed(seed);
            setAppView('quick_play');
          }} />
        <QuickPlayPage
          visible={appView === 'quick_play'}
          aiSettings={aiSettings}
          aiNeedsKey={activeAiNeedsKey}
          fontSize={fontSize}
          fontStyle={fontStyle}
          onCycleFontSize={cycleFontSize}
          onToggleFontStyle={() => setFontStyle((s) => (s === 'serif' ? 'sans' : 'serif'))}
          onOpenModelSettings={() => openSettingsCenter('models')}
          onPromoteToProject={handlePromoteQuickPlayBook}
          onBackToEditor={() => setAppView('editor')}
          onShowToast={showToast}
          incomingSeed={quickPlaySeed}
          onSeedConsumed={() => setQuickPlaySeed(null)}
        />
        {saveDialog}
        <AppDialogs
          projectDialog={{
            open: projectDialogOpen,
            projects: projects,
            activeProjectId: null,
            wizardDraftInfo: wizardDraftInfo,
            onClose: () => setProjectDialogOpen(false),
            onSelectProject: handleSelectProject,
            onCreateProject: handleCreateProject,
            onDeleteProject: handleDeleteProject,
            onOpenWizard: (resume) => {
              setWizardResumeDraft(resume);
              setWizardOpen(true);
            },
            onDiscardWizardDraft: () => {
              clearWizardDraft();
              refreshWizardDraftInfo();
              showToast('已清除上次建书草稿');
            },
          }}
          bookWizard={{
            open: wizardOpen,
            initialIdea: researchSeed,
            resumeDraft: wizardResumeDraft,
            aiSettings: aiSettings,
            presets: promptPresets,
            defaultPromptsByAction: defaultPromptsByAction,
            globalWritingPref: globalWritingPref,
            onOpenPromptManager: () => openSettingsCenter('prompts'),
            onClose: () => {
              setWizardOpen(false);
              setResearchSeed(undefined);
            },
            onCommitProject: handleCommitWizardProject,
            onDraftChanged: refreshWizardDraftInfo,
            onShowToast: showToast,
          }}
          storyBible={{
            open: storyBibleOpen,
            initialTab: storyBibleTab,
            project: null,
            aiSettings: aiSettings,
            presets: promptPresets,
            onClose: () => setStoryBibleOpen(false),
            onSaveBibleAndFacts: handleSaveBibleAndFacts,
            onShowToast: showToast,
          }}
          exportDialog={{
            open: exportDialogOpen,
            project: null,
            activeChapter: null,
            onClose: () => setExportDialogOpen(false),
            onExport: handleExport,
          }}
          settingsCenter={{
            open: settingsOpen,
            activeTab: settingsTab,
            onSelectTab: setSettingsTab,
            onClose: () => setSettingsOpen(false),
            aiSettings: aiSettings,
            onSaveAiSettings: handleSaveAiSettings,
            project: null,
            activeChapter: null,
            onSaveStyleGuard: handleSaveStyleGuard,
            presets: promptPresets,
            defaultPromptsByAction: defaultPromptsByAction,
            onChangeDefaultPrompt: handleChangeDefaultPrompt,
            globalWritingPref: globalWritingPref,
            onChangeGlobalWritingPref: handleChangeGlobalWritingPref,
            onOpenNovelPromptExtractor: handleOpenNovelPromptExtractor,
            onSavePresets: handleSavePrompts,
            onResetDefaultPrompts: handleResetDefaultPrompts,
            theme: theme,
            onChangeTheme: setTheme,
            fontSize: fontSize,
            onChangeFontSize: setFontSize,
            fontStyle: fontStyle,
            onChangeFontStyle: setFontStyle,
            wordGoal: wordGoal,
            onChangeWordGoal: setWordGoal,
            userDataPath: appInfo?.userDataPath,
            onShowToast: showToast,
          }}
          snapshot={{
            open: snapshotDialogOpen,
            projectId: '',
            chapter: null,
            onClose: () => setSnapshotDialogOpen(false),
            onRestoreContent: handleRestoreSnapshot,
            onShowToast: showToast,
          }}
          trash={{
            open: trashDialogOpen,
            deletedChapters: [],
            onClose: () => setTrashDialogOpen(false),
            onRestore: handleRestoreDeletedChapter,
            onPermanentDelete: handlePermanentDeleteChapter,
            onEmptyTrash: handleEmptyTrash,
          }}
        />
        <CommandPalette
          open={searchOpen}
          projects={projects}
          project={null}
          onClose={() => setSearchOpen(false)}
          onOpenProject={handleOpenProjectFromSearch}
          onOpenChapter={handleOpenChapterFromSearch}
          onOpenWorldHub={handleOpenWorldHubFromSearch}
          onOpenOutlineHub={handleOpenOutlineHubFromSearch}
        />
        {toast && (
          <div
            className="toast"
            role="status"
            aria-live="polite"
            onClick={() => setToast(null)}
            title="点击立即关闭提示"
          >
            {toast.text}
          </div>
        )}
      </div>
    );
  }

  const isNovelLike = project.kind !== 'article';
  const defaultVolId = sortedVolumes[0]?.id ?? '';

  const editorCanvasNode = activeChapter ? (
    <div className="editor-canvas">
      <div className="editor-title-row">
        <input
          type="text"
          className="editor-title-input"
          value={activeChapter.title}
          onChange={(e) => handleUpdateActiveChapter({ title: e.target.value })}
          placeholder={isNovelLike ? '输入章节标题…' : '输入文章标题…'}
          aria-label="标题"
        />
        <button
          type="button"
          className="notes-toggle-btn"
          onClick={cycleFontSize}
          title="切换编辑器字号"
        >
          <Type size={13} />
          <span>{fontSize}px</span>
        </button>
        <button
          type="button"
          className="notes-toggle-btn"
          onClick={() => setFontStyle((s) => (s === 'serif' ? 'sans' : 'serif'))}
          title="切换字体风格（衬线宋体 / 无衬线雅黑）"
        >
          <span>{fontStyle === 'serif' ? '宋体' : '雅黑'}</span>
        </button>
        <button
          type="button"
          className={`notes-toggle-btn ${showChapterNotes ? 'active' : ''}`}
          onClick={() => setShowChapterNotes((v) => !v)}
        >
          <ListTree size={13} />
          <span>{isNovelLike ? '本章细纲' : '文章备注'}</span>
        </button>
        <button
          type="button"
          className={`notes-toggle-btn ${splitOpen ? 'active' : ''}`}
          onClick={toggleSplitView}
          title="左右分屏阅读：对照查看另一章（只读）"
        >
          <span>分屏</span>
        </button>
        <button
          type="button"
          className="notes-toggle-btn"
          onClick={handleOpenFindReplace}
          title="查找与整书替换 (Ctrl+H)"
        >
          <ReplaceAll size={13} />
          <span>替换</span>
        </button>
        <button
          type="button"
          className="notes-toggle-btn"
          onClick={() => setLogicReviewOpen(true)}
          title="写后逻辑审稿：对照前文与设定检查信息差、连续性硬伤并字数保真修复"
        >
          <ShieldCheck size={13} />
          <span>审稿</span>
        </button>
      </div>

      {showChapterNotes && (
        <div className="chapter-notes-box">
          <AutoResizeTextarea
            className="chapter-notes-input"
            minRows={3}
            maxHeight={220}
            expandTitle={isNovelLike ? '本章细纲编辑' : '文章备注编辑'}
            value={activeChapter.notes}
            onChange={(e) => handleUpdateActiveChapter({ notes: e.target.value })}
            placeholder={
              isNovelLike
                ? '记录本章剧情细纲、冲突点或续写指令草稿（随作品自动保存在本地）…'
                : '记录本文核心论点、结构提纲或参考要点…'
            }
          />
        </div>
      )}

      {editorSelection && (
        <SelectionToolbar
          anchorEl={editorRef.current}
          selectionEnd={editorSelection.end}
          visible={Boolean(editorSelection && activeChapter)}
          onAction={handleSelectionToolbarAction}
        />
      )}

      {lastAiUndo && lastAiUndo.chapterId === activeChapter.id && (
        <div className="editor-quick-bar">
          <span className="quick-bar-label">刚刚应用了 AI 写入</span>
          <span className="quick-bar-hint">Ctrl+K 搜索</span>
          <span className="quick-bar-hint">Ctrl+J 呼出 AI</span>
          <button
            type="button"
            className="btn-ghost-sm undo-ai-btn"
            onClick={handleUndoLastAiApply}
          >
            <Undo2 size={12} />
            <span>撤回上次 AI 写入</span>
          </button>
        </div>
      )}

      <textarea
        ref={editorRef}
        className={`editor-textarea font-${fontStyle}`}
        style={{ fontSize: `${fontSize}px` }}
        value={activeChapter.content}
        onChange={(e) => {
          editorCursorRef.current = e.target.selectionStart ?? 0;
          handleUpdateActiveChapter({ content: e.target.value });
          setCursorOffset(e.target.selectionEnd ?? e.target.value.length);
        }}
        onSelect={syncEditorSelection}
        onKeyUp={syncEditorSelection}
        onMouseUp={syncEditorSelection}
        placeholder="在此开始创作…（自动保存到本地硬盘，拖选任意段落可唤起划词润色/扩写）"
        spellCheck={false}
        aria-label="正文编辑器"
      />
    </div>
  ) : (
    <div className="empty-box">
      <p>当前作品还没有章节</p>
    </div>
  );


  return (
    <div className="app-shell">
      <AppTopbar
        view={{ appView, setAppView }}
        project={{ project, onOpenProjectDialog: () => setProjectDialogOpen(true) }}
        file={{ onImportAsChapter: handleImportAsChapter, onImportAsNewProject: () => { void handleImportAsNewProject(); }, onOpenExportDialog: () => setExportDialogOpen(true) }}
        ai={{ aiSettings, activeAiProfile, activeAiNeedsKey, onQuickSelectProfile: handleQuickSelectProfile, onOpenModelSettings: () => openSettingsCenter('models') }}
        settings={{ settingsOpen, onOpenSettings: () => openSettingsCenter(settingsTab) }}
        taskCenter={{
          open: taskCenterOpen,
          onToggle: () => setTaskCenterOpen((v) => !v),
          onClose: () => setTaskCenterOpen(false),
          badgeCount: taskCenterBadgeCount,
          onView: (job) => {
            handleBgJobNavigate(job);
            setTaskCenterOpen(false);
          },
          onResume: (job) => {
            getTaskMeta(job.key)?.resume?.();
          },
          onStop: cancelTask,
          onAck: acknowledgeTask,
          onDismiss: dismissTask,
        }}
        onOpenSnapshot={() => setSnapshotDialogOpen(true)}
      />

      <ResearchPage studyRequest={studyRequest} onStudyHandled={setStudyRequest} initialTabRequest={researchTabRequest} visible={appView === 'research'} settings={aiSettings}
        presets={promptPresets}
        defaultPromptsByAction={defaultPromptsByAction}
        globalWritingPref={globalWritingPref}
        onOpenPromptManager={() => openSettingsCenter('prompts')}
        onImportExtractedPack={handleImportExtractedPack}
        onShowToast={showToast}
        projects={projects}
        currentProjectId={project.id}
        currentChapterId={activeChapter?.id ?? null}
        onApplyProjectPatch={applyBackgroundProjectPatch}
        configure={() => openSettingsCenter('models')}
        onSelectAnalysisProfile={async (profileId) => {
          if (!window.inkforge) return;
          const saved = await window.inkforge.saveAiSettings({
            ...aiSettings,
            analysisProfileId: profileId,
          });
          setAiSettings(saved);
          const chosen = saved.profiles.find((p) => p.id === profileId);
          if (chosen) {
            showToast(`已切换分析模型：${chosen.name}`);
          }
        }}
        launch={(seed) => {
          setResearchSeed(seed);
          setWizardResumeDraft(false);
          setWizardOpen(true);
        }}
        onTryInQuickPlay={(seed) => {
          setQuickPlaySeed(seed);
          setAppView('quick_play');
        }} />
      <QuickPlayPage
        visible={appView === 'quick_play'}
        aiSettings={aiSettings}
        aiNeedsKey={activeAiNeedsKey}
        fontSize={fontSize}
        fontStyle={fontStyle}
        onCycleFontSize={cycleFontSize}
        onToggleFontStyle={() => setFontStyle((s) => (s === 'serif' ? 'sans' : 'serif'))}
        onOpenModelSettings={() => openSettingsCenter('models')}
        onPromoteToProject={handlePromoteQuickPlayBook}
        onBackToEditor={() => setAppView('editor')}
        onShowToast={showToast}
        incomingSeed={quickPlaySeed}
        onSeedConsumed={() => setQuickPlaySeed(null)}
      />
      <WorkbenchPage
        visible={appView === 'workbench'}
        projects={projects}
        activeProjectId={project.id}
        hasAiKey={hasAiKey}
        wizardDraftInfo={wizardDraftInfo}
        runningJobs={runningBgJobs}
        onOpenProject={handleOpenProjectFromWorkbench}
        onOpenWizard={handleOpenWizardFromWorkbench}
        onOpenBlankProject={() => setProjectDialogOpen(true)}
        onGoResearch={() => setAppView('research')}
        onGoQuickPlay={() => setAppView('quick_play')}
        onImportDraft={() => {
          void handleImportAsNewProject();
        }}
        onGenerateNextChapter={handleGenerateNextChapter}
        onOpenAllProjects={() => setProjectDialogOpen(true)}
        onOpenSettings={(tab) => openSettingsCenter(tab)}
        onViewJob={handleBgJobNavigate}
        onResumeStudy={handleResumeStudy}
      />

      <div
        className="workspace"
        style={appView === 'editor' ? undefined : { display: 'none' }}
      >
        {showLeft && (
          <aside className="sidebar sidebar-left" aria-label="目录导航">
            <div className="sidebar-header">
              <span className="sidebar-title">
                {isNovelLike ? '卷章目录' : '文章列表'}
              </span>
              <div className="sidebar-header-actions">
                {isNovelLike && (
                  <button
                    type="button"
                    className="icon-btn-xs"
                    onClick={() => {
                      setStoryBibleTab('profile');
                      setStoryBibleOpen(true);
                    }}
                    title="打开作品设定工作台（档案 / 分卷阶段 / 人物腔调 / 状态台账）"
                    aria-label="作品设定工作台"
                  >
                    <BookOpen size={14} />
                  </button>
                )}
                {isNovelLike && (
                  <button
                    type="button"
                    className="icon-btn-xs"
                    onClick={handleAddVolume}
                    title="新建分卷"
                    aria-label="新建分卷"
                  >
                    <FolderPlus size={14} />
                  </button>
                )}
                <button
                  type="button"
                  className="icon-btn-xs"
                  onClick={() => handleAddChapter(activeChapter?.volumeId ?? defaultVolId)}
                  title={isNovelLike ? '新建章节' : '新建文章'}
                  aria-label={isNovelLike ? '新建章节' : '新建文章'}
                >
                  <FilePlus2 size={14} />
                </button>
                <span className="sidebar-header-sep" aria-hidden="true" />
                <button
                  type="button"
                  className="icon-btn-xs"
                  onClick={() => setShowLeft(false)}
                  title="收起左栏"
                  aria-label="收起左栏"
                >
                  <PanelLeftClose size={14} />
                </button>
              </div>
            </div>

            {isNovelLike && (() => {
              const plans = project.bookBible?.chapterPlans ?? {};
              const remainingPlanned = project.chapters.filter((ch) => {
                const words = countTextWords(ch.content).total;
                const plan = plans[ch.id];
                return words < 200 && Boolean(plan?.summary || ch.summary);
              }).length;
              const hasAnyPlan = Object.keys(plans).length > 0;
              if (!hasAnyPlan && remainingPlanned === 0) return null;
              return (
                <div className={`plan-buffer-bar ${remainingPlanned === 0 ? 'is-empty' : ''}`}>
                  <span>
                    {remainingPlanned > 0
                      ? `剩余已规划待写章纲：${remainingPlanned} 章`
                      : '已规划章纲已写完'}
                  </span>
                  <button
                    type="button"
                    className="plan-buffer-btn"
                    onClick={() => {
                      setShowRight(true);
                      setRightTab('beats');
                      setBatchModalRequestNonce((n) => n + 1);
                    }}
                  >
                    {remainingPlanned === 0 ? '续写下批章纲' : '+续批'}
                  </button>
                </div>
              );
            })()}

            <div className="sidebar-body">
              {isNovelLike ? (
                <div className="volumes-stack">
                  {sortedVolumes.map((vol) => {
                    const volChapters = project.chapters
                      .filter((c) => c.volumeId === vol.id)
                      .sort((a, b) => a.order - b.order);
                    const isEditing = editingVolumeId === vol.id;

                    return (
                      <div key={vol.id} className="volume-group">
                        <div className="volume-header">
                          <button
                            type="button"
                            className="volume-toggle"
                            onClick={() => handleToggleVolume(vol.id)}
                          >
                            {vol.collapsed ? (
                              <ChevronRight size={13} />
                            ) : (
                              <ChevronDown size={13} />
                            )}
                            <FolderOpen size={13} />
                            {isEditing ? (
                              <input
                                type="text"
                                className="inline-rename-input"
                                value={editingVolumeTitle}
                                autoFocus
                                onClick={(e) => e.stopPropagation()}
                                onChange={(e) => setEditingVolumeTitle(e.target.value)}
                                onBlur={() => handleCommitVolumeRename(vol.id)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleCommitVolumeRename(vol.id);
                                  if (e.key === 'Escape') setEditingVolumeId(null);
                                }}
                              />
                            ) : (
                              <span className="volume-name">{vol.title}</span>
                            )}
                          </button>

                          <div className="volume-actions">
                            <button
                              type="button"
                              className="icon-btn-xs"
                              title="在此卷新建章节"
                              onClick={() => handleAddChapter(vol.id)}
                            >
                              <FilePlus2 size={12} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn-xs"
                              title="重命名分卷"
                              onClick={() => {
                                setEditingVolumeId(vol.id);
                                setEditingVolumeTitle(vol.title);
                              }}
                            >
                              <Pencil size={12} />
                            </button>
                            {sortedVolumes.length > 1 && (
                              <button
                                type="button"
                                className="icon-btn-xs"
                                title="删除分卷"
                                onClick={() => handleDeleteVolume(vol.id)}
                              >
                                <Trash2 size={12} />
                              </button>
                            )}
                          </div>
                        </div>

                        {!vol.collapsed && (
                          <ul className="doc-list">
                            {volChapters.map((ch, idx) => {
                              const wordCnt = countTextWords(ch.content).total;
                              const chPlan = project.bookBible?.chapterPlans?.[ch.id];
                              const statusBadge =
                                wordCnt >= 200
                                  ? { cls: 'written', label: '已成稿' }
                                  : chPlan && chPlan.beats.length > 0
                                    ? { cls: 'beats', label: '有细纲' }
                                    : chPlan?.summary || ch.summary
                                      ? { cls: 'planned', label: '有章纲' }
                                      : { cls: 'blank', label: '空白' };
                              return (
                              <li key={ch.id} className="doc-row">
                                <button
                                  type="button"
                                  className={`doc-item ${ch.id === activeChapter?.id ? 'active' : ''}`}
                                  onClick={() => handleOpenChapter(ch.id)}
                                >
                                  <span className="doc-item-title">{ch.title}</span>
                                  <span className={`doc-status-badge status-${statusBadge.cls}`}>
                                    {statusBadge.label}
                                  </span>
                                  <span className="doc-item-count">{wordCnt}</span>
                                </button>
                                <div className="doc-row-actions">
                                  <button
                                    type="button"
                                    className="icon-btn-xs"
                                    title="上移"
                                    disabled={idx === 0}
                                    onClick={() => handleMoveChapter(ch.id, -1)}
                                  >
                                    <ArrowUp size={11} />
                                  </button>
                                  <button
                                    type="button"
                                    className="icon-btn-xs"
                                    title="下移"
                                    disabled={idx === volChapters.length - 1}
                                    onClick={() => handleMoveChapter(ch.id, 1)}
                                  >
                                    <ArrowDown size={11} />
                                  </button>
                                  <button
                                    type="button"
                                    className="icon-btn-xs"
                                    title="删除章节"
                                    onClick={() => handleDeleteChapter(ch.id)}
                                  >
                                    <Trash2 size={11} />
                                  </button>
                                </div>
                              </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <ul className="doc-list">
                  {[...project.chapters]
                    .sort((a, b) => a.order - b.order)
                    .map((ch, idx, arr) => (
                      <li key={ch.id} className="doc-row">
                        <button
                          type="button"
                          className={`doc-item ${ch.id === activeChapter?.id ? 'active' : ''}`}
                          onClick={() => handleOpenChapter(ch.id)}
                        >
                          <span className="doc-item-title">{ch.title}</span>
                          <span className="doc-item-count">
                            {countTextWords(ch.content).total}
                          </span>
                        </button>
                        <div className="doc-row-actions">
                          <button
                            type="button"
                            className="icon-btn-xs"
                            title="上移"
                            disabled={idx === 0}
                            onClick={() => handleMoveChapter(ch.id, -1)}
                          >
                            <ArrowUp size={11} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn-xs"
                            title="下移"
                            disabled={idx === arr.length - 1}
                            onClick={() => handleMoveChapter(ch.id, 1)}
                          >
                            <ArrowDown size={11} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn-xs"
                            title="删除文章"
                            onClick={() => handleDeleteChapter(ch.id)}
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                      </li>
                    ))}
                </ul>
              )}
            </div>

            <div className="sidebar-footer">
              <div className="footer-stats">
                <span>共 {project.chapters.length} 篇/章</span>
                <span>总计 {totalBookWords.toLocaleString()} 字</span>
              </div>
              <button
                type="button"
                className={`trash-footer-btn ${(project.deletedChapters?.length ?? 0) > 0 ? 'has-items' : ''}`}
                onClick={() => setTrashDialogOpen(true)}
                title="查看已删除章节并一键恢复"
              >
                <Trash2 size={12} />
                <span>回收站 ({project.deletedChapters?.length ?? 0})</span>
              </button>
            </div>
          </aside>
        )}

        <main
          className="editor-pane"
          onScroll={(e) => {
            const el = editorRef.current;
            editorScrollRef.current = {
              scrollTop: el?.scrollTop ?? 0,
              paneScrollTop: e.currentTarget.scrollTop,
            };
          }}
        >
          {(!showLeft || !showRight) && <div className="editor-topline">
            <span className="editor-topline-slot">
              {!showLeft && (
                <button
                  type="button"
                  className="pane-reopen-btn left"
                  onClick={() => setShowLeft(true)}
                  title="展开左栏"
                  aria-label="展开左栏"
                >
                  <PanelLeftOpen size={14} />
                </button>
              )}
            </span>
            <span className="editor-topline-slot">
              {!showRight && (
                <button
                  type="button"
                  className="pane-reopen-btn right"
                  onClick={() => setShowRight(true)}
                  title="展开右栏"
                  aria-label="展开右栏"
                >
                  <PanelRightOpen size={14} />
                </button>
              )}
            </span>
          </div>}
          {activeChapter && splitOpen ? (
            <div className="editor-split">
              <div className="editor-split-left">
                <div className="editor-split-left-head">
                  <select
                    className="editor-split-select"
                    value={splitChapter?.id ?? ''}
                    onChange={(e) => setSplitChapterId(e.target.value)}
                    aria-label="选择对照章节"
                  >
                    {orderedChapters.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        {ch.title}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="notes-toggle-btn"
                    onClick={() => setSplitChapterId(null)}
                  >
                    <span>关闭</span>
                  </button>
                </div>
                <pre
                  className={`editor-readonly font-${fontStyle}`}
                  style={{ fontSize: `${fontSize}px` }}
                >
                  {splitChapter?.content ?? ''}
                </pre>
              </div>
              {editorCanvasNode}
            </div>
          ) : (
            editorCanvasNode
          )}
        </main>

        <aside
          className={`sidebar sidebar-right ${showRight ? '' : 'is-collapsed-pane'}`}
          aria-label="AI 助手与大纲设定面板"
        >
          <div className="panel-tabs" role="tablist">
            <button
              type="button"
              className="icon-btn-xs panel-collapse-btn"
              onClick={() => setShowRight(false)}
              title="收起右栏"
              aria-label="收起右栏"
            >
              <PanelRightClose size={14} />
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={rightTab === 'ai'}
              className={`panel-tab ${rightTab === 'ai' ? 'active' : ''}`}
              onClick={() => setRightTab('ai')}
              title="快捷续写、扩写、改写与按纲精写（融合本章写作与 AI 创作）"
            >
              <Sparkles size={13} />
              <span>AI 创作</span>
              {(aiWritingBusyLabel ||
                runningBgJobs.some(
                  (j) => j.projectId === project.id && j.kind === 'fine_write'
                )) && (
                <span className="busy-pulse-dot" title={aiWritingBusyLabel || '按纲精写运行中'} />
              )}
            </button>

            {isNovelLike && (
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'beats'}
                className={`panel-tab ${rightTab === 'beats' ? 'active' : ''}`}
                onClick={() => setRightTab('beats')}
                title="规划后续分章大纲、批量入目录，一键送入 AI 创作"
              >
                <ListChecks size={13} />
                <span>章节规划</span>
                {runningBgJobs.some(
                  (j) => j.projectId === project.id && j.kind === 'outline_plan'
                ) ? (
                  <span className="busy-pulse-dot" title="后台规划大纲中" />
                ) : (
                  project.outline.filter((b) => b.status !== 'written').length > 0 && (
                    <span className="tab-count">
                      {project.outline.filter((b) => b.status !== 'written').length}
                    </span>
                  )
                )}
              </button>
            )}

            <button
              type="button"
              role="tab"
              aria-selected={rightTab === 'outline_hub'}
              className={`panel-tab ${rightTab === 'outline_hub' ? 'active' : ''}`}
              onClick={() => setRightTab('outline_hub')}
              title="总纲、分卷、剧情线与参考作品：管理正在写的这本书"
            >
              <BookMarked size={13} />
              <span>{isNovelLike ? '故事大纲' : '参考大纲'}</span>
              {runningBgJobs.some(
                (j) =>
                  j.projectId === project.id &&
                  (j.kind === 'full_analyze' || j.kind === 'story_arcs')
              ) && <span className="busy-pulse-dot" title="后台任务运行中" />}
            </button>

            {isNovelLike && (
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'world_hub'}
                className={`panel-tab ${rightTab === 'world_hub' ? 'active' : ''}`}
                onClick={() => setRightTab('world_hub')}
                title="人物、关系、设定、伏笔与状态时间线"
              >
                <Users size={13} />
                <span>世界记忆</span>
                {runningBgJobs.some(
                  (j) =>
                    j.projectId === project.id &&
                    (j.kind === 'relations' || j.kind === 'state_timeline')
                ) ? (
                  <span className="busy-pulse-dot" title="后台提炼中" />
                ) : (
                  project.lore.length + project.foreshadows.length > 0 && (
                    <span className="tab-count">
                      {project.lore.length + project.foreshadows.length}
                    </span>
                  )
                )}
              </button>
            )}
          </div>

          <div
            className={`sidebar-body right-panel-body ${
              rightTab === 'ai' || rightTab === 'beats' ? 'is-ai-scroll' : 'is-hub-shell'
            }`}
          >
            <div className={`tab-keepalive-pane ${rightTab === 'ai' ? 'is-visible' : ''}`}>
              <div className="ai-merged-shell">
                {isNovelLike && (
                  <div className="subtab-bar subtab-2 ai-mode-switcher">
                    <button
                      type="button"
                      className={`subtab-btn ${aiSubMode === 'quick' ? 'active' : ''}`}
                      onClick={() => setAiSubMode('quick')}
                    >
                      <Sparkles size={12} />
                      <span>快捷续写</span>
                    </button>
                    <button
                      type="button"
                      className={`subtab-btn ${aiSubMode === 'beats' ? 'active' : ''}`}
                      onClick={() => setAiSubMode('beats')}
                    >
                      <ListChecks size={12} />
                      <span>按纲精写</span>
                      {runningBgJobs.some(
                        (j) => j.projectId === project.id && j.kind === 'fine_write'
                      ) && <span className="busy-pulse-dot" title="按纲精写运行中" />}
                    </button>
                  </div>
                )}

                <div
                  className={`tab-keepalive-pane ${
                    !isNovelLike || aiSubMode === 'quick' ? 'is-visible' : ''
                  }`}
                >
                  <AiStreamPanel
                    key={project.id}
                    project={project}
                    chapter={activeChapter}
                    aiSettings={aiSettings}
                    presets={promptPresets}
                    defaultPromptsByAction={defaultPromptsByAction}
                    globalWritingPref={globalWritingPref}
                    selection={editorSelection}
                    cursorOffset={cursorOffset}
                    pendingTrigger={pendingAiTrigger}
                    onSelectActiveProfile={handleQuickSelectProfile}
                    onOpenModelSettings={() => openSettingsCenter('models')}
                    onOpenPromptManager={() => openSettingsCenter('prompts')}
                    onOpenStyleGuard={() => openSettingsCenter('writing')}
                    onApplyAppend={handleInsertGeneratedText}
                    onApplyAtCursor={handleInsertAtCursor}
                    onApplyAsNewChapter={handleApplyAsNewChapter}
                    onApplyReplaceSelection={handleReplaceSelection}
                    onApplyReplaceChapter={handleApplyReplaceChapter}
                    onApplyToChapterNotes={handleApplyToChapterNotes}
                    onBusyChange={setAiWritingBusyLabel}
                    onConsumeOnceRules={handleConsumeOnceRules}
                    focusInstructionNonce={aiFocusNonce}
                  />
                </div>

                {isNovelLike && (
                  <div
                    className={`tab-keepalive-pane ${aiSubMode === 'beats' ? 'is-visible' : ''}`}
                  >
                    <ChapterBeatsPanel
                      mode="chapter_only"
                      key={`${project.id}:beats`}
                      project={project}
                      chapter={activeChapter}
                      aiSettings={aiSettings}
                      presets={promptPresets}
                      defaultPromptsByAction={defaultPromptsByAction}
                      globalWritingPref={globalWritingPref}
                      onOpenPromptManager={() => openSettingsCenter('prompts')}
                      batchModalRequestNonce={batchModalRequestNonce}
                      outlineTabRequestNonce={outlineTabRequestNonce}
                      onUpdateBible={handleUpdateBookBible}
                      onUpdateOutline={handleUpdateOutline}
                      onApplyBackgroundPatch={applyBackgroundProjectPatch}
                      onAppendStoryFacts={handleAppendStoryFacts}
                      onAppendBatchChapters={handleAppendBatchChapters}
                      onOpenBeatInBeats={handleOpenBeatInBeats}
                      onWriteFromBeat={handleWriteFromBeat}
                      chapterRequest={
                        jobRequest?.kind === 'fine_write' && jobRequest.projectId === project.id
                          ? jobRequest
                          : null
                      }
                      onEditDraft={(content) =>
                        mutateProject((prev) => ({
                          ...prev,
                          chapters: prev.chapters.map((c) =>
                            c.id === activeChapter?.id && c.beatsDraft
                              ? { ...c, beatsDraft: { ...c.beatsDraft, content } }
                              : c
                          ),
                        }))
                      }
                      onApplyDraftToChapter={handleApplyBeatsDraftToChapter}
                      onOpenStoryBible={(t) => {
                        setStoryBibleTab(t ?? 'profile');
                        setStoryBibleOpen(true);
                      }}
                      onShowToast={showToast}
                    />
                  </div>
                )}
              </div>
            </div>

            {isNovelLike && (
              <div className={`tab-keepalive-pane ${rightTab === 'beats' ? 'is-visible' : ''}`}>
                <ChapterBeatsPanel
                  mode="outline_only"
                  key={`${project.id}:outline`}
                  project={project}
                  chapter={activeChapter}
                  aiSettings={aiSettings}
                  presets={promptPresets}
                  defaultPromptsByAction={defaultPromptsByAction}
                  globalWritingPref={globalWritingPref}
                  onOpenPromptManager={() => openSettingsCenter('prompts')}
                  batchModalRequestNonce={batchModalRequestNonce}
                  outlineTabRequestNonce={outlineTabRequestNonce}
                  onUpdateBible={handleUpdateBookBible}
                  onUpdateOutline={handleUpdateOutline}
                  onApplyBackgroundPatch={applyBackgroundProjectPatch}
                  onAppendStoryFacts={handleAppendStoryFacts}
                  onAppendBatchChapters={handleAppendBatchChapters}
                  onOpenBeatInBeats={handleOpenBeatInBeats}
                  onWriteFromBeat={handleWriteFromBeat}
                  chapterRequest={null}
                  onEditDraft={() => undefined}
                  onApplyDraftToChapter={handleApplyBeatsDraftToChapter}
                  onOpenStoryBible={(t) => {
                    setStoryBibleTab(t ?? 'profile');
                    setStoryBibleOpen(true);
                  }}
                  onShowToast={showToast}
                />
              </div>
            )}

            <div
              className={`tab-keepalive-pane ${rightTab === 'outline_hub' ? 'is-visible' : ''}`}
            >
              <BookOutlineHub
                jobRequest={jobRequest?.projectId === project.id ? jobRequest : null}
                key={project.id}
                project={project}
                activeChapterId={activeChapter?.id}
                aiSettings={aiSettings}
                onAddReference={handleAddReference}
                onUpdateReference={handleUpdateReference}
                onDeleteReference={handleDeleteReference}
                onImportReferenceFile={handleImportAsReference}
                onSplitImportChapters={handleSplitImportChapters}
                onUpdateStoryBrief={handleUpdateStoryBrief}
                onUpdateOutline={handleUpdateOutline}
                onUpdateStoryArcs={handleUpdateStoryArcs}
                onUpdateGuidanceRules={handleUpdateGuidanceRules}
                onApplyBackgroundPatch={applyBackgroundProjectPatch}
                onApplyCalibratedProject={handleApplyCalibratedProject}
                onWriteFromBeat={handleWriteFromBeat}
                onSelectChapter={handleOpenChapter}
                onJumpToWorldHub={() => setRightTab('world_hub')}
                onJumpToBeatsOutline={
                  isNovelLike
                    ? () => {
                        setRightTab('beats');
                        setOutlineTabRequestNonce((n) => n + 1);
                      }
                    : undefined
                }
                onShowToast={showToast}
              />
            </div>

            {isNovelLike && (
              <div
                className={`tab-keepalive-pane ${rightTab === 'world_hub' ? 'is-visible' : ''}`}
              >
                <WorldMemoryHub
                  jobRequest={jobRequest?.projectId === project.id ? jobRequest : null}
                  key={project.id}
                  project={project}
                  activeChapter={activeChapter}
                  aiSettings={aiSettings}
                  onAddLore={handleAddLore}
                  onUpdateLore={handleUpdateLore}
                  onDeleteLore={handleDeleteLore}
                  onUpdateRelations={handleUpdateRelations}
                  onUpdateStateTimeline={handleUpdateStateTimeline}
                  onAddForeshadow={handleAddForeshadow}
                  onUpdateForeshadow={handleUpdateForeshadow}
                  onDeleteForeshadow={handleDeleteForeshadow}
                  onUpdateChapterSummary={handleUpdateChapterSummary}
                  onSelectChapter={handleOpenChapter}
                  onApplyBackgroundPatch={applyBackgroundProjectPatch}
                  onApplyCalibratedProject={handleApplyCalibratedProject}
                  onShowToast={showToast}
                />
              </div>
            )}
          </div>
        </aside>
      </div>

      <EditorStatusBar
        visible={appView === 'editor'}
        saveState={saveState}
        lastSavedAt={lastSavedAt}
        activeWordStats={activeWordStats}
        totalBookWords={totalBookWords}
        wordGoal={wordGoal}
        goalPercent={goalPercent}
        onCycleWordGoal={cycleWordGoal}
        appInfo={appInfo}
        saveError={saveError}
        onRetrySave={handleShortcutSave}
        todayWords={todayWords}
        isFocusMode={isFocusMode}
        onToggleFocus={toggleFocusMode}
      />

      {saveDialog}
      <AppDialogs
        projectDialog={{
          open: projectDialogOpen,
          projects: projects,
          activeProjectId: project.id,
          wizardDraftInfo: wizardDraftInfo,
          onClose: () => setProjectDialogOpen(false),
          onSelectProject: handleSelectProject,
          onCreateProject: handleCreateProject,
          onDeleteProject: handleDeleteProject,
          onOpenWizard: (resume) => {
            setWizardResumeDraft(resume);
            setWizardOpen(true);
          },
          onDiscardWizardDraft: () => {
            clearWizardDraft();
            refreshWizardDraftInfo();
            showToast('已清除上次建书草稿');
          },
        }}
        bookWizard={{
          open: wizardOpen,
          initialIdea: researchSeed,
          resumeDraft: wizardResumeDraft,
          aiSettings: aiSettings,
          presets: promptPresets,
          defaultPromptsByAction: defaultPromptsByAction,
          globalWritingPref: globalWritingPref,
          onOpenPromptManager: () => openSettingsCenter('prompts'),
          onClose: () => {
            setWizardOpen(false);
            setResearchSeed(undefined);
          },
          onCommitProject: handleCommitWizardProject,
          onDraftChanged: refreshWizardDraftInfo,
          onShowToast: showToast,
        }}
        storyBible={{
          open: storyBibleOpen,
          initialTab: storyBibleTab,
          project: project,
          aiSettings: aiSettings,
          presets: promptPresets,
          onClose: () => setStoryBibleOpen(false),
          onSaveBibleAndFacts: handleSaveBibleAndFacts,
          onShowToast: showToast,
        }}
        exportDialog={{
          open: exportDialogOpen,
          project: project,
          activeChapter: activeChapter,
          onClose: () => setExportDialogOpen(false),
          onExport: handleExport,
        }}
        settingsCenter={{
          open: settingsOpen,
          activeTab: settingsTab,
          onSelectTab: setSettingsTab,
          onClose: () => setSettingsOpen(false),
          aiSettings: aiSettings,
          onSaveAiSettings: handleSaveAiSettings,
          project: project,
          activeChapter: activeChapter,
          onSaveStyleGuard: handleSaveStyleGuard,
          presets: promptPresets,
          defaultPromptsByAction: defaultPromptsByAction,
          onChangeDefaultPrompt: handleChangeDefaultPrompt,
          globalWritingPref: globalWritingPref,
          onChangeGlobalWritingPref: handleChangeGlobalWritingPref,
          onOpenNovelPromptExtractor: handleOpenNovelPromptExtractor,
          onSavePresets: handleSavePrompts,
          onResetDefaultPrompts: handleResetDefaultPrompts,
          theme: theme,
          onChangeTheme: setTheme,
          fontSize: fontSize,
          onChangeFontSize: setFontSize,
          fontStyle: fontStyle,
          onChangeFontStyle: setFontStyle,
          wordGoal: wordGoal,
          onChangeWordGoal: setWordGoal,
          userDataPath: appInfo?.userDataPath,
          onShowToast: showToast,
        }}
        snapshot={{
          open: snapshotDialogOpen,
          projectId: project.id,
          chapter: activeChapter,
          onClose: () => setSnapshotDialogOpen(false),
          onRestoreContent: handleRestoreSnapshot,
          onShowToast: showToast,
        }}
        findReplace={{
          open: findReplaceOpen,
          project: project,
          activeChapter: activeChapter,
          onClose: () => setFindReplaceOpen(false),
          onApplyProject: handleApplyCalibratedProject,
          onSelectChapter: handleOpenChapter,
          onShowToast: showToast,
        }}
        logicReview={{
          open: logicReviewOpen,
          project: project,
          chapter: activeChapter,
          aiSettings: aiSettings,
          onClose: () => setLogicReviewOpen(false),
          onApplyRevised: handleApplyReplaceChapter,
          onShowToast: showToast,
        }}
        trash={{
          open: trashDialogOpen,
          deletedChapters: project.deletedChapters ?? [],
          onClose: () => setTrashDialogOpen(false),
          onRestore: handleRestoreDeletedChapter,
          onPermanentDelete: handlePermanentDeleteChapter,
          onEmptyTrash: handleEmptyTrash,
        }}
      />

      <CommandPalette
        open={searchOpen}
        projects={projects}
        project={project}
        onClose={() => setSearchOpen(false)}
        onOpenProject={handleOpenProjectFromSearch}
        onOpenChapter={handleOpenChapterFromSearch}
        onOpenWorldHub={handleOpenWorldHubFromSearch}
        onOpenOutlineHub={handleOpenOutlineHubFromSearch}
      />

      {toast && (
        <div
          className="toast"
          role="status"
          aria-live="polite"
          onClick={() => setToast(null)}
          title="点击立即关闭提示"
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
