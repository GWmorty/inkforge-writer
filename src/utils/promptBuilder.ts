import type { ChatMessage } from '../types/ai';
import type { Chapter, LoreEntry, OutlineBeat, ProjectData } from '../types/models';
import type { PromptPreset } from '../types/prompts';
import { buildAntiAiPromptBlock, resolveStyleGuard } from './antiAiStyle';
import { detectMaxChapterNumberInText, detectProjectLatestChapterNumber } from './bookAnalyzer';
import { searchLocalKnowledgeBase } from './localRag';

export type ContinueProgressionMode = 'append' | 'next_chapter';

export interface PromptBuildContext {
  project: ProjectData;
  chapter: Chapter;
  preset: PromptPreset;
  instruction: string;
  targetWords: number;
  contextLimit: number;
  selectedText?: string;
  cursorOffset?: number;
  includeReferences: boolean;
  includeLore: boolean;
  includeRag?: boolean;
  includeAntiAi?: boolean;
  continueMode?: ContinueProgressionMode;
  targetOutlineBeat?: OutlineBeat | null;
  nextOutlineBeat?: OutlineBeat | null;
  branchOfChapter?: boolean;
  extraSystemGuidance?: string;
}

const LORE_CATEGORY_CN: Record<LoreEntry['category'], string> = {
  character: '人物',
  world: '世界观',
  faction: '势力',
  item: '物品/体系',
  style: '文风规范',
};

function takeTail(text: string, maxChars: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxChars) return trimmed;
  return `…（前略）\n${trimmed.slice(trimmed.length - maxChars)}`;
}

export function getOrderedChapters(project: ProjectData): Chapter[] {
  const volOrderMap = new Map(project.volumes.map((v) => [v.id, v.order]));
  return [...project.chapters].sort((a, b) => {
    const va = volOrderMap.get(a.volumeId) ?? 0;
    const vb = volOrderMap.get(b.volumeId) ?? 0;
    if (va !== vb) return va - vb;
    return a.order - b.order;
  });
}

function selectRelevantLore(
  lore: LoreEntry[],
  searchCorpus: string
): { pinned: LoreEntry[]; triggered: LoreEntry[] } {
  const pinned: LoreEntry[] = [];
  const triggered: LoreEntry[] = [];
  const corpusLower = searchCorpus.toLowerCase();

  for (const entry of lore) {
    if (entry.pinned || entry.category === 'style') {
      pinned.push(entry);
      continue;
    }
    const keywords = [entry.name, ...entry.tags]
      .map((k) => k.trim().toLowerCase())
      .filter((k) => k.length >= 2);
    if (keywords.some((kw) => corpusLower.includes(kw))) {
      triggered.push(entry);
    }
  }

  return { pinned, triggered };
}

