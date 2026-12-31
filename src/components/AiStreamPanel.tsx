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
import { getProviderPreset, type AiSettings } from '../types/ai';
import { countTextWords, type Chapter, type OutlineBeat, type ProjectData } from '../types/models';
import {
  WRITING_ACTION_LABELS,
  type PromptPreset,
  type WritingActionKind,
} from '../types/prompts';
import {
  analyzeAiFlavor,
  buildHumanizePolishMessages,
  resolveStyleGuard,
} from '../utils/antiAiStyle';
import {
  detectProjectLatestChapterNumber,
  extractGeneratedTitleAndBody,
  sanitizeChapterTitle,
} from '../utils/bookAnalyzer';
import {
  buildWritingMessages,
  type ContinueProgressionMode,
} from '../utils/promptBuilder';
import { runAiStreamOnce } from '../utils/streamRunner';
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
  onApplyToChapterNotes: (text: string) => void;
  onBusyChange?: (label: string | null) => void;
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
  onApplyToChapterNotes,
  onBusyChange,
}: AiStreamPanelProps) {
  const [action, setAction] = useState<WritingActionKind>('continue');
  const [continueMode, setContinueMode] = useState<ContinueProgressionMode>('next_chapter');
  const [selectedBeatId, setSelectedBeatId] = useState<string>('');
  const [selectedPresetId, setSelectedPresetId] = useState<string>('');
  const [instruction, setInstruction] = useState('');
  const [targetWords, setTargetWords] = useState(3000);
  const [contextLimit, setContextLimit] = useState(3000);
  const [includeReferences, setIncludeReferences] = useState(true);
  const [includeLore, setIncludeLore] = useState(true);
  const [includeRag, setIncludeRag] = useState(true);
  const [includeAntiAi, setIncludeAntiAi] = useState(() => resolveStyleGuard(project).enabled);
  const [prePolishDraft, setPrePolishDraft] = useState<string | null>(null);
  const [showPromptPreview, setShowPromptPreview] = useState(false);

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

  const abortRef = useRef<AbortController | null>(null);
  const handledTriggerRef = useRef<number>(0);

  const activeProfile =
    aiSettings.profiles.find((p) => p.id === aiSettings.activeProfileId) ??
    aiSettings.profiles[0] ??
    null;

  const activePresetMeta = activeProfile ? getProviderPreset(activeProfile.provider) : null;
  const needsKey = Boolean(activePresetMeta?.requiresApiKey && !activeProfile?.apiKey.trim());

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

  const writingPresets = useMemo(
    () => presets.filter((p) => !p.group || p.group === 'writing'),
    [presets]
  );

  const matchingPresets = useMemo(() => {
    const filtered = writingPresets.filter((p) => p.action === action);
    return filtered.length > 0 ? filtered : writingPresets;
  }, [writingPresets, action]);

  const activePromptPreset = useMemo(() => {
    const found = matchingPresets.find((p) => p.id === selectedPresetId);
    if (found) return found;
    if (action === 'continue' && project.kind === 'fanfic') {
      const fanficPreset = matchingPresets.find((p) => p.id === 'preset-fanfic-continue');
      if (fanficPreset) return fanficPreset;
    }
    if (action === 'custom' && project.kind === 'article') {
      const artPreset = matchingPresets.find((p) => p.id === 'preset-article-write');
      if (artPreset) return artPreset;
    }
    return matchingPresets[0] ?? presets[0] ?? null;
  }, [matchingPresets, presets, selectedPresetId, action, project.kind]);

  useEffect(() => {
    if (activePromptPreset && activePromptPreset.id !== selectedPresetId) {
      setSelectedPresetId(activePromptPreset.id);
    }
  }, [activePromptPreset, selectedPresetId]);

  const effectiveSelection = selection ?? capturedSelection;
  const effectiveContinueMode =
    action === 'continue' && project.kind !== 'article' ? continueMode : 'append';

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
  ]);

  const computeStageMaxTokens = (words: number): number => {
    const configured = activeProfile?.maxTokens ?? 2048;
    // Always lift above the 2048 default ceiling so chapters don't get cut off at 500-900 words!
    return Math.min(8192, Math.max(configured, Math.round(words * 2.4), 4096));
  };

  const runGeneration = async (override?: {
    preset?: PromptPreset;
    instruction?: string;
    actionKind?: WritingActionKind;
    sel?: EditorSelection | null;
    mode?: ContinueProgressionMode;
    beat?: OutlineBeat | null;
    extendExistingDraft?: boolean;
  }) => {
    if (streaming || !window.inkforge || !chapter) return;

    const useAction = override?.actionKind ?? action;
    const usePreset = override?.preset ?? activePromptPreset;
    const useInstruction = override?.instruction ?? instruction;
    const useSel = override?.sel !== undefined ? override.sel : effectiveSelection;
    const useMode = override?.mode ?? effectiveContinueMode;
    const useBeat =
      override?.beat !== undefined
        ? override.beat
        : useAction === 'continue' || useAction === 'expand'
          ? selectedBeat
          : null;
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

    const controller = new AbortController();
    abortRef.current = controller;
    setErrorMsg(null);
    setStreaming(true);

    if (!isExtendingDraft) {
      setOutput('');
      setReasoning('');
      setPrePolishDraft(null);
    }

    try {
      const nextBeat = findNextOutlineBeat(project.outline, useBeat);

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
          profileId: activeProfile?.id,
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
          temperature: Math.min(0.75, usePreset.temperature ?? activeProfile?.temperature ?? 0.7),
          maxTokens: 1024,
          signal: controller.signal,
          onChunk: (_acc, delta) => {
            if (delta) {
              repairBuf += delta;
              setOutput(stitchSeamlessTail(currentText, repairBuf));
            }
          },
        });
        if (repairRes.aborted) return currentText;
        const patch = (repairRes.content || repairBuf).trim();
        if (!patch) return currentText;
        const fixed = stitchSeamlessTail(currentText, patch);
        setOutput(fixed);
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
        });

        setStageHint(`正在同章接力续写（+约 ${extendWords} 字）…`);
        let stageAcc = '';
        const extRes = await runAiStreamOnce({
          profileId: activeProfile?.id,
          messages,
          temperature: usePreset.temperature ?? activeProfile?.temperature,
          maxTokens: computeStageMaxTokens(extendWords),
          signal: controller.signal,
          onChunk: (_acc, delta, rDelta) => {
            if (delta) {
              stageAcc += delta;
              setOutput(`${baseDraft}\n\n${stageAcc}`);
            }
            if (rDelta) setReasoning((prev) => prev + rDelta);
          },
        });
        if (!extRes.aborted) {
          const combined = `${baseDraft}\n\n${(extRes.content || stageAcc).trim()}`.trim();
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
          });

          if (i === 0) {
            resolvedChapterNum = targetChapterNum;
            setLastTargetChapterNum(targetChapterNum);
            setLastTargetBeat(useBeat);
            setDraftChapterTitle(
              sanitizeChapterTitle(useBeat?.title ?? '', targetChapterNum)
            );
          }

          let stageBuf = '';
          const res = await runAiStreamOnce({
            profileId: activeProfile?.id,
            messages,
            temperature: usePreset.temperature ?? activeProfile?.temperature,
            maxTokens: computeStageMaxTokens(perStageWords),
            signal: controller.signal,
            onChunk: (_acc, delta, rDelta) => {
              if (delta) {
                stageBuf += delta;
                setOutput(stitched ? `${stitched}\n\n${stageBuf}` : stageBuf);
              }
              if (rDelta) setReasoning((prev) => prev + rDelta);
            },
          });

          if (res.aborted) break;
          lastFinishReason = res.finishReason;
          const finalPart = (res.content || stageBuf).trim();
          if (finalPart) {
            stitched = stitched ? `${stitched}\n\n${finalPart}` : finalPart;
            setOutput(stitched);
          }
        }

        if (stitched) {
          const repaired = await repairCutOffIfNeeded(stitched, lastFinishReason);
          const fallbackTitle = sanitizeChapterTitle(
            useBeat?.title ?? '',
            resolvedChapterNum
          );
          const { title, body } = extractGeneratedTitleAndBody(repaired, fallbackTitle);
          setDraftChapterTitle(sanitizeChapterTitle(title, resolvedChapterNum));
          setOutput(body);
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
      });

      setLastTargetChapterNum(targetChapterNum);
      setLastTargetBeat(useBeat);
      const cleanFallbackTitle = sanitizeChapterTitle(
        useBeat?.title ?? '',
        targetChapterNum
      );
      setDraftChapterTitle(cleanFallbackTitle);
      setStageHint('正在流式生成…');

      let singleBuf = '';
      const res = await runAiStreamOnce({
        profileId: activeProfile?.id,
        messages,
        temperature: usePreset.temperature ?? activeProfile?.temperature,
        maxTokens: computeStageMaxTokens(targetWords),
        signal: controller.signal,
        onChunk: (_acc, delta, rDelta) => {
          if (delta) {
            singleBuf += delta;
            setOutput(singleBuf);
          }
          if (rDelta) setReasoning((prev) => prev + rDelta);
        },
      });

      if (!res.aborted && (res.content || singleBuf).trim()) {
        const repaired = await repairCutOffIfNeeded(
          res.content || singleBuf,
          res.finishReason
        );
        if (useMode === 'next_chapter') {
          const { title, body } = extractGeneratedTitleAndBody(
            repaired,
            cleanFallbackTitle
          );
          setDraftChapterTitle(sanitizeChapterTitle(title, targetChapterNum));
          setOutput(body);
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      abortRef.current = null;
      setStreaming(false);
      setStageHint('');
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
    if (!onBusyChange) return;
    onBusyChange(streaming ? stageHint || 'AI 正在生成中…' : null);
  }, [streaming, stageHint, onBusyChange]);

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const styleGuard = useMemo(() => resolveStyleGuard(project), [project]);

  const flavorReport = useMemo(() => {
    if (streaming || !output.trim() || action === 'outline') return null;
    return analyzeAiFlavor(output, styleGuard.bannedPhrases);
  }, [streaming, output, action, styleGuard.bannedPhrases]);

  const handleHumanizeOutput = async () => {
    if (streaming || !output.trim() || !window.inkforge) return;
    const sourceText = output.trim();
    const report = analyzeAiFlavor(sourceText, styleGuard.bannedPhrases);

    const controller = new AbortController();
    abortRef.current = controller;
    setPrePolishDraft(sourceText);
    setErrorMsg(null);
    setStreaming(true);

    try {
      // Split long chapters (> 4000 chars) cleanly at a paragraph break so polishing preserves 100% full length
      const chunks: string[] = [];
      if (sourceText.length > 4000) {
        const mid = Math.floor(sourceText.length / 2);
        const splitAt = sourceText.indexOf('\n', mid);
        if (splitAt > 1200 && splitAt < sourceText.length - 800) {
          chunks.push(sourceText.slice(0, splitAt).trim());
          chunks.push(sourceText.slice(splitAt + 1).trim());
        } else {
          chunks.push(sourceText);
        }
      } else {
        chunks.push(sourceText);
      }

      let polished = '';
      for (let i = 0; i < chunks.length; i++) {
        if (controller.signal.aborted) break;
        setStageHint(
          chunks.length > 1
            ? `正在去 AI 味精修第 ${i + 1}/${chunks.length} 段（清除套话 + 重塑呼吸感）…`
            : '正在去 AI 味精修（清除套话 + 具象白描 + 重塑句式节奏）…'
        );
        let segBuf = '';
        const res = await runAiStreamOnce({
          profileId: activeProfile?.id,
          messages: buildHumanizePolishMessages(project, chunks[i], report, styleGuard),
          temperature: 0.72,
          maxTokens: Math.min(8192, Math.max(4096, Math.round(chunks[i].length * 2.2))),
          signal: controller.signal,
          onChunk: (_acc, delta) => {
            if (delta) {
              segBuf += delta;
              setOutput(polished ? `${polished}\n\n${segBuf}` : segBuf);
            }
          },
        });
        if (res.aborted) break;
        const part = (res.content || segBuf).trim();
        if (part) {
          polished = polished ? `${polished}\n\n${part}` : part;
          setOutput(polished);
        }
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

  return (
    <div className="ai-panel">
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

        {needsKey && (
          <div className="ai-key-warning">
            <span>尚未填写 API Key，请先配置或切换本地模型。</span>
            <button type="button" className="btn-primary-sm" onClick={onOpenModelSettings}>
              去配置
            </button>
          </div>
        )}
      </div>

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

      {(action === 'continue' || action === 'expand') && project.kind !== 'article' && (
        <div className="progression-card">
          {action === 'continue' && (
            <div className="progression-mode-row">
              <button
                type="button"
                className={`prog-btn ${continueMode === 'next_chapter' ? 'active' : ''}`}
                onClick={() => setContinueMode('next_chapter')}
                title="强制推进到全新的下一章，禁止重复当前章"
              >
                开启新章（第 {nextChapterNumDisplay} 章）
              </button>
              <button
                type="button"
                className={`prog-btn ${continueMode === 'append' ? 'active' : ''}`}
                onClick={() => setContinueMode('append')}
                title="紧接当前编辑器末尾继续补写本章（不换章）"
              >
                补写当前章末尾
              </button>
            </div>
          )}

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

      <div className="preset-selector-box">
        <div className="preset-selector-row">
          <select
            className="text-input-sm"
            value={activePromptPreset?.id ?? ''}
            onChange={(e) => setSelectedPresetId(e.target.value)}
            aria-label="选择提示词模板"
          >
            {matchingPresets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="icon-btn-xs"
            onClick={onOpenPromptManager}
            title="编辑自定义 Prompt 模板"
            aria-label="编辑自定义 Prompt 模板"
          >
            <FileEdit size={13} />
          </button>
        </div>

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
          <select
            className="mini-select"
            value={targetWords}
            onChange={(e) => setTargetWords(Number(e.target.value))}
            title="目标生成字数（选 5000 / 6500 字自动开启三幕长章接力）"
            aria-label="目标生成字数"
          >
            <option value={1000}>约 1000 字</option>
            <option value={2000}>约 2000 字</option>
            <option value={3000}>约 3000 字</option>
            <option value={5000}>约 5000 字（3幕长章）</option>
            <option value={6500}>约 6500 字（3幕超长章）</option>
          </select>
          <select
            className="mini-select"
            value={contextLimit}
            onChange={(e) => setContextLimit(Number(e.target.value))}
            title="附带前文上下文长度"
            aria-label="附带前文上下文长度"
          >
            <option value={2000}>前文 2k</option>
            <option value={3000}>前文 3k</option>
            <option value={5000}>前文 5k</option>
          </select>
        </div>
      </div>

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

          {streaming ? (
            <button type="button" className="btn-danger-sm" onClick={handleStop}>
              <Square size={12} />
              <span>停止生成</span>
            </button>
          ) : (
            <button
              type="submit"
              className="btn-primary-sm"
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

      {errorMsg && <div className="inline-error">{errorMsg}</div>}

      {(reasoning || output || streaming) && (
        <div className="ai-stream-output-box">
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
                  onChange={(e) => setDraftChapterTitle(e.target.value)}
                  placeholder={`第 ${lastTargetChapterNum} 章`}
                />
              </div>
            )}

          <textarea
            className="ai-output-editable"
            value={output}
            onChange={(e) => setOutput(e.target.value)}
            placeholder={streaming ? '正在思考并生成中…' : ''}
            spellCheck={false}
          />

          {flavorReport && (
            <div className={`flavor-mini-bar level-${flavorReport.level}`}>
              <div className="flavor-mini-left">
                <span className={`flavor-level-pill level-${flavorReport.level}`}>
                  {flavorReport.levelLabel} ({flavorReport.score})
                </span>
                <span className="flavor-mini-detail">
                  {flavorReport.hits.length > 0
                    ? `命中 ${flavorReport.totalHits} 处：${flavorReport.hits
                        .slice(0, 3)
                        .map((h) => `${h.phrase}×${h.count}`)
                        .join('、')}`
                    : flavorReport.rhythmNote}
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
                  title="保留全部剧情与字数，专程洗掉检测出的 AI 套话并重塑长短句呼吸感"
                >
                  <Eraser size={11} />
                  <span>一键去 AI 味精修</span>
                </button>
              </div>
            </div>
          )}

          {!streaming && hasResult && (
            <div className="ai-output-actions-wrap">
              {canReplaceSelection && capturedSelection ? (
                <button
                  type="button"
                  className="btn-primary-sm"
                  onClick={() => {
                    onApplyReplaceSelection(
                      capturedSelection.start,
                      capturedSelection.end,
                      output
                    );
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
                  setOutput('');
                  setReasoning('');
                }}
                title="清空结果"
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
