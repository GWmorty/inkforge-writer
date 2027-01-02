import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type { AiSettings } from '../../types/ai';
import {
  PERSPECTIVE_LABELS,
  createEmptyWizardDraft,
  type BibleCharacterRelation,
  type CharacterCard,
  type CoreSystem,
  type IdeaCandidate,
  type Storyline,
  type VolumePlan,
  type WizardDraftState,
  type WizardInitialChapter,
  type WizardTitleOption,
  type WorldCard,
} from '../../types/bookCreation';
import type { PromptPreset } from '../../types/prompts';
import {
  buildGlobalPreferenceBlock,
  getPromptFlowCategory,
  type DefaultPromptsByAction,
  type GlobalWritingPreference,
} from '../../utils/promptIO';
import {
  BOOK_CREATION_PROMPT_IDS,
  getEffectiveBookCreationPrompt,
  renderPromptTemplate,
} from '../../prompts/bookCreationPrompts';
import {
  buildPlatformStyleGuidance,
  clearWizardDraft,
  formatPlatformDisplay,
  loadWizardDraft,
  saveWizardDraft,
} from '../../utils/briefBuilder';
import { runStructuredJsonPrompt } from '../../utils/jsonHelper';
import { runAiStreamOnce } from '../../utils/streamRunner';
import { resolveTaskProfileId } from '../../utils/taskProfiles';
import { ModalDialog } from '../ModalDialog';
import { WizardStep1Idea } from './WizardStep1Idea';
import { WizardStep2Outline, type OutlineAdjustScope } from './WizardStep2Outline';
import { WizardStep3Bible, type BibleAdjustScope } from './WizardStep3Bible';
import { WizardStep4Confirm } from './WizardStep4Confirm';

interface BookWizardModalProps {
  initialIdea?: Partial<WizardDraftState>;
  open: boolean;
  resumeDraft: boolean;
  aiSettings: AiSettings;
  presets: PromptPreset[];
  defaultPromptsByAction?: DefaultPromptsByAction;
  globalWritingPref?: GlobalWritingPreference;
  onOpenPromptManager?: () => void;
  onClose: () => void;
  onCommitProject: (
    draft: WizardDraftState,
    openBeatsAfterCreate: boolean
  ) => Promise<void>;
  onDraftChanged: () => void;
  onShowToast: (msg: string) => void;
}

const STEP_LABELS: Array<{ step: 1 | 2 | 3 | 4; label: string }> = [
  { step: 1, label: '1. 灵感与定位' },
  { step: 2, label: '2. 总纲与分卷' },
  { step: 3, label: '3. 设定与人物' },
  { step: 4, label: '4. 确认建书' },
];

interface OutlineJsonPayload {
  titleOptions?: WizardTitleOption[];
  selectedTitleId?: string;
  intro?: string;
  storyHook?: string;
  worldItems?: string[];
  hardRules?: string[];
  volumes?: VolumePlan[];
  initialChapters?: WizardInitialChapter[];
}

export function coerceOutlinePayload(raw: unknown): OutlineJsonPayload {
  if (!raw || typeof raw !== 'object') return {};
  let obj = raw as Record<string, unknown>;
  // 解包常见的外层包裹字段（如 { data: {...} } / { outline: {...} } / { result: {...} }）
  for (const wrapperKey of ['data', 'outline', 'result']) {
    const inner = obj[wrapperKey];
    if (
      inner &&
      typeof inner === 'object' &&
      !Array.isArray(inner) &&
      !('volumes' in obj) &&
      !('initialChapters' in obj)
    ) {
      obj = inner as Record<string, unknown>;
      break;
    }
  }
  const pickArray = <T,>(keys: string[]): T[] | undefined => {
    for (const k of keys) {
      if (Array.isArray(obj[k])) return obj[k] as T[];
    }
    return undefined;
  };
  const volumes = pickArray<VolumePlan>(['volumes', 'volumePlans', 'volumeList', 'arcs']);
  const initialChapters = pickArray<WizardInitialChapter>([
    'initialChapters',
    'chapters',
    'chapterOutlines',
    'chapterList',
  ]);
  return {
    ...(obj as OutlineJsonPayload),
    ...(volumes !== undefined ? { volumes } : {}),
    ...(initialChapters !== undefined ? { initialChapters } : {}),
  };
}

