import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  FilePlus2,
  ListChecks,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Square,
  Trash2,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import type { AiSettings } from '../../types/ai';
import {
  CONFLICT_TYPE_LABELS,
  STORY_FACT_KIND_LABELS,
  type BookBible,
  type ChapterPlan,
  type ConflictIssue,
  type ProseExampleKey,
  type StoryFact,
} from '../../types/bookCreation';
import type { Chapter, OutlineBeat, ProjectData } from '../../types/models';
import type { PromptPreset } from '../../types/prompts';
import {
  buildGlobalPreferenceBlock,
  getPromptFlowCategory,
  type DefaultPromptsByAction,
  type GlobalWritingPreference,
} from '../../utils/promptIO';
import {
  BOOK_CREATION_PROMPT_IDS,
  PROSE_EXAMPLES,
  getEffectiveBookCreationPrompt,
  renderPromptTemplate,
} from '../../prompts/bookCreationPrompts';
import {
  beginTask, updateTask, endTask, cancelTask, isTaskRunning, dismissTask,
  cancelBackgroundJob,
  getBackgroundJobsSnapshot,
  startOutlinePlanJob,
  subscribeBackgroundJobs,
  type ProjectPatchApplier,
} from '../../utils/backgroundJobs';
import {
  detectMaxChapterNumberInText,
  detectProjectLatestChapterNumber,
  sanitizeChapterTitle,
} from '../../utils/bookAnalyzer';
import {
  buildBibleContextForCheck,
  buildWritingBriefMessages,
  ensureProjectBookBible, syncBookBibleToProject,
  findVolumeAndStage,
  getPreviousChapterTail,
} from '../../utils/briefBuilder';
import { runStructuredJsonPrompt } from '../../utils/jsonHelper';
import { runAiStreamOnce } from '../../utils/streamRunner';
import { resolveTaskProfileId } from '../../utils/taskProfiles';
import { AutoResizeTextarea } from '../AutoResizeTextarea';
import { ModalDialog } from '../ModalDialog';

export interface BatchChapterCandidate {
  title: string;
  summary: string;
  characterNames?: string[];
  foreshadowNote?: string;
}

interface ChapterBeatsPanelProps {
  mode?: 'both' | 'chapter_only' | 'outline_only';
  project: ProjectData;
  chapter: Chapter | null;
  aiSettings: AiSettings;
  presets: PromptPreset[];
  defaultPromptsByAction?: DefaultPromptsByAction;
  globalWritingPref?: GlobalWritingPreference;
  onOpenPromptManager?: () => void;
  batchModalRequestNonce?: number;
  outlineTabRequestNonce?: number;
  onUpdateBible: (nextBible: BookBible) => void;
  onUpdateOutline: (nextOutline: OutlineBeat[]) => void;
  onApplyBackgroundPatch: ProjectPatchApplier;
  onAppendStoryFacts: (newFacts: StoryFact[]) => void;
  onAppendBatchChapters: (volumeId: string, chapters: BatchChapterCandidate[]) => void;
  onOpenBeatInBeats: (beat: OutlineBeat) => void;
  onWriteFromBeat: (beat: OutlineBeat) => void;
  onApplyDraftToChapter: (chapterId: string, content: string, mode: 'replace' | 'append') => Promise<void>;
  onEditDraft: (content: string) => void;
  chapterRequest?: { chapterId?: string } | null;
  onOpenStoryBible: (
    tab?: 'profile' | 'volumes' | 'characters' | 'world' | 'storylines' | 'facts'
  ) => void;
  onShowToast: (msg: string) => void;
}

const PROSE_KEYS: ProseExampleKey[] = [
  'subtext',
  'daily_detail',
  'action_consequence',
  'reveal_tension',
];

