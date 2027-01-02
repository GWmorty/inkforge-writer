import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  BookOpenCheck,
  ChevronDown,
  ChevronRight,
  Cpu,
  Eraser,
  Eye,
  FileEdit,
  FilePlus2,
  ListPlus,
  PlusCircle,
  RefreshCw,
  Replace,
  Send,
  Settings,
  SlidersHorizontal,
  Square,
  Trash2,
  Undo2,
} from 'lucide-react';
import {
  getProviderPreset,
  type AiSettings,
  type ChatMessage,
  type DeslopReport,
  type ModelProfile,
  type TaskRole,
} from '../types/ai';
import {
  countTextWords,
  type AiDraft,
  type Chapter,
  type OutlineBeat,
  type ProjectData,
} from '../types/models';
import {
  WRITING_ACTION_LABELS,
  type PromptPreset,
  type WritingActionKind,
} from '../types/prompts';
import {
  buildGlobalPreferenceBlock,
  getPromptFlowCategory,
  type DefaultPromptsByAction,
  type GlobalWritingPreference,
} from '../utils/promptIO';
import {
  buildDeslopParagraphPolishMessages,
  resolveStyleGuard,
} from '../utils/antiAiStyle';
import {
  detectMaxChapterNumberInText,
  detectProjectLatestChapterNumber,
  extractGeneratedTitleAndBody,
  sanitizeChapterTitle,
} from '../utils/bookAnalyzer';
import {
  buildWritingMessages,
  getOrderedChapters,
  type ContinueProgressionMode,
} from '../utils/promptBuilder';
import { runAiStreamOnce } from '../utils/streamRunner';
import { describeTaskProfile, resolveTaskProfile } from '../utils/taskProfiles';
import {
  checkDeslopText,
  deslopLevelFromReport,
  deslopRuleLabel,
  deslopSeverityLabel,
  normalizeDeslopText,
} from '../utils/deslopClient';
import { readLocalPref } from '../utils/appHelpers';
import { AutoResizeTextarea } from './AutoResizeTextarea';

export interface EditorSelection {
  start: number;
  end: number;
  text: string;
}

export interface PendingAiTrigger {
  nonce: number;
  action: WritingActionKind;
  presetId?: string;
  instruction?: string;
  continueMode?: ContinueProgressionMode;
  outlineBeatId?: string;
  autoRun?: boolean;
}

interface AiStreamPanelProps {
  project: ProjectData;
  chapter: Chapter | null;
  aiSettings: AiSettings;
  presets: PromptPreset[];
  defaultPromptsByAction?: DefaultPromptsByAction;
  globalWritingPref?: GlobalWritingPreference;
  selection: EditorSelection | null;
  cursorOffset: number;
  pendingTrigger: PendingAiTrigger | null;
  onSelectActiveProfile: (profileId: string) => void;
  onOpenModelSettings: () => void;
  onOpenPromptManager: () => void;
  onOpenStyleGuard: () => void;
  onApplyAppend: (text: string) => void;
  onApplyAtCursor: (text: string) => void;
  onApplyAsNewChapter: (title: string, content: string, beatId?: string, chapterNum?: number) => void;
  onApplyReplaceSelection: (start: number, end: number, text: string) => void;
  onApplyReplaceChapter: (content: string, note: string) => void;
  onApplyToChapterNotes: (text: string) => void;
  onBusyChange?: (label: string | null) => void;
  onConsumeOnceRules?: () => void;
  focusInstructionNonce?: number;
}

const ACTION_TABS: WritingActionKind[] = [
  'continue',
  'expand',
  'rewrite',
  'outline',
  'custom',
];