function getPlanningMaxTokens(aiSettings: AiSettings): number {
  const profileId = resolveTaskProfileId(aiSettings, 'planning', aiSettings.activeProfileId);
  const modelName =
    aiSettings.profiles.find((p) => p.id === profileId)?.model ?? '';
  const isReasoning = /reasoner|r1|thinking|flash|qwq|\bo1\b|\bo3\b|\bo4\b/i.test(modelName);
  return isReasoning ? 12288 : 8192;
}

interface BibleJsonPayload {
  worldCards?: WorldCard[];
  coreSystem?: CoreSystem;
  characters?: CharacterCard[];
  relations?: BibleCharacterRelation[];
  storylines?: Storyline[];
}

function normalizeVolumes(raw?: VolumePlan[]): VolumePlan[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((v, idx) => ({
    id: v.id || `v${idx + 1}`,
    order: idx,
    title: String(v.title || `第${idx + 1}卷`).trim(),
    summary: String(v.summary || '').trim(),
    chapterCount: Number(v.chapterCount) || 30,
    chapterCountMode: v.chapterCountMode === 'fixed' ? 'fixed' : 'dynamic',
    chapterRange: v.chapterRange ?? { min: 24, max: 40 },
    stages: Array.isArray(v.stages)
      ? v.stages.map((st, sIdx) => ({
          id: st.id || `v${idx + 1}s${sIdx + 1}`,
          title: String(st.title || `阶段${sIdx + 1}`).trim(),
          goal: String(st.goal || '').trim(),
          startState: String(st.startState || '').trim(),
          endState: String(st.endState || '').trim(),
          mustHappen: Array.isArray(st.mustHappen) ? st.mustHappen.map(String) : [],
          forbidden: Array.isArray(st.forbidden) ? st.forbidden.map(String) : [],
          allowedNewElements: Array.isArray(st.allowedNewElements)
            ? st.allowedNewElements.map(String)
            : [],
        }))
      : [],
  }));
}

function normalizeInitialChapters(
  raw: WizardInitialChapter[] | undefined,
  volumes: VolumePlan[]
): WizardInitialChapter[] {
  if (!Array.isArray(raw)) return [];
  const defaultVolId = volumes[0]?.id ?? 'v1';
  const defaultStageId = volumes[0]?.stages[0]?.id;
  return raw.map((c, idx) => ({
    id: c.id || `c${idx + 1}`,
    volumeId: c.volumeId && volumes.some((v) => v.id === c.volumeId) ? c.volumeId : defaultVolId,
    stageId: c.stageId || defaultStageId,
    chapterNo: Number(c.chapterNo) || idx + 1,
    title: String(c.title || `章节${idx + 1}`).trim(),
    summary: String(c.summary || '').trim(),
  }));
}