export function buildLoreContextBlock(
  project: ProjectData,
  currentChapter: Chapter,
  searchCorpus: string
): string {
  const parts: string[] = [];

  if (project.storyBrief) {
    const briefLines = [
      project.storyBrief.overview ? `故事概览：${project.storyBrief.overview}` : '',
      project.storyBrief.currentPath ? `当前故事路径：${project.storyBrief.currentPath}` : '',
      project.storyBrief.keyConflicts ? `核心矛盾与后续方向：${project.storyBrief.keyConflicts}` : '',
    ].filter(Boolean);
    if (briefLines.length > 0) {
      parts.push(`【全书脉络与现状简报】\n${briefLines.join('\n')}`);
    }
  }

  const { pinned, triggered } = selectRelevantLore(project.lore, searchCorpus);
  const chosenLore = [...pinned, ...triggered].slice(0, 24);

  if (chosenLore.length > 0) {
    const lines = chosenLore.map(
      (item) => `- [${LORE_CATEGORY_CN[item.category]}] ${item.name}：${item.description}`
    );
    parts.push(`【作品设定集 / 人物卡 / 文风档案】\n${lines.join('\n')}`);
  }

  // Inject relevant dynamic character relations so interactions stay true to current alliances/conflicts
  const allRelations = project.relations ?? [];
  if (allRelations.length > 0) {
    const corpusLower = searchCorpus.toLowerCase();
    const pinnedNames = new Set(
      pinned.filter((l) => l.category === 'character').map((l) => l.name.toLowerCase())
    );
    const relevantRels = allRelations
      .filter(
        (r) =>
          corpusLower.includes(r.source.toLowerCase()) ||
          corpusLower.includes(r.target.toLowerCase()) ||
          pinnedNames.has(r.source.toLowerCase()) ||
          pinnedNames.has(r.target.toLowerCase())
      )
      .slice(0, 12);

    const chosenRels = relevantRels.length > 0 ? relevantRels : allRelations.slice(0, 8);
    if (chosenRels.length > 0) {
      const relLines = chosenRels.map(
        (r) =>
          `- ${r.source} ⇄ ${r.target}（${r.label}${r.chapterRange ? ` · ${r.chapterRange}` : ''}）：${r.detail}`
      );
      parts.push(`【动态角色关系网（请严格遵循当前人物立场与暗流）】\n${relLines.join('\n')}`);
    }
  }

  // Inject recent macro story arcs for long-range plot continuity
  const allArcs = project.storyArcs ?? [];
  if (allArcs.length > 0) {
    const arcLines = allArcs.slice(-4).map(
      (a) => `- [${a.chapterRange || '前文阶段'}] ${a.title}：${a.summary}`
    );
    parts.push(`【前文宏观剧情脉络节点】\n${arcLines.join('\n')}`);
  }

  // Inject latest character state snapshots (location, injury/status, inventory, current goal)
  const timeline = project.stateTimeline ?? [];
  if (timeline.length > 0) {
    const sorted = [...timeline].sort((a, b) => (b.chapterNum ?? 0) - (a.chapterNum ?? 0));
    const latestByChar = new Map<string, (typeof timeline)[number]>();
    for (const m of sorted) {
      if (!latestByChar.has(m.characterName)) {
        latestByChar.set(m.characterName, m);
      }
    }
    const corpusLower = searchCorpus.toLowerCase();
    const matchedStates = Array.from(latestByChar.values()).filter((m) =>
      corpusLower.includes(m.characterName.toLowerCase())
    );
    const chosenStates = (
      matchedStates.length > 0 ? matchedStates : Array.from(latestByChar.values())
    ).slice(0, 8);
    if (chosenStates.length > 0) {
      const stateLines = chosenStates.map((s) => {
        const extra = [
          s.location ? `地点：${s.location}` : '',
          s.inventory ? `持有：${s.inventory}` : '',
          s.goalOrMental ? `目标：${s.goalOrMental}` : '',
        ]
          .filter(Boolean)
          .join('；');
        return `- ${s.characterName}（${s.chapterRange}）：${s.status}${extra ? `｜${extra}` : ''}`;
      });
      parts.push(
        `【角色最新状态时间轴快照（严禁前后吃设定或遗忘位置/伤势/持有物品）】\n${stateLines.join('\n')}`
      );
    }
  }

  const orderedChapters = getOrderedChapters(project);
  const currentIdx = orderedChapters.findIndex((c) => c.id === currentChapter.id);
  const priorChapters =
    currentIdx > 0
      ? orderedChapters.slice(0, currentIdx)
      : orderedChapters.filter((c) => c.id !== currentChapter.id);

  const prevSummaries = priorChapters
    .filter((ch) => ch.summary.trim().length > 0)
    .slice(-8)
    .map((ch) => `- ${ch.title}：${ch.summary.trim()}`);

  if (prevSummaries.length > 0) {
    parts.push(`【前文剧情记忆摘要（均已完成，严禁重复）】\n${prevSummaries.join('\n')}`);
  }

  const openForeshadows = project.foreshadows.filter((f) => !f.resolved).slice(0, 8);
  if (openForeshadows.length > 0) {
    const fsLines = openForeshadows.map(
      (f) => `- ${f.title}${f.detail ? `：${f.detail}` : ''}`
    );
    parts.push(`【当前未回收伏笔 / 待续线索】\n${fsLines.join('\n')}`);
  }

  return parts.join('\n\n');
}