export function ChapterBeatsPanel({
  mode = 'both',
  project,
  chapter,
  aiSettings,
  presets,
  defaultPromptsByAction,
  globalWritingPref,
  onOpenPromptManager,
  batchModalRequestNonce = 0,
  outlineTabRequestNonce = 0,
  onUpdateBible,
  onUpdateOutline,
  onApplyBackgroundPatch,
  onAppendStoryFacts,
  onAppendBatchChapters,
  onOpenBeatInBeats,
  onWriteFromBeat,
  onApplyDraftToChapter, onEditDraft, chapterRequest,
  onOpenStoryBible,
  onShowToast,
}: ChapterBeatsPanelProps) {
  const bible = useMemo(() => ensureProjectBookBible(project), [project]);

  const [innerTab, setInnerTab] = useState<'chapter' | 'outline'>('chapter');
  const effectiveTab: 'chapter' | 'outline' =
    mode === 'chapter_only' ? 'chapter' : mode === 'outline_only' ? 'outline' : innerTab;
  const [lastHandledOutlineNonce, setLastHandledOutlineNonce] = useState(0);
  if (outlineTabRequestNonce > lastHandledOutlineNonce) {
    setLastHandledOutlineNonce(outlineTabRequestNonce);
    setInnerTab('outline');
  }

  useEffect(() => {
    if (chapterRequest) setInnerTab('chapter');
  }, [chapterRequest]);

  // Subscribe to background outline planning job
  const allBgJobs = useSyncExternalStore(
    subscribeBackgroundJobs,
    getBackgroundJobsSnapshot
  );
  const outlineJob = allBgJobs.find(
    (j) => j.projectId === project.id && j.kind === 'outline_plan'
  );
  const planningOutline = Boolean(outlineJob?.running);
  const planStage = outlineJob?.stage ?? '';
  const planPreview = outlineJob?.streamPreview ?? '';
  const planError = outlineJob?.error ?? null;

  const [authorDirection, setAuthorDirection] = useState('');
  const [planBeatCount, setPlanBeatCount] = useState(3);
  const [showWrittenArchive, setShowWrittenArchive] = useState(false);

  const latestChapterNum = useMemo(
    () => detectProjectLatestChapterNumber(project),
    [project]
  );

  const pendingOutlineBeats = useMemo(
    () =>
      [...project.outline]
        .filter((b) => b.status !== 'written')
        .sort((a, b) => a.chapterNum - b.chapterNum),
    [project.outline]
  );

  const writtenOutlineBeats = useMemo(
    () =>
      [...project.outline]
        .filter((b) => b.status === 'written')
        .sort((a, b) => a.chapterNum - b.chapterNum),
    [project.outline]
  );

  // Resolve current chapter's linked outline beat (if any) so chapter summary stays synced with outline!
  const linkedOutlineBeat = useMemo(() => {
    if (!chapter) return null;
    const byId = project.outline.find((b) => b.linkedChapterId === chapter.id);
    if (byId) return byId;
    const chNum = detectMaxChapterNumberInText(chapter.title);
    if (chNum > 0) {
      return project.outline.find((b) => b.chapterNum === chNum) ?? null;
    }
    return null;
  }, [chapter, project.outline]);

  const currentPlan: ChapterPlan | null = useMemo(() => {
    if (!chapter) return null;
    const detectedNum = detectMaxChapterNumberInText(chapter.title);
    const existing = bible.chapterPlans[chapter.id];
    if (existing) {
      const resolvedNo = detectedNum > 0 ? detectedNum : existing.chapterNo;
      const resolvedSummary =
        existing.summary.trim() || linkedOutlineBeat?.goal || chapter.summary || '';
      if (resolvedNo !== existing.chapterNo || resolvedSummary !== existing.summary) {
        return { ...existing, chapterNo: resolvedNo, summary: resolvedSummary };
      }
      return existing;
    }
    const volOrder = new Map(project.volumes.map((v, i) => [v.id, i]));
    const ordered = [...project.chapters].sort((a, b) => {
      const va = volOrder.get(a.volumeId) ?? 0;
      const vb = volOrder.get(b.volumeId) ?? 0;
      if (va !== vb) return va - vb;
      return a.order - b.order;
    });
    const idx = ordered.findIndex((c) => c.id === chapter.id);
    const cleanTitle = chapter.title
      .replace(/^第\s*[0-9一二两三四五六七八九十百千万零〇]+\s*[章回节话]\s*[:：\-—·\s]*/i, '')
      .trim();
    return {
      chapterId: chapter.id,
      volumeId: chapter.volumeId,
      stageId: bible.volumes.find((v) => v.id === chapter.volumeId)?.stages[0]?.id,
      chapterNo: detectedNum > 0 ? detectedNum : idx >= 0 ? idx + 1 : 1,
      title: cleanTitle || chapter.title,
      summary: linkedOutlineBeat?.goal || chapter.summary || chapter.notes || '',
      beats: [],
      endHook: '',
      characterIds: bible.characters
        .filter((c) => c.role === 'protagonist')
        .map((c) => c.id),
      storylineIds: bible.storylines
        .filter((s) => s.lineType === 'main')
        .map((s) => s.id),
      targetWords: 2500,
      maxWords: 3500,
    };
  }, [bible, chapter, linkedOutlineBeat, project.chapters, project.volumes]);

  const [beatCount, setBeatCount] = useState(5);
  const [selectedProse, setSelectedProse] = useState<ProseExampleKey[]>([]);
  const [includeStage, setIncludeStage] = useState(true);
  const [includeFacts, setIncludeFacts] = useState(true);
  const [rewriteInstruction, setRewriteInstruction] = useState('');
  const [showRewriteBox, setShowRewriteBox] = useState(false);
  const [charPickerOpen, setCharPickerOpen] = useState(false);
  const [charSearch, setCharSearch] = useState('');
  const writingPresets = useMemo(
    () => presets.filter((p) => getPromptFlowCategory(p) === 'writing'),
    [presets]
  );
  const outlinePresets = useMemo(
    () => presets.filter((p) => getPromptFlowCategory(p) === 'wizard'),
    [presets]
  );
  const defaultChapterPresetId =
    defaultPromptsByAction?.expand ?? defaultPromptsByAction?.continue ?? '';
  const defaultOutlinePresetId = defaultPromptsByAction?.outline ?? '';
  const [manualWritePresetId, setManualWritePresetId] = useState<string | null>(null);
  const [manualOutlinePresetId, setManualOutlinePresetId] = useState<string | null>(null);
  const activeWritePresetId = manualWritePresetId ?? defaultChapterPresetId;
  const activeOutlinePresetId = manualOutlinePresetId ?? defaultOutlinePresetId;
  const activeWritePreset = useMemo(() => {
    if (!activeWritePresetId || activeWritePresetId === '__none__') return null;
    return writingPresets.find((p) => p.id === activeWritePresetId) ?? null;
  }, [activeWritePresetId, writingPresets]);
  const activeOutlinePreset = useMemo(() => {
    if (!activeOutlinePresetId || activeOutlinePresetId === '__none__') return null;
    return outlinePresets.find((p) => p.id === activeOutlinePresetId) ?? null;
  }, [activeOutlinePresetId, outlinePresets]);

  const [localTask, setBusyTask] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const jobKey = 'fine:' + project.id + ':' + chapter?.id;
  const fineJob = allBgJobs.find(j => j.key === jobKey);
  const [writing, setWriting] = useState<{ id: string; content: string } | null>(null);
  const applying = !!writing && writing.id === chapter?.id;
  const busyTask = applying ? '正在写入并保存…' : fineJob?.running ? fineJob.stage || '正在准备…' : localTask;
  const streamDraft = (applying && writing.content) || fineJob?.streamPreview || chapter?.beatsDraft?.content || '';
  const streamMode = chapter?.beatsDraft?.mode ?? 'from_scratch';
  const previewRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (innerTab === 'chapter' && !fineJob?.running && chapter?.beatsDraft && (fineJob?.endedAt || chapterRequest))
      previewRef.current?.scrollIntoView({ block: 'nearest' });
  }, [innerTab, fineJob?.endedAt, chapterRequest, chapter?.id]);

  type FineMode = NonNullable<Chapter['beatsDraft']>['mode'];
  const runFine = async (
    title: string, mode: FineMode | null, role: 'planning' | 'writing' | 'polish',
    execute: (ctx: {
      ac: AbortController; profileSnapshotId: string;
      stage: (text: string) => void; preview: (text: string) => void;
    }) => Promise<void>
  ) => {
    if (!chapter || isTaskRunning(jobKey) || !window.inkforge) return;
    const ac = new AbortController();
    beginTask({ key: jobKey, kind: 'fine_write', projectId: project.id, chapterId: chapter.id,
      projectTitle: project.title, label: title + ' · ' + project.title + ' / ' + chapter.title, controller: ac });
    const stage = (text: string) => updateTask(jobKey, { stage: text });
    let draft = '';
    const preview = (text: string) => {
      draft = text;
      updateTask(jobKey, { streamPreview: text });
    };
    stage(title + ' · 正在准备…');
    setErrorMsg(null);
    let error: string | null = null;
    let snapshotId: string | undefined;
    try {
      const profileId = resolveTaskProfileId(aiSettings, role, aiSettings.activeProfileId);
      const snapshot = await window.inkforge.createProfileSnapshot(profileId ?? undefined);
      if (!snapshot) throw Error('请先配置模型');
      snapshotId = snapshot.snapshotId;
      if (!ac.signal.aborted) await execute({ ac, profileSnapshotId: snapshotId, stage, preview });
      if (mode && !draft.trim() && !ac.signal.aborted) throw Error('模型没有返回正文，请检查模型配置或重试。');
    } catch (err) {
      if (!ac.signal.aborted) error = err instanceof Error ? err.message : String(err);
    }
    if (snapshotId) await window.inkforge.releaseProfileSnapshot(snapshotId).catch(() => undefined);
    let saveFailed = false;
    if (mode && draft.trim()) {
      stage('正在保存章节草稿…');
      try {
        await onApplyBackgroundPatch(project.id, prev => {
          if (!prev.chapters.some(c => c.id === chapter.id)) throw Error('目标章节已删除');
          return { ...prev, chapters: prev.chapters.map(c => c.id === chapter.id
            ? { ...c, beatsDraft: { mode, content: draft } } : c) };
        }, chapter.title + (ac.signal.aborted || error ? ' · 已保留部分草稿' : ' · 草稿已保存'));
      } catch (err) {
        saveFailed = true;
        error = '草稿保存失败，请复制保留：' + String(err);
      }
    }
    const banner = ac.signal.aborted ? (draft ? '已停止，已保留部分草稿' : null)
      : mode ? '已保存 ' + draft.replace(/\s/g, '').length + ' 字，待确认写入' : '细纲已保存';
    endTask(jobKey, { error, banner: error ? null : banner });
    if (saveFailed) updateTask(jobKey, { streamPreview: draft });
  };

  const applyDraft = async (mode: 'replace' | 'append') => {
    if (!chapter || !streamDraft.trim() || busyTask) return;
    setWriting({ id: chapter.id, content: streamDraft });
    setErrorMsg(null);
    try {
      await onApplyDraftToChapter(chapter.id, streamDraft, mode);
      dismissTask(jobKey);
    } catch (err) {
      setErrorMsg('未能写入：' + String(err));
    } finally { setWriting(null); }
  };

  // P1: Fact Extraction Candidate Drawer
  const [extractedFacts, setExtractedFacts] = useState<Array<StoryFact & { checked: boolean }>>(
    []
  );
  const [factsModalOpen, setFactsModalOpen] = useState(false);

  // P1: Conflict Check Drawer
  const [conflictIssues, setConflictIssues] = useState<ConflictIssue[]>([]);
  const [conflictModalOpen, setConflictModalOpen] = useState(false);

  // Batch Plan Next Chapters Modal
  const [batchModalOpen, setBatchModalOpen] = useState(false);
  const [lastHandledNonce, setLastHandledNonce] = useState(0);
  const [batchCount, setBatchCount] = useState(6);
  const [batchDirection, setBatchDirection] = useState('');
  const [batchCandidates, setBatchCandidates] = useState<BatchChapterCandidate[]>([]);

  const abortRef = useRef<AbortController | null>(null);

  if (batchModalRequestNonce > lastHandledNonce) {
    setLastHandledNonce(batchModalRequestNonce);
    setBatchModalOpen(true);
  }

  const updateCurrentPlan = (patch: Partial<ChapterPlan>) => {
    if (!currentPlan) return;
    const nextPlan: ChapterPlan = { ...currentPlan, ...patch };
    onUpdateBible({
      ...bible,
      chapterPlans: {
        ...bible.chapterPlans,
        [nextPlan.chapterId]: nextPlan,
      },
      updatedAt: Date.now(),
    });
  };

  const handleStop = () => {
    if (fineJob?.running) return cancelTask(jobKey);
    abortRef.current?.abort();
    abortRef.current = null;
    setBusyTask(null);
  };

  const createAutoSafetySnapshot = async (note: string) => {
    if (!chapter || !chapter.content.trim() || !window.inkforge) return;
    try {
      await window.inkforge.createSnapshot({
        projectId: project.id,
        chapterId: chapter.id,
        title: chapter.title,
        note,
        content: chapter.content,
      });
    } catch {
      // non-fatal
    }
  };

  // Integrated Outline Planner (from old BookOutlineHub -> 大纲)
  const handleRunOutlinePlan = (mode: 'append' | 'replace_pending') => {
    const highestPendingNum = pendingOutlineBeats.reduce(
      (m, b) => Math.max(m, b.chapterNum),
      0
    );
    const startNum =
      mode === 'replace_pending'
        ? latestChapterNum + 1
        : Math.max(latestChapterNum, highestPendingNum) + 1;
    const outlineExtraGuidance = [
      activeOutlinePreset?.systemPrompt?.trim() ?? '',
      buildGlobalPreferenceBlock(globalWritingPref, 'outline').trim(),
    ]
      .filter(Boolean)
      .join('\n\n');
    void startOutlinePlanJob({
      project,
      startNum,
      beatCount: planBeatCount,
      authorDirection,
      mode,
      extraGuidance: outlineExtraGuidance || undefined,
      profileId:
        resolveTaskProfileId(
          aiSettings,
          'planning',
          aiSettings.analysisProfileId ?? aiSettings.activeProfileId ?? undefined
        ) ?? undefined,
      applyPatch: onApplyBackgroundPatch,
    });
  };

  const handleUpdateBeatItem = (beatId: string, patch: Partial<OutlineBeat>) => {
    const now = new Date().toISOString();
    onUpdateOutline(
      project.outline.map((b) => (b.id === beatId ? { ...b, ...patch, updatedAt: now } : b))
    );
  };

  const handleDeleteBeatItem = (beatId: string) => {
    onUpdateOutline(project.outline.filter((b) => b.id !== beatId));
  };

  const handleAddManualBeat = () => {
    const now = new Date().toISOString();
    const maxBeatNum = project.outline.reduce((m, b) => Math.max(m, b.chapterNum), 0);
    const nextNum = Math.max(latestChapterNum, maxBeatNum) + 1;
    onUpdateOutline([
      ...project.outline,
      {
        id: `beat-${Date.now().toString(36)}`,
        chapterNum: nextNum,
        title: `第 ${nextNum} 章 新章节点`,
        goal: '',
        status: 'pending',
        updatedAt: now,
      },
    ]);
  };

  const handleClearPendingOutline = () => {
    if (pendingOutlineBeats.length === 0) return;
    onUpdateOutline(project.outline.filter((b) => b.status === 'written'));
    onShowToast(`已清空 ${pendingOutlineBeats.length} 条待写大纲`);
  };

  const handleClearWrittenOutline = () => {
    if (writtenOutlineBeats.length === 0) return;
    onUpdateOutline(project.outline.filter((b) => b.status !== 'written'));
    setShowWrittenArchive(false);
    onShowToast(`已清理 ${writtenOutlineBeats.length} 条已写归档记录`);
  };

  const isReasoningModelName = (modelName?: string): boolean => {
    if (!modelName) return false;
    return /reasoner|r1|thinking|flash|qwq|\bo1\b|\bo3\b|\bo4\b/i.test(modelName);
  };

  const getRoleModelName = (role: 'planning' | 'writing' | 'polish'): string => {
    const pid = resolveTaskProfileId(aiSettings, role, aiSettings.activeProfileId);
    return aiSettings.profiles.find((p) => p.id === pid)?.model ?? '';
  };

  const handleExpandBeats = async () => {
    if (!chapter || !currentPlan) return;
    const isReasoningPlan = isReasoningModelName(getRoleModelName('planning'));
    await runFine('展开细纲', null, 'planning', async ({ ac, profileSnapshotId, stage: report }) => {
      report(`正在将本章章纲拆解为 ${beatCount} 拍具体场景细纲…`);
      const preset = getEffectiveBookCreationPrompt(
        presets,
        BOOK_CREATION_PROMPT_IDS.chapterBeats
      );
      const { stage } = findVolumeAndStage(bible, currentPlan.volumeId, currentPlan.stageId);
      const chars = bible.characters
        .filter((c) => currentPlan.characterIds.includes(c.id) || c.role === 'protagonist')
        .map((c) => `- ${c.name}（腔调：${c.voice || c.personality || '自然'}）`)
        .join('\n');
      const stageConstraints = stage
        ? `阶段：${stage.title}｜目标：${stage.goal}｜必发生：${stage.mustHappen.join('；') || '无'}｜严禁出现：${stage.forbidden.join('；') || '无'}`
        : '无特殊阶段边界';

      const userText = renderPromptTemplate(preset.userPromptTemplate, {
        beatCount,
        targetWords: currentPlan.targetWords || 2500,
        wordsPerBeat: Math.round((currentPlan.targetWords || 2500) / Math.max(1, beatCount)),
        chapterSummary: currentPlan.summary || chapter.summary || chapter.title,
        prevChapterTail: getPreviousChapterTail(project, chapter.id),
        chapterCharacters: chars || '（暂未指定出场人物）',
        stageConstraints,
      });

      const { data } = await runStructuredJsonPrompt<{ beats?: string[]; endHook?: string }>({
        taskLabel: '单章细纲拍子展开', profileSnapshotId,
        profileId: resolveTaskProfileId(aiSettings, 'planning', aiSettings.activeProfileId),
        messages: [
          { role: 'system', content: preset.systemPrompt },
          { role: 'user', content: userText },
        ],
        temperature: preset.temperature ?? 0.65,
        maxTokens: isReasoningPlan ? 6144 : 4096,
        signal: ac.signal,
        validate: (d) =>
          Array.isArray(d.beats) && d.beats.length > 0 ? null : '未返回 beats 数组',
      });

      if (ac.signal.aborted) return;
      await onApplyBackgroundPatch(project.id, prev => {
        if (!prev.chapters.some(c => c.id === chapter.id)) throw Error('目标章节已删除');
        const next = ensureProjectBookBible(prev);
        const plan = next.chapterPlans[chapter.id] ?? currentPlan;
        const updated = { ...plan, beats: data.beats!.map(b => String(b).trim()).filter(Boolean),
          endHook: typeof data.endHook === 'string' ? data.endHook.trim() : plan.endHook };
        return syncBookBibleToProject(prev, { ...next, chapterPlans: { ...next.chapterPlans, [chapter.id]: updated }, updatedAt: Date.now() });
      }, chapter.title + ' · 细纲已展开');
    });
  };

  const computeStageMaxTokens = (words: number, isReasoning: boolean) =>
    isReasoning
      ? Math.min(16384, Math.max(10240, Math.round(words * 4.5)))
      : Math.min(8192, Math.max(4096, Math.round(words * 2.4)));

  const handleGenerateDraft = async (
    mode: 'from_scratch' | 'continue_draft' | 'rewrite',
    appendToCurrentPreview = false
  ) => {
    if (!chapter || !currentPlan) return;
    const isReasoningWriter = isReasoningModelName(getRoleModelName('writing'));
    const prevPreview = appendToCurrentPreview ? streamDraft : '';
    const targetWords = Math.max(500, currentPlan.targetWords || 2500);
    await runFine(mode === 'continue_draft' ? '续写正文' : mode === 'rewrite' ? '重写正文' : '按纲生成',
      appendToCurrentPreview ? streamMode : mode, 'writing', async ({ ac, profileSnapshotId, stage, preview }) => {
      if (!appendToCurrentPreview) {
        await createAutoSafetySnapshot(
          mode === 'continue_draft' ? '按纲续写前自动快照' : '按纲生成正文前自动快照'
        );
      }

      // Decide automatic multi-act relay so 3200~10000+ word requests NEVER stop early at ~2500 words!
      const actCount =
        !appendToCurrentPreview && mode !== 'continue_draft'
          ? targetWords >= 5500
            ? 3
            : targetWords >= 3200
              ? 2
              : 1
          : targetWords >= 3600
            ? 2
            : 1;

      const perActWords = Math.round(targetWords / actCount);
      const allBeats = currentPlan.beats.filter((b) => b.trim());
      let stitched = appendToCurrentPreview ? prevPreview : '';

      const runSingleAct = async (params: {
        actIndex: number;
        totalActs: number;
        actMode: 'from_scratch' | 'continue_draft' | 'rewrite';
        actWords: number;
        actBeats?: string[];
        actDirective?: string;
        labelPrefix: string;
      }): Promise<{ text: string; aborted: boolean }> => {
        const thinkingGuard = isReasoningWriter
          ? '【思考控制】思考过程请保持简明（不超过 400 字），切勿在思考中预写整段正文，尽快直接输出正式正文。'
          : '';
        const mergedDirective = [params.actDirective, thinkingGuard]
          .filter(Boolean)
          .join('\n');

        let lastReasoningChars = 0;
        const maxAttempts = 2;

        for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
          if (ac.signal.aborted) return { text: '', aborted: true };
          const isRetry = attempt > 0;
          const attemptLabel = isRetry
            ? `${params.labelPrefix}（思考占满上限，扩容至 16384 重试中）`
            : params.labelPrefix;
          stage(attemptLabel);

          const retryExtra = isRetry
            ? '\n【紧急重试】上次因思考过长耗尽输出预算导致正文为空！本次请尽量跳过长推理，直接开始写正式正文。'
            : '';

          const { messages, temperature } = buildWritingBriefMessages({
            project,
            chapter,
            plan: {
              ...currentPlan,
              targetWords: params.actWords,
              maxWords: Math.max(params.actWords + 1000, Math.round(params.actWords * 1.4)),
            },
            presets,
            mode: params.actMode,
            selectedProseExamples: selectedProse,
            includeStageConstraints: includeStage,
            includeStoryFacts: includeFacts,
            rewriteInstruction,
            existingDraftOverride:
              params.actMode === 'continue_draft'
                ? `${chapter.content && !stitched ? chapter.content : stitched || chapter.content}`
                : undefined,
            stageDirective: `${mergedDirective}${retryExtra}`.trim() || undefined,
            beatsOverride: params.actBeats,
            stageTargetWords: params.actWords,
            extraWritingPreset: activeWritePreset,
            extraSystemGuidance: buildGlobalPreferenceBlock(globalWritingPref, 'writing'),
          });

          let lastUiFlushAt = 0;
          let reasoningChars = 0;
          const baseBeforeAct = stitched;

          const res = await runAiStreamOnce({
            profileSnapshotId,
            profileId: resolveTaskProfileId(aiSettings, 'writing', aiSettings.activeProfileId),
            messages,
            temperature: isRetry ? Math.max(0.5, temperature - 0.15) : temperature,
            maxTokens: isRetry ? 16384 : computeStageMaxTokens(params.actWords, isReasoningWriter),
            signal: ac.signal,
            onChunk: (acc, _contentDelta, reasoningDelta) => {
              if (reasoningDelta) {
                reasoningChars += reasoningDelta.length;
              }
              const now = Date.now();
              if (now - lastUiFlushAt < 90) return;
              lastUiFlushAt = now;
              if (!acc && reasoningChars > 0) {
                stage(`${attemptLabel}（模型思考中 ${reasoningChars} 字）…`);
              } else if (acc) {
                const combinedPreview = baseBeforeAct ? `${baseBeforeAct}\n\n${acc}` : acc;
                const totalNow = combinedPreview.replace(/\s+/g, '').length;
                updateTask(jobKey, { progress: { done: totalNow, total: targetWords } });
                stage(`${attemptLabel}（累计已生成 ${totalNow} / ${targetWords} 字）…`);
                preview(combinedPreview);
              }
            },
          });

          if (res.aborted) return { text: '', aborted: true };
          const text = res.content.trim();
          lastReasoningChars = Math.max(reasoningChars, res.reasoning?.length ?? 0);
          const truncatedEmpty =
            !text && (res.finishReason === 'length' || res.finishReason === 'max_tokens');

          if (text) {
            return { text, aborted: false };
          }
          if (!truncatedEmpty || attempt === maxAttempts - 1) {
            if (truncatedEmpty) {
              throw Error(
                `模型思考内容占满输出上限（思考约 ${lastReasoningChars} 字，正文 0 字），请缩短目标字数或切换非思考模型（如 deepseek-chat）后重试。`
              );
            }
            return { text: '', aborted: false };
          }
        }
        return { text: '', aborted: false };
      };

      for (let i = 0; i < actCount; i += 1) {
        if (ac.signal.aborted) break;
        const isFirst = i === 0;
        const isLast = i === actCount - 1;
        const actMode: 'from_scratch' | 'continue_draft' | 'rewrite' =
          isFirst && !appendToCurrentPreview ? mode : 'continue_draft';

        let actBeats: string[] | undefined;
        if (allBeats.length > 0 && actCount > 1) {
          const startIdx = Math.floor((i * allBeats.length) / actCount);
          const endIdx = isLast
            ? allBeats.length
            : Math.max(startIdx + 1, Math.floor(((i + 1) * allBeats.length) / actCount));
          actBeats = allBeats.slice(startIdx, endIdx);
        }

        let actDirective: string | undefined;
        if (actCount === 2) {
          actDirective = isFirst
            ? `【长章双幕接力 第 1/2 幕】本幕只写本章前半段（约 ${perActWords} 字）：充分展开开场场景、人物互动、冲突蓄势与细节描写，停在局势张力处，严禁提前把整章写完或收尾！`
            : `【长章双幕接力 第 2/2 幕】请无缝紧接上文最后一句继续向下写完本章后半段（约 ${perActWords} 字，严禁重复上幕已写内容），推向高潮并自然收束本章！`;
        } else if (actCount === 3) {
          actDirective =
            i === 0
              ? `【长章三幕接力 第 1/3 幕】本幕只写本章前三分之一（约 ${perActWords} 字）：细致铺开场景、人物对话与伏笔引线，停在自然过渡点，严禁提前剧透或仓促收尾！`
              : i === 1
                ? `【长章三幕接力 第 2/3 幕】无缝紧接第 1 幕最后一句写本章中段（约 ${perActWords} 字，严禁重复前文），将核心冲突与多轮交锋推向白热化，暂不收尾！`
                : `【长章三幕接力 第 3/3 幕】无缝紧接第 2 幕最后一句写完本章后段（约 ${perActWords} 字，严禁重复前文），完成关键转折并按剧情节奏自然收束本章！`;
        }

        const labelPrefix =
          actCount > 1
            ? `分幕接力第 ${i + 1}/${actCount} 幕（目标 ${targetWords} 字）`
            : mode === 'continue_draft'
              ? `末尾接着续写（目标 +${targetWords} 字）`
              : mode === 'rewrite'
                ? `按指令重写本章（目标 ${targetWords} 字）`
                : `按纲生成本章（目标 ${targetWords} 字）`;

        const actRes = await runSingleAct({
          actIndex: i,
          totalActs: actCount,
          actMode,
          actWords: perActWords,
          actBeats,
          actDirective,
          labelPrefix,
        });

        if (actRes.aborted) break;
        if (actRes.text) {
          stitched = stitched ? `${stitched}\n\n${actRes.text}` : actRes.text;
          preview(stitched);
        }
      }

      // Automatic length-shortfall top-up pass: if generated output is still < 80% of targetWords, seamlessly extend once!
      const newlyGenerated = appendToCurrentPreview
        ? stitched.slice(prevPreview.length)
        : stitched;
      const generatedWords = newlyGenerated.replace(/\s+/g, '').length;
      if (
        !ac.signal.aborted &&
        stitched &&
        targetWords >= 2800 &&
        generatedWords < targetWords * 0.8
      ) {
        const deficit = Math.max(800, targetWords - generatedWords);
        const topUpRes = await runSingleAct({
          actIndex: actCount,
          totalActs: actCount + 1,
          actMode: 'continue_draft',
          actWords: deficit,
          actDirective: `【字数不足自动补写】当前已写出约 ${generatedWords} 字，距离目标 ${targetWords} 字还差约 ${deficit} 字。请无缝紧接上面最后一句继续补充本章尚未写透的对话交锋、细节反应与收尾过渡（补足约 ${deficit} 字，严禁重复已写句子，也不要越界写下一章）。`,
          labelPrefix: `已生成 ${generatedWords} 字，自动补足剩余约 ${deficit} 字`,
        });
        if (!topUpRes.aborted && topUpRes.text) {
          stitched = `${stitched}\n\n${topUpRes.text}`;
          preview(stitched);
        }
      }

    });
  };

  // P1: Extract Story Facts & Foreshadows
  const handleExtractFacts = async () => {
    if (!chapter || !currentPlan) return;
    if (chapter.content.trim().length < 60) {
      onShowToast('当前章节正文内容过短，请先写完正文再整理状态');
      return;
    }

    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setBusyTask('正在从本章正文抽取人物状态、关键事件与伏笔（带原文依据）…');
    setErrorMsg(null);

    try {
      const preset = getEffectiveBookCreationPrompt(
        presets,
        BOOK_CREATION_PROMPT_IDS.extractFacts
      );
      const openForeshadows = (project.storyFacts ?? []).filter(
        (f) => f.kind === 'foreshadow' && !f.resolved
      );
      const userText = renderPromptTemplate(preset.userPromptTemplate, {
        characterNames:
          bible.characters.map((c) => c.name).join('、') || '（暂无预设角色表）',
        openForeshadowsWithIds:
          openForeshadows.length > 0
            ? openForeshadows
                .map((f) => `- [${f.id}] 第${f.chapterNo}章：${f.text}`)
                .join('\n')
            : '（暂无未回收伏笔）',
        chapterContent: chapter.content.slice(0, 12000),
      });

      const { data } = await runStructuredJsonPrompt<{
        facts?: Array<{
          kind?: StoryFact['kind'];
          subject?: string;
          predicate?: string;
          object?: string;
          text?: string;
          quote?: string;
          confidence?: number;
          refId?: string | null;
        }>;
      }>({
        taskLabel: '写后状态与伏笔抽取',
        profileId: resolveTaskProfileId(aiSettings, 'extract', aiSettings.activeProfileId),
        messages: [
          { role: 'system', content: preset.systemPrompt },
          { role: 'user', content: userText },
        ],
        temperature: preset.temperature ?? 0.2,
        signal: ac.signal,
        validate: (d) => (Array.isArray(d.facts) ? null : '未返回 facts 数组'),
      });

      const now = Date.now();
      const mapped = (data.facts ?? [])
        .filter((f) => f.text && String(f.text).trim())
        .map((f, idx) => ({
          id: `fact-${now.toString(36)}-${idx}`,
          chapterId: chapter.id,
          chapterNo: currentPlan.chapterNo,
          kind: f.kind ?? 'event',
          subject: String(f.subject ?? '').trim(),
          predicate: String(f.predicate ?? '').trim(),
          object: String(f.object ?? '').trim(),
          text: String(f.text ?? '').trim(),
          quote: String(f.quote ?? '').trim(),
          confidence: Number(f.confidence) || 0.85,
          refId: f.refId ?? null,
          resolved: false,
          createdAt: now,
          checked: true,
        }));

      setExtractedFacts(mapped);
      setFactsModalOpen(true);
    } catch (err) {
      if (!ac.signal.aborted) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (abortRef.current === ac) abortRef.current = null;
      setBusyTask(null);
    }
  };

  // P1: Check Conflicts
  const handleCheckConflicts = async () => {
    if (!chapter) return;
    if (chapter.content.trim().length < 60) {
      onShowToast('当前章节正文内容过短，暂无需核对冲突');
      return;
    }

    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setBusyTask('正在对照人物设定、状态台账与硬规则审查硬冲突…');
    setErrorMsg(null);

    try {
      const preset = getEffectiveBookCreationPrompt(
        presets,
        BOOK_CREATION_PROMPT_IDS.checkConflicts
      );
      const userText = renderPromptTemplate(preset.userPromptTemplate, {
        bibleAndFacts: buildBibleContextForCheck(project, chapter.id),
        draftContent: chapter.content.slice(0, 12000),
      });

      const { data } = await runStructuredJsonPrompt<{
        issues?: Array<Omit<ConflictIssue, 'id' | 'selected'>>;
      }>({
        taskLabel: '设定冲突审查',
        profileId: resolveTaskProfileId(aiSettings, 'extract', aiSettings.activeProfileId),
        messages: [
          { role: 'system', content: preset.systemPrompt },
          { role: 'user', content: userText },
        ],
        temperature: preset.temperature ?? 0.2,
        signal: ac.signal,
        validate: (d) => (Array.isArray(d.issues) ? null : '未返回 issues 数组'),
      });

      const issues: ConflictIssue[] = (data.issues ?? []).map((it, idx) => ({
        id: `iss-${Date.now().toString(36)}-${idx}`,
        type: it.type || 'other',
        severity: it.severity || 'medium',
        text: String(it.text || '').trim(),
        quote: String(it.quote || '').trim(),
        suggestion: String(it.suggestion || '').trim(),
        selected: true,
      }));
      setConflictIssues(issues);
      setConflictModalOpen(true);
    } catch (err) {
      if (!ac.signal.aborted) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (abortRef.current === ac) abortRef.current = null;
      setBusyTask(null);
    }
  };

  // P1: Minimal Revise based on checked conflicts
  const handleMinimalRevise = async () => {
    if (!chapter) return;
    const chosen = conflictIssues.filter((i) => i.selected);
    if (chosen.length === 0) {
      onShowToast('请至少勾选一条需要修订的冲突项');
      return;
    }

    setConflictModalOpen(false);
    await runFine('最小改动修订', 'minimal_revise', 'polish', async ({ ac, profileSnapshotId, stage, preview }) => {
      stage(`正在按 ${chosen.length} 条冲突清单执行最小改动修订…`);
      await createAutoSafetySnapshot('设定冲突最小改动修订前自动快照');
      const preset = getEffectiveBookCreationPrompt(
        presets,
        BOOK_CREATION_PROMPT_IDS.minimalRevise
      );
      const selectedIssuesText = chosen
        .map(
          (i, idx) =>
            `${idx + 1}. [${CONFLICT_TYPE_LABELS[i.type]}] ${i.text}\n   原句：“${i.quote}”\n   建议：${i.suggestion}`
        )
        .join('\n');
      const userText = renderPromptTemplate(preset.userPromptTemplate, {
        selectedIssues: selectedIssuesText,
        draftContent: chapter.content,
      });

      let lastReviseFlush = 0;
      let reviseReasonChars = 0;
      const res = await runAiStreamOnce({
        profileSnapshotId,
        profileId: resolveTaskProfileId(aiSettings, 'polish', aiSettings.activeProfileId),
        messages: [
          { role: 'system', content: preset.systemPrompt },
          { role: 'user', content: userText },
        ],
        temperature: preset.temperature ?? 0.4,
        signal: ac.signal,
        onChunk: (acc, _c, reasoningDelta) => {
          if (reasoningDelta) reviseReasonChars += reasoningDelta.length;
          const now = Date.now();
          if (now - lastReviseFlush < 90) return;
          lastReviseFlush = now;
          if (!acc && reviseReasonChars > 0) {
            stage(`模型核对思考中（已思考 ${reviseReasonChars} 字）…`);
          } else if (acc) {
            stage(`正在最小改动修订（已输出 ${acc.replace(/\s+/g, '').length} 字）…`);
            preview(acc);
          }
        },
      });

      if (!res.aborted) {
        preview(res.content);
      }
    });
  };

  const handleGenerateBatchChapters = async () => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setBusyTask(`正在批量规划后续 ${batchCount} 章章纲…`);
    setErrorMsg(null);

    try {
      const preset = getEffectiveBookCreationPrompt(
        presets,
        BOOK_CREATION_PROMPT_IDS.batchChapters
      );
      const targetVolId = currentPlan?.volumeId ?? project.volumes[0]?.id ?? 'vol-1';
      const { volume, stage } = findVolumeAndStage(bible, targetVolId, currentPlan?.stageId);
      const startChapterNo = Math.max(latestChapterNum, project.chapters.length) + 1;
      const volChaptersCount = project.chapters.filter((c) => c.volumeId === targetVolId).length;
      const nearEnd = volume && volChaptersCount + batchCount >= volume.chapterCount;

      const recentChaptersSummary = project.chapters
        .slice(-6)
        .map((c) => {
          const p = bible.chapterPlans[c.id];
          return `- ${c.title}：${p?.summary || c.summary || c.content.slice(0, 100)}`;
        })
        .join('\n');

      const charactersAndStorylines = [
        ...bible.characters
          .slice(0, 10)
          .map((c) => `- 人物 ${c.name}（${c.identity || c.role}）：${c.motivation || ''}`),
        ...bible.storylines
          .filter((s) => s.status !== 'closed')
          .map((s) => `- 故事线 ${s.title}：${s.goal}`),
      ].join('\n');

      const openForeshadows = (project.storyFacts ?? [])
        .filter((f) => f.kind === 'foreshadow' && !f.resolved)
        .map((f) => `- [第${f.chapterNo}章] ${f.text}`)
        .join('\n');

      const userText = renderPromptTemplate(preset.userPromptTemplate, {
        startChapterNo,
        count: batchCount,
        endingStageNote: nearEnd
          ? '注意：这是本卷收尾段，最后一章必须兑现本卷终点状态并收束本卷主要冲突。'
          : '',
        authorDirection: batchDirection.trim() || '顺接前文自然推进',
        volumeAndStage: volume
          ? `${volume.title}（卷纲：${volume.summary}）${
              stage
                ? `\n当前阶段：${stage.title}｜目标：${stage.goal}｜必发生：${stage.mustHappen.join('；')}｜严禁提前：${stage.forbidden.join('；')}`
                : ''
            }`
          : '第一卷',
        recentChaptersSummary: recentChaptersSummary || '（尚无前文）',
        charactersAndStorylines: charactersAndStorylines || '（暂无）',
        openForeshadows: openForeshadows || '（暂无未回收伏笔）',
      });

      const { data } = await runStructuredJsonPrompt<{
        chapters?: BatchChapterCandidate[];
      }>({
        taskLabel: '批量续写章纲',
        profileId: resolveTaskProfileId(aiSettings, 'planning', aiSettings.activeProfileId),
        messages: [
          { role: 'system', content: preset.systemPrompt },
          { role: 'user', content: userText },
        ],
        temperature: preset.temperature ?? 0.6,
        maxTokens: 3800,
        signal: ac.signal,
        validate: (d) =>
          Array.isArray(d.chapters) && d.chapters.length > 0
            ? null
            : '未返回 chapters 数组',
      });

      setBatchCandidates(data.chapters ?? []);
      onShowToast(`已生成 ${(data.chapters ?? []).length} 章候选章纲，确认后自动写入目录`);
    } catch (err) {
      if (!ac.signal.aborted) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (abortRef.current === ac) abortRef.current = null;
      setBusyTask(null);
    }
  };

  if (effectiveTab === 'chapter' && (!chapter || !currentPlan)) {
    return (
      <div className="empty-box">
        <p>请先在左侧选择或新建一个章节。</p>
      </div>
    );
  }

  const volStage = currentPlan
    ? findVolumeAndStage(bible, currentPlan.volumeId, currentPlan.stageId)
    : { volume: undefined, stage: undefined };
  const volume = volStage.volume;
  const stage = volStage.stage;

  const toggleChar = (charId: string) => {
    if (!currentPlan) return;
    const exists = currentPlan.characterIds.includes(charId);
    updateCurrentPlan({
      characterIds: exists
        ? currentPlan.characterIds.filter((id) => id !== charId)
        : [...currentPlan.characterIds, charId],
    });
  };

  const toggleProse = (key: ProseExampleKey) => {
    setSelectedProse((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const moveBeat = (idx: number, delta: -1 | 1) => {
    if (!currentPlan) return;
    const target = idx + delta;
    if (target < 0 || target >= currentPlan.beats.length) return;
    const next = [...currentPlan.beats];
    [next[idx], next[target]] = [next[target], next[idx]];
    updateCurrentPlan({ beats: next });
  };

  return (
    <div className="beats-panel">
      {/* Unified Sub-tab Switcher (shown only in combined legacy mode) */}
      {mode === 'both' && (
        <div className="subtab-bar subtab-2">
          <button
            type="button"
            className={`subtab-btn ${innerTab === 'chapter' ? 'active' : ''}`}
            onClick={() => setInnerTab('chapter')}
          >
            <ListChecks size={12} />
            <span>本章写作</span>
          </button>
          <button
            type="button"
            className={`subtab-btn ${innerTab === 'outline' ? 'active' : ''}`}
            onClick={() => setInnerTab('outline')}
          >
            <Sparkles size={12} />
            <span>后续大纲 ({pendingOutlineBeats.length})</span>
            {planningOutline && <span className="busy-pulse-dot" title="后台规划大纲中" />}
          </button>
        </div>
      )}

      {/* Header Quick Actions */}
      <div className="beats-top-bar">
        <div className="beats-top-meta">
          {effectiveTab === 'chapter' && currentPlan ? (
            <>
              <span className="beat-num-badge">第 {currentPlan.chapterNo} 章</span>
              <span className="beats-vol-label">
                {volume?.title || '未分卷'}
                {stage ? ` · ${stage.title}` : ''}
              </span>
            </>
          ) : (
            <span className="beats-vol-label">后续大纲规划（已写至第 {latestChapterNum} 章）</span>
          )}
        </div>
        <div className="beats-top-actions">
          <button
            type="button"
            className="btn-ghost-sm"
            onClick={() => onOpenStoryBible('profile')}
            title="打开作品设定工作台（支持 AI 一键智能填充档案 / 分卷 / 人物腔调 / 状态台账）"
          >
            <BookOpen size={12} />
            <span>设定台</span>
          </button>
          <button
            type="button"
            className="btn-ghost-sm"
            onClick={() => setBatchModalOpen(true)}
            title="批量生成 6~10 章并直接写入左侧章节目录"
          >
            <FilePlus2 size={12} />
            <span>续批入目录</span>
          </button>
        </div>
      </div>

      {busyTask && (
        <div className="analysis-progress-box">
          <div className="analysis-progress-head">
            <Loader2 size={13} className="spin" />
            <span>{busyTask}</span>
            <button
              type="button"
              className="btn-danger-sm"
              style={{ marginLeft: 'auto' }}
              disabled={applying}
              onClick={handleStop}
            >
              <Square size={10} />
              <span>停止</span>
            </button>
          </div>
        </div>
      )}

      {(errorMsg || fineJob?.error) && <div className="inline-error">{errorMsg || fineJob?.error}</div>}

      {effectiveTab === 'chapter' && chapter && currentPlan ? (
        <>
          <div className="beats-workflow-tip">
            用法：填好本章章纲 →（可选）拆成几步剧情细纲防跑偏 → 自由设置字数生成或持续续写。
          </div>

          {/* 1. Chapter Summary */}
          <div className="beats-card">
            <div className="beats-card-head">
              <strong>1. 本章章纲</strong>
              {volume && volume.stages.length > 0 && (
                <select
                  className="text-input-sm beats-stage-select"
                  value={currentPlan.stageId ?? ''}
                  onChange={(e) =>
                    updateCurrentPlan({ stageId: e.target.value || undefined })
                  }
                  title="选择本章所属分卷推进阶段"
                >
                  {volume.stages.map((st) => (
                    <option key={st.id} value={st.id}>
                      阶段：{st.title}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <AutoResizeTextarea
              className="textarea-input-sm"
              minRows={2}
              maxHeight={180}
              expandTitle={`编辑第 ${currentPlan.chapterNo} 章章纲`}
              value={currentPlan.summary}
              onChange={(e) => updateCurrentPlan({ summary: e.target.value })}
              placeholder="概括这一章要发生什么事、核心冲突和结果（也可以不拆细纲直接按章纲生文）…"
            />
          </div>

          {/* 2. Step-by-step Scene Outline (Beats) */}
          <div className="beats-card">
            <div className="beats-card-head">
              <strong>2. 分步剧情细纲（{currentPlan.beats.length} 步 · 可选）</strong>
              <div className="beats-inline-controls">
                <select
                  className="text-input-sm beats-mini-select"
                  value={beatCount}
                  onChange={(e) => setBeatCount(Number(e.target.value))}
                  title="将本章拆成几段场景步骤"
                >
                  {[3, 4, 5, 6, 7, 8].map((n) => (
                    <option key={n} value={n}>
                      拆 {n} 步
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="btn-primary-sm"
                  disabled={Boolean(busyTask)}
                  onClick={handleExpandBeats}
                  title="把上方章纲拆成按顺序推进的几步场景，防止 AI 写跑偏或流水账"
                >
                  <ListChecks size={12} />
                  <span>AI 拆细纲</span>
                </button>
              </div>
            </div>

            <div className="beats-list">
              {currentPlan.beats.map((beat, idx) => (
                <div key={idx} className="beat-row-item">
                  <span className="beat-row-index">{idx + 1}</span>
                  <AutoResizeTextarea
                    className="textarea-input-sm beat-row-input"
                    minRows={1}
                    maxHeight={120}
                    expandTitle={`编辑第 ${idx + 1} 步细纲`}
                    value={beat}
                    onChange={(e) => {
                      const next = [...currentPlan.beats];
                      next[idx] = e.target.value;
                      updateCurrentPlan({ beats: next });
                    }}
                  />
                  <div className="beat-row-btns">
                    <button
                      type="button"
                      className="icon-btn-xs"
                      disabled={idx === 0}
                      onClick={() => moveBeat(idx, -1)}
                      title="上移"
                    >
                      <ArrowUp size={11} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn-xs"
                      disabled={idx === currentPlan.beats.length - 1}
                      onClick={() => moveBeat(idx, 1)}
                      title="下移"
                    >
                      <ArrowDown size={11} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn-xs"
                      onClick={() =>
                        updateCurrentPlan({
                          beats: currentPlan.beats.filter((_, i) => i !== idx),
                        })
                      }
                      title="删除此步"
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                </div>
              ))}
              <button
                type="button"
                className="btn-ghost-sm"
                onClick={() => updateCurrentPlan({ beats: [...currentPlan.beats, ''] })}
              >
                <Plus size={11} />
                <span>手动加一步</span>
              </button>
            </div>

            <div className="form-field" style={{ marginTop: 4 }}>
              <label className="beats-sub-label">章末收束点 / 留白（可选）</label>
              <input
                type="text"
                className="text-input-sm"
                value={currentPlan.endHook}
                onChange={(e) => updateCurrentPlan({ endHook: e.target.value })}
                placeholder="一句话说明本章在哪里自然收束或留下余韵…"
              />
            </div>
          </div>

          {/* 3. Searchable Character Picker & Optional Writing Tips */}
          <div className="beats-card">
            <div className="beats-card-head">
              <strong>3. 出场人物与写作提示</strong>
              {bible.characters.length > 0 && (
                <button
                  type="button"
                  className="btn-ghost-sm"
                  onClick={() => {
                    const text = `${currentPlan.summary}\n${currentPlan.beats.join('\n')}`;
                    const matched = bible.characters
                      .filter((c) => c.role === 'protagonist' || (c.name && text.includes(c.name)))
                      .map((c) => c.id);
                    updateCurrentPlan({ characterIds: matched });
                    onShowToast(`已按本章大纲自动匹配 ${matched.length} 位出场人物`);
                  }}
                  title="根据本章章纲和细纲自动勾选提到的人物"
                >
                  <Sparkles size={11} />
                  <span>自动识别出场</span>
                </button>
              )}
            </div>

            {bible.characters.length > 0 && (
              <div className="beats-sub-block">
                <div className="beats-char-selected-row">
                  {bible.characters
                    .filter((c) => currentPlan.characterIds.includes(c.id))
                    .map((c) => (
                      <span
                        key={c.id}
                        className="selected-char-chip"
                        title={c.voice ? `说话腔调：${c.voice}` : c.identity}
                      >
                        <span>{c.name}</span>
                        <button
                          type="button"
                          className="chip-remove-btn"
                          onClick={() => toggleChar(c.id)}
                          aria-label={`移出 ${c.name}`}
                        >
                          <X size={10} />
                        </button>
                      </span>
                    ))}
                  <button
                    type="button"
                    className="btn-ghost-sm"
                    onClick={() => setCharPickerOpen((v) => !v)}
                  >
                    <Users size={11} />
                    <span>
                      {charPickerOpen
                        ? '收起人物库'
                        : `增删人物 (${currentPlan.characterIds.length}/${bible.characters.length})`}
                    </span>
                  </button>
                </div>

                {charPickerOpen && (
                  <div className="char-picker-drawer">
                    <div className="search-box">
                      <Search size={12} />
                      <input
                        type="search"
                        value={charSearch}
                        onChange={(e) => setCharSearch(e.target.value)}
                        placeholder="搜索全书人物姓名或身份…"
                      />
                    </div>
                    <div className="char-picker-list">
                      {bible.characters
                        .filter((c) => {
                          const q = charSearch.trim().toLowerCase();
                          if (!q) return true;
                          return (
                            c.name.toLowerCase().includes(q) ||
                            c.identity.toLowerCase().includes(q) ||
                            c.aliases.some((a) => a.toLowerCase().includes(q))
                          );
                        })
                        .map((c) => {
                          const active = currentPlan.characterIds.includes(c.id);
                          return (
                            <button
                              key={c.id}
                              type="button"
                              className={`filter-pill ${active ? 'active' : ''}`}
                              onClick={() => toggleChar(c.id)}
                              title={c.voice ? `说话腔调：${c.voice}` : c.identity}
                            >
                              {c.name}
                            </button>
                          );
                        })}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="beats-check-row">
              <label className="check-chip" title="让 AI 遵守本卷的目标与严禁提前剧透的边界">
                <input
                  type="checkbox"
                  checked={includeStage}
                  onChange={(e) => setIncludeStage(e.target.checked)}
                />
                <span>遵守本卷阶段边界</span>
              </label>
              <label className="check-chip" title="带入前文已记录的人物状态与未回收伏笔">
                <input
                  type="checkbox"
                  checked={includeFacts}
                  onChange={(e) => setIncludeFacts(e.target.checked)}
                />
                <span>带入前情状态与伏笔 ({(project.storyFacts ?? []).length})</span>
              </label>
            </div>

            <div className="beats-sub-block">
              <span className="beats-sub-label">额外写作技巧提示（可选，不选就不加）：</span>
              <div className="filter-pill-row">
                {PROSE_KEYS.map((key) => (
                  <button
                    key={key}
                    type="button"
                    className={`filter-pill ${selectedProse.includes(key) ? 'active' : ''}`}
                    onClick={() => toggleProse(key)}
                    title={PROSE_EXAMPLES[key].shortDesc}
                  >
                    {PROSE_EXAMPLES[key].label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* 4. Custom Word Count + Generate & Unlimited Continue & Editable Preview */}
          <div className="beats-card">
            <div className="beats-wordcount-row">
              <label htmlFor="beats-target-words" className="beats-sub-label">
                本次生成/续写目标字数（可自由填）：
              </label>
              <div className="beats-wordcount-controls">
                <input
                  id="beats-target-words"
                  type="number"
                  className="text-input-sm beats-wordcount-input"
                  min={500}
                  max={20000}
                  step={500}
                  value={currentPlan.targetWords || 2500}
                  onChange={(e) => {
                    const target = Math.max(500, Math.min(20000, Number(e.target.value) || 2500));
                    updateCurrentPlan({
                      targetWords: target,
                      maxWords: Math.max(target + 800, Math.round(target * 1.35)),
                    });
                  }}
                />
                <span className="beats-sub-label">字</span>
                {[2000, 3000, 4000, 6000].map((w) => (
                  <button
                    key={w}
                    type="button"
                    className={`filter-pill ${(currentPlan.targetWords || 2500) === w ? 'active' : ''}`}
                    onClick={() =>
                      updateCurrentPlan({
                        targetWords: w,
                        maxWords: Math.max(w + 800, Math.round(w * 1.35)),
                      })
                    }
                  >
                    {w}
                  </button>
                ))}
              </div>
            </div>

            <div className="beats-template-bar">
              <span className="beats-template-label">写作模板</span>
              <select
                className="text-input-sm"
                value={activeWritePreset?.id ?? '__none__'}
                onChange={(e) => setManualWritePresetId(e.target.value)}
                aria-label="选择本章写作叠加模板"
              >
                <option value="__none__">仅简报内置规则（不额外叠加）</option>
                {writingPresets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {defaultChapterPresetId === p.id ? '（默认）' : ''}
                  </option>
                ))}
              </select>
              {onOpenPromptManager && (
                <button
                  type="button"
                  className="btn-ghost-sm"
                  onClick={onOpenPromptManager}
                  title="前往设置中心管理、导入/导出提示词模板"
                >
                  管理
                </button>
              )}
            </div>

            <div className="beats-generate-grid">
              <button
                type="button"
                className="btn-primary-sm"
                disabled={Boolean(busyTask)}
                onClick={() => void handleGenerateDraft('from_scratch')}
              >
                <Sparkles size={12} />
                <span>按纲从头生成本章</span>
              </button>
              <button
                type="button"
                className="btn-secondary-sm"
                disabled={Boolean(busyTask) || !chapter.content.trim()}
                onClick={() => void handleGenerateDraft('continue_draft')}
                title="基于当前正文末尾不断往下续写，不限总字数"
              >
                <Play size={12} />
                <span>末尾接着续写</span>
              </button>
              <button
                type="button"
                className="btn-ghost-sm"
                disabled={Boolean(busyTask)}
                onClick={() => setShowRewriteBox((v) => !v)}
              >
                <RefreshCw size={12} />
                <span>按指令重写</span>
              </button>
            </div>

            {showRewriteBox && (
              <div className="beats-rewrite-box">
                <input
                  type="text"
                  className="text-input-sm"
                  value={rewriteInstruction}
                  onChange={(e) => setRewriteInstruction(e.target.value)}
                  placeholder="输入重写方向（如：对话更克制，把摊牌放到后半段）…"
                />
                <button
                  type="button"
                  className="btn-primary-sm"
                  disabled={Boolean(busyTask)}
                  onClick={() => void handleGenerateDraft('rewrite')}
                >
                  <Wand2 size={12} />
                  <span>开始重写</span>
                </button>
              </div>
            )}

            {(streamDraft || chapter.beatsDraft) && (
              <div ref={previewRef} className="beats-preview-box">
                <div className="beats-preview-head">
                  <strong>写入目标 · {chapter.title}</strong>
                  <span>
                    {streamMode === 'minimal_revise'
                      ? '最小改动修订稿（可直接修改）'
                      : streamMode === 'continue_draft'
                        ? '续写草稿（可直接修改）'
                        : '生成正文草稿（可直接修改）'}{' '}
                    · {streamDraft.replace(/\s+/g, '').length} 字
                  </span>
                  <div className="beats-inline-controls">
                    <button
                      type="button"
                      className="btn-secondary-sm"
                      disabled={Boolean(busyTask)}
                      onClick={() => void handleGenerateDraft('continue_draft', true)}
                      title="直接顺着当前预览稿末尾再往下续写一段，可连续多次点击"
                    >
                      <Play size={11} />
                      <span>继续往下续写</span>
                    </button>
                    <button
                      type="button"
                      className="btn-primary-sm"
                      disabled={Boolean(busyTask) || !streamDraft.trim()}
                      onClick={() => void applyDraft(streamMode === 'continue_draft' ? 'append' : 'replace')}
                    >
                      <Check size={12} />
                      <span>
                        {streamMode === 'continue_draft' ? '追加到正文末尾' : '覆盖写入本章'}
                      </span>
                    </button>
                    {streamMode !== 'continue_draft' && (
                      <button
                        type="button"
                        className="btn-ghost-sm"
                        disabled={Boolean(busyTask) || !streamDraft.trim()}
                        onClick={() => void applyDraft('append')}
                      >
                        追加到末尾
                      </button>
                    )}
                  </div>
                </div>
                <AutoResizeTextarea
                  className="textarea-input-sm beats-preview-editor"
                  minRows={8}
                  maxHeight={340}
                  expandTitle="放大编辑生成的正文草稿"
                  value={streamDraft}
                  readOnly={Boolean(busyTask || fineJob?.streamPreview)}
                  onChange={(e) => onEditDraft(e.target.value)}
                  spellCheck={false}
                />
              </div>
            )}
          </div>

          {/* 5. Post-Write Ledger & Conflict Checker */}
          <div className="beats-card">
            <div className="beats-card-head">
              <strong>4. 写后防吃书工具</strong>
              <button
                type="button"
                className="btn-ghost-sm"
                onClick={() => onOpenStoryBible('facts')}
              >
                查看台账 ({(project.storyFacts ?? []).length})
              </button>
            </div>
            <span className="beats-sub-label">
              每章写完正文后点击：自动抽取本章新状态/伏笔入账，或核对人名/境界/时间线硬伤并一键最小改动修订。
            </span>
            <div className="beats-generate-grid">
              <button
                type="button"
                className="btn-secondary-sm"
                disabled={Boolean(busyTask)}
                onClick={() => void handleExtractFacts()}
              >
                <ClipboardCheck size={12} />
                <span>整理本章状态与伏笔</span>
              </button>
              <button
                type="button"
                className="btn-secondary-sm"
                disabled={Boolean(busyTask)}
                onClick={() => void handleCheckConflicts()}
              >
                <ShieldAlert size={12} />
                <span>核对设定冲突</span>
              </button>
            </div>
          </div>
        </>
      ) : (
        /* Unified Subsequent Outline Planner */
        <div className="outline-hub">
          <div className="flow-prompt-bar">
            <span className="flow-prompt-label">大纲模板</span>
            <select
              className="text-input-sm"
              value={activeOutlinePreset?.id ?? '__none__'}
              onChange={(e) => setManualOutlinePresetId(e.target.value)}
              aria-label="选择后续大纲策划模板"
            >
              <option value="__none__">仅内置策划规则（不叠加）</option>
              {outlinePresets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {defaultOutlinePresetId === p.id ? '（默认）' : ''}
                </option>
              ))}
            </select>
            {onOpenPromptManager && (
              <button
                type="button"
                className="btn-ghost-sm"
                onClick={onOpenPromptManager}
                title="管理、导入/导出各流程提示词模板"
              >
                管理
              </button>
            )}
          </div>
          <div className="outline-gen-box">
            <AutoResizeTextarea
              className="textarea-input-sm outline-direction-input"
              minRows={2}
              maxHeight={180}
              expandTitle="输入后续大纲规划方向与修改要求"
              value={authorDirection}
              onChange={(e) => setAuthorDirection(e.target.value)}
              placeholder={`输入你对后续剧情的修改要求或走向想法（可选；当前已写至第 ${latestChapterNum} 章）…`}
            />
            <div className="outline-gen-actions">
              <div className="beats-inline-controls">
                <select
                  className="text-input-sm beats-mini-select"
                  value={planBeatCount}
                  onChange={(e) => setPlanBeatCount(Number(e.target.value))}
                  aria-label="规划章数"
                >
                  {[3, 5, 8, 10].map((n) => (
                    <option key={n} value={n}>
                      规划 {n} 章
                    </option>
                  ))}
                </select>
                {authorDirection.trim() && (
                  <button
                    type="button"
                    className="btn-ghost-sm"
                    onClick={() => setAuthorDirection('')}
                  >
                    清空指令
                  </button>
                )}
              </div>

              <div className="outline-gen-submit-group">
                {planningOutline ? (
                  <button
                    type="button"
                    className="btn-danger-sm"
                    onClick={() => cancelBackgroundJob(project.id, 'outline_plan')}
                  >
                    <Square size={11} />
                    <span>停止</span>
                  </button>
                ) : (
                  <>
                    {pendingOutlineBeats.length > 0 && (
                      <button
                        type="button"
                        className="btn-secondary-sm"
                        onClick={() => handleRunOutlinePlan('replace_pending')}
                        title="丢弃旧待写大纲，严格按你上方输入的指令重新规划"
                      >
                        <RefreshCw size={11} />
                        <span>重写待写大纲</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn-primary-sm"
                      onClick={() => handleRunOutlinePlan('append')}
                      title="顺接已有大纲往后追加"
                    >
                      <Sparkles size={12} />
                      <span>
                        {pendingOutlineBeats.length > 0
                          ? `往后追加 ${planBeatCount} 章`
                          : `AI 规划 ${planBeatCount} 章`}
                      </span>
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>

          {planningOutline && (
            <div className="analysis-progress-box">
              <div className="analysis-progress-head">
                <Loader2 size={13} className="spin" />
                <span>{planStage || '正在规划后续分章大纲…'}</span>
              </div>
              {planPreview && (
                <pre className="outline-stream-preview">{planPreview.slice(-260)}</pre>
              )}
            </div>
          )}

          {planError && <div className="inline-error">{planError}</div>}

          <div className="beats-top-bar">
            <span className="wizard-hint">
              待写大纲：{pendingOutlineBeats.length} 章 · 已同步至「AI 创作」大纲列表
            </span>
            <div className="beats-inline-controls">
              <button type="button" className="btn-ghost-sm" onClick={handleAddManualBeat}>
                <Plus size={11} /> 手动加章
              </button>
              {pendingOutlineBeats.length > 0 && (
                <button
                  type="button"
                  className="btn-ghost-sm"
                  onClick={handleClearPendingOutline}
                >
                  <Trash2 size={11} /> 清空待写
                </button>
              )}
            </div>
          </div>

          {pendingOutlineBeats.length === 0 ? (
            <div className="empty-box">
              <p>暂无待写后续大纲。点击上方「AI 规划 3 章」即可顺接当前进度生成后续分章大纲。</p>
            </div>
          ) : (
            <div className="beat-list">
              {pendingOutlineBeats.map((beat) => (
                <div key={beat.id} className="beat-card">
                  <div className="beat-card-head">
                    <span className="beat-num-badge">第 {beat.chapterNum} 章</span>
                    <input
                      type="text"
                      className="beat-title-input"
                      value={sanitizeChapterTitle(beat.title, beat.chapterNum)}
                      onChange={(e) =>
                        handleUpdateBeatItem(beat.id, { title: e.target.value })
                      }
                    />
                    <button
                      type="button"
                      className="icon-btn-xs"
                      title="删除此章大纲"
                      onClick={() => handleDeleteBeatItem(beat.id)}
                    >
                      <Trash2 size={11} />
                    </button>
                  </div>
                  <AutoResizeTextarea
                    className="textarea-input-sm beat-goal-input"
                    minRows={2}
                    maxHeight={180}
                    expandTitle={`编辑第 ${beat.chapterNum} 章大纲`}
                    value={beat.goal}
                    onChange={(e) => handleUpdateBeatItem(beat.id, { goal: e.target.value })}
                    placeholder="本章核心事件、冲突推进与自然收束点…"
                  />
                  <div className="beat-card-footer">
                    <button
                      type="button"
                      className="btn-ghost-sm"
                      onClick={() => onWriteFromBeat(beat)}
                      title="跳转到「AI 创作」锁定本章大纲，快速一键生成"
                    >
                      <Sparkles size={11} />
                      <span>AI 创作</span>
                    </button>
                    <button
                      type="button"
                      className="btn-primary-sm"
                      onClick={() => {
                        onOpenBeatInBeats(beat);
                        setInnerTab('chapter');
                      }}
                      title="打开/创建此章并进入「章节规划 → 本章写作」，可拆细纲、选人物腔调与防吃书核对"
                    >
                      <Play size={11} />
                      <span>精细拆写</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {writtenOutlineBeats.length > 0 && (
            <div className="written-archive-box">
              <div className="written-archive-bar">
                <button
                  type="button"
                  className="written-archive-toggle"
                  onClick={() => setShowWrittenArchive((v) => !v)}
                >
                  {showWrittenArchive ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  <span>已写章节大纲归档（{writtenOutlineBeats.length} 章）</span>
                </button>
                <button
                  type="button"
                  className="btn-ghost-sm"
                  onClick={handleClearWrittenOutline}
                >
                  清理归档
                </button>
              </div>
              {showWrittenArchive && (
                <div className="written-archive-list">
                  {writtenOutlineBeats.map((beat) => (
                    <div key={beat.id} className="written-archive-item">
                      <strong>
                        第 {beat.chapterNum} 章 ·{' '}
                        {sanitizeChapterTitle(beat.title, beat.chapterNum)}
                      </strong>
                      {beat.goal && <p>{beat.goal}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Modal: P1 Extracted Facts Confirmation */}
      <ModalDialog
        open={factsModalOpen}
        title={`整理本章状态与伏笔 · 第 ${currentPlan?.chapterNo ?? 1} 章`}
        onClose={() => setFactsModalOpen(false)}
        width="lg"
        footer={
          <div className="wizard-footer">
            <span className="wizard-hint">
              已勾选 {extractedFacts.filter((f) => f.checked).length} / {extractedFacts.length} 条
            </span>
            <div className="wizard-footer-right">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setFactsModalOpen(false)}
              >
                取消
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={extractedFacts.filter((f) => f.checked).length === 0}
                onClick={() => {
                  const chosen = extractedFacts
                    .filter((f) => f.checked)
                    .map(({ checked: _c, ...rest }) => rest);
                  onAppendStoryFacts(chosen);
                  setFactsModalOpen(false);
                }}
              >
                <Check size={14} />
                <span>确认写入状态台账</span>
              </button>
            </div>
          </div>
        }
      >
        {extractedFacts.length === 0 ? (
          <div className="empty-box">
            <p>本章未检测到需要新增入账的新状态或伏笔。</p>
          </div>
        ) : (
          <div className="wizard-stack">
            {extractedFacts.map((fact) => (
              <label key={fact.id} className="fact-ledger-card selectable">
                <div className="fact-ledger-head">
                  <input
                    type="checkbox"
                    checked={fact.checked}
                    onChange={(e) =>
                      setExtractedFacts((prev) =>
                        prev.map((x) =>
                          x.id === fact.id ? { ...x, checked: e.target.checked } : x
                        )
                      )
                    }
                  />
                  <span className="role-tag role-default">
                    {STORY_FACT_KIND_LABELS[fact.kind]}
                  </span>
                  {fact.subject && <strong>{fact.subject}</strong>}
                  {fact.predicate && <span className="wizard-hint">· {fact.predicate}</span>}
                </div>
                <p className="fact-ledger-text">{fact.text}</p>
                {fact.quote && (
                  <blockquote className="fact-ledger-quote">原文：“{fact.quote}”</blockquote>
                )}
              </label>
            ))}
          </div>
        )}
      </ModalDialog>

      {/* Modal: P1 Conflict Issues & Minimal Revise */}
      <ModalDialog
        open={conflictModalOpen}
        title={`设定冲突核对结果 · 第 ${currentPlan?.chapterNo ?? 1} 章`}
        onClose={() => setConflictModalOpen(false)}
        width="lg"
        footer={
          <div className="wizard-footer">
            <span className="wizard-hint">
              只修勾选冲突涉及的句子，其余段落与字句原封不动
            </span>
            <div className="wizard-footer-right">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setConflictModalOpen(false)}
              >
                关闭
              </button>
              {conflictIssues.length > 0 && (
                <button
                  type="button"
                  className="btn-primary"
                  disabled={conflictIssues.filter((i) => i.selected).length === 0}
                  onClick={() => void handleMinimalRevise()}
                >
                  <Wand2 size={14} />
                  <span>按勾选清单最小改动修订</span>
                </button>
              )}
            </div>
          </div>
        }
      >
        {conflictIssues.length === 0 ? (
          <div className="empty-box">
            <p>未发现与已知人物、状态台账、时间线或硬规则相冲突的硬伤。</p>
          </div>
        ) : (
          <div className="wizard-stack">
            {conflictIssues.map((iss) => (
              <label key={iss.id} className={`conflict-issue-card sev-${iss.severity}`}>
                <div className="fact-ledger-head">
                  <input
                    type="checkbox"
                    checked={Boolean(iss.selected)}
                    onChange={(e) =>
                      setConflictIssues((prev) =>
                        prev.map((x) =>
                          x.id === iss.id ? { ...x, selected: e.target.checked } : x
                        )
                      )
                    }
                  />
                  <AlertTriangle size={13} />
                  <span className="role-tag role-default">
                    {CONFLICT_TYPE_LABELS[iss.type]}
                  </span>
                  <span className="wizard-hint">
                    严重度：
                    {iss.severity === 'high' ? '高' : iss.severity === 'medium' ? '中' : '低'}
                  </span>
                </div>
                <p className="fact-ledger-text">{iss.text}</p>
                {iss.quote && (
                  <blockquote className="fact-ledger-quote">原句：“{iss.quote}”</blockquote>
                )}
                {iss.suggestion && (
                  <div className="conflict-suggestion">最小改动建议：{iss.suggestion}</div>
                )}
              </label>
            ))}
          </div>
        )}
      </ModalDialog>

      {/* Modal: Batch Plan Next Chapters directly into directory */}
      <ModalDialog
        open={batchModalOpen}
        title="批量续写后续章纲并写入目录（6~10 章）"
        onClose={() => setBatchModalOpen(false)}
        width="lg"
        footer={
          <div className="wizard-footer">
            <span className="wizard-hint">
              将在「{volume?.title || '当前卷'}」末尾追加章纲并自动建好对应章节
            </span>
            <div className="wizard-footer-right">
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setBatchModalOpen(false)}
              >
                关闭
              </button>
              {batchCandidates.length > 0 && (
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => {
                    onAppendBatchChapters(
                      currentPlan?.volumeId || project.volumes[0]?.id || 'vol-1',
                      batchCandidates
                    );
                    setBatchCandidates([]);
                    setBatchModalOpen(false);
                  }}
                >
                  <Check size={14} />
                  <span>写入目录（+{batchCandidates.length} 章）</span>
                </button>
              )}
            </div>
          </div>
        }
      >
        <div className="wizard-stack">
          <div className="form-row-2">
            <div className="form-field">
              <label>续写章数</label>
              <div className="filter-pill-row">
                {[6, 8, 10].map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={`filter-pill ${batchCount === n ? 'active' : ''}`}
                    onClick={() => setBatchCount(n)}
                  >
                    续写 {n} 章
                  </button>
                ))}
              </div>
            </div>
            <div className="form-field">
              <label>剧情推进方向（可选）</label>
              <input
                type="text"
                className="text-input-sm"
                value={batchDirection}
                onChange={(e) => setBatchDirection(e.target.value)}
                placeholder="例如：让反派提前设局试探主角，引出新势力"
              />
            </div>
          </div>

          <button
            type="button"
            className="btn-primary"
            disabled={Boolean(busyTask)}
            onClick={() => void handleGenerateBatchChapters()}
          >
            <Sparkles size={14} />
            <span>
              {busyTask
                ? '正在规划章纲…'
                : `AI 规划第 ${Math.max(latestChapterNum, project.chapters.length) + 1}~${Math.max(latestChapterNum, project.chapters.length) + batchCount} 章`}
            </span>
          </button>

          {batchCandidates.length > 0 && (
            <div className="wizard-stack">
              {batchCandidates.map((cand, idx) => (
                <div key={idx} className="wizard-subcard">
                  <div className="wizard-chapter-head">
                    <span className="beat-num-badge">
                      第 {Math.max(latestChapterNum, project.chapters.length) + idx + 1} 章
                    </span>
                    <input
                      type="text"
                      className="text-input-sm"
                      value={cand.title}
                      onChange={(e) =>
                        setBatchCandidates((prev) =>
                          prev.map((x, i) =>
                            i === idx ? { ...x, title: e.target.value } : x
                          )
                        )
                      }
                    />
                  </div>
                  <AutoResizeTextarea
                    className="textarea-input-sm"
                    minRows={2}
                    maxHeight={140}
                    expandTitle={`编辑第 ${project.chapters.length + idx + 1} 章章纲`}
                    value={cand.summary}
                    onChange={(e) =>
                      setBatchCandidates((prev) =>
                        prev.map((x, i) =>
                          i === idx ? { ...x, summary: e.target.value } : x
                        )
                      )
                    }
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </ModalDialog>
    </div>
  );
}