export function BookWizardModal({
  initialIdea,
  open,
  resumeDraft,
  aiSettings,
  presets,
  defaultPromptsByAction,
  globalWritingPref,
  onOpenPromptManager,
  onClose,
  onCommitProject,
  onDraftChanged,
  onShowToast,
}: BookWizardModalProps) {
  const [manualPlanPresetId, setManualPlanPresetId] = useState<string | null>(null);
  const wizardPlanPresets = presets.filter((p) => getPromptFlowCategory(p) === 'wizard');
  const defaultPlanPresetId =
    defaultPromptsByAction?.outline ?? wizardPlanPresets[0]?.id ?? '';
  const activePlanPresetId = manualPlanPresetId ?? defaultPlanPresetId;
  const activePlanPreset =
    activePlanPresetId === '__none__'
      ? null
      : wizardPlanPresets.find((p) => p.id === activePlanPresetId) ?? null;
  const [draft, setDraft] = useState<WizardDraftState>(() => createEmptyWizardDraft());
  const [busyLabel, setBusyLabel] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [committing, setCommitting] = useState(false);
  const [openBeatsAfterCreate, setOpenBeatsAfterCreate] = useState(true);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    if (resumeDraft) {
      const saved = loadWizardDraft();
      if (saved) {
        setDraft(saved);
        return;
      }
    }
    setDraft({ ...createEmptyWizardDraft(), ...initialIdea });
  }, [open, resumeDraft, initialIdea]);

  const updateDraft = (patch: Partial<WizardDraftState>) => {
    setDraft((prev) => {
      const next: WizardDraftState = { ...prev, ...patch, updatedAt: Date.now() };
      saveWizardDraft(next);
      onDraftChanged();
      return next;
    });
  };

  const handleCancelAi = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setBusyLabel(null);
  };

  const getBookContextSummary = () => {
    const chosenTitle =
      draft.titleOptions.find((t) => t.id === draft.selectedTitleId)?.name || '（待定书名）';
    return [
      `书名：${chosenTitle}`,
      `平台：${formatPlatformDisplay(draft.platform, draft.platformCustomName)}｜读者：${draft.audience}`,
      `题材：${draft.category} ${draft.tags.join(' / ')}`,
      `视角：${PERSPECTIVE_LABELS[draft.perspective]}｜口吻：${draft.voice}`,
      `核心灵感：${draft.ideaText}`,
      draft.storyHook ? `核心钩子：${draft.storyHook}` : '',
      draft.worldItems.length > 0 ? `世界观要点：${draft.worldItems.join('；')}` : '',
    ]
      .filter(Boolean)
      .join('\n');
  };

  const runWithAbort = async (label: string, fn: (signal: AbortSignal) => Promise<void>) => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setBusyLabel(label);
    setErrorMsg(null);
    try {
      await fn(ac.signal);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!ac.signal.aborted) {
        setErrorMsg(msg);
      }
    } finally {
      if (abortRef.current === ac) {
        abortRef.current = null;
      }
      setBusyLabel(null);
    }
  };

  const withCustomPlatformSystem = (baseSystem: string) => {
    const parts = [baseSystem];
    if (draft.platform === 'custom') {
      const g = buildPlatformStyleGuidance(draft.platform, draft.platformCustomName);
      if (g) parts.push(g);
    }
    if (activePlanPreset?.systemPrompt?.trim()) {
      parts.push(
        `【当前选定策划模板 · ${activePlanPreset.name}（在不破坏上述严格 JSON 结构的前提下遵循以下策划风格与侧重）】\n${activePlanPreset.systemPrompt.trim()}`
      );
    }
    const prefBlock = buildGlobalPreferenceBlock(globalWritingPref, 'outline').trim();
    if (prefBlock) parts.push(prefBlock);
    return parts.join('\n\n');
  };

  const handleBrainstormIdeas = () => {
    void runWithAbort('正在生成 3 个差异化灵感方向…', async (signal) => {
      const preset = getEffectiveBookCreationPrompt(
        presets,
        BOOK_CREATION_PROMPT_IDS.ideaBrainstorm
      );
      const userText = renderPromptTemplate(preset.userPromptTemplate, {
        platform: formatPlatformDisplay(draft.platform, draft.platformCustomName),
        audience: draft.audience,
        category: draft.category,
        tags: draft.tags.join('、'),
        taste: draft.taste,
      });
      const { data } = await runStructuredJsonPrompt<{ ideas?: IdeaCandidate[] }>({
        taskLabel: '灵感三方向激发',
        profileId: resolveTaskProfileId(aiSettings, 'planning', aiSettings.activeProfileId),
        messages: [
          { role: 'system', content: withCustomPlatformSystem(preset.systemPrompt) },
          { role: 'user', content: userText },
        ],
        temperature: preset.temperature ?? 0.92,
        signal,
        validate: (d) =>
          Array.isArray(d.ideas) && d.ideas.length > 0 ? null : '未返回 ideas 数组',
      });
      const ideas = (data.ideas ?? []).slice(0, 3);
      updateDraft({
        ideaCandidates: ideas,
        ideaText: ideas[0]?.ideaText ?? draft.ideaText,
      });
      onShowToast(`已生成 ${ideas.length} 个灵感方向，点击任意卡片可选用`);
    });
  };

  const handleExpandIdea = () => {
    if (!draft.ideaText.trim()) return;
    void runWithAbort('正在将脑洞扩展为完整立项灵感…', async (signal) => {
      const preset = getEffectiveBookCreationPrompt(
        presets,
        BOOK_CREATION_PROMPT_IDS.ideaExpand
      );
      const userText = renderPromptTemplate(preset.userPromptTemplate, {
        platform: formatPlatformDisplay(draft.platform, draft.platformCustomName),
        audience: draft.audience,
        category: draft.category,
        tags: draft.tags.join('、'),
        rawIdea: draft.ideaText.trim(),
      });
      const { data } = await runStructuredJsonPrompt<{ ideaText?: string }>({
        taskLabel: '脑洞扩展',
        profileId: resolveTaskProfileId(aiSettings, 'planning', aiSettings.activeProfileId),
        messages: [
          { role: 'system', content: withCustomPlatformSystem(preset.systemPrompt) },
          { role: 'user', content: userText },
        ],
        temperature: preset.temperature ?? 0.9,
        signal,
        validate: (d) => (d.ideaText && d.ideaText.trim() ? null : '缺少 ideaText 字段'),
      });
      if (data.ideaText) {
        updateDraft({ ideaText: data.ideaText.trim() });
        onShowToast('已扩展为完整立项灵感');
      }
    });
  };

  const applyOutlinePayload = (rawData: OutlineJsonPayload) => {
    const data = coerceOutlinePayload(rawData);
    const volumes = normalizeVolumes(data.volumes);
    const titleOptions =
      Array.isArray(data.titleOptions) && data.titleOptions.length > 0
        ? data.titleOptions.map((t, i) => ({
            id: t.id || `t${i + 1}`,
            name: String(t.name || `候选书名${i + 1}`).trim(),
            direction: t.direction,
            reason: t.reason,
          }))
        : draft.titleOptions;
    const selectedTitleId =
      data.selectedTitleId && titleOptions.some((t) => t.id === data.selectedTitleId)
        ? data.selectedTitleId
        : (titleOptions[0]?.id ?? draft.selectedTitleId);

    updateDraft({
      titleOptions,
      selectedTitleId,
      intro: typeof data.intro === 'string' ? data.intro.trim() : draft.intro,
      storyHook:
        typeof data.storyHook === 'string' ? data.storyHook.trim() : draft.storyHook,
      worldItems: Array.isArray(data.worldItems)
        ? data.worldItems.map((s) => String(s).trim()).filter(Boolean)
        : draft.worldItems,
      hardRules: Array.isArray(data.hardRules)
        ? data.hardRules.map((s) => String(s).trim()).filter(Boolean)
        : draft.hardRules,
      volumes: volumes.length > 0 ? volumes : draft.volumes,
      initialChapters: normalizeInitialChapters(
        data.initialChapters,
        volumes.length > 0 ? volumes : draft.volumes
      ),
    });
  };

  const handleGenerateOutline = () => {
    void runWithAbort('正在规划书名、简介、分卷阶段与前序章纲…', async (signal) => {
      const preset = getEffectiveBookCreationPrompt(
        presets,
        BOOK_CREATION_PROMPT_IDS.outlineGenerate
      );
      const userText =
        renderPromptTemplate(preset.userPromptTemplate, {
          initialChapterCount: draft.initialChapterCount,
          ideaText: draft.ideaText.trim() || '请按题材与平台构思开篇',
          platform: formatPlatformDisplay(draft.platform, draft.platformCustomName),
          audience: draft.audience,
          category: draft.category,
          tags: draft.tags.join('、') || '无',
          perspective: PERSPECTIVE_LABELS[draft.perspective],
          voice: draft.voice,
        }) +
        (draft.intro.trim()
          ? `\n【已有简介参考（如有请保持方向一致）】\n${draft.intro.trim()}`
          : '');
      const { data } = await runStructuredJsonPrompt<OutlineJsonPayload>({
        taskLabel: '立项总纲生成',
        profileId: resolveTaskProfileId(aiSettings, 'planning', aiSettings.activeProfileId),
        messages: [
          { role: 'system', content: withCustomPlatformSystem(preset.systemPrompt) },
          { role: 'user', content: userText },
        ],
        temperature: preset.temperature ?? 0.62,
        maxTokens: getPlanningMaxTokens(aiSettings),
        signal,
        validate: (raw) => {
          const d = coerceOutlinePayload(raw);
          return (Array.isArray(d.volumes) && d.volumes.length > 0) ||
            (Array.isArray(d.initialChapters) && d.initialChapters.length > 0)
            ? null
            : '缺少 volumes 或 initialChapters';
        },
      });
      applyOutlinePayload(data);
      onShowToast('总纲与初始章纲已生成，可直接修改或定向微调');
    });
  };

  const handleRegenerateTitles = () => {
    void runWithAbort('正在重新构思 4 个差异化候选书名…', async (signal) => {
      const preset = getEffectiveBookCreationPrompt(
        presets,
        BOOK_CREATION_PROMPT_IDS.titleOptions
      );
      const userText = renderPromptTemplate(preset.userPromptTemplate, {
        bookContext: getBookContextSummary(),
      });
      const { data } = await runStructuredJsonPrompt<{ titleOptions?: WizardTitleOption[] }>({
        taskLabel: '书名候选生成',
        profileId: resolveTaskProfileId(aiSettings, 'planning', aiSettings.activeProfileId),
        messages: [
          { role: 'system', content: withCustomPlatformSystem(preset.systemPrompt) },
          { role: 'user', content: userText },
        ],
        temperature: preset.temperature ?? 0.9,
        signal,
        validate: (d) =>
          Array.isArray(d.titleOptions) && d.titleOptions.length > 0
            ? null
            : '未返回 titleOptions',
      });
      const opts = (data.titleOptions ?? []).map((t, i) => ({
        id: t.id || `t-${Date.now().toString(36)}-${i}`,
        name: String(t.name || '').trim(),
        direction: t.direction,
        reason: t.reason,
      }));
      updateDraft({ titleOptions: opts, selectedTitleId: opts[0]?.id ?? '' });
      onShowToast('已刷新候选书名');
    });
  };

  const handleGenerateIntro = () => {
    void runWithAbort('正在按平台气质重写作品简介…', async (signal) => {
      const preset = getEffectiveBookCreationPrompt(
        presets,
        BOOK_CREATION_PROMPT_IDS.introGenerate
      );
      const userText = renderPromptTemplate(preset.userPromptTemplate, {
        bookContext: getBookContextSummary(),
      });
      const res = await runAiStreamOnce({
        profileId: resolveTaskProfileId(aiSettings, 'planning', aiSettings.activeProfileId),
        messages: [
          { role: 'system', content: withCustomPlatformSystem(preset.systemPrompt) },
          { role: 'user', content: userText },
        ],
        temperature: preset.temperature ?? 0.9,
        signal,
      });
      if (!res.aborted && res.content.trim()) {
        updateDraft({ intro: res.content.trim() });
        onShowToast('已更新作品简介');
      }
    });
  };

  const handlePolishIntro = () => {
    if (!draft.intro.trim()) return;
    void runWithAbort('主编润色简介中（去水词/强钩子）…', async (signal) => {
      const preset = getEffectiveBookCreationPrompt(
        presets,
        BOOK_CREATION_PROMPT_IDS.introPolish
      );
      const userText = renderPromptTemplate(preset.userPromptTemplate, {
        bookContext: getBookContextSummary(),
        currentIntro: draft.intro.trim(),
      });
      const res = await runAiStreamOnce({
        profileId: resolveTaskProfileId(aiSettings, 'planning', aiSettings.activeProfileId),
        messages: [
          { role: 'system', content: withCustomPlatformSystem(preset.systemPrompt) },
          { role: 'user', content: userText },
        ],
        temperature: preset.temperature ?? 0.78,
        signal,
      });
      if (!res.aborted && res.content.trim()) {
        updateDraft({ intro: res.content.trim() });
        onShowToast('简介润色完成');
      }
    });
  };

  const handleAdjustOutline = (scope: OutlineAdjustScope, request: string) => {
    void runWithAbort(`正在按要求定向调整「${scope}」…`, async (signal) => {
      const preset = getEffectiveBookCreationPrompt(
        presets,
        BOOK_CREATION_PROMPT_IDS.outlineAdjust
      );
      const currentOutlineJson = JSON.stringify(
        {
          titleOptions: draft.titleOptions,
          selectedTitleId: draft.selectedTitleId,
          intro: draft.intro,
          storyHook: draft.storyHook,
          worldItems: draft.worldItems,
          hardRules: draft.hardRules,
          volumes: draft.volumes,
          initialChapters: draft.initialChapters,
        },
        null,
        2
      );
      const userText = renderPromptTemplate(preset.userPromptTemplate, {
        scope,
        userRequest: request,
        currentOutlineJson,
      });
      const { data } = await runStructuredJsonPrompt<OutlineJsonPayload>({
        taskLabel: `总纲定向调整(${scope})`,
        profileId: resolveTaskProfileId(aiSettings, 'planning', aiSettings.activeProfileId),
        messages: [
          { role: 'system', content: preset.systemPrompt },
          { role: 'user', content: userText },
        ],
        temperature: preset.temperature ?? 0.45,
        maxTokens: getPlanningMaxTokens(aiSettings),
        signal,
      });
      applyOutlinePayload(data);
      onShowToast(`已完成「${scope}」定向调整`);
    });
  };

  const applyBiblePayload = (data: BibleJsonPayload) => {
    const characters: CharacterCard[] = Array.isArray(data.characters)
      ? data.characters.map((c, idx) => ({
          id: c.id || `p${idx + 1}`,
          name: String(c.name || `角色${idx + 1}`).trim(),
          aliases: Array.isArray(c.aliases) ? c.aliases.map(String) : [],
          role: c.role || 'supporting',
          gender: String(c.gender || ''),
          age: String(c.age || ''),
          identity: String(c.identity || ''),
          appearance: String(c.appearance || ''),
          personality: String(c.personality || ''),
          background: String(c.background || ''),
          ability: String(c.ability || ''),
          motivation: String(c.motivation || ''),
          voice: String(c.voice || ''),
          keywords: Array.isArray(c.keywords) ? c.keywords.map(String) : [],
        }))
      : draft.characters;

    const charIds = new Set(characters.map((c) => c.id));
    const relations: BibleCharacterRelation[] = Array.isArray(data.relations)
      ? data.relations
          .filter((r) => charIds.has(r.fromId) && charIds.has(r.toId))
          .map((r, idx) => ({
            id: r.id || `r${idx + 1}`,
            fromId: r.fromId,
            toId: r.toId,
            relationType: r.relationType || 'other',
            label: String(r.label || '').trim(),
          }))
      : draft.relations;

    const worldCards: WorldCard[] = Array.isArray(data.worldCards)
      ? data.worldCards.map((w, idx) => ({
          id: w.id || `w${idx + 1}`,
          category: w.category || 'other',
          title: String(w.title || `设定${idx + 1}`).trim(),
          content: String(w.content || '').trim(),
          bullets: Array.isArray(w.bullets) ? w.bullets.map(String) : [],
          tags: Array.isArray(w.tags) ? w.tags.map(String) : [],
        }))
      : draft.worldCards;

    const storylines: Storyline[] = Array.isArray(data.storylines)
      ? data.storylines.map((s, idx) => ({
          id: s.id || `s${idx + 1}`,
          title: String(s.title || `故事线${idx + 1}`).trim(),
          lineType: s.lineType || 'branch',
          status: s.status || 'active',
          importance: ([1, 2, 3, 4, 5].includes(Number(s.importance))
            ? Number(s.importance)
            : 3) as 1 | 2 | 3 | 4 | 5,
          goal: String(s.goal || '').trim(),
          conflict: String(s.conflict || '').trim(),
          summary: String(s.summary || '').trim(),
          keyEvent: String(s.keyEvent || '').trim(),
        }))
      : draft.storylines;

    updateDraft({
      worldCards,
      coreSystem: data.coreSystem ?? draft.coreSystem,
      characters,
      relations,
      storylines,
    });
  };

  const handleGenerateBible = () => {
    void runWithAbort('正在构建世界观、核心体系、人物腔调与故事线…', async (signal) => {
      const preset = getEffectiveBookCreationPrompt(
        presets,
        BOOK_CREATION_PROMPT_IDS.bibleGenerate
      );
      const outlineContext = JSON.stringify(
        {
          title:
            draft.titleOptions.find((t) => t.id === draft.selectedTitleId)?.name ?? '',
          category: draft.category,
          tags: draft.tags,
          perspective: PERSPECTIVE_LABELS[draft.perspective],
          voice: draft.voice,
          intro: draft.intro,
          storyHook: draft.storyHook,
          worldItems: draft.worldItems,
          hardRules: draft.hardRules,
          volumes: draft.volumes,
          initialChapters: draft.initialChapters,
        },
        null,
        2
      );
      const userText = renderPromptTemplate(preset.userPromptTemplate, {
        outlineContext,
      });
      const { data } = await runStructuredJsonPrompt<BibleJsonPayload>({
        taskLabel: '整套设定生成',
        profileId: resolveTaskProfileId(aiSettings, 'planning', aiSettings.activeProfileId),
        messages: [
          { role: 'system', content: withCustomPlatformSystem(preset.systemPrompt) },
          { role: 'user', content: userText },
        ],
        temperature: preset.temperature ?? 0.65,
        maxTokens: getPlanningMaxTokens(aiSettings),
        signal,
        validate: (d) =>
          (Array.isArray(d.characters) && d.characters.length > 0) ||
          (Array.isArray(d.worldCards) && d.worldCards.length > 0)
            ? null
            : '缺少 characters 或 worldCards',
      });
      applyBiblePayload(data);
      onShowToast('整套设定已生成，可切换标签逐卡查看与微调');
    });
  };

  const handleAdjustBible = (scope: BibleAdjustScope, request: string) => {
    void runWithAbort(`正在定向调整「${scope}」…`, async (signal) => {
      const preset = getEffectiveBookCreationPrompt(
        presets,
        BOOK_CREATION_PROMPT_IDS.bibleAdjust
      );
      const currentBibleJson = JSON.stringify(
        {
          worldCards: draft.worldCards,
          coreSystem: draft.coreSystem,
          characters: draft.characters,
          relations: draft.relations,
          storylines: draft.storylines,
        },
        null,
        2
      );
      const userText = renderPromptTemplate(preset.userPromptTemplate, {
        scope,
        userRequest: request,
        currentBibleJson,
      });
      const { data } = await runStructuredJsonPrompt<BibleJsonPayload>({
        taskLabel: `设定定向调整(${scope})`,
        profileId: resolveTaskProfileId(aiSettings, 'planning', aiSettings.activeProfileId),
        messages: [
          { role: 'system', content: preset.systemPrompt },
          { role: 'user', content: userText },
        ],
        temperature: preset.temperature ?? 0.45,
        maxTokens: getPlanningMaxTokens(aiSettings),
        signal,
      });
      applyBiblePayload(data);
      onShowToast(`已完成「${scope}」定向调整`);
    });
  };

  const handleResetWizard = () => {
    handleCancelAi();
    clearWizardDraft();
    setDraft(createEmptyWizardDraft());
    onDraftChanged();
    onShowToast('已清空建书向导草稿');
  };

  const handleConfirmCreate = async () => {
    if (committing) return;
    setCommitting(true);
    try {
      await onCommitProject(draft, openBeatsAfterCreate);
      clearWizardDraft();
      onDraftChanged();
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setCommitting(false);
    }
  };

  const footer = (
    <div className="wizard-footer">
      <button
        type="button"
        className="btn-ghost-sm"
        onClick={handleResetWizard}
        title="清空草稿重新开始"
      >
        <RotateCcw size={12} />
        <span>重置草稿</span>
      </button>

      <div className="wizard-footer-right">
        {draft.step > 1 && (
          <button
            type="button"
            className="btn-secondary"
            disabled={Boolean(busyLabel) || committing}
            onClick={() => updateDraft({ step: (draft.step - 1) as 1 | 2 | 3 | 4 })}
          >
            <ArrowLeft size={14} />
            <span>上一步</span>
          </button>
        )}

        {draft.step < 4 ? (
          <button
            type="button"
            className="btn-primary"
            disabled={Boolean(busyLabel)}
            onClick={() => updateDraft({ step: (draft.step + 1) as 1 | 2 | 3 | 4 })}
          >
            <span>下一步</span>
            <ArrowRight size={14} />
          </button>
        ) : (
          <button
            type="button"
            className="btn-primary"
            disabled={committing || Boolean(busyLabel)}
            onClick={handleConfirmCreate}
          >
            <Sparkles size={14} />
            <span>{committing ? '正在创建项目…' : '确认创建项目并落盘'}</span>
          </button>
        )}
      </div>
    </div>
  );

  return (
    <ModalDialog
      open={open}
      title="从零建书向导 · 四步立项"
      onClose={onClose}
      width="xl"
      footer={footer}
    >
      <div className="wizard-shell">
        <div className="wizard-stepper">
          {STEP_LABELS.map((item) => {
            const active = draft.step === item.step;
            const done = draft.step > item.step;
            return (
              <button
                key={item.step}
                type="button"
                className={`wizard-step-pill ${active ? 'active' : ''} ${done ? 'done' : ''}`}
                disabled={Boolean(busyLabel)}
                onClick={() => updateDraft({ step: item.step })}
              >
                {done && <Check size={12} />}
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        {wizardPlanPresets.length > 0 && draft.step <= 3 && (
          <div className="flow-prompt-bar wizard-flow-prompt-bar">
            <span className="flow-prompt-label">策划视角</span>
            <select
              className="text-input-sm"
              value={activePlanPreset?.id ?? '__none__'}
              disabled={Boolean(busyLabel)}
              onChange={(e) => setManualPlanPresetId(e.target.value)}
              aria-label="选择建书策划提示词模板"
            >
              <option value="__none__">仅内置策划规则（不叠加）</option>
              {wizardPlanPresets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {defaultPromptsByAction?.outline === p.id ? '（默认）' : ''}
                </option>
              ))}
            </select>
            {onOpenPromptManager && (
              <button
                type="button"
                className="btn-ghost-sm"
                disabled={Boolean(busyLabel)}
                onClick={onOpenPromptManager}
                title="管理开书与总纲模板及全局创作偏好"
              >
                管理
              </button>
            )}
          </div>
        )}

        {errorMsg && <div className="inline-error">{errorMsg}</div>}

        {draft.step === 1 && (
          <WizardStep1Idea
            draft={draft}
            busyLabel={busyLabel}
            onChange={updateDraft}
            onBrainstormIdeas={handleBrainstormIdeas}
            onExpandIdea={handleExpandIdea}
            onCancelAi={handleCancelAi}
          />
        )}

        {draft.step === 2 && (
          <WizardStep2Outline
            draft={draft}
            busyLabel={busyLabel}
            onChange={updateDraft}
            onGenerateOutline={handleGenerateOutline}
            onRegenerateTitles={handleRegenerateTitles}
            onGenerateIntro={handleGenerateIntro}
            onPolishIntro={handlePolishIntro}
            onAdjustOutline={handleAdjustOutline}
            onCancelAi={handleCancelAi}
          />
        )}

        {draft.step === 3 && (
          <WizardStep3Bible
            draft={draft}
            busyLabel={busyLabel}
            onChange={updateDraft}
            onGenerateBible={handleGenerateBible}
            onAdjustBible={handleAdjustBible}
            onCancelAi={handleCancelAi}
          />
        )}

        {draft.step === 4 && (
          <WizardStep4Confirm
            draft={draft}
            openBeatsAfterCreate={openBeatsAfterCreate}
            onToggleOpenBeats={setOpenBeatsAfterCreate}
          />
        )}
      </div>
    </ModalDialog>
  );
}