/**
 * Crucial anti-loop rule:
 * Once the author has already started writing/continuing chapters in the workspace,
 * DO NOT feed the raw original ending of the reference novel as the continuation anchor
 * (which causes LLMs to keep re-continuing from Chapter 40 forever).
 * Instead, inject only the analyzed styleNotes + summary, and only include raw reference tail
 * when the current workspace has no written prose yet!
 */
export function buildReferenceContextBlock(
  project: ProjectData,
  hasActiveProse: boolean,
  maxChars = 2800
): string {
  if (project.references.length === 0) return '';
  const blocks: string[] = [];
  let budget = maxChars;

  for (const ref of project.references) {
    if (budget <= 120) break;
    const analysisLines: string[] = [];
    if (ref.analysis?.styleNotes) {
      analysisLines.push(`文风画像：${ref.analysis.styleNotes}`);
    }
    if (ref.analysis?.summary) {
      analysisLines.push(`原著脉络摘要：${ref.analysis.summary}`);
    }
    const analysisPart = analysisLines.length > 0 ? `${analysisLines.join('\n')}\n` : '';

    let snippet = '';
    const trimmedContent = ref.content.trim();
    if (!hasActiveProse && trimmedContent) {
      const excerptBudget = Math.max(300, budget - analysisPart.length);
      snippet =
        trimmedContent.length > excerptBudget
          ? `原著末尾衔接片段：\n…\n${trimmedContent.slice(trimmedContent.length - excerptBudget)}`
          : `原著原文：\n${trimmedContent}`;
    } else if (hasActiveProse && !analysisPart && trimmedContent) {
      // Only a brief style sample, explicitly marked NOT as the continuation endpoint
      const styleSample = trimmedContent.slice(0, Math.min(600, budget));
      snippet = `文风参考样本（仅模仿文风，切勿从此段续写）：\n${styleSample}`;
    }

    const block = `《${ref.title}》\n${analysisPart}${snippet}`.trim();
    if (block) {
      blocks.push(block);
      budget -= block.length;
    }
  }

  if (blocks.length === 0) return '';
  return `【参考原著文风与背景（已完结前情，严禁重复改写）】\n${blocks.join('\n\n---\n\n')}`;
}