const TERMINAL_PUNCT_RE = /[。！？!?…—」』”’》）】\]）]$/;
const TRAILING_OPEN_RE = /[，、：:,;；“‘「『（(\-]$/;

interface AiPanelPrefs {
  action: WritingActionKind;
  continueMode: ContinueProgressionMode;
  targetWords: number;
  contextLimit: number;
  includeReferences: boolean;
  includeLore: boolean;
  includeRag: boolean;
  includeAntiAi: boolean;
}

function loadAiPanelPrefs(projectId: string): Partial<AiPanelPrefs> | null {
  const raw = readLocalPref<Partial<AiPanelPrefs> | null>(
    `inkforge.aiPanel.prefs.${projectId}`,
    null
  );
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  return raw;
}

function isLikelyCutOff(text: string, finishReason?: string): boolean {
  const trimmed = text.trimEnd();
  if (trimmed.length < 120) return false;
  if (finishReason === 'length') return true;
  if (TRAILING_OPEN_RE.test(trimmed)) return true;

  // Unclosed Chinese quotation marks on the final paragraph (e.g. “送潘定)
  const lastPara = trimmed.split('\n').pop() ?? trimmed;
  const openQuotes = (lastPara.match(/“/g) ?? []).length;
  const closeQuotes = (lastPara.match(/”/g) ?? []).length;
  if (openQuotes > closeQuotes) return true;

  // Ends without any terminal punctuation
  return !TERMINAL_PUNCT_RE.test(trimmed);
}

function stitchSeamlessTail(base: string, tail: string): string {
  const left = base.trimEnd();
  const right = tail.replace(/^\s+/, '');
  if (!right) return left;

  const maxCheck = Math.min(24, left.length, right.length);
  for (let len = maxCheck; len >= 2; len--) {
    if (left.slice(-len) === right.slice(0, len)) {
      return `${left}${right.slice(len)}`;
    }
  }
  return `${left}${right}`;
}

function buildEmptyOutputError(
  finishReason?: string,
  reasoningLen = 0,
  maxTokens?: number
): string {
  if (finishReason === 'length' && reasoningLen > 0) {
    return `模型思考过程已耗尽本次输出额度（思考 ${reasoningLen.toLocaleString()} 字、正文 0 字${maxTokens ? `，maxTokens=${maxTokens}` : ''}）。请在「模型配置」中调大 maxTokens、切换非深度思考模型，或降低单次目标字数后重试。`;
  }
  return '模型返回了空正文，请重试或切换其他模型。';
}

function normalizeNewlines(text: string): string {
  return text.replace(/\r\n/g, '\n');
}

function takeTailLocal(text: string, maxChars: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `…（前略）\n${trimmed.slice(trimmed.length - maxChars)}`;
}

function isLikelyReasoningModel(model?: string): boolean {
  if (!model) return false;
  return /reasoner|r1|thinking|flash|qwq|\bo1\b|\bo3\b|\bo4\b/i.test(model);
}

function withConciseThinkingHint(
  messages: ChatMessage[],
  strong = false
): ChatMessage[] {
  const hint = strong
    ? '\n\n【重要】上一次生成因思考过长未能输出正文。本次请将思考严格控制在 300 字以内，立刻直接输出正文。'
    : '\n\n（请保持构思简明扼要，不要在思考中预先写出整章草稿，尽快直接输出完整正文。）';
  const next = [...messages];
  for (let i = next.length - 1; i >= 0; i -= 1) {
    if (next[i].role === 'user') {
      next[i] = { ...next[i], content: `${next[i].content}${hint}` };
      return next;
    }
  }
  return next;
}

function findNextOutlineBeat(
  outline: OutlineBeat[],
  currentBeat: OutlineBeat | null | undefined
): OutlineBeat | null {
  if (!currentBeat || outline.length === 0) return null;
  const sorted = [...outline].sort((a, b) => a.chapterNum - b.chapterNum);
  return sorted.find((b) => b.chapterNum > currentBeat.chapterNum) ?? null;
}

const RELAY_STAGES_2 = [
  {
    label: '第 1/2 幕 · 前半段展开与冲突蓄势',
    directive:
      '【长章双幕接力 1/2】本幕只写整章的前半段：承接前文，细写开场场景、人物对话试探与冲突升级，停在局势张力处。严禁提前把整章一次性草草写完或收尾！',
  },
  {
    label: '第 2/2 幕 · 高潮交锋与自然收束',
    directive:
      '【长章双幕接力 2/2】请无缝紧接上面已写出的第 1 幕最后一句继续向下写（严禁重复上幕任何内容），完成本章核心高潮、结果推进并按剧情节奏自然收束本章！',
  },
];

const RELAY_STAGES = [
  {
    label: '第 1/3 幕 · 开篇承接与场景铺垫',
    directive:
      '【长章分幕接力 1/3】本幕只写整章的前三分之一：承接前文，细写开场场景、人物出场、对话试探与氛围铺垫。严禁提前剧透或把整章大纲一次性草草写完！请停在一个自然过渡点，留足空间给后续两幕展开。',
  },
  {
    label: '第 2/3 幕 · 核心冲突与人物交锋',
    directive:
      '【长章分幕接力 2/3】请无缝紧接上面已写出的第 1 幕最后一句继续向下写（严禁重复上幕任何内容），完成整章的中段：把矛盾冲突推向白热化，写出多轮言语/心理/行动交锋与细节描写，仍暂不仓促收尾。',
  },
  {
    label: '第 3/3 幕 · 情绪推进与自然收束',
    directive:
      '【长章分幕接力 3/3】请无缝紧接上面已写出的第 2 幕最后一句继续向下写（严禁重复前两幕内容），完成本章后段推进或关键转折，并按情节节奏自然收束本章（可平稳落地或留余韵，仅在确实处于大转折时才顺势留白，切忌为了留钩子而强行制造刻意悬念或预告下一章）。',
  },
];

export function AiStreamPanel({
  project,
  chapter,
  aiSettings,
  presets,
  defaultPromptsByAction,
  globalWritingPref,
  selection,
  cursorOffset,
  pendingTrigger,
  onSelectActiveProfile,
  onOpenModelSettings,
  onOpenPromptManager,
  onOpenStyleGuard,
  onApplyAppend,
  onApplyAtCursor,
  onApplyAsNewChapter,
  onApplyReplaceSelection,
  onApplyReplaceChapter,
  onApplyToChapterNotes,
  onBusyChange,
  onConsumeOnceRules,
  focusInstructionNonce,
}: AiStreamPanelProps) {
  const [initialPrefs] = useState(() => loadAiPanelPrefs(project.id));
  const initialAction: WritingActionKind =
    initialPrefs?.action && ACTION_TABS.includes(initialPrefs.action)
      ? initialPrefs.action
      : 'continue';
  const initialContinueMode: ContinueProgressionMode =
    initialPrefs?.continueMode === 'append' ? 'append' : 'next_chapter';
  const [action, setAction] = useState<WritingActionKind>(() => initialAction);
  const [continueMode, setContinueMode] = useState<ContinueProgressionMode>(
    () => initialContinueMode
  );
  const [selectedBeatId, setSelectedBeatId] = useState<string>('');
  const [selectedPresetId, setSelectedPresetId] = useState<string>('');
  const [instruction, setInstruction] = useState('');
  const [targetWords, setTargetWords] = useState(() => initialPrefs?.targetWords ?? 3000);
  const [contextLimit, setContextLimit] = useState(() => initialPrefs?.contextLimit ?? 3000);
  const [includeReferences, setIncludeReferences] = useState(
    () => initialPrefs?.includeReferences ?? true
  );
  const [includeLore, setIncludeLore] = useState(() => initialPrefs?.includeLore ?? true);
  const [includeRag, setIncludeRag] = useState(() => initialPrefs?.includeRag ?? true);
  const [includeAntiAi, setIncludeAntiAi] = useState(
    () => initialPrefs?.includeAntiAi ?? resolveStyleGuard(project).enabled
  );
  const [prePolishDraft, setPrePolishDraft] = useState<string | null>(null);
  const [deslopReport, setDeslopReport] = useState<DeslopReport | null>(null);
  const [deslopScanning, setDeslopScanning] = useState(false);
  const [humanizeSummary, setHumanizeSummary] = useState<string | null>(null);
  const [showPromptPreview, setShowPromptPreview] = useState(false);
  const [showAdvanced, setShowAdvanced] = useState(
    () => window.localStorage.getItem('inkforge.aiPanel.showAdvanced') === '1'
  );

  useEffect(() => {
    window.localStorage.setItem('inkforge.aiPanel.showAdvanced', showAdvanced ? '1' : '0');
  }, [showAdvanced]);

  // 每作品 AI 面板偏好：任一值变化后防抖 500ms 写回本地
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(
          `inkforge.aiPanel.prefs.${project.id}`,
          JSON.stringify({
            targetWords,
            contextLimit,
            includeReferences,
            includeLore,
            includeRag,
            includeAntiAi,
            continueMode,
            action,
          })
        );
      } catch {
        // Ignore storage errors
      }
    }, 500);
    return () => window.clearTimeout(timer);
  }, [
    project.id,
    targetWords,
    contextLimit,
    includeReferences,
    includeLore,
    includeRag,
    includeAntiAi,
    continueMode,
    action,
  ]);

  const [streaming, setStreaming] = useState(false);
  const [stageHint, setStageHint] = useState('');
  const [output, setOutput] = useState('');
  const [reasoning, setReasoning] = useState('');
  const [showReasoning, setShowReasoning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [capturedSelection, setCapturedSelection] = useState<EditorSelection | null>(null);
  const [lastTargetChapterNum, setLastTargetChapterNum] = useState<number>(1);
  const [lastTargetBeat, setLastTargetBeat] = useState<OutlineBeat | null>(null);
  const [draftChapterTitle, setDraftChapterTitle] = useState<string>('');
  const [drafts, setDrafts] = useState<AiDraft[]>([]);
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  const [showCompare, setShowCompare] = useState(false);
  const [compareDraftId, setCompareDraftId] = useState<string | null>(null);
  const [draftSel, setDraftSel] = useState<{ start: number; end: number } | null>(null);
  const [reviseInstruction, setReviseInstruction] = useState('');
  const [revisePreview, setRevisePreview] = useState('');
  const [reviseBusy, setReviseBusy] = useState(false);

  const panelRootRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const outputTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const handledTriggerRef = useRef<number>(0);
  const draftSaveTimerRef = useRef<number | null>(null);
  const draftsRef = useRef<AiDraft[]>([]);
  const draftChapterTitleRef = useRef('');
  const currentProjectIdRef = useRef(project.id);
  currentProjectIdRef.current = project.id;
  const currentChapterIdRef = useRef<string | null>(chapter?.id ?? null);
  currentChapterIdRef.current = chapter?.id ?? null;

  const setDraftsSynced = (next: AiDraft[]) => {
    draftsRef.current = next;
    setDrafts(next);
  };

  const persistDrafts = () => {
    if (draftSaveTimerRef.current) {
      window.clearTimeout(draftSaveTimerRef.current);
      draftSaveTimerRef.current = null;
    }
    if (!window.inkforge || !chapter?.id) return;
    const projectId = project.id;
    const chapterId = chapter.id;
    void window.inkforge
      .saveAiDrafts(projectId, chapterId, draftsRef.current)
      .then((saved) => {
        if (
          currentProjectIdRef.current !== projectId ||
          currentChapterIdRef.current !== chapterId
        ) {
          return;
        }
        setDraftsSynced(Array.isArray(saved) ? saved : draftsRef.current);
      })
      .catch(() => {
        // 持久化失败时保留内存中的草稿
      });
  };

  const schedulePersistDrafts = () => {
    if (draftSaveTimerRef.current) {
      window.clearTimeout(draftSaveTimerRef.current);
    }
    draftSaveTimerRef.current = window.setTimeout(() => {
      draftSaveTimerRef.current = null;
      persistDrafts();
    }, 800);
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const applyActiveDraft = (draft: AiDraft) => {
    setActiveDraftId(draft.id);
    setOutput(draft.content);
    setDraftSel(null);
    setReasoning('');
    setDraftChapterTitle(draft.title);
    draftChapterTitleRef.current = draft.title;
    if (draft.action === 'rewrite') {
      setCapturedSelection(draft.selection ?? null);
    }
    setLastTargetChapterNum(draft.targetChapterNum);
    setLastTargetBeat(
      draft.beatId ? project.outline.find((b) => b.id === draft.beatId) ?? null : null
    );
    setPrePolishDraft(null);
    setHumanizeSummary(null);
  };

  // 切换项目 / 章节时重新加载草稿版本，并清空上一章残留的生成结果
  useEffect(() => {
    if (streaming) handleStop();
    if (draftSaveTimerRef.current) {
      window.clearTimeout(draftSaveTimerRef.current);
      draftSaveTimerRef.current = null;
    }
    setDraftsSynced([]);
    setActiveDraftId(null);
    setOutput('');
    setReasoning('');
    setDraftChapterTitle('');
    draftChapterTitleRef.current = '';
    setCapturedSelection(null);
    setShowCompare(false);
    setCompareDraftId(null);
    setDraftSel(null);
    setReviseInstruction('');
    setRevisePreview('');
    if (!window.inkforge || !project.id || !chapter?.id) return;
    let cancelled = false;
    void window.inkforge
      .listAiDrafts(project.id, chapter.id)
      .then((list) => {
        if (cancelled) return;
        setDraftsSynced(Array.isArray(list) ? list : []);
      })
      .catch(() => {
        if (cancelled) return;
        setDraftsSynced([]);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, chapter?.id]);

  // 组件卸载前立即写入尚未落盘的防抖草稿
  useEffect(() => {
    return () => {
      if (draftSaveTimerRef.current) {
        window.clearTimeout(draftSaveTimerRef.current);
        draftSaveTimerRef.current = null;
        const projectId = currentProjectIdRef.current;
        const chapterId = currentChapterIdRef.current;
        if (window.inkforge && projectId && chapterId) {
          void window.inkforge.saveAiDrafts(projectId, chapterId, draftsRef.current);
        }
      }
    };
  }, []);

  const activeProfile =
    aiSettings.profiles.find((p) => p.id === aiSettings.activeProfileId) ??
    aiSettings.profiles[0] ??
    null;

  const activePresetMeta = activeProfile ? getProviderPreset(activeProfile.provider) : null;
  const needsKey = Boolean(activePresetMeta?.requiresApiKey && !activeProfile?.apiKey.trim());
  const writingTaskAssigned = Boolean(
    aiSettings.taskProfiles?.writing &&
      aiSettings.profiles.some((p) => p.id === aiSettings.taskProfiles?.writing)
  );

  const pendingBeats = useMemo(
    () =>
      [...project.outline]
        .filter((b) => b.status !== 'written')
        .sort((a, b) => a.chapterNum - b.chapterNum),
    [project.outline]
  );

  const orderedOutlineForPicker = useMemo(() => {
    const written = [...project.outline]
      .filter((b) => b.status === 'written')
      .sort((a, b) => b.chapterNum - a.chapterNum);
    return [...pendingBeats, ...written];
  }, [project.outline, pendingBeats]);

  const selectedBeat = useMemo(() => {
    if (selectedBeatId === '__none__') return null;
    if (selectedBeatId) {
      const found = project.outline.find((b) => b.id === selectedBeatId);
      if (found) return found;
    }
    return pendingBeats[0] ?? null;
  }, [selectedBeatId, project.outline, pendingBeats]);

  const latestChapterNum = useMemo(
    () => detectProjectLatestChapterNumber(project),
    [project]
  );

  // Exclude system/research templates so every writing/polish/outline user template is accessible
  const visibleFlowPresets = useMemo(
    () =>
      presets.filter((p) => {
        const cat = getPromptFlowCategory(p);
        return cat !== 'system' && cat !== 'research';
      }),
    [presets]
  );

  const matchingPresets = useMemo(() => {
    const filtered = visibleFlowPresets.filter((p) => p.action === action);
    return filtered.length > 0 ? filtered : visibleFlowPresets;
  }, [visibleFlowPresets, action]);

  const otherAvailablePresets = useMemo(() => {
    const matchedIds = new Set(matchingPresets.map((p) => p.id));
    return visibleFlowPresets.filter((p) => !matchedIds.has(p.id));
  }, [visibleFlowPresets, matchingPresets]);

  const globalPrefTarget =
    action === 'rewrite' ? 'polish' : action === 'outline' ? 'outline' : 'writing';
  const extraSystemGuidance = useMemo(
    () => buildGlobalPreferenceBlock(globalWritingPref, globalPrefTarget),
    [globalWritingPref, globalPrefTarget]
  );

  const activeDefaultForAction = defaultPromptsByAction?.[action] ?? '';
  const lastAppliedDefaultRef = useRef<string>('');
  useEffect(() => {
    const key = `${action}:${activeDefaultForAction}`;
    if (lastAppliedDefaultRef.current === key) return;
    lastAppliedDefaultRef.current = key;
    if (activeDefaultForAction && visibleFlowPresets.some((p) => p.id === activeDefaultForAction)) {
      setSelectedPresetId(activeDefaultForAction);
    } else {
      setSelectedPresetId('');
    }
  }, [action, activeDefaultForAction, visibleFlowPresets]);

  const activePromptPreset = useMemo(() => {
    const found = visibleFlowPresets.find((p) => p.id === selectedPresetId);
    if (found) return found;
    if (activeDefaultForAction) {
      const defPreset = visibleFlowPresets.find((p) => p.id === activeDefaultForAction);
      if (defPreset) return defPreset;
    }
    if (action === 'continue' && project.kind === 'fanfic') {
      const fanficPreset = matchingPresets.find((p) => p.id === 'preset-fanfic-continue');
      if (fanficPreset) return fanficPreset;
    }
    if (action === 'custom' && project.kind === 'article') {
      const artPreset = matchingPresets.find((p) => p.id === 'preset-article-write');
      if (artPreset) return artPreset;
    }
    return matchingPresets[0] ?? visibleFlowPresets[0] ?? presets[0] ?? null;
  }, [visibleFlowPresets, matchingPresets, presets, selectedPresetId, activeDefaultForAction, action, project.kind]);

  useEffect(() => {
    if (activePromptPreset && activePromptPreset.id !== selectedPresetId) {
      setSelectedPresetId(activePromptPreset.id);
    }
  }, [activePromptPreset, selectedPresetId]);

  const effectiveSelection = selection ?? capturedSelection;
  const effectiveContinueMode =
    action === 'continue' && project.kind !== 'article' ? continueMode : 'append';

  const visibleDrafts = useMemo(
    () =>
      drafts
        .filter((d) => d.action === action && d.mode === effectiveContinueMode)
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()),
    [drafts, action, effectiveContinueMode]
  );
  const activeDraft = visibleDrafts.find((d) => d.id === activeDraftId) ?? null;
  const versionLabel = (index: number) => String.fromCharCode(65 + index);

  const nextBeatForPreview = useMemo(
    () => findNextOutlineBeat(project.outline, selectedBeat),
    [project.outline, selectedBeat]
  );

  const promptPreview = useMemo(() => {
    if (!chapter || !activePromptPreset) return null;
    return buildWritingMessages({
      project,
      chapter,
      preset: activePromptPreset,
      instruction,
      targetWords,
      contextLimit,
      selectedText: effectiveSelection?.text,
      cursorOffset,
      includeReferences,
      includeLore,
      includeRag,
      includeAntiAi,
      continueMode: effectiveContinueMode,
      targetOutlineBeat: action === 'continue' || action === 'expand' ? selectedBeat : null,
      nextOutlineBeat:
        action === 'continue' || action === 'expand' ? nextBeatForPreview : null,
      extraSystemGuidance,
    });
  }, [
    project,
    chapter,
    activePromptPreset,
    instruction,
    targetWords,
    contextLimit,
    effectiveSelection?.text,
    cursorOffset,
    includeReferences,
    includeLore,
    includeRag,
    includeAntiAi,
    effectiveContinueMode,
    action,
    selectedBeat,
    nextBeatForPreview,
    extraSystemGuidance,
    nextBeatForPreview,
  ]);

  const computeStageMaxTokens = (
    words: number,
    profile: ModelProfile | null = activeProfile
  ): number => {
    const configured = profile?.maxTokens ?? 4096;
    if (isLikelyReasoningModel(profile?.model)) {
      return Math.min(32768, Math.max(configured, Math.round(words * 4), 16384));
    }
    return configured > 8192
      ? Math.min(32768, configured)
      : Math.min(8192, Math.max(configured, Math.round(words * 2.5), 4096));
  };

  const runGeneration = async (override?: {
    preset?: PromptPreset;
    instruction?: string;
    actionKind?: WritingActionKind;
    sel?: EditorSelection | null;
    mode?: ContinueProgressionMode;
    beat?: OutlineBeat | null;
    extendExistingDraft?: boolean;
    branchOfCurrent?: boolean;
  }) => {
    if (streaming || !window.inkforge || !chapter) return;

    const isBranchRun = override?.branchOfCurrent === true;
    if (isBranchRun) {
      // 分支草稿挂在 next_chapter 模式下，保证版本条可见
      setContinueMode('next_chapter');
    }
    const useAction = override?.actionKind ?? action;
    const runRole: TaskRole =
      useAction === 'outline' ? 'planning' : useAction === 'rewrite' ? 'polish' : 'writing';
    const runProfile = resolveTaskProfile(
      aiSettings,
      runRole,
      activeProfile?.id ?? null
    );
    const usePreset = override?.preset ?? activePromptPreset;
    const rawInstruction = override?.instruction ?? instruction;
    const useInstruction = isBranchRun
      ? `请给出本章的另一种写法。${rawInstruction.trim() ? `\n${rawInstruction}` : ''}`
      : rawInstruction;
    const useSel = override?.sel !== undefined ? override.sel : effectiveSelection;
    const useMode = isBranchRun ? 'next_chapter' : override?.mode ?? effectiveContinueMode;
    const baseBeat =
      override?.beat !== undefined
        ? override.beat
        : useAction === 'continue' || useAction === 'expand'
          ? selectedBeat
          : null;
    const useBeat = isBranchRun
      ? project.outline.find((b) => b.linkedChapterId === chapter.id) ?? baseBeat
      : baseBeat;
    const isExtendingDraft = Boolean(override?.extendExistingDraft && output.trim());

    if (!usePreset) {
      setErrorMsg('未找到可用的提示词模板，请先在模板管理中新建。');
      return;
    }

    if (useAction === 'rewrite' && !useSel?.text.trim()) {
      setErrorMsg('请先在中间正文区用鼠标拖选一段需要改写的原文。');
      return;
    }

    if (useAction === 'rewrite' && useSel) {
      setCapturedSelection(useSel);
    }

    const runProjectId = project.id;
    const runChapterId = chapter.id;
    const runActiveDraftId = activeDraftId;
    const controller = new AbortController();
    abortRef.current = controller;
    setErrorMsg(null);
    setStreaming(true);

    let latestOutput = isExtendingDraft ? output : '';
    const writeOutput = (text: string) => {
      latestOutput = text;
      setOutput(text);
    };
    const startedAt = Date.now();
    let newDraftId: string | null = null;
    let backfillTargetChapterNum = lastTargetChapterNum;
    let generationHadError = false;

    if (!isExtendingDraft) {
      newDraftId = `draft-${crypto.randomUUID().slice(0, 8)}`;
      const selectionForDraft =
        useAction === 'rewrite' && useSel
          ? { start: useSel.start, end: useSel.end, text: useSel.text }
          : undefined;
      const newDraft: AiDraft = {
        id: newDraftId,
        projectId: runProjectId,
        chapterId: runChapterId,
        action: useAction,
        mode: useMode,
        targetChapterNum: isBranchRun ? viewedChapterNum : lastTargetChapterNum,
        title: isBranchRun ? chapter.title : '',
        content: '',
        ...(selectionForDraft ? { selection: selectionForDraft } : {}),
        ...(useBeat?.id ? { beatId: useBeat.id } : {}),
        ...(isBranchRun ? { branch: true } : {}),
        instruction: useInstruction,
        modelName: runProfile?.model ?? '',
        profileName: runProfile?.name ?? '',
        wordCount: 0,
        durationMs: 0,
        adopted: false,
        createdAt: new Date().toISOString(),
      };
      setDraftsSynced([newDraft, ...draftsRef.current]);
      setActiveDraftId(newDraftId);
      writeOutput('');
      setReasoning('');
      setPrePolishDraft(null);
      setHumanizeSummary(null);
    }

    try {
      const nextBeat = findNextOutlineBeat(project.outline, useBeat);
      const isReasoningModel = isLikelyReasoningModel(runProfile?.model);

      const runWritingStreamWithRetry = async (params: {
        messages: ChatMessage[];
        temperature?: number;
        maxTokens: number;
        thinkingLabel: string;
        onContentChunk: (content: string) => void;
      }): Promise<{
        content: string;
        reasoningLen: number;
        finishReason?: string;
        aborted: boolean;
        usedMaxTokens: number;
      }> => {
        const executeAttempt = async (attemptMsgs: ChatMessage[], maxTokens: number) => {
          let buf = '';
          let reasonLen = 0;
          const res = await runAiStreamOnce({
            profileId: runProfile?.id,
            messages: attemptMsgs,
            temperature: params.temperature,
            maxTokens,
            signal: controller.signal,
            onChunk: (_acc, delta, rDelta) => {
              if (delta) {
                buf += delta;
                params.onContentChunk(normalizeNewlines(buf));
              }
              if (rDelta) {
                reasonLen += rDelta.length;
                setReasoning((prev) => prev + rDelta);
                if (!buf) {
                  setStageHint(
                    `${params.thinkingLabel}（已思考 ${reasonLen.toLocaleString()} 字）…`
                  );
                }
              }
            },
          });
          return {
            content: normalizeNewlines((res.content || buf).trim()),
            reasoningLen: res.reasoning?.length || reasonLen,
            finishReason: res.finishReason,
            aborted: res.aborted,
            usedMaxTokens: maxTokens,
          };
        };

        const firstMsgs = isReasoningModel
          ? withConciseThinkingHint(params.messages, false)
          : params.messages;
        const first = await executeAttempt(firstMsgs, params.maxTokens);

        if (
          !first.aborted &&
          !first.content &&
          first.finishReason === 'length' &&
          first.reasoningLen > 0
        ) {
          const retryMaxTokens = Math.min(
            32768,
            Math.max(params.maxTokens * 2, 16384)
          );
          setStageHint('模型思考耗尽了额度，正在提高上限并简化思考自动重试…');
          setReasoning('');
          return executeAttempt(
            withConciseThinkingHint(params.messages, true),
            retryMaxTokens
          );
        }

        return first;
      };

      const repairCutOffIfNeeded = async (
        currentText: string,
        finishReason: string | undefined
      ): Promise<string> => {
        if (controller.signal.aborted) return currentText;
        if (useAction !== 'continue' && useAction !== 'expand' && useAction !== 'custom') {
          return currentText;
        }
        if (!isLikelyCutOff(currentText, finishReason)) return currentText;

        setStageHint('检测到句尾被截断，正在自动无缝补全收尾…');
        const tailContext = currentText.trimEnd().slice(-1400);
        const boundaryNote = nextBeat
          ? `\n注意：下一章（第 ${nextBeat.chapterNum} 章）大纲为「${nextBeat.goal}」，请只把当前被截断的句子与本段自然收束完整，严禁越界写到下一章。`
          : '';
        let repairBuf = '';
        const repairRes = await runAiStreamOnce({
          profileId: runProfile?.id,
          messages: [
            {
              role: 'system',
              content:
                '你是中文网文无痕补全助手。下面一段正文在句尾被意外截断。请严格从最后一个字紧接着补完未说完的句子和当前自然段收尾，严禁重复已写出的文字，严禁输出任何解释或标题，直接输出接续文字即可（补完本段收束即可，约 80~300 字）。',
            },
            {
              role: 'user',
              content: `【被截断的正文末尾】\n${tailContext}${boundaryNote}\n\n请紧接最后一个字无缝补全收尾：`,
            },
          ],
          temperature: Math.min(0.75, usePreset.temperature ?? runProfile?.temperature ?? 0.7),
          maxTokens: 1024,
          signal: controller.signal,
          onChunk: (_acc, delta) => {
            if (delta) {
              repairBuf += delta;
              writeOutput(stitchSeamlessTail(currentText, repairBuf));
            }
          },
        });
        if (repairRes.aborted) return currentText;
        const patch = (repairRes.content || repairBuf).trim();
        if (!patch) return currentText;
        const fixed = stitchSeamlessTail(currentText, patch);
        writeOutput(fixed);
        return fixed;
      };

      // Case A: Extend the existing preview draft in the same chapter (add another ~2000 words seamlessly!)
      if (isExtendingDraft) {
        const baseDraft = output.trim();
        const extendWords = 2000;
        const syntheticChapter: Chapter = {
          ...chapter,
          content: `${chapter.content}\n\n${baseDraft}`,
        };
        const { messages } = buildWritingMessages({
          project,
          chapter: syntheticChapter,
          preset: usePreset,
          instruction: `${useInstruction ? `${useInstruction}\n` : ''}请严格紧接当前预览草稿的最后一句继续向下细写约 ${extendWords} 字（严格停留在当前章框架内细化场景、对话与心理，严禁重复上文，严禁越界提前写下一章剧情）。`,
          targetWords: extendWords,
          contextLimit: Math.max(contextLimit, 3500),
          includeReferences,
          includeLore,
          includeRag,
          includeAntiAi,
          continueMode: 'append',
          targetOutlineBeat: useBeat,
          nextOutlineBeat: nextBeat,
          branchOfChapter: isBranchRun || undefined,
          extraSystemGuidance,
        });

        const extendMaxTokens = computeStageMaxTokens(extendWords, runProfile);
        setStageHint(`正在同章接力续写（+约 ${extendWords} 字）…`);
        const extRes = await runWritingStreamWithRetry({
          messages,
          temperature: usePreset.temperature ?? runProfile?.temperature,
          maxTokens: extendMaxTokens,
          thinkingLabel: '同章接力思考中',
          onContentChunk: (chunkText) => {
            writeOutput(normalizeNewlines(`${baseDraft}\n\n${chunkText}`));
          },
        });
        if (!extRes.aborted) {
          if (!extRes.content) {
            generationHadError = true;
            setErrorMsg(
              buildEmptyOutputError(
                extRes.finishReason,
                extRes.reasoningLen,
                extRes.usedMaxTokens
              )
            );
            return;
          }
          const combined = normalizeNewlines(`${baseDraft}\n\n${extRes.content}`).trim();
          await repairCutOffIfNeeded(combined, extRes.finishReason);
        }
        return;
      }

      // Case B: Long-chapter multi-act relay (>= 3500 words: 2-act for 3500~5499, 3-act for >= 5500)
      const useRelay =
        (useAction === 'continue' || useAction === 'expand') && targetWords >= 3500;

      if (useRelay) {
        const stages = targetWords >= 5500 ? RELAY_STAGES : RELAY_STAGES_2;
        const perStageWords = Math.round(targetWords / stages.length);
        let stitched = '';
        let resolvedChapterNum = lastTargetChapterNum;
        let lastFinishReason: string | undefined;
        let lastReasonLen = 0;
        let lastStageMaxTokens = computeStageMaxTokens(perStageWords, runProfile);

        for (let i = 0; i < stages.length; i++) {
          if (controller.signal.aborted) break;
          const stage = stages[i];
          setStageHint(`${stage.label}（每幕约 ${perStageWords} 字）…`);

          const stageChapter: Chapter =
            i === 0
              ? chapter
              : {
                  ...chapter,
                  content: `${chapter.content}\n\n${stitched}`,
                };

          const stageInstruction = [
            stage.directive,
            useInstruction.trim() ? `作者补充要求：${useInstruction.trim()}` : '',
          ]
            .filter(Boolean)
            .join('\n');

          const { messages, targetChapterNum } = buildWritingMessages({
            project,
            chapter: stageChapter,
            preset: usePreset,
            instruction: stageInstruction,
            targetWords: perStageWords,
            contextLimit: Math.max(contextLimit, 3500),
            includeReferences,
            includeLore,
            includeRag,
            includeAntiAi,
            continueMode: i === 0 ? useMode : 'append',
            targetOutlineBeat: useBeat,
            nextOutlineBeat: nextBeat,
            branchOfChapter: isBranchRun || undefined,
            extraSystemGuidance,
          });

          if (i === 0) {
            resolvedChapterNum = targetChapterNum;
            backfillTargetChapterNum = targetChapterNum;
            if (!isBranchRun) {
              setLastTargetChapterNum(targetChapterNum);
              setLastTargetBeat(useBeat);
            }
            const fallbackDraftTitle = sanitizeChapterTitle(
              useBeat?.title ?? '',
              targetChapterNum
            );
            draftChapterTitleRef.current = fallbackDraftTitle;
            setDraftChapterTitle(fallbackDraftTitle);
          }

          lastStageMaxTokens = computeStageMaxTokens(perStageWords, runProfile);
          const res = await runWritingStreamWithRetry({
            messages,
            temperature: usePreset.temperature ?? runProfile?.temperature,
            maxTokens: lastStageMaxTokens,
            thinkingLabel: `${stage.label} · 思考中`,
            onContentChunk: (chunkText) => {
              writeOutput(
                normalizeNewlines(stitched ? `${stitched}\n\n${chunkText}` : chunkText)
              );
            },
          });

          if (res.aborted) break;
          lastFinishReason = res.finishReason;
          lastReasonLen = res.reasoningLen;
          lastStageMaxTokens = res.usedMaxTokens;
          const finalPart = res.content;
          if (finalPart) {
            stitched = stitched ? `${stitched}\n\n${finalPart}` : finalPart;
            writeOutput(stitched);
          } else if (i === 0) {
            generationHadError = true;
            setErrorMsg(
              buildEmptyOutputError(lastFinishReason, lastReasonLen, lastStageMaxTokens)
            );
            break;
          }
        }

        if (stitched) {
          const repaired = await repairCutOffIfNeeded(stitched, lastFinishReason);
          const fallbackTitle = sanitizeChapterTitle(
            useBeat?.title ?? '',
            resolvedChapterNum
          );
          const { title, body } = extractGeneratedTitleAndBody(repaired, fallbackTitle);
          const finalDraftTitle = sanitizeChapterTitle(title, resolvedChapterNum);
          draftChapterTitleRef.current = finalDraftTitle;
          setDraftChapterTitle(finalDraftTitle);
          writeOutput(normalizeNewlines(body));
        } else if (!controller.signal.aborted && lastFinishReason === 'length') {
          generationHadError = true;
          setErrorMsg(
            buildEmptyOutputError(lastFinishReason, lastReasonLen, lastStageMaxTokens)
          );
        }
        return;
      }

      // Case C: Single-pass generation with properly scaled maxTokens (4096 ~ 8192)
      const { messages, targetChapterNum } = buildWritingMessages({
        project,
        chapter,
        preset: usePreset,
        instruction: useInstruction,
        targetWords,
        contextLimit,
        selectedText: useSel?.text,
        cursorOffset,
        includeReferences,
        includeLore,
        includeRag,
        includeAntiAi,
        continueMode: useMode,
        targetOutlineBeat: useBeat,
        nextOutlineBeat: nextBeat,
        branchOfChapter: isBranchRun || undefined,
        extraSystemGuidance,
      });

      if (!isBranchRun) {
        setLastTargetChapterNum(targetChapterNum);
        setLastTargetBeat(useBeat);
      }
      backfillTargetChapterNum = targetChapterNum;
      const cleanFallbackTitle = sanitizeChapterTitle(
        useBeat?.title ?? '',
        targetChapterNum
      );
      draftChapterTitleRef.current = cleanFallbackTitle;
      setDraftChapterTitle(cleanFallbackTitle);
      setStageHint('正在流式生成…');

      const singleMaxTokens = computeStageMaxTokens(targetWords, runProfile);
      const res = await runWritingStreamWithRetry({
        messages,
        temperature: usePreset.temperature ?? runProfile?.temperature,
        maxTokens: singleMaxTokens,
        thinkingLabel: '模型思考中',
        onContentChunk: (chunkText) => {
          writeOutput(chunkText);
        },
      });

      const finalSingle = res.content;
      if (!res.aborted && finalSingle) {
        const repaired = await repairCutOffIfNeeded(
          finalSingle,
          res.finishReason
        );
        if (useMode === 'next_chapter') {
          const { title, body } = extractGeneratedTitleAndBody(
            repaired,
            cleanFallbackTitle
          );
          const finalDraftTitle = sanitizeChapterTitle(title, targetChapterNum);
          draftChapterTitleRef.current = finalDraftTitle;
          setDraftChapterTitle(finalDraftTitle);
          writeOutput(normalizeNewlines(body));
        } else {
          writeOutput(normalizeNewlines(repaired));
        }
      } else if (!res.aborted && !finalSingle) {
        generationHadError = true;
        setErrorMsg(
          buildEmptyOutputError(
            res.finishReason,
            res.reasoningLen,
            res.usedMaxTokens
          )
        );
      }
    } catch (err) {
      generationHadError = true;
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      if (
        currentProjectIdRef.current === runProjectId &&
        currentChapterIdRef.current === runChapterId
      ) {
        const targetDraftId = isExtendingDraft ? runActiveDraftId : newDraftId;
        if (targetDraftId) {
          const durationMs = Date.now() - startedAt;
          const shouldDrop =
            !isExtendingDraft &&
            generationHadError &&
            latestOutput.replace(/\s+/g, '').length < 50;
          let nextDrafts: AiDraft[];
          if (shouldDrop) {
            nextDrafts = draftsRef.current.filter((d) => d.id !== targetDraftId);
            if (runActiveDraftId === targetDraftId) setActiveDraftId(null);
          } else {
            nextDrafts = draftsRef.current.map((d) => {
              if (d.id !== targetDraftId) return d;
              if (isExtendingDraft) {
                return {
                  ...d,
                  content: latestOutput,
                  wordCount: countTextWords(latestOutput).total,
                  durationMs,
                };
              }
              const nextTitle = draftChapterTitleRef.current.trim()
                ? draftChapterTitleRef.current
                : d.title;
              return {
                ...d,
                content: latestOutput,
                wordCount: countTextWords(latestOutput).total,
                durationMs,
                targetChapterNum: d.branch ? d.targetChapterNum : backfillTargetChapterNum,
                title: d.branch ? d.title : nextTitle,
              };
            });
          }
          setDraftsSynced(nextDrafts);
          persistDrafts();
        }
      }
      abortRef.current = null;
      setStreaming(false);
      setStageHint('');
      if (!isExtendingDraft && !generationHadError && !controller.signal.aborted) {
        onConsumeOnceRules?.();
      }
    }
  };

  useEffect(() => {
    if (!pendingTrigger || pendingTrigger.nonce === handledTriggerRef.current) return;
    handledTriggerRef.current = pendingTrigger.nonce;

    setAction(pendingTrigger.action);
    if (pendingTrigger.continueMode) {
      setContinueMode(pendingTrigger.continueMode);
    }
    let chosenBeat: OutlineBeat | null = selectedBeat;
    if (pendingTrigger.outlineBeatId) {
      setSelectedBeatId(pendingTrigger.outlineBeatId);
      chosenBeat =
        project.outline.find((b) => b.id === pendingTrigger.outlineBeatId) ?? null;
    }

    const chosenPreset = pendingTrigger.presetId
      ? presets.find((p) => p.id === pendingTrigger.presetId)
      : presets.find((p) => p.action === pendingTrigger.action);

    if (chosenPreset) {
      setSelectedPresetId(chosenPreset.id);
    }
    if (pendingTrigger.instruction !== undefined) {
      setInstruction(pendingTrigger.instruction);
    }
    if (selection) {
      setCapturedSelection(selection);
    }
    if (pendingTrigger.autoRun && chosenPreset) {
      void runGeneration({
        preset: chosenPreset,
        instruction: pendingTrigger.instruction ?? '',
        actionKind: pendingTrigger.action,
        sel: selection,
        mode: pendingTrigger.continueMode ?? effectiveContinueMode,
        beat: chosenBeat,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingTrigger]);

  useEffect(() => {
    if (!focusInstructionNonce || focusInstructionNonce <= 0) return;
    const root = panelRootRef.current ?? document;
    const el = root.querySelector('.ai-prompt-input') as HTMLTextAreaElement | null;
    if (!el) return;
    el.scrollIntoView({ block: 'center' });
    el.focus();
  }, [focusInstructionNonce]);

  useEffect(() => {
    if (!onBusyChange) return;
    onBusyChange(streaming ? stageHint || 'AI 正在生成中…' : null);
  }, [streaming, stageHint, onBusyChange]);

  const styleGuard = useMemo(
    () => resolveStyleGuard(project),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project.styleGuard]
  );

  const projectRef = useRef(project);
  projectRef.current = project;

  useEffect(() => {
    if (streaming || !output.trim() || action === 'outline') {
      setDeslopReport(null);
      setDeslopScanning(false);
      return;
    }
    let cancelled = false;
    setDeslopScanning(true);
    const timer = window.setTimeout(() => {
      void checkDeslopText(output, projectRef.current, styleGuard)
        .then((report) => {
          if (cancelled) return;
          setDeslopReport(report);
          setDeslopScanning(false);
        })
        .catch(() => {
          if (cancelled) return;
          setDeslopReport(null);
          setDeslopScanning(false);
        });
    }, 260);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [streaming, output, action, project.kind, styleGuard]);

  const syncDraftSelection = (el: HTMLTextAreaElement) => {
    const { selectionStart, selectionEnd } = el;
    if (
      typeof selectionStart === 'number' &&
      typeof selectionEnd === 'number' &&
      selectionEnd - selectionStart >= 10
    ) {
      setDraftSel({ start: selectionStart, end: selectionEnd });
    } else {
      setDraftSel(null);
    }
  };

  const focusOutputRange = (start: number, end: number) => {
    const el = outputTextareaRef.current;
    if (!el) return;
    const text = el.value;
    const s = Math.max(0, Math.min(start, text.length));
    const e = Math.max(s, Math.min(end, text.length));
    el.focus();
    el.setSelectionRange(s, e);
    const before = text.slice(0, s);
    const lineCount = before.split('\n').length - 1;
    const cs = window.getComputedStyle(el);
    const lineHeight = parseFloat(cs.lineHeight) || 24;
    el.scrollTop = Math.max(0, lineCount * lineHeight - el.clientHeight / 3);
  };

  const paragraphHighlights = useMemo(() => {
    if (!deslopReport) return [];
    const rank: Record<string, number> = { blocking: 3, review_required: 2, advisory: 1 };
    const map = new Map<
      number,
      {
        index: number;
        start: number;
        end: number;
        text: string;
        severity: DeslopReport['findings'][number]['severity'];
        labels: string[];
      }
    >();
    for (const f of deslopReport.findings) {
      if (!f.paragraphIndex || f.paragraphEnd <= f.paragraphStart) continue;
      let item = map.get(f.paragraphIndex);
      if (!item) {
        item = {
          index: f.paragraphIndex,
          start: f.paragraphStart,
          end: f.paragraphEnd,
          text: f.paragraphText,
          severity: f.severity,
          labels: [],
        };
        map.set(f.paragraphIndex, item);
      }
      if ((rank[f.severity] ?? 0) > (rank[item.severity] ?? 0)) item.severity = f.severity;
      const label = deslopRuleLabel(f.type);
      if (!item.labels.includes(label)) item.labels.push(label);
    }
    return [...map.values()].sort((a, b) => a.start - b.start);
  }, [deslopReport]);

  const handleHumanizeOutput = async () => {
    if (streaming || !output.trim() || !window.inkforge) return;
    const sourceText = normalizeNewlines(output).trim();
    const controller = new AbortController();
    abortRef.current = controller;
    setPrePolishDraft(sourceText);
    setErrorMsg(null);
    setHumanizeSummary(null);
    setStreaming(true);
    const deslopProfile = resolveTaskProfile(
      aiSettings,
      'deslop',
      activeProfile?.id ?? null
    );

    const MAX_ROUNDS = 3;
    const MAX_PARAS_PER_ROUND = 12;

    try {
      let current = sourceText;
      let roundsDone = 0;
      let rewrittenParas = 0;
      let truncatedEmptyCount = 0;
      let lastTruncatedReasonLen = 0;
      let lastTruncatedMaxTokens = 0;
      let lastHardCount = Number.POSITIVE_INFINITY;
      let finalReport: DeslopReport | null = null;
      let cleanNoWork = false;

      for (let round = 1; round <= MAX_ROUNDS; round += 1) {
        if (controller.signal.aborted) break;
        const roundReport = await checkDeslopText(current, project, styleGuard);
        if (!roundReport) break;
        finalReport = roundReport;
        const hardCount = roundReport.counts.blocking + roundReport.counts.review_required;
        // 第一轮即使只有 advisory 也做一次局部润色；后续轮次无硬阻断/需复核或不再改善即停止
        if (round > 1 && hardCount === 0) break;
        if (round > 1 && hardCount >= lastHardCount) break;
        lastHardCount = hardCount;

        if (roundReport.findings.length === 0) {
          if (round === 1) cleanNoWork = true;
          break;
        }

        const rank: Record<string, number> = { blocking: 3, review_required: 2, advisory: 1 };
        const taskMap = new Map<
          number,
          {
            paragraphIndex: number;
            start: number;
            end: number;
            text: string;
            severity: DeslopReport['findings'][number]['severity'];
            findings: DeslopReport['findings'];
          }
        >();
        for (const f of roundReport.findings) {
          if (!f.paragraphIndex || f.paragraphEnd <= f.paragraphStart) continue;
          let task = taskMap.get(f.paragraphIndex);
          if (!task) {
            task = {
              paragraphIndex: f.paragraphIndex,
              start: f.paragraphStart,
              end: f.paragraphEnd,
              text: current.slice(f.paragraphStart, f.paragraphEnd),
              severity: f.severity,
              findings: [],
            };
            taskMap.set(f.paragraphIndex, task);
          }
          task.findings.push(f);
          if ((rank[f.severity] ?? 0) > (rank[task.severity] ?? 0)) task.severity = f.severity;
        }
        const tasks = [...taskMap.values()].sort((a, b) => {
          const bySeverity = (rank[b.severity] ?? 0) - (rank[a.severity] ?? 0);
          return bySeverity !== 0 ? bySeverity : a.start - b.start;
        });
        if (tasks.length === 0) break;

        roundsDone = round;
        const batch = tasks.slice(0, MAX_PARAS_PER_ROUND);
        const replacements: Array<{ start: number; end: number; text: string }> = [];

        for (let i = 0; i < batch.length; i += 1) {
          if (controller.signal.aborted) break;
          const task = batch[i];
          const baseStageLabel = `去 AI 味局部精修 · 第 ${round}/${MAX_ROUNDS} 轮 · 第 ${i + 1}/${batch.length} 个命中段落（第 ${task.paragraphIndex} 段 · 硬阻断 ${roundReport.counts.blocking} · 需复核 ${roundReport.counts.review_required} · 建议 ${roundReport.counts.advisory}）`;
          setStageHint(`${baseStageLabel}…`);
          focusOutputRange(task.start, task.end);
          let segBuf = '';
          let segReasonLen = 0;
          const isReasoningModel = isLikelyReasoningModel(deslopProfile?.model);
          const segMaxTokens = isReasoningModel
            ? Math.min(16384, Math.max(deslopProfile?.maxTokens ?? 8192, 8192))
            : Math.min(
                8192,
                Math.max(deslopProfile?.maxTokens ?? 4096, Math.round(task.text.length * 3), 4096)
              );
          const rawSegMessages = buildDeslopParagraphPolishMessages(
            project,
            {
              paragraphIndex: task.paragraphIndex,
              paragraphText: task.text,
              beforeContext: current.slice(Math.max(0, task.start - 360), task.start).trim(),
              afterContext: current.slice(task.end, task.end + 360).trim(),
              findings: task.findings,
            },
            { mode: roundReport.mode },
            styleGuard,
            round
          );
          const segMessages = isReasoningModel
            ? withConciseThinkingHint(rawSegMessages, false)
            : rawSegMessages;
          const res = await runAiStreamOnce({
            profileId: deslopProfile?.id,
            messages: segMessages,
            temperature: 0.72,
            maxTokens: segMaxTokens,
            signal: controller.signal,
            onChunk: (_acc, delta, rDelta) => {
              if (delta) segBuf += delta;
              if (rDelta) {
                segReasonLen += rDelta.length;
                if (!segBuf) {
                  setStageHint(`${baseStageLabel} · 思考中 ${segReasonLen.toLocaleString()} 字…`);
                }
              }
            },
          });
          if (res.aborted) break;
          let rewritten = normalizeNewlines(res.content || segBuf).trim();
          if (!rewritten && res.finishReason === 'length') {
            truncatedEmptyCount += 1;
            lastTruncatedReasonLen = res.reasoning?.length || segReasonLen;
            lastTruncatedMaxTokens = segMaxTokens;
            continue;
          }
          // 去掉模型可能包裹的代码围栏（不删除正文内的引号）
          rewritten = rewritten.replace(/^```[a-zA-Z]*\s*\n?/, '').replace(/\n?```\s*$/, '').trim();
          if (!rewritten) continue;
          const normalized = await normalizeDeslopText(rewritten, styleGuard);
          if (normalized) rewritten = normalizeNewlines(normalized.output).trim();
          if (!rewritten || rewritten === task.text) continue;
          // 防模型越界：篇幅异常时宁可不替换这一段，下一轮会重新诊断
          if (
            rewritten.length > task.text.length * 2 + 200 ||
            rewritten.length < Math.max(10, Math.floor(task.text.length * 0.4))
          ) {
            continue;
          }
          replacements.push({ start: task.start, end: task.end, text: rewritten });
        }
        if (controller.signal.aborted) break;

        if (replacements.length > 0) {
          // 从后往前按原偏移拼接：未命中段落一字不动
          let next = current;
          for (const rep of [...replacements].sort((a, b) => b.start - a.start)) {
            next = next.slice(0, rep.start) + rep.text + next.slice(rep.end);
          }
          current = next;
          rewrittenParas += replacements.length;
          setOutput(current);
        }
        finalReport = await checkDeslopText(current, project, styleGuard);
        if (finalReport) setDeslopReport(finalReport);
        if (replacements.length === 0) break;
      }

      if (finalReport) {
        setDeslopReport(finalReport);
        if (cleanNoWork) {
          setHumanizeSummary('未命中 AI 味段落，无需精修');
        } else if (rewrittenParas === 0 && truncatedEmptyCount > 0) {
          const hint = buildEmptyOutputError(
            'length',
            lastTruncatedReasonLen,
            lastTruncatedMaxTokens
          );
          setHumanizeSummary(
            `有 ${truncatedEmptyCount} 段因思考耗尽输出额度未完成改写`
          );
          setErrorMsg(hint);
        } else {
          const truncNote =
            truncatedEmptyCount > 0
              ? ` · ${truncatedEmptyCount} 段思考超限跳过`
              : '';
          setHumanizeSummary(
            `局部精修 ${roundsDone} 轮 · 改写 ${rewrittenParas} 段${truncNote} · 剩余 硬阻断 ${finalReport.counts.blocking} · 需复核 ${finalReport.counts.review_required} · 建议 ${finalReport.counts.advisory}`
          );
        }
      } else if (cleanNoWork) {
        setHumanizeSummary('未命中 AI 味段落，无需精修');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      abortRef.current = null;
      setStreaming(false);
      setStageHint('');
    }
  };
  const placeholderByAction: Record<WritingActionKind, string> = {
    continue: selectedBeat
      ? `已绑定大纲「第 ${selectedBeat.chapterNum} 章」，可直接点击生成（选 5000 / 6500 字会自动分 3 幕连写完整大章）…`
      : '输入本章剧情方向（选 5000 / 6500 字可自动三幕接力写出完整大章）…',
    expand: '补充扩写重点（默认会自动读取大纲与「本章细纲」展开）…',
    rewrite: '输入改写方向（如：增强压迫感、改得更克制、减少形容词堆砌）…',
    outline: '描述下一段/下一章想推进的剧情冲突或转折…',
    custom: '输入任意写作指令、脑洞探讨或文章要求…',
  };

  const hasResult = Boolean(output.trim());
  const generatedWords = useMemo(() => countTextWords(output).total, [output]);
  const canReplaceSelection =
    action === 'rewrite' && Boolean(capturedSelection?.text) && hasResult && !streaming;

  const nextChapterNumDisplay =
    selectedBeat?.chapterNum ?? latestChapterNum + 1;

  const finalChapterTitle =
    draftChapterTitle.trim() ||
    sanitizeChapterTitle(lastTargetBeat?.title ?? '', lastTargetChapterNum);

  const activeDraftIndex = activeDraft
    ? visibleDrafts.findIndex((d) => d.id === activeDraft.id)
    : -1;
  const defaultCompareDraft = activeDraft
    ? activeDraftIndex > 0
      ? visibleDrafts[activeDraftIndex - 1]
      : visibleDrafts.find((d) => d.id !== activeDraft.id) ?? null
    : null;
  const compareOriginalAvailable = Boolean(chapter && chapter.content.trim().length > 0);
  const effectiveCompareDraftId =
    compareDraftId === '__original__' && compareOriginalAvailable
      ? '__original__'
      : compareDraftId && visibleDrafts.some((d) => d.id === compareDraftId)
        ? compareDraftId
        : defaultCompareDraft?.id ?? (compareOriginalAvailable ? '__original__' : '');
  const compareDraft = visibleDrafts.find((d) => d.id === effectiveCompareDraftId) ?? null;

  const handleSelectVersion = (draft: AiDraft) => {
    persistDrafts();
    applyActiveDraft(draft);
  };

  const handleDeleteVersion = (draftId: string) => {
    const next = draftsRef.current.filter((d) => d.id !== draftId);
    setDraftsSynced(next);
    if (activeDraftId === draftId) {
      const remaining = next
        .filter((d) => d.action === action && d.mode === effectiveContinueMode)
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
      const newest = remaining.length > 0 ? remaining[remaining.length - 1] : null;
      if (newest) {
        applyActiveDraft(newest);
      } else {
        setActiveDraftId(null);
        setOutput('');
        setReasoning('');
        setDraftChapterTitle('');
        draftChapterTitleRef.current = '';
        setCapturedSelection(null);
        setShowCompare(false);
        setCompareDraftId(null);
      }
    }
    persistDrafts();
  };

  const markActiveDraftAdopted = () => {
    const id = activeDraftId;
    if (!id) return;
    const next = draftsRef.current.map((d) =>
      d.id === id ? { ...d, adopted: true } : d
    );
    setDraftsSynced(next);
    persistDrafts();
  };

  const reviseDraftPassage = async () => {
    if (!activeDraft || !draftSel || !window.inkforge || streaming) return;
    const contentLen = activeDraft.content.length;
    const start = Math.max(0, Math.min(Math.min(draftSel.start, draftSel.end), contentLen));
    const end = Math.max(start, Math.min(Math.max(draftSel.start, draftSel.end), contentLen));
    const before = activeDraft.content.slice(0, start);
    const sel = activeDraft.content.slice(start, end);
    const after = activeDraft.content.slice(end);
    if (!sel.trim()) return;

    const controller = new AbortController();
    abortRef.current = controller;
    setErrorMsg(null);
    setReviseBusy(true);
    setRevisePreview('');
    setStageHint('修改选中部分中…');
    setStreaming(true);
    const startedAt = Date.now();
    let buf = '';
    const reviseAntiAi = includeAntiAi ? '避免 AI 套话与空泛形容词。' : '';
    const messages: ChatMessage[] = [
      {
        role: 'system',
        content: `你是资深网文编辑。只改写用户选中的段落，严格按修改要求执行；只输出改写后的段落本身，不要任何解释、标题或前后文；保持人称、时态与术语一致，长度与原段相近。${reviseAntiAi}`,
      },
      {
        role: 'user',
        content: `修改要求：${reviseInstruction}

【前文参考】
${takeTailLocal(before, 600)}

【需改写的段落】
${sel}

【后文参考】
${after.slice(0, 300)}`,
      },
    ];

    try {
      const polishProfile = resolveTaskProfile(
        aiSettings,
        'polish',
        activeProfile?.id ?? null
      );
      const res = await runAiStreamOnce({
        profileId: polishProfile?.id,
        messages,
        temperature: activePromptPreset?.temperature ?? polishProfile?.temperature,
        maxTokens: Math.max(2048, Math.min(8192, Math.round(sel.length * 4))),
        signal: controller.signal,
        onChunk: (_acc, delta) => {
          if (delta) {
            if (!buf) setReviseBusy(true);
            buf += delta;
            setRevisePreview(normalizeNewlines(buf));
          }
        },
      });
      const revised = normalizeNewlines(res.content || buf).trim();
      if (res.aborted) {
        // 中止时保留 revisePreview，不新建版本
        return;
      }
      if (revised.length < 10) {
        setErrorMsg('模型返回的修改稿过短，未生成新版本。');
        return;
      }
      const newContent = before + revised + after;
      const newDraft: AiDraft = {
        ...activeDraft,
        id: `draft-${crypto.randomUUID().slice(0, 8)}`,
        content: newContent,
        instruction: `局部修改：${reviseInstruction}`,
        wordCount: countTextWords(newContent).total,
        durationMs: Date.now() - startedAt,
        adopted: false,
        createdAt: new Date().toISOString(),
      };
      setDraftsSynced([newDraft, ...draftsRef.current]);
      applyActiveDraft(newDraft);
      persistDrafts();
      setDraftSel(null);
      setReviseInstruction('');
      setRevisePreview('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      abortRef.current = null;
      setReviseBusy(false);
      setStreaming(false);
      setStageHint('');
    }
  };

  const viewedChapterNum = useMemo(() => {
    if (!chapter) return 0;
    const detected = detectMaxChapterNumberInText(chapter.title);
    if (detected > 0) return detected;
    const ordered = getOrderedChapters(project);
    const index = ordered.findIndex((c) => c.id === chapter.id);
    return index >= 0 ? index + 1 : 1;
  }, [chapter, project]);

  const isViewingLatest = viewedChapterNum >= latestChapterNum;
  const openForeshadowCount = project.foreshadows.filter((f) => !f.resolved).length;
  const loreCount = project.lore.length;
  const activeGuidanceCount = (project.guidanceRules ?? []).filter(
    (r) => r.enabled && (r.scope !== 'chapter' || r.scopeChapterId === chapter?.id)
  ).length;

  return (
    <div className="ai-panel" ref={panelRootRef}>
      <div className="ai-current-chapter-card">
        <div className="ai-card-title">当前正在编辑</div>
        <div className="ai-current-chapter-line">
          {chapter ? `第 ${viewedChapterNum} 章 · ${chapter.title}` : '未选择章节'}
        </div>
        {!isViewingLatest && (
          <div className="ai-latest-chapter-hint">
            最新章节：第 {latestChapterNum} 章
          </div>
        )}
      </div>

      {needsKey && (
        <div className="ai-key-warning">
          <span>尚未填写 API Key，请先配置或切换本地模型。</span>
          <button type="button" className="btn-primary-sm" onClick={onOpenModelSettings}>
            去配置
          </button>
        </div>
      )}

      <div className="action-pill-bar" role="tablist" aria-label="AI 写作动作">
        {ACTION_TABS.map((act) => (
          <button
            key={act}
            type="button"
            role="tab"
            aria-selected={action === act}
            className={`action-pill ${action === act ? 'active' : ''}`}
            onClick={() => {
              setAction(act);
              setErrorMsg(null);
            }}
          >
            {WRITING_ACTION_LABELS[act]}
          </button>
        ))}
      </div>

      {action === 'continue' && project.kind !== 'article' && (
        <div className="progression-mode-row">
          <button
            type="button"
            className={`prog-btn ${continueMode === 'append' ? 'active' : ''}`}
            onClick={() => setContinueMode('append')}
            title="紧接当前编辑器末尾继续补写本章（不换章）"
          >
            补写当前第 {viewedChapterNum} 章
          </button>
          <button
            type="button"
            className={`prog-btn ${continueMode === 'next_chapter' ? 'active' : ''}`}
            onClick={() => setContinueMode('next_chapter')}
            title="强制推进到全新的下一章，禁止重复当前章"
          >
            {nextChapterNumDisplay === latestChapterNum + 1
              ? isViewingLatest
                ? `写下一章（第 ${nextChapterNumDisplay} 章）`
                : `接着最新章节写第 ${nextChapterNumDisplay} 章`
              : `按大纲写第 ${nextChapterNumDisplay} 章`}
          </button>
          {chapter && chapter.content.trim().length >= 200 && (
            <button
              type="button"
              className="prog-btn"
              onClick={() => void runGeneration({ branchOfCurrent: true })}
              title="不动正式正文，为当前章生成另一种写法作为草稿版本"
            >
              基于当前章创建分支草稿
            </button>
          )}
        </div>
      )}

      {(action === 'continue' || action === 'expand') && project.kind !== 'article' && (
        <div className="progression-card">
          <div className="ai-card-title">下一章大纲</div>
          {orderedOutlineForPicker.length > 0 && (
            <div className="beat-picker-row">
              <span className="beat-picker-label">同步大纲：</span>
              <select
                className="text-input-sm"
                value={selectedBeat ? selectedBeat.id : '__none__'}
                onChange={(e) => setSelectedBeatId(e.target.value)}
                aria-label="选择要遵循的分章大纲"
              >
                <option value="__none__">不绑大纲（自由推进）</option>
                {orderedOutlineForPicker.map((b) => (
                  <option key={b.id} value={b.id}>
                    第 {b.chapterNum} 章 · {sanitizeChapterTitle(b.title, b.chapterNum)}
                    {b.status === 'written' ? ' [已写]' : ' [待写]'}
                  </option>
                ))}
              </select>
            </div>
          )}

          {selectedBeat && (
            <div className="active-beat-preview">
              <strong>大纲目标：</strong>
              {selectedBeat.goal}
            </div>
          )}
        </div>
      )}

      {action === 'rewrite' && (
        <div className={`selection-quote ${effectiveSelection?.text ? 'has-text' : ''}`}>
          {effectiveSelection?.text ? (
            <>
              <div className="selection-quote-head">
                <span>已捕获选中原文（{effectiveSelection.text.length} 字）</span>
              </div>
              <p className="selection-quote-body">
                {effectiveSelection.text.length > 120
                  ? `${effectiveSelection.text.slice(0, 120)}…`
                  : effectiveSelection.text}
              </p>
            </>
          ) : (
            <span>提示：请先在中间编辑器用鼠标选中要润色或扩写的段落。</span>
          )}
        </div>
      )}

      <form
        className="ai-prompt-form"
        onSubmit={(e) => {
          e.preventDefault();
          void runGeneration();
        }}
      >
        <div className="ai-section-label">补充要求（可选）</div>
        <AutoResizeTextarea
          className="textarea-input-sm ai-prompt-input"
          minRows={3}
          maxHeight={180}
          expandTitle="AI 写作指令编辑"
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          placeholder={placeholderByAction[action]}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault();
              void runGeneration();
            }
          }}
        />

        <div className="ai-words-field">
          <div className="ai-section-label">目标字数</div>
          <div className="ai-words-chips" role="group" aria-label="目标生成字数">
            {[1000, 2000, 3000, 5000, 6500].map((words) => (
              <button
                key={words}
                type="button"
                className={`ai-words-chip${targetWords === words ? ' active' : ''}`}
                onClick={() => setTargetWords(words)}
                title="目标生成字数（选 5000 / 6500 字自动开启三幕长章接力）"
              >
                {words}
              </button>
            ))}
          </div>
        </div>

        <div className="ai-context-checklist" aria-label="本次生成上下文清单">
          <span className="ai-context-item on">
            ✓ 已读取前文 {contextLimit.toLocaleString('zh-CN')} 字
          </span>
          <span
            className={`ai-context-item${includeLore && loreCount > 0 ? ' on' : ''}`}
          >
            {includeLore && loreCount > 0 ? '✓' : '○'} 设定 {loreCount} 条
          </span>
          <span className={`ai-context-item${selectedBeat ? ' on' : ''}`}>
            {selectedBeat
              ? `✓ 大纲：第 ${selectedBeat.chapterNum} 章`
              : '○ 未绑定大纲'}
          </span>
          <span
            className={`ai-context-item${
              includeLore && openForeshadowCount > 0 ? ' on' : ''
            }`}
          >
            {includeLore && openForeshadowCount > 0 ? '✓' : '○'} 伏笔{' '}
            {openForeshadowCount} 条
          </span>
          <span
            className={`ai-context-item${
              includeReferences && project.references.length > 0 ? ' on' : ''
            }`}
          >
            {includeReferences && project.references.length > 0 ? '✓' : '○'} 文风参考
          </span>
          <span className={`ai-context-item${includeRag ? ' on' : ''}`}>
            {includeRag ? '✓' : '○'} 历史原文召回
          </span>
          <span className={`ai-context-item${activeGuidanceCount > 0 ? ' on' : ''}`}>
            {activeGuidanceCount > 0 ? '✓' : '○'} 创作指导 {activeGuidanceCount} 条
          </span>
          <span className={`ai-context-item${includeAntiAi ? ' on' : ''}`}>
            {includeAntiAi ? '✓' : '○'} 去 AI 味
          </span>
          <span className={`ai-context-item${extraSystemGuidance ? ' on' : ''}`}>
            {extraSystemGuidance ? '✓ 创作偏好' : '○ 创作偏好'}
          </span>
        </div>

        <div className="ai-visible-preset-bar">
          <span className="ai-visible-preset-label">当前模板</span>
          <select
            className="text-input-sm"
            value={activePromptPreset?.id ?? ''}
            onChange={(e) => setSelectedPresetId(e.target.value)}
            aria-label="选择提示词模板"
          >
            <optgroup label={`推荐 · ${WRITING_ACTION_LABELS[action]}`}>
              {matchingPresets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {defaultPromptsByAction?.[action] === p.id ? '（默认）' : ''}
                </option>
              ))}
            </optgroup>
            {otherAvailablePresets.length > 0 && (
              <optgroup label="其他可用模板">
                {otherAvailablePresets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}（{WRITING_ACTION_LABELS[p.action]}）
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          <button
            type="button"
            className="btn-ghost-sm"
            onClick={onOpenPromptManager}
            title="管理、导入/导出与分任务配置默认提示词模板"
          >
            <FileEdit size={12} />
            <span>管理</span>
          </button>
        </div>

        <button
          type="button"
          className="ai-advanced-toggle"
          aria-expanded={showAdvanced}
          onClick={() => setShowAdvanced((v) => !v)}
        >
          {showAdvanced ? '▾ 高级选项' : '▸ 高级选项'}
        </button>

        {showAdvanced && (
          <div className="ai-advanced-body">
            <div className="ai-model-card">
              <div className="ai-model-card-top">
                <span className="ai-model-label">
                  <Cpu size={13} /> 当前写作模型
                </span>
                <div className="ai-card-links">
                  <button type="button" className="btn-ghost-sm" onClick={onOpenPromptManager}>
                    <SlidersHorizontal size={12} />
                    <span>提示词</span>
                  </button>
                  <button type="button" className="btn-ghost-sm" onClick={onOpenModelSettings}>
                    <Settings size={12} />
                    <span>模型</span>
                  </button>
                </div>
              </div>

              <select
                className="text-input-sm"
                value={activeProfile?.id ?? ''}
                onChange={(e) => onSelectActiveProfile(e.target.value)}
                aria-label="快速切换写作模型"
              >
                {aiSettings.profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.model})
                  </option>
                ))}
              </select>
              {writingTaskAssigned && (
                <div className="ai-model-task-note">
                  正文写作已单独指定：{describeTaskProfile(aiSettings, 'writing')}（在设置 → 模型配置中修改）
                </div>
              )}
            </div>

            <div className="preset-selector-box">
              <div className="context-controls">
                <label className="check-chip">
                  <input
                    type="checkbox"
                    checked={includeReferences}
                    onChange={(e) => setIncludeReferences(e.target.checked)}
                  />
                  <span>文风/原著</span>
                </label>
                <label className="check-chip">
                  <input
                    type="checkbox"
                    checked={includeLore}
                    onChange={(e) => setIncludeLore(e.target.checked)}
                  />
                  <span>设定/关系/状态</span>
                </label>
                <label
                  className="check-chip"
                  title="自动从本地全文向量索引召回早期相关原文细节，防止长篇后期遗忘前情"
                >
                  <input
                    type="checkbox"
                    checked={includeRag}
                    onChange={(e) => setIncludeRag(e.target.checked)}
                  />
                  <span>历史原文召回</span>
                </label>
                <label
                  className="check-chip"
                  title="注入高频 AI 套话禁用黑名单 + Few-Shot 原著文风范本 + 句式呼吸感硬约束"
                >
                  <input
                    type="checkbox"
                    checked={includeAntiAi}
                    onChange={(e) => setIncludeAntiAi(e.target.checked)}
                  />
                  <span>去 AI 味</span>
                </label>
                <button
                  type="button"
                  className="icon-btn-xs"
                  onClick={onOpenStyleGuard}
                  title="配置去 AI 味黑名单与原著 Few-Shot 文风样本"
                  aria-label="配置去 AI 味黑名单"
                >
                  <Eraser size={12} />
                </button>
              </div>
            </div>

            <div className="context-controls">
              <span className="beat-picker-label">历史原文长度：</span>
              <select
                className="mini-select"
                value={contextLimit}
                onChange={(e) => setContextLimit(Number(e.target.value))}
                title="历史原文长度"
                aria-label="历史原文长度"
              >
                <option value={2000}>2k</option>
                <option value={3000}>3k</option>
                <option value={5000}>5k</option>
              </select>
            </div>

            <div className="ai-prompt-actions">
              <button
                type="button"
                className="btn-ghost-sm"
                onClick={() => setShowPromptPreview((v) => !v)}
                title="查看实际拼装发送给大模型的完整 Prompt"
              >
                <Eye size={12} />
                <span>{showPromptPreview ? '隐藏 Prompt' : '查看 Prompt'}</span>
              </button>
            </div>

            {showPromptPreview && promptPreview && (
              <div className="prompt-preview-box">
                <div className="prompt-preview-label">实际发送给大模型的上下文预览</div>
                <pre className="prompt-preview-code">
                  {promptPreview.messages
                    .map((m) => `[${m.role.toUpperCase()}]\n${m.content}`)
                    .join('\n\n────────\n\n')}
                </pre>
              </div>
            )}
          </div>
        )}

        <div className="ai-prompt-actions">
          {streaming ? (
            <button
              type="button"
              className="btn-danger-sm ai-submit-main"
              onClick={handleStop}
            >
              <Square size={12} />
              <span>停止生成</span>
            </button>
          ) : (
            <button
              type="submit"
              className="btn-primary-sm ai-submit-main"
              disabled={!activeProfile || !chapter}
            >
              <Send size={12} />
              <span>
                {action === 'continue' && effectiveContinueMode === 'next_chapter'
                  ? `生成第 ${nextChapterNumDisplay} 章`
                  : `开始${WRITING_ACTION_LABELS[action]}`}
              </span>
            </button>
          )}
        </div>
      </form>

      {errorMsg && <div className="inline-error">{errorMsg}</div>}

      {(reasoning || output || streaming || visibleDrafts.length > 0) && (
        <div className="ai-stream-output-box">
          {visibleDrafts.length > 0 && (
            <div className="ai-version-bar">
              {visibleDrafts.map((d, i) => (
                <div
                  key={d.id}
                  className={`ai-version-tab${d.id === activeDraftId ? ' active' : ''}${d.adopted ? ' adopted' : ''}`}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleSelectVersion(d)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleSelectVersion(d);
                    }
                  }}
                  title={`版本 ${versionLabel(i)}${d.adopted ? ' · 已采用' : ''}`}
                >
                  <span>版本 {versionLabel(i)}</span>
                  {d.branch && <span className="ai-branch-badge">分支</span>}
                  {d.adopted && <span className="ai-adopted-badge">已采用</span>}
                  <button
                    type="button"
                    className="ai-version-del"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteVersion(d.id);
                    }}
                    title={`删除版本 ${versionLabel(i)}`}
                    aria-label={`删除版本 ${versionLabel(i)}`}
                  >
                    ×
                  </button>
                </div>
              ))}
              {visibleDrafts.length >= 2 && (
                <button
                  type="button"
                  className={`ai-compare-toggle${showCompare ? ' active' : ''}`}
                  onClick={() => {
                    setShowCompare((prev) => {
                      const next = !prev;
                      if (next) setCompareDraftId(null);
                      return next;
                    });
                  }}
                >
                  对比版本
                </button>
              )}
            </div>
          )}

          {draftSel && activeDraft && !streaming && !showCompare && (
            <div className="ai-revise-bar">
              <span className="ai-revise-sel-label">
                已选中 {draftSel.end - draftSel.start} 字
              </span>
              <AutoResizeTextarea
                className="textarea-input-sm ai-revise-input"
                minRows={1}
                maxHeight={90}
                expandTitle="局部修改要求"
                value={reviseInstruction}
                onChange={(e) => setReviseInstruction(e.target.value)}
                placeholder="例如：这段对白太生硬，改得更口语化；结尾留个反转"
              />
              <button
                type="button"
                className="btn-primary-sm"
                disabled={reviseBusy}
                onClick={() => void reviseDraftPassage()}
              >
                {reviseBusy ? '修改中…' : '生成修改版'}
              </button>
              <button
                type="button"
                className="btn-ghost-sm"
                onClick={() => {
                  setDraftSel(null);
                  setReviseInstruction('');
                  setRevisePreview('');
                }}
              >
                取消
              </button>
              {revisePreview && (
                <pre className="ai-revise-preview">{revisePreview}</pre>
              )}
            </div>
          )}

          {reasoning && (
            <div className="reasoning-block">
              <button
                type="button"
                className="reasoning-toggle"
                onClick={() => setShowReasoning((v) => !v)}
              >
                {showReasoning ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                <span>模型思考过程（{reasoning.length} 字）</span>
              </button>
              {showReasoning && <pre className="reasoning-text">{reasoning}</pre>}
            </div>
          )}

          {action === 'rewrite' && capturedSelection?.text && (
            <div className="diff-compare-original">
              <div className="diff-label">原片段</div>
              <div className="diff-original-text">{capturedSelection.text}</div>
            </div>
          )}

          <div className="diff-label-row">
            <span className="diff-label">
              {action === 'rewrite'
                ? '改写结果预览'
                : `已生成 ${generatedWords.toLocaleString()} 字 / 目标 ${targetWords.toLocaleString()} 字`}
            </span>
            {activeDraft && (
              <span className="ai-draft-meta">
                {[
                  activeDraft.modelName,
                  `${activeDraft.wordCount} 字`,
                  `${(activeDraft.durationMs / 1000).toFixed(1)}s`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            )}
            {streaming && (
              <span className="streaming-dot">{stageHint || '流式生成中…'}</span>
            )}
          </div>

          {effectiveContinueMode === 'next_chapter' &&
            action === 'continue' &&
            project.kind !== 'article' && (
              <div className="draft-title-bar">
                <span>新章标题：</span>
                <input
                  type="text"
                  className="text-input-sm"
                  value={draftChapterTitle}
                  onChange={(e) => {
                    const value = e.target.value;
                    setDraftChapterTitle(value);
                    draftChapterTitleRef.current = value;
                    if (activeDraftId) {
                      const next = draftsRef.current.map((d) =>
                        d.id === activeDraftId ? { ...d, title: value } : d
                      );
                      setDraftsSynced(next);
                      schedulePersistDrafts();
                    }
                  }}
                  placeholder={`第 ${lastTargetChapterNum} 章`}
                />
              </div>
            )}

          {showCompare && activeDraft && !streaming ? (
            <div className="ai-compare-grid">
              <div>
                <div className="diff-label">
                  当前：版本 {versionLabel(activeDraftIndex)}
                </div>
                <pre className="ai-compare-pre">{activeDraft.content}</pre>
              </div>
              <div>
                <div className="diff-label-row">
                  <span className="diff-label">对比版本</span>
                  <select
                    className="ai-compare-select"
                    value={effectiveCompareDraftId}
                    onChange={(e) => setCompareDraftId(e.target.value)}
                  >
                    {visibleDrafts
                      .filter((d) => d.id !== activeDraft.id)
                      .map((d) => (
                        <option key={d.id} value={d.id}>
                          版本{' '}
                          {versionLabel(
                            visibleDrafts.findIndex((item) => item.id === d.id)
                          )}
                        </option>
                      ))}
                    {chapter && chapter.content.trim().length > 0 && (
                      <option value="__original__">当前章原文</option>
                    )}
                  </select>
                </div>
                <pre className="ai-compare-pre">
                  {effectiveCompareDraftId === '__original__'
                    ? chapter?.content ?? ''
                    : compareDraft?.content ?? ''}
                </pre>
              </div>
            </div>
          ) : activeDraft ? (
            <textarea
              ref={outputTextareaRef}
              className="ai-output-editable"
              value={output}
              onChange={(e) => {
                const value = e.target.value;
                setOutput(value);
                if (activeDraftId) {
                  const next = draftsRef.current.map((d) =>
                    d.id === activeDraftId
                      ? { ...d, content: value, wordCount: countTextWords(value).total }
                      : d
                  );
                  setDraftsSynced(next);
                  schedulePersistDrafts();
                }
              }}
              onSelect={(e) => syncDraftSelection(e.currentTarget)}
              onKeyUp={(e) => syncDraftSelection(e.currentTarget)}
              onMouseUp={(e) => syncDraftSelection(e.currentTarget)}
              placeholder={streaming ? '正在思考并生成中…' : ''}
              spellCheck={false}
            />
          ) : (
            <div className="ai-output-empty-hint">选择一个版本查看，或重新生成</div>
          )}

          {deslopReport && (() => {
            const levelInfo = deslopLevelFromReport(deslopReport);
            return (
              <div className={`flavor-mini-bar level-${levelInfo.level}`}>
                <div className="flavor-mini-left">
                  <span className={`flavor-level-pill level-${levelInfo.level}`}>
                    {deslopScanning
                      ? '检测中…'
                      : `${levelInfo.label} (${deslopReport.counts.total})`}
                  </span>
                  <span className="flavor-mini-detail">
                    {deslopReport.counts.total > 0
                      ? `硬阻断 ${deslopReport.counts.blocking} · 需复核 ${deslopReport.counts.review_required} · 建议 ${deslopReport.counts.advisory}${humanizeSummary ? `｜${humanizeSummary}` : ''}`
                      : (humanizeSummary ?? '未命中 AI 句式/退化指纹')}
                  </span>
                </div>
                <div className="flavor-mini-actions">
                  {prePolishDraft && (
                    <button
                      type="button"
                      className="btn-ghost-sm"
                      onClick={() => {
                        setOutput(prePolishDraft);
                        setPrePolishDraft(null);
                        setHumanizeSummary(null);
                      }}
                      title="还原去 AI 味精修前的初稿"
                    >
                      <Undo2 size={11} />
                      <span>还原</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-secondary-sm"
                    onClick={() => void handleHumanizeOutput()}
                    title="去 AI 味局部精修：只改写检测命中的段落 → 标点规范化 → 复扫，最多 3 轮；未命中段落一字不动，可一键还原初稿"
                  >
                    <Eraser size={11} />
                    <span>一键去 AI 味精修</span>
                  </button>
                </div>
              </div>
            );
          })()}

          {deslopReport && paragraphHighlights.length > 0 && (
            <div className="deslop-paragraph-list">
              <div className="deslop-paragraph-head">
                <span>
                  命中段落（{paragraphHighlights.length} 段）· 点击定位高亮，精修只改这些段落
                </span>
              </div>
              {paragraphHighlights.slice(0, 8).map((p) => {
                const oneLine = p.text.replace(/\s+/g, ' ');
                return (
                  <button
                    key={p.index}
                    type="button"
                    className={`deslop-paragraph-item sev-${p.severity}`}
                    onClick={() => focusOutputRange(p.start, p.end)}
                    title="在输出框中选中并高亮这一段"
                  >
                    <span className={`deslop-sev-pill sev-${p.severity}`}>
                      {deslopSeverityLabel(p.severity)}
                    </span>
                    <span className="deslop-paragraph-idx">第{p.index}段</span>
                    <span className="deslop-paragraph-text">
                      {oneLine.slice(0, 90)}
                      {oneLine.length > 90 ? '…' : ''}
                    </span>
                    <span className="deslop-paragraph-reasons">
                      {p.labels.slice(0, 3).join(' · ')}
                    </span>
                  </button>
                );
              })}
              {paragraphHighlights.length > 8 && (
                <div className="deslop-paragraph-more">
                  …另有 {paragraphHighlights.length - 8} 段命中，精修会按严重级别依次处理
                </div>
              )}
            </div>
          )}

          {!streaming && hasResult && activeDraft && !showCompare && (
            <div className="ai-output-actions-wrap">
              {activeDraft?.branch ? (
                <button
                  type="button"
                  className="btn-primary-sm"
                  onClick={() => {
                    onApplyReplaceChapter(
                      output,
                      '已用分支草稿替换当前章正文（可一键撤回）'
                    );
                    markActiveDraftAdopted();
                    setOutput('');
                    setReasoning('');
                  }}
                  title="用该分支草稿替换当前章正式正文，可一键撤回"
                >
                  <Replace size={12} />
                  <span>替换当前章正文</span>
                </button>
              ) : canReplaceSelection && capturedSelection ? (
                <button
                  type="button"
                  className="btn-primary-sm"
                  onClick={() => {
                    onApplyReplaceSelection(
                      capturedSelection.start,
                      capturedSelection.end,
                      output
                    );
                    markActiveDraftAdopted();
                    setCapturedSelection(null);
                    setOutput('');
                    setReasoning('');
                  }}
                >
                  <Replace size={12} />
                  <span>替换选中原文</span>
                </button>
              ) : action === 'outline' ? (
                <button
                  type="button"
                  className="btn-primary-sm"
                  onClick={() => {
                    onApplyToChapterNotes(output);
                    markActiveDraftAdopted();
                    setOutput('');
                    setReasoning('');
                  }}
                >
                  <BookOpenCheck size={12} />
                  <span>写入本章细纲</span>
                </button>
              ) : effectiveContinueMode === 'next_chapter' && project.kind !== 'article' ? (
                <button
                  type="button"
                  className="btn-primary-sm"
                  onClick={() => {
                    onApplyAsNewChapter(
                      finalChapterTitle,
                      output,
                      lastTargetBeat?.id,
                      lastTargetChapterNum
                    );
                    markActiveDraftAdopted();
                    setSelectedBeatId('');
                    setOutput('');
                    setReasoning('');
                  }}
                  title="新建章节并自动切到该章、更新最新章号，下次续写自动推进到下一章"
                >
                  <FilePlus2 size={12} />
                  <span>采纳为「{finalChapterTitle}」</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-primary-sm"
                  onClick={() => {
                    onApplyAtCursor(output);
                    markActiveDraftAdopted();
                    setOutput('');
                    setReasoning('');
                  }}
                >
                  <ListPlus size={12} />
                  <span>插入光标处</span>
                </button>
              )}

              {(action === 'continue' || action === 'expand') && (
                <button
                  type="button"
                  className="btn-secondary-sm"
                  onClick={() => void runGeneration({ extendExistingDraft: true })}
                  title="嫌当前篇幅不够长？点此直接顺着当前预览末尾再续写约 2000 字（严守本章边界不越界）"
                >
                  <PlusCircle size={12} />
                  <span>继续加长 (+2000字)</span>
                </button>
              )}

              <button
                type="button"
                className="btn-secondary-sm"
                onClick={() => {
                  onApplyAppend(output);
                  markActiveDraftAdopted();
                  setOutput('');
                  setReasoning('');
                }}
                title="追加到当前章末尾并清空本条预览，防止误触重复追加"
              >
                <ArrowDownToLine size={12} />
                <span>追加章末</span>
              </button>

              <button
                type="button"
                className="btn-ghost-sm"
                onClick={() => void runGeneration()}
                title="按同样要求重新生成"
              >
                <RefreshCw size={12} />
                <span>重写</span>
              </button>

              <button
                type="button"
                className="btn-ghost-sm"
                onClick={() => {
                  const id = activeDraft?.id ?? activeDraftId;
                  if (id) handleDeleteVersion(id);
                }}
                title="删除此版本"
              >
                <Trash2 size={12} />
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
