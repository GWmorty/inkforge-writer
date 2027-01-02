import {
  PERSPECTIVE_LABELS,
  PLATFORM_LABELS,
  WORLD_CARD_CATEGORY_LABELS,
  type BibleCharacterRelation,
  type BookBible,
  type ChapterPlan,
  type CharacterCard,
  type ProseExampleKey,
  type StoryFact,
  type VolumePlan,
  type VolumeStage,
  type WizardDraftState,
} from '../types/bookCreation';
import type { ChatMessage } from '../types/ai';
import type {
  Chapter,
  CharacterRelation,
  ForeshadowItem,
  LoreEntry,
  OutlineBeat,
  ProjectData,
  RelationAttitude,
  Volume,
} from '../types/models';
import type { PromptPreset } from '../types/prompts';
import { buildAntiAiPromptBlock, resolveStyleGuard } from './antiAiStyle';
import { detectMaxChapterNumberInText } from './bookAnalyzer';
import {
  BOOK_CREATION_PROMPT_IDS,
  PROSE_EXAMPLES,
  getEffectiveBookCreationPrompt,
  renderPromptTemplate,
} from '../prompts/bookCreationPrompts';

const WIZARD_DRAFT_STORAGE_KEY = 'inkforge.wizardDraft.v1';

export function loadWizardDraft(): WizardDraftState | null {
  try {
    const raw = localStorage.getItem(WIZARD_DRAFT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WizardDraftState;
    if (!parsed || typeof parsed !== 'object' || ![1, 2, 3, 4].includes(parsed.step)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function saveWizardDraft(draft: WizardDraftState): void {
  try {
    localStorage.setItem(
      WIZARD_DRAFT_STORAGE_KEY,
      JSON.stringify({ ...draft, updatedAt: Date.now() })
    );
  } catch {
    // ignore storage quota issues
  }
}

export function clearWizardDraft(): void {
  try {
    localStorage.removeItem(WIZARD_DRAFT_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export function formatPlatformDisplay(
  platform: WizardDraftState['platform'],
  customName?: string
): string {
  if (platform === 'custom' && customName?.trim()) return customName.trim();
  return PLATFORM_LABELS[platform] ?? '自定义平台';
}

export function buildPlatformStyleGuidance(
  platform: WizardDraftState['platform'],
  customName?: string
): string {
  if (platform === 'custom') {
    const label = customName?.trim() || '作者自定义载体/风格';
    return `【自定义平台与定位优先 · ${label}】作者明确未选择传统网文平台，请严禁机械套用起点/番茄爽文套路（如强行打脸、系统升级、夸张震惊体或刻意断章钩子），完全按「${label}」与题材、叙述口吻自然创作。`;
  }
  if (platform === 'fanqie' || platform === 'qimao') {
    return '【平台气质参考】节奏明快、冲突清晰、情绪落点明确。';
  }
  if (platform === 'jjwxc') {
    return '【平台气质参考】重视人设张力、关系推进与细腻氛围。';
  }
  if (platform === 'qidian') {
    return '【平台气质参考】重视核心设定、逻辑自洽与长线成长机制。';
  }
  return '';
}

export function formatChapterDisplayTitle(chapterNo: number, rawTitle: string): string {
  const clean = rawTitle
    .replace(/^第\s*[0-9一二两三四五六七八九十百千万零〇]+\s*[章回节话]\s*[:：\-—·\s]*/i, '')
    .trim();
  return clean ? `第${chapterNo}章 ${clean}` : `第${chapterNo}章`;
}

export function ensureProjectBookBible(project: ProjectData): BookBible {
  if (project.bookBible) {
    return project.bookBible;
  }

  const orderedVolumes = [...project.volumes].sort((a, b) => a.order - b.order);
  const volumePlans: VolumePlan[] = orderedVolumes.map((vol, idx) => ({
    id: vol.id,
    order: idx,
    title: vol.title,
    summary: '',
    chapterCount: 30,
    chapterCountMode: 'dynamic',
    chapterRange: { min: 24, max: 40 },
    stages: [],
  }));

  const chapterPlans: Record<string, ChapterPlan> = {};
  const volOrder = new Map(orderedVolumes.map((v, idx) => [v.id, idx]));
  const orderedChapters = [...project.chapters].sort((a, b) => {
    const va = volOrder.get(a.volumeId) ?? 0;
    const vb = volOrder.get(b.volumeId) ?? 0;
    if (va !== vb) return va - vb;
    return a.order - b.order;
  });

  orderedChapters.forEach((ch, idx) => {
    const detectedNum = detectMaxChapterNumberInText(ch.title);
    const cleanTitle = ch.title
      .replace(/^第\s*[0-9一二两三四五六七八九十百千万零〇]+\s*[章回节话]\s*[:：\-—·\s]*/i, '')
      .trim();
    chapterPlans[ch.id] = {
      chapterId: ch.id,
      volumeId: ch.volumeId,
      chapterNo: detectedNum > 0 ? detectedNum : idx + 1,
      title: cleanTitle || ch.title,
      summary: ch.summary || ch.notes || '',
      beats: [],
      endHook: '',
      characterIds: [],
      storylineIds: [],
      targetWords: 2500,
      maxWords: 3500,
    };
  });

  const characters: CharacterCard[] = project.lore
    .filter((l) => l.category === 'character')
    .map((l) => ({
      id: l.id,
      name: l.name,
      aliases: [],
      role: 'supporting',
      gender: '',
      age: '',
      identity: '',
      appearance: '',
      personality: '',
      background: l.description,
      ability: '',
      motivation: '',
      voice: '',
      keywords: l.tags,
    }));

  const worldCards = project.lore
    .filter((l) => l.category !== 'character' && l.category !== 'style')
    .map((l) => ({
      id: l.id,
      category:
        l.category === 'faction'
          ? ('faction' as const)
          : l.category === 'item'
            ? ('item' as const)
            : ('system' as const),
      title: l.name,
      content: l.description,
      bullets: [],
      tags: l.tags,
    }));

  return {
    version: 1,
    profile: {
      title: project.title,
      intro: project.description || project.storyBrief?.overview || '',
      category: project.kind === 'fanfic' ? '同人续写' : '原创网文',
      tags: [],
      platform: 'qidian',
      audience: '男频',
      perspective: 'third_limited',
      voice: '克制冷峻、少抒情、多动作与留白',
      storyHook: project.storyBrief?.keyConflicts || '',
      worldItems: [],
      hardRules: [],
    },
    volumes: volumePlans,
    chapterPlans,
    worldCards,
    coreSystem: {},
    characters,
    relations: [],
    storylines: [],
    updatedAt: Date.now(),
  };
}

function mapBibleRelAttitude(type: BibleCharacterRelation['relationType']): RelationAttitude {
  switch (type) {
    case 'enemy':
      return 'hostile';
    case 'love':
      return 'romantic';
    case 'friend':
    case 'family':
    case 'mentor':
      return 'ally';
    default:
      return 'complex';
  }
}

function formatCharacterDescription(ch: CharacterCard): string {
  const parts: string[] = [];
  if (ch.identity) parts.push(`身份：${ch.identity}`);
  if (ch.gender || ch.age) parts.push(`基本：${[ch.gender, ch.age].filter(Boolean).join(' / ')}`);
  if (ch.appearance) parts.push(`外貌：${ch.appearance}`);
  if (ch.personality) parts.push(`性格：${ch.personality}`);
  if (ch.motivation) parts.push(`动机：${ch.motivation}`);
  if (ch.voice) parts.push(`说话腔调：${ch.voice}`);
  if (ch.ability) parts.push(`能力：${ch.ability}`);
  if (ch.background) parts.push(`背景：${ch.background}`);
  return parts.join('\n');
}

function mapWorldCardToLoreCategory(cat: BookBible['worldCards'][number]['category']): LoreEntry['category'] {
  if (cat === 'faction') return 'faction';
  if (cat === 'item' || cat === 'skill') return 'item';
  return 'world';
}

export function syncBookBibleToProject(
  project: ProjectData,
  bible: BookBible,
  storyFacts?: StoryFact[]
): ProjectData {
  const now = new Date().toISOString();
  const nextFacts = storyFacts ?? project.storyFacts ?? [];

  // Sync volumes (preserve existing collapsed state, append new volumes)
  const existingVolMap = new Map(project.volumes.map((v) => [v.id, v]));
  const syncedVolumes: Volume[] =
    bible.volumes.length > 0
      ? bible.volumes.map((vp, idx) => ({
          id: vp.id,
          title: vp.title || `第${idx + 1}卷`,
          order: idx,
          collapsed: existingVolMap.get(vp.id)?.collapsed ?? false,
        }))
      : project.volumes;

  // Sync lore entries from characters + world cards (preserve user-created non-bible lore)
  const bibleSourceId = 'book-bible';
  const nonBibleLore = project.lore.filter((l) => l.sourceRefId !== bibleSourceId);
  const existingNames = new Set(nonBibleLore.map((l) => l.name));

  const charLore: LoreEntry[] = bible.characters
    .filter((c) => c.name.trim() && !existingNames.has(c.name.trim()))
    .map((c) => ({
      id: `lore-char-${c.id}`,
      category: 'character',
      name: c.name.trim(),
      description: formatCharacterDescription(c),
      tags: Array.from(new Set([...c.aliases, ...c.keywords].filter(Boolean))),
      pinned: c.role === 'protagonist' || c.role === 'antagonist',
      sourceRefId: bibleSourceId,
      updatedAt: now,
    }));

  const worldLore: LoreEntry[] = bible.worldCards
    .filter((w) => w.title.trim() && !existingNames.has(w.title.trim()))
    .map((w) => ({
      id: `lore-world-${w.id}`,
      category: mapWorldCardToLoreCategory(w.category),
      name: w.title.trim(),
      description: [
        `[${WORLD_CARD_CATEGORY_LABELS[w.category]}] ${w.content}`,
        w.bullets.length > 0 ? `要点：${w.bullets.join('；')}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
      tags: w.tags,
      pinned: w.category === 'system',
      sourceRefId: bibleSourceId,
      updatedAt: now,
    }));

  const charNameById = new Map(bible.characters.map((c) => [c.id, c.name]));
  const syncedRelations: CharacterRelation[] = bible.relations
    .map((r) => {
      const source = charNameById.get(r.fromId);
      const target = charNameById.get(r.toId);
      if (!source || !target) return null;
      return {
        id: `rel-${r.id}`,
        source,
        target,
        label: r.label || '关联',
        attitude: mapBibleRelAttitude(r.relationType),
        detail: r.label || '',
        updatedAt: now,
      };
    })
    .filter((r): r is CharacterRelation => Boolean(r));

  const mergedRelations =
    syncedRelations.length > 0
      ? [
          ...syncedRelations,
          ...(project.relations ?? []).filter(
            (old) =>
              !syncedRelations.some(
                (nr) =>
                  (nr.source === old.source && nr.target === old.target) ||
                  (nr.source === old.target && nr.target === old.source)
              )
          ),
        ]
      : project.relations ?? [];

  // Keep project.outline clean and accurate:
  // 1) Update existing outline beats linked to chapters (sync goal & written status)
  // 2) Only append genuinely unwritten planned chapters (e.g. from Wizard or Batch Plan) that have a non-empty summary
  // 3) NEVER dump already-written historical chapters or pollute/overwrite future chapter numbers!
  const chapterMap = new Map(project.chapters.map((c) => [c.id, c]));
  const updatedExistingOutline: OutlineBeat[] = project.outline
    .filter((b) => {
      // Auto-clean stale empty placeholder beats previously auto-generated for already-written chapters
      if (b.id.startsWith('beat-ch-') && !b.goal.trim() && b.status === 'written') {
        return false;
      }
      return true;
    })
    .map((beat) => {
      const linkedCh = beat.linkedChapterId ? chapterMap.get(beat.linkedChapterId) : undefined;
      const linkedPlan = beat.linkedChapterId ? bible.chapterPlans[beat.linkedChapterId] : undefined;
      const hasWritten = Boolean(linkedCh && linkedCh.content.replace(/\s+/g, '').length >= 200);
      return {
        ...beat,
        goal: linkedPlan?.summary.trim() ? linkedPlan.summary : beat.goal,
        status: hasWritten ? 'written' : beat.status,
      };
    });

  const existingLinkedIds = new Set(
    updatedExistingOutline.map((b) => b.linkedChapterId).filter(Boolean)
  );
  const existingNums = new Set(updatedExistingOutline.map((b) => b.chapterNum));

  const newPendingFromPlans: OutlineBeat[] = [];
  for (const plan of Object.values(bible.chapterPlans)) {
    const ch = chapterMap.get(plan.chapterId);
    if (!ch) continue;
    const hasWritten = ch.content.replace(/\s+/g, '').length >= 200;
    if (hasWritten || !plan.summary.trim()) continue;
    const realNo = detectMaxChapterNumberInText(ch.title) || plan.chapterNo;
    if (existingLinkedIds.has(plan.chapterId) || existingNums.has(realNo)) continue;
    existingLinkedIds.add(plan.chapterId);
    existingNums.add(realNo);
    newPendingFromPlans.push({
      id: `beat-${plan.chapterId}`,
      chapterNum: realNo,
      title: formatChapterDisplayTitle(realNo, plan.title),
      goal: plan.summary,
      status: 'pending',
      linkedChapterId: plan.chapterId,
      updatedAt: now,
    });
  }

  const syncedOutline: OutlineBeat[] = [
    ...updatedExistingOutline,
    ...newPendingFromPlans,
  ].sort((a, b) => a.chapterNum - b.chapterNum);

  // Sync foreshadow facts into project.foreshadows
  const existingFsIds = new Set(project.foreshadows.map((f) => f.id));
  const newFsFromFacts: ForeshadowItem[] = nextFacts
    .filter((f) => f.kind === 'foreshadow' && !existingFsIds.has(`fact-fs-${f.id}`))
    .map((f) => ({
      id: `fact-fs-${f.id}`,
      title: f.subject ? `${f.subject}：${f.object || f.text.slice(0, 14)}` : f.text.slice(0, 18),
      detail: `${f.text}${f.quote ? `（原文：“${f.quote}”）` : ''}`,
      chapterId: f.chapterId,
      resolved: Boolean(f.resolved),
      updatedAt: now,
    }));

  const resolvedFactIds = new Set(
    nextFacts.filter((f) => f.kind === 'payoff' && f.refId).map((f) => `fact-fs-${f.refId}`)
  );
  const updatedForeshadows = [...project.foreshadows, ...newFsFromFacts].map((fs) =>
    resolvedFactIds.has(fs.id) ? { ...fs, resolved: true, updatedAt: now } : fs
  );

  // Sync chapter summary/notes gently when plan updated
  const updatedChapters = project.chapters.map((ch) => {
    const plan = bible.chapterPlans[ch.id];
    if (!plan) return ch;
    const nextNotes =
      plan.beats.length > 0
        ? [
            plan.summary ? `【章纲】${plan.summary}` : '',
            ...plan.beats.map((b, i) => `${i + 1}. ${b}`),
            plan.endHook ? `【章末落点】${plan.endHook}` : '',
          ]
            .filter(Boolean)
            .join('\n')
        : ch.notes || plan.summary;
    return {
      ...ch,
      summary: plan.summary || ch.summary,
      notes: nextNotes,
    };
  });

  const storyBrief = {
    overview: bible.profile.intro || project.storyBrief?.overview || '',
    currentPath:
      bible.volumes[0]?.summary ||
      project.storyBrief?.currentPath ||
      bible.profile.storyHook ||
      '',
    keyConflicts:
      bible.profile.storyHook ||
      bible.storylines.find((s) => s.lineType === 'main')?.conflict ||
      project.storyBrief?.keyConflicts ||
      '',
    latestChapterNum: Math.max(
      project.storyBrief?.latestChapterNum ?? 1,
      updatedChapters.length
    ),
    updatedAt: now,
  };

  return {
    ...project,
    title: bible.profile.title.trim() || project.title,
    description: bible.profile.intro.trim() || project.description,
    volumes: syncedVolumes,
    chapters: updatedChapters,
    lore: [...nonBibleLore, ...charLore, ...worldLore],
    relations: mergedRelations,
    outline: syncedOutline,
    foreshadows: updatedForeshadows,
    storyBrief,
    bookBible: { ...bible, updatedAt: Date.now() },
    storyFacts: nextFacts,
    updatedAt: now,
  };
}

export function buildProjectFromWizardDraft(
  baseProject: ProjectData,
  draft: WizardDraftState
): ProjectData {
  const now = new Date().toISOString();
  const chosenTitle =
    draft.titleOptions.find((t) => t.id === draft.selectedTitleId)?.name ||
    draft.titleOptions[0]?.name ||
    baseProject.title ||
    '未命名新书';

  const volumes: VolumePlan[] =
    draft.volumes.length > 0
      ? draft.volumes.map((v, idx) => ({
          ...v,
          id: v.id || `vol-${idx + 1}`,
          order: idx,
        }))
      : [
          {
            id: baseProject.volumes[0]?.id ?? 'vol-1',
            order: 0,
            title: '第一卷 · 开篇',
            summary: draft.storyHook || draft.intro,
            chapterCount: 30,
            chapterCountMode: 'dynamic',
            chapterRange: { min: 24, max: 40 },
            stages: [],
          },
        ];

  const firstVolId = volumes[0].id;
  const chapters: Chapter[] = [];
  const chapterPlans: Record<string, ChapterPlan> = {};

  const sourceChapters =
    draft.initialChapters.length > 0
      ? [...draft.initialChapters].sort((a, b) => a.chapterNo - b.chapterNo)
      : [
          {
            id: 'ch-init-1',
            volumeId: firstVolId,
            stageId: volumes[0].stages[0]?.id,
            chapterNo: 1,
            title: '开篇',
            summary: draft.storyHook || draft.ideaText,
          },
        ];

  const protagonistIds = draft.characters
    .filter((c) => c.role === 'protagonist')
    .map((c) => c.id);
  const mainStorylineIds = draft.storylines
    .filter((s) => s.lineType === 'main')
    .map((s) => s.id);

  sourceChapters.forEach((item, idx) => {
    const chId = `ch-${Date.now().toString(36)}-${idx + 1}`;
    const volumeId = volumes.some((v) => v.id === item.volumeId) ? item.volumeId : firstVolId;
    const chapterNo = item.chapterNo || idx + 1;
    const cleanTitle = item.title
      .replace(/^第\s*[0-9一二两三四五六七八九十百千万零〇]+\s*[章回节话]\s*[:：\-—·\s]*/i, '')
      .trim();
    const displayTitle = formatChapterDisplayTitle(chapterNo, cleanTitle || `新章${chapterNo}`);

    // Match characters mentioned in summary
    const mentionedCharIds = draft.characters
      .filter((c) => c.name && item.summary.includes(c.name))
      .map((c) => c.id);
    const characterIds = Array.from(new Set([...protagonistIds, ...mentionedCharIds]));

    chapters.push({
      id: chId,
      volumeId,
      title: displayTitle,
      content: '',
      summary: item.summary,
      notes: item.summary,
      order: idx,
      createdAt: now,
      updatedAt: now,
    });

    chapterPlans[chId] = {
      chapterId: chId,
      volumeId,
      stageId: item.stageId || volumes.find((v) => v.id === volumeId)?.stages[0]?.id,
      chapterNo,
      title: cleanTitle || `新章${chapterNo}`,
      summary: item.summary,
      beats: [],
      endHook: '',
      characterIds,
      storylineIds: mainStorylineIds,
      targetWords: 2500,
      maxWords: 3000,
    };
  });

  const bible: BookBible = {
    version: 1,
    profile: {
      title: chosenTitle,
      intro: draft.intro.trim(),
      category: draft.category.trim() || '原创网文',
      tags: draft.tags,
      platform: draft.platform,
      platformCustomName: draft.platformCustomName,
      audience: draft.audience || '男频',
      perspective: draft.perspective,
      voice: draft.voice.trim() || '克制冷峻、少抒情、多动作与留白',
      storyHook: draft.storyHook.trim(),
      worldItems: draft.worldItems,
      hardRules: draft.hardRules,
    },
    volumes,
    chapterPlans,
    worldCards: draft.worldCards,
    coreSystem: draft.coreSystem,
    characters: draft.characters,
    relations: draft.relations,
    storylines: draft.storylines,
    updatedAt: Date.now(),
  };

  const assembledBase: ProjectData = {
    ...baseProject,
    title: chosenTitle,
    description: draft.intro.trim(),
    volumes: volumes.map((v, idx) => ({
      id: v.id,
      title: v.title,
      order: idx,
      collapsed: false,
    })),
    chapters,
    activeChapterId: chapters[0]?.id,
  };

  return syncBookBibleToProject(assembledBase, bible, []);
}

export function findVolumeAndStage(
  bible: BookBible,
  volumeId: string,
  stageId?: string
): { volume?: VolumePlan; stage?: VolumeStage } {
  const volume = bible.volumes.find((v) => v.id === volumeId) ?? bible.volumes[0];
  if (!volume) return {};
  const stage =
    (stageId ? volume.stages.find((s) => s.id === stageId) : undefined) ?? volume.stages[0];
  return { volume, stage };
}

export function getPreviousChapterTail(project: ProjectData, currentChapterId: string): string {
  const volOrder = new Map(project.volumes.map((v) => [v.id, v.order]));
  const ordered = [...project.chapters].sort((a, b) => {
    const va = volOrder.get(a.volumeId) ?? 0;
    const vb = volOrder.get(b.volumeId) ?? 0;
    if (va !== vb) return va - vb;
    return a.order - b.order;
  });
  const idx = ordered.findIndex((c) => c.id === currentChapterId);
  if (idx <= 0) return '（本章为全书开篇第一章，无需承接前章）';
  for (let i = idx - 1; i >= 0; i -= 1) {
    const prev = ordered[i];
    if (prev.content.trim().length > 0) {
      const tail = prev.content.trim().slice(-1200);
      return `【上一章《${prev.title}》结尾原文】\n${tail}`;
    }
  }
  return '（前序章节尚无正文）';
}

export interface BuildBriefWriteOptions {
  project: ProjectData;
  chapter: Chapter;
  plan: ChapterPlan;
  presets: PromptPreset[];
  mode: 'from_scratch' | 'continue_draft' | 'rewrite';
  selectedProseExamples: ProseExampleKey[];
  includeStageConstraints: boolean;
  includeStoryFacts: boolean;
  rewriteInstruction?: string;
  existingDraftOverride?: string;
  stageDirective?: string;
  beatsOverride?: string[];
  stageTargetWords?: number;
  extraWritingPreset?: PromptPreset | null;
  extraSystemGuidance?: string;
}

export function buildWritingBriefMessages(options: BuildBriefWriteOptions): {
  messages: ChatMessage[];
  temperature: number;
} {
  const { project, chapter, plan, presets, mode } = options;
  const bible = ensureProjectBookBible(project);
  const preset = getEffectiveBookCreationPrompt(presets, BOOK_CREATION_PROMPT_IDS.briefWrite);
  const { volume, stage } = findVolumeAndStage(bible, plan.volumeId, plan.stageId);

  const selectedChars = bible.characters.filter(
    (c) => plan.characterIds.includes(c.id) || c.role === 'protagonist'
  );
  const charactersWithVoice =
    selectedChars.length > 0
      ? selectedChars
          .map((c) => {
            const attrs = [
              c.identity ? `身份：${c.identity}` : '',
              c.personality ? `性格：${c.personality}` : '',
              c.motivation ? `动机：${c.motivation}` : '',
              c.voice ? `说话腔调：${c.voice}` : '',
            ]
              .filter(Boolean)
              .join('；');
            return `- ${c.name}（${attrs || c.background.slice(0, 80)}）`;
          })
          .join('\n')
      : '（暂未指定出场人物，请贴合章纲与设定自然塑造）';

  const activeStorylines = bible.storylines.filter(
    (s) =>
      plan.storylineIds.includes(s.id) ||
      (plan.storylineIds.length === 0 && s.status === 'active')
  );
  const relevantWorldCards = bible.worldCards.slice(0, 6);
  const relevantWorldAndStorylines = [
    bible.profile.worldItems.length > 0
      ? `世界观核心：${bible.profile.worldItems.join('；')}`
      : '',
    ...relevantWorldCards.map(
      (w) => `- [${WORLD_CARD_CATEGORY_LABELS[w.category]}] ${w.title}：${w.content.slice(0, 120)}`
    ),
    ...activeStorylines.map(
      (s) => `- [故事线·${s.title}] 目标：${s.goal}；阻力：${s.conflict}`
    ),
  ]
    .filter(Boolean)
    .join('\n');

  const facts = options.includeStoryFacts ? (project.storyFacts ?? []) : [];
  const openForeshadows = facts.filter((f) => f.kind === 'foreshadow' && !f.resolved);
  const recentStates = facts.filter((f) => f.kind !== 'foreshadow').slice(-12);
  const storyFactsSummary = options.includeStoryFacts
    ? [
        recentStates.length > 0
          ? `近期状态与事件：\n${recentStates.map((f) => `- [第${f.chapterNo}章] ${f.text}`).join('\n')}`
          : '',
        openForeshadows.length > 0
          ? `未回收伏笔：\n${openForeshadows.map((f) => `- [第${f.chapterNo}章] ${f.text}`).join('\n')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n') || '（暂无前情状态台账）'
    : '（本次未挂载前情状态台账）';

  const effectiveBeats = options.beatsOverride ?? plan.beats;
  const effectiveTargetWords = Math.max(500, options.stageTargetWords ?? plan.targetWords ?? 2500);
  const effectiveMaxWords = Math.max(effectiveTargetWords + 1000, Math.round(effectiveTargetWords * 1.4));
  const minWordsFloor = Math.round(effectiveTargetWords * 0.88);
  const beatCount = Math.max(1, effectiveBeats.length);
  const wordsPerBeat = Math.round(effectiveTargetWords / beatCount);
  const numberedBeats =
    effectiveBeats.length > 0
      ? effectiveBeats.map((b, i) => `${i + 1}. ${b}`).join('\n')
      : '（未拆分细纲步骤，请按本章章纲自然展开场景、动作与对话）';

  const optionalProseExamples = options.selectedProseExamples
    .map((key) => PROSE_EXAMPLES[key]?.promptText)
    .filter(Boolean)
    .join('\n');

  const lengthHardRule = `【篇幅硬要求】本次必须写足约 ${effectiveTargetWords} 字（至少不少于 ${minWordsFloor} 字），务必把人物对话交锋、微动作、神态、环境细节与局势推进写扎实，严禁跳步总结或写到两千字就草草收尾！`;

  let modeInstruction = `${options.stageDirective ? `${options.stageDirective}\n` : ''}请按上述写作简报与细纲步骤撰写正文。\n${lengthHardRule}`;
  if (mode === 'continue_draft') {
    const baseDraft = (options.existingDraftOverride ?? chapter.content).slice(-4200);
    modeInstruction = `${options.stageDirective ? `${options.stageDirective}\n` : ''}以下是本章已写内容，请从末尾最后一句无缝接着往后续写；严禁重复已写句子，严禁重新开头。\n${lengthHardRule}\n【已写正文末尾】\n${baseDraft}`;
  } else if (mode === 'rewrite') {
    modeInstruction = `${options.stageDirective ? `${options.stageDirective}\n` : ''}请严格按以下重写要求重新撰写本章，其余保持章纲既定剧情：\n【重写要求】${options.rewriteInstruction?.trim() || '按细纲重新打磨节奏与画面感'}\n${lengthHardRule}`;
  }

  const noForcedHook = project.styleGuard?.coreRules?.noForcedHook !== false;
  const endingRule = noForcedHook
    ? '结尾按剧情节奏自然收束（可平稳落地、情绪留白，或在关键转折处顺势停在章末落点，切忌为吊胃口硬造刻意悬念）。'
    : '结尾稳稳落在章末落点或悬念钩子上，让读者有继续追读的动力。';

  const vars = {
    perspective: PERSPECTIVE_LABELS[bible.profile.perspective],
    voice: bible.profile.voice || '自然克制',
    platform: formatPlatformDisplay(bible.profile.platform, bible.profile.platformCustomName),
    endingRule,
    targetWords: effectiveTargetWords,
    maxWords: effectiveMaxWords,
    bookTitle: bible.profile.title || project.title,
    category: bible.profile.category || '原创网文',
    hardRules:
      bible.profile.hardRules.length > 0
        ? bible.profile.hardRules.map((r, i) => `${i + 1}. ${r}`).join('；')
        : '（暂无特殊硬规则）',
    volumeTitle: volume?.title || '第一卷',
    stageTitle: options.includeStageConstraints && stage ? stage.title : '常规推进',
    stageGoal:
      options.includeStageConstraints && stage ? stage.goal || '推进本卷主线' : '按本章章纲推进',
    mustHappen:
      options.includeStageConstraints && stage && stage.mustHappen.length > 0
        ? stage.mustHappen.join('；')
        : '无特殊硬性条目',
    forbidden:
      options.includeStageConstraints && stage && stage.forbidden.length > 0
        ? stage.forbidden.join('；')
        : '无',
    chapterNo: plan.chapterNo,
    chapterTitle: plan.title || chapter.title,
    chapterSummary: plan.summary || chapter.summary || '（无）',
    beatCount,
    wordsPerBeat,
    numberedBeats,
    endHook: plan.endHook || '自然收束本场事件',
    charactersWithVoice,
    relevantWorldAndStorylines: relevantWorldAndStorylines || '（暂无额外设定）',
    storyFactsSummary,
    prevChapterTail: getPreviousChapterTail(project, chapter.id),
    optionalProseExamples,
    modeInstruction,
  };

  let systemContent = renderPromptTemplate(preset.systemPrompt, vars);
  const platformGuidance = buildPlatformStyleGuidance(
    bible.profile.platform,
    bible.profile.platformCustomName
  );
  if (platformGuidance && bible.profile.platform === 'custom') {
    systemContent = `${systemContent}\n\n${platformGuidance}`;
  }
  if (options.extraWritingPreset?.systemPrompt?.trim()) {
    systemContent = `${systemContent}\n\n【当前选定写作模板 · ${options.extraWritingPreset.name}（风格与叙事要求）】\n${options.extraWritingPreset.systemPrompt.trim()}`;
  }
  const antiAiBlock = buildAntiAiPromptBlock(project, resolveStyleGuard(project));
  if (antiAiBlock) {
    systemContent = `${systemContent}\n\n${antiAiBlock}`;
  }
  if (options.extraSystemGuidance?.trim()) {
    systemContent = `${systemContent}\n\n${options.extraSystemGuidance.trim()}`;
  }
  const userContent = renderPromptTemplate(preset.userPromptTemplate, vars);

  return {
    messages: [
      { role: 'system', content: systemContent },
      { role: 'user', content: userContent },
    ],
    temperature: preset.temperature ?? 0.82,
  };
}

export function buildBibleContextForCheck(project: ProjectData, currentChapterId: string): string {
  const bible = ensureProjectBookBible(project);
  const plan = bible.chapterPlans[currentChapterId];
  const { stage } = plan ? findVolumeAndStage(bible, plan.volumeId, plan.stageId) : {};
  const facts = (project.storyFacts ?? []).filter((f) => f.chapterId !== currentChapterId);

  const lines: string[] = [
    `【作品信息】《${bible.profile.title}》｜视角：${PERSPECTIVE_LABELS[bible.profile.perspective]}｜题材：${bible.profile.category}`,
  ];
  if (bible.profile.hardRules.length > 0) {
    lines.push(`【本书硬规则】\n${bible.profile.hardRules.map((r) => `- ${r}`).join('\n')}`);
  }
  if (stage && stage.forbidden.length > 0) {
    lines.push(`【当前卷阶段严禁出现】\n${stage.forbidden.map((f) => `- ${f}`).join('\n')}`);
  }
  if (bible.characters.length > 0) {
    lines.push(
      `【人物设定】\n${bible.characters
        .map(
          (c) =>
            `- ${c.name}${c.aliases.length ? `（别名：${c.aliases.join('/')}）` : ''}：${[
              c.gender,
              c.age,
              c.identity,
              c.ability,
            ]
              .filter(Boolean)
              .join('｜')}`
        )
        .join('\n')}`
    );
  }
  if (bible.worldCards.length > 0) {
    lines.push(
      `【世界规则与设定】\n${bible.worldCards
        .slice(0, 10)
        .map((w) => `- ${w.title}：${w.content.slice(0, 140)}`)
        .join('\n')}`
    );
  }
  if (facts.length > 0) {
    lines.push(
      `【已记录前情状态与事件】\n${facts
        .slice(-30)
        .map((f) => `- [第${f.chapterNo}章/${f.kind}] ${f.text}`)
        .join('\n')}`
    );
  }
  return lines.join('\n\n');
}