export function buildWritingMessages(ctx: PromptBuildContext): {
  messages: ChatMessage[];
  renderedUserPrompt: string;
  targetChapterNum: number;
} {
  const orderedChapters = getOrderedChapters(ctx.project);
  const currentIdx = orderedChapters.findIndex((c) => c.id === ctx.chapter.id);
  const prevChapter = currentIdx > 0 ? orderedChapters[currentIdx - 1] : null;

  // Determine the true latest prose anchor:
  // - If current chapter has content, ALWAYS use the tail of current chapter (or before cursor in append mode).
  // - If current chapter is empty (e.g. newly created Ch 42), pull tail of previous chapter (Ch 41) so continuity is seamless!
  const currentHasProse = ctx.chapter.content.trim().length >= 20;
  const isBranch = ctx.branchOfChapter === true;
  let precedingSource = '';

  if (isBranch) {
    // 分支重写当前章：只以前一章正文为前文锚点，绝不把当前章旧正文喂给模型
    precedingSource = prevChapter?.content ?? '';
  } else if (ctx.continueMode === 'next_chapter') {
    // When advancing to the next chapter, always anchor on the TRUE END of the current chapter (ignore mid-text cursor)
    precedingSource = currentHasProse
      ? ctx.chapter.content
      : prevChapter?.content ?? '';
  } else if (currentHasProse) {
    precedingSource =
      typeof ctx.cursorOffset === 'number' && ctx.cursorOffset > 0
        ? ctx.chapter.content.slice(0, ctx.cursorOffset)
        : ctx.chapter.content;
  } else if (prevChapter?.content.trim()) {
    precedingSource = prevChapter.content;
  }

  const hasAnyWorkspaceProse = precedingSource.trim().length >= 40;
  const precedingText = takeTail(precedingSource, ctx.contextLimit) || '（当前章节尚未起笔）';

  const latestInChapter = Math.max(
    detectMaxChapterNumberInText(ctx.chapter.title),
    detectMaxChapterNumberInText(ctx.chapter.content)
  );
  const latestOverall = Math.max(
    detectProjectLatestChapterNumber(ctx.project),
    latestInChapter
  );

  const targetChapterNum = isBranch
    ? latestInChapter > 0
      ? latestInChapter
      : currentIdx + 1
    : ctx.targetOutlineBeat?.chapterNum ??
      (ctx.continueMode === 'next_chapter'
        ? latestOverall + 1
        : latestInChapter > 0
          ? latestInChapter
          : Math.max(1, latestOverall));

  // Build dynamic outline + progression + length pacing directive so the LLM NEVER repeats or rushes!
  const progressionLines: string[] = [];
  if (ctx.targetOutlineBeat) {
    progressionLines.push(
      `【本章大纲目标（必须严格按此推进）】第 ${ctx.targetOutlineBeat.chapterNum} 章 ${ctx.targetOutlineBeat.title}：${ctx.targetOutlineBeat.goal}`
    );
  }
  if (ctx.nextOutlineBeat) {
    progressionLines.push(
      `【下章剧情红线（严禁越界提前写）】下一章（第 ${ctx.nextOutlineBeat.chapterNum} 章 ${ctx.nextOutlineBeat.title}）的大纲规划为：${ctx.nextOutlineBeat.goal}。本次续写或加长必须严格限定在当前章内部细化场景、对话、神态与心理暗流，严禁提前触发或透支下一章剧情！`
    );
  }
  if (isBranch) {
    progressionLines.push(
      `【分支重写约束】这是对【第 ${targetChapterNum} 章】的另一种写法：保持前文因果、大纲目标与人物设定不变，但必须改变开篇切入点、场景调度或冲突呈现方式，严禁复述或改写原章句子，直接输出完整的第 ${targetChapterNum} 章正文。`
    );
  } else if (ctx.continueMode === 'next_chapter') {
    progressionLines.push(
      `【强制章节推进约束】上方【前文内容】为止均属于已写完的第 ${latestOverall} 章及之前内容，严禁复述、重写或停留在第 ${latestOverall} 章！请直接开启全新的【第 ${targetChapterNum} 章】，推动新场景与新剧情。`
    );
  } else if (ctx.preset.action === 'continue' && hasAnyWorkspaceProse) {
    progressionLines.push(
      `【防重复约束】请严格紧接【前文内容】的最后一句向后推进全新情节，严禁重复改写上文已经发生过的对话、动作或章节内容。`
    );
  }
  if (ctx.preset.action === 'continue' || ctx.preset.action === 'expand') {
    progressionLines.push(
      `【篇幅与细写硬性要求】本次目标篇幅约 ${ctx.targetWords} 字，请严格写够字数！严禁快进概括、严禁一笔带过或提前仓促收尾；请通过细腻的环境氛围、人物神态动作、心理暗流与多回合高张力对话把每一个场景写透写足。`
    );
  }

  // 注入当前章节生效的创作指导规则（来自拆书技法提炼）
  const activeRules = (ctx.project.guidanceRules ?? []).filter(
    (r) => r.enabled && (r.scope !== 'chapter' || r.scopeChapterId === ctx.chapter.id)
  );
  if (activeRules.length) {
    progressionLines.push(
      '【创作指导规则（借鉴拆解，写作时遵守）】\n' +
        activeRules.map((r) => `- ${r.title}：${r.content}`).join('\n')
    );
  }

  const chapterNotesCombined = [
    ...progressionLines,
    ctx.chapter.notes.trim() ? `作者本章细纲/备注：${ctx.chapter.notes.trim()}` : '',
  ]
    .filter(Boolean)
    .join('\n') || '（未填写细纲/备注）';

  const searchCorpus = `${ctx.chapter.title}\n${chapterNotesCombined}\n${precedingText}\n${ctx.selectedText ?? ''}\n${ctx.instruction}`;
  const referenceContext = ctx.includeReferences
    ? buildReferenceContextBlock(ctx.project, hasAnyWorkspaceProse)
    : '';
  let loreContext = ctx.includeLore
    ? buildLoreContextBlock(ctx.project, ctx.chapter, searchCorpus)
    : '';

  // Local offline semantic/BM25 RAG recall of relevant earlier passages across the entire book
  if (ctx.includeRag !== false && ctx.project.chapters.length > 1) {
    const ragQuery = [
      ctx.targetOutlineBeat?.title ?? '',
      ctx.targetOutlineBeat?.goal ?? '',
      ctx.instruction,
      precedingText.slice(-500),
    ]
      .filter(Boolean)
      .join(' ');
    const ragHits = searchLocalKnowledgeBase(ctx.project, ragQuery, {
      topK: 3,
      excludeChapterId: ctx.chapter.id,
    });
    if (ragHits.length > 0) {
      const ragBlock = ragHits
        .map(
          (h, idx) =>
            `[召回 ${idx + 1} · ${h.passage.title}]\n${h.passage.excerpt.slice(0, 320)}`
        )
        .join('\n\n');
      const section = `【本地知识库精准召回（早期关联原文细节，供伏笔与因果呼应，切勿重复照抄）】\n${ragBlock}`;
      loreContext = loreContext ? `${loreContext}\n\n${section}` : section;
    }
  }

  const effectiveInstruction =
    ctx.instruction.trim() ||
    (ctx.targetOutlineBeat
      ? `请严格按照上方「第 ${ctx.targetOutlineBeat.chapterNum} 章」大纲目标撰写完整正文。`
      : isBranch
        ? '请给出本章的另一种写法。'
        : ctx.continueMode === 'next_chapter'
          ? `请直接撰写全新的第 ${targetChapterNum} 章，承接前文结尾推进新剧情。`
          : ctx.preset.action === 'rewrite'
            ? '请自然润色并保持上下文衔接。'
            : '请紧接前文最后一句自然推进全新剧情，不要重复前文。');

  const vars: Record<string, string> = {
    '{{project_title}}': ctx.project.title,
    '{{chapter_title}}':
      ctx.continueMode === 'next_chapter' && !isBranch
        ? ctx.targetOutlineBeat?.title || `第 ${targetChapterNum} 章`
        : ctx.chapter.title || '未命名章节',
    '{{chapter_notes}}': chapterNotesCombined,
    '{{preceding_text}}': precedingText,
    '{{selected_text}}': (ctx.selectedText ?? '').trim() || '（未划选特定片段）',
    '{{reference_context}}': referenceContext,
    '{{lore_context}}': loreContext,
    '{{instruction}}': effectiveInstruction,
    '{{target_words}}': String(ctx.targetWords),
  };

  let renderedUserPrompt = ctx.preset.userPromptTemplate;
  for (const [token, value] of Object.entries(vars)) {
    renderedUserPrompt = renderedUserPrompt.split(token).join(value);
  }
  renderedUserPrompt = renderedUserPrompt.replace(/\n{3,}/g, '\n\n').trim();

  const messages: ChatMessage[] = [];
  const styleGuard = resolveStyleGuard(ctx.project);
  const shouldApplyAntiAi =
    ctx.preset.action !== 'outline' &&
    (ctx.includeAntiAi !== undefined ? ctx.includeAntiAi : styleGuard.enabled);
  const antiAiBlock = shouldApplyAntiAi
    ? buildAntiAiPromptBlock(ctx.project, { ...styleGuard, enabled: true })
    : '';

  const systemContent = [
    ctx.preset.systemPrompt.trim(),
    antiAiBlock,
    ctx.extraSystemGuidance?.trim() ?? '',
  ]
    .filter(Boolean)
    .join('\n\n');

  if (systemContent) {
    messages.push({ role: 'system', content: systemContent });
  }
  messages.push({ role: 'user', content: renderedUserPrompt });

  return { messages, renderedUserPrompt, targetChapterNum };
}
