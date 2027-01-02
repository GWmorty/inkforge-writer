import type { ChatMessage } from '../types/ai';
import type {
  CharacterRelation,
  CharacterStateMilestone,
  OutlineBeat,
  ProjectData,
  RelationAttitude,
  StoryArcNode,
  StoryBrief,
} from '../types/models';
import type { ParsedReferenceAnalysis } from './analysisParser';

export interface TextChunk {
  index: number;
  total: number;
  label: string;
  text: string;
}

export interface ChunkDigest {
  label: string;
  plotSummary: string;
  characters: Array<{ name: string; description: string; tags: string[] }>;
  worldRules: Array<{
    category: 'world' | 'faction' | 'item';
    name: string;
    description: string;
    tags: string[];
  }>;
  foreshadows: Array<{ title: string; detail: string }>;
}

export interface FullBookSynthesis extends ParsedReferenceAnalysis {
  overview: string;
  currentPath: string;
  keyConflicts: string;
  latestChapterNum: number;
  suggestedBeats: Array<{ chapterNum: number; title: string; goal: string }>;
  storyArcs: Array<{
    title: string;
    chapterRange: string;
    startChapter?: number;
    endChapter?: number;
    summary: string;
    keyCharacters: string[];
    hooks: string[];
  }>;
  relations: Array<{
    source: string;
    target: string;
    label: string;
    attitude: RelationAttitude;
    chapterRange?: string;
    detail: string;
  }>;
}

const CN_DIGIT_MAP: Record<string, number> = {
  零: 0,
  〇: 0,
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

export function sanitizeChapterTitle(rawTitle: string, chapterNum: number): string {
  const cleaned = rawTitle
    .replace(/（?标题建议）?|【?续写大纲】?|续写大纲|分章大纲|大纲建议/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || /^第?\s*[0-9一二两三四五六七八九十百千万零〇]+\s*[章回节话]?$/.test(cleaned)) {
    return `第 ${chapterNum} 章`;
  }
  return cleaned;
}

export function extractGeneratedTitleAndBody(
  rawText: string,
  fallbackTitle: string
): { title: string; body: string } {
  const trimmed = rawText.trim();
  const firstNl = trimmed.indexOf('\n');
  if (firstNl > 0 && firstNl < 60) {
    const firstLine = trimmed
      .slice(0, firstNl)
      .replace(/^#+\s*|\*\*/g, '')
      .trim();
    if (/^(?:第\s*[0-9一二两三四五六七八九十百千万零〇]+\s*[章回节话]|Chapter\s+\d+)/i.test(firstLine)) {
      return {
        title: firstLine,
        body: trimmed.slice(firstNl + 1).trim(),
      };
    }
  }
  return { title: fallbackTitle, body: trimmed };
}

export function parseChineseOrArabicNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (/^\d+$/.test(trimmed)) {
    const n = Number.parseInt(trimmed, 10);
    return Number.isFinite(n) ? n : null;
  }

  let total = 0;
  let section = 0;
  let num = 0;
  let matchedAny = false;

  for (const ch of trimmed) {
    if (ch in CN_DIGIT_MAP) {
      num = CN_DIGIT_MAP[ch];
      matchedAny = true;
    } else if (ch === '十') {
      section += (num === 0 ? 1 : num) * 10;
      num = 0;
      matchedAny = true;
    } else if (ch === '百') {
      section += (num === 0 ? 1 : num) * 100;
      num = 0;
      matchedAny = true;
    } else if (ch === '千') {
      section += (num === 0 ? 1 : num) * 1000;
      num = 0;
      matchedAny = true;
    } else if (ch === '万') {
      total += (section + num) * 10000;
      section = 0;
      num = 0;
      matchedAny = true;
    }
  }

  if (!matchedAny) return null;
  return total + section + num;
}

const CHAPTER_HEADING_RE =
  /^[ \t]*(?:#{1,4}[ \t]*)?(?:第\s*([0-9一二两三四五六七八九十百千万零〇]+)\s*[章回节话]|Chapter\s+(\d+))(?:[ \t：:·\-—._、][^\n]{0,44})?[ \t]*$/gim;

export function detectMaxChapterNumberInText(text: string): number {
  let maxNum = 0;
  const normalized = text.replace(/\r\n/g, '\n');
  CHAPTER_HEADING_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CHAPTER_HEADING_RE.exec(normalized)) !== null) {
    const fullLine = match[0].trim();
    // Skip ordinary dialogue/prose lines that happen to start with "第X回/节/话..."
    if (/[，。！？“”"']/.test(fullLine)) continue;
    const raw = match[1] ?? match[2] ?? '';
    const parsed = parseChineseOrArabicNumber(raw);
    if (parsed !== null && parsed > maxNum && parsed < 50000) {
      maxNum = parsed;
    }
  }
  return maxNum;
}

export function computeActualLatestChapterNum(
  chapters: ProjectData['chapters'],
  references: ProjectData['references']
): number {
  let maxNum = 0;

  for (const ch of chapters) {
    maxNum = Math.max(
      maxNum,
      detectMaxChapterNumberInText(ch.title),
      detectMaxChapterNumberInText(ch.content.slice(0, 1200))
    );
  }

  for (const ref of references) {
    maxNum = Math.max(
      maxNum,
      detectMaxChapterNumberInText(ref.title),
      detectMaxChapterNumberInText(ref.content)
    );
  }

  return maxNum;
}

export function detectProjectLatestChapterNumber(project: ProjectData): number {
  // Always compute from actual existing chapters & references so deleting chapters
  // (e.g. deleting Ch 47 & 48) immediately rolls back the progression instead of using a stale brief number!
  const actualMax = computeActualLatestChapterNum(project.chapters, project.references);
  if (actualMax > 0) {
    return actualMax;
  }

  if (project.storyBrief?.latestChapterNum && project.storyBrief.latestChapterNum > 0) {
    return project.storyBrief.latestChapterNum;
  }

  return project.chapters.length;
}

export function splitTextIntoChapters(
  rawText: string
): Array<{ title: string; content: string }> {
  const normalized = rawText.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  // Strict heading line: must sit on its own line without dialogue punctuation
  const headingLineRe =
    /^[ \t]*((?:第\s*[0-9一二两三四五六七八九十百千万零〇]+\s*[章回节话]|Chapter\s+\d+)(?:[ \t：:·\-—._、][^\n]{0,44})?)[ \t]*$/gim;

  const matches: Array<{ index: number; heading: string }> = [];
  let m: RegExpExecArray | null;
  while ((m = headingLineRe.exec(normalized)) !== null) {
    const heading = m[1].trim();
    if (/[，。！？“”"']/.test(heading)) continue;
    matches.push({ index: m.index, heading });
  }

  if (matches.length < 2) {
    return [];
  }

  const chapters: Array<{ title: string; content: string }> = [];
  for (let i = 0; i < matches.length; i++) {
    const start = matches[i].index;
    const end = i + 1 < matches.length ? matches[i + 1].index : normalized.length;
    const slice = normalized.slice(start, end).trim();
    const firstNewline = slice.indexOf('\n');
    const title = matches[i].heading;
    const content = firstNewline >= 0 ? slice.slice(firstNewline + 1).trim() : '';
    if (content.length >= 20 || matches.length <= 5) {
      chapters.push({ title, content });
    }
  }

  return chapters;
}

export function splitBookIntoChunks(text: string, maxChunkChars = 13500): TextChunk[] {
  const clean = text.replace(/\r\n/g, '\n').trim();
  if (!clean) return [];

  if (clean.length <= maxChunkChars) {
    return [{ index: 0, total: 1, label: '全文', text: clean }];
  }

  const parsedChapters = splitTextIntoChapters(clean);
  const rawChunks: Array<{ label: string; text: string }> = [];
  const maxBatches = 16;

  if (parsedChapters.length >= 2) {
    // For very long novels (e.g. 600k chars across 47 chapters), ensure EVERY SINGLE CHAPTER
    // is represented instead of dropping 30+ middle chapters!
    const totalBudget = maxBatches * maxChunkChars;
    const perChapterCap =
      clean.length > totalBudget
        ? Math.max(2400, Math.floor(totalBudget / parsedChapters.length))
        : Number.POSITIVE_INFINITY;

    const preparedChapters = parsedChapters.map((ch) => {
      if (ch.content.length <= perChapterCap) {
        return { title: ch.title, text: `${ch.title}\n${ch.content}` };
      }
      const third = Math.floor(perChapterCap / 3);
      const midStart = Math.max(third, Math.floor((ch.content.length - third) / 2));
      const sampled = [
        ch.content.slice(0, third).trim(),
        ch.content.slice(midStart, midStart + third).trim(),
        ch.content.slice(-third).trim(),
      ].join('\n…\n');
      return { title: ch.title, text: `${ch.title}\n${sampled}` };
    });

    let buf = '';
    let firstTitle = '';
    let lastTitle = '';

    for (const ch of preparedChapters) {
      if (buf && buf.length + ch.text.length > maxChunkChars) {
        rawChunks.push({
          label: firstTitle === lastTitle ? firstTitle : `${firstTitle} ~ ${lastTitle}`,
          text: buf,
        });
        buf = ch.text;
        firstTitle = ch.title;
        lastTitle = ch.title;
      } else {
        if (!firstTitle) firstTitle = ch.title;
        lastTitle = ch.title;
        buf = buf ? `${buf}\n\n${ch.text}` : ch.text;
      }
    }

    if (buf) {
      rawChunks.push({
        label: firstTitle === lastTitle ? firstTitle : `${firstTitle} ~ ${lastTitle}`,
        text: buf,
      });
    }
  } else {
    let offset = 0;
    let idx = 1;
    while (offset < clean.length) {
      let end = Math.min(offset + maxChunkChars, clean.length);
      if (end < clean.length) {
        const lastBreak = clean.lastIndexOf('\n', end);
        if (lastBreak > offset + maxChunkChars * 0.6) {
          end = lastBreak;
        }
      }
      rawChunks.push({
        label: `第 ${idx} 段`,
        text: clean.slice(offset, end).trim(),
      });
      offset = end;
      idx += 1;
    }
  }

  let selected = rawChunks;
  if (rawChunks.length > maxBatches) {
    const keepHead = rawChunks.slice(0, 2);
    const keepTail = rawChunks.slice(-4);
    const middle = rawChunks.slice(2, -4);
    const middleSlots = maxBatches - keepHead.length - keepTail.length;
    const step = middle.length / middleSlots;
    const sampledMiddle: typeof rawChunks = [];
    for (let i = 0; i < middleSlots; i++) {
      sampledMiddle.push(middle[Math.floor(i * step)]);
    }
    selected = [...keepHead, ...sampledMiddle, ...keepTail];
  }

  return selected.map((c, idx) => ({
    index: idx,
    total: selected.length,
    label: c.label,
    text: c.text,
  }));
}

export function buildChunkReadMessages(_title: string, chunk: TextChunk): ChatMessage[] {
  return [
    {
      role: 'system',
      content:
        '你是专业中文长篇小说文学编辑与结构分析师。请以客观、克制的文学笔记口吻阅读当前分段文本，提炼本段剧情主线、所有出场具名人物、世界观/势力/关键物品或能力体系，以及埋下的伏笔线索。\n重要提取要求：\n1. 人物必须尽可能全量列出：包括主角、重要配角、反派以及本段中出现的所有具名小角色，尽量不要遗漏。\n2. 世界观/势力/物品体系：凡是出现的地点背景、组织势力、修炼/官制/能力体系、关键物品/规则都要提取。\n3. 必须严格输出合法 JSON（不要多余说明）：\n{\n  "plotSummary": "本段客观剧情脉络与人物状态变化（150-300字）",\n  "characters": [{ "name": "角色名", "description": "身份/性格/口癖/当前状态与与其他角色的关系", "tags": ["别名或身份标签"] }],\n  "worldRules": [{ "category": "world | faction | item", "name": "词条名", "description": "详细设定说明", "tags": ["关键词"] }],\n  "foreshadows": [{ "title": "伏笔或悬念标题", "detail": "具体线索内容" }]\n}',
    },
    {
      role: 'user',
      content: `【文学作品拆读分段】第 ${chunk.index + 1}/${chunk.total} 段（${chunk.label}）\n\n${chunk.text}`,
    },
  ];
}

export function buildBookSynthesisMessages(
  title: string,
  digests: ChunkDigest[],
  latestTailSample: string,
  detectedChapterNum: number,
  includeRawTail = true
): ChatMessage[] {
  const nonEmptyDigests = digests.filter((d) => d.plotSummary.trim().length > 0);
  const digestText = nonEmptyDigests
    .map((d, i) => {
      const chars = d.characters
        .slice(0, 14)
        .map((c) => `${c.name}(${c.description.slice(0, 60)})`)
        .join('；');
      const rules = d.worldRules
        .slice(0, 8)
        .map((w) => `[${w.category}]${w.name}:${w.description.slice(0, 60)}`)
        .join('；');
      const fs = d.foreshadows
        .slice(0, 6)
        .map((f) => `${f.title}:${f.detail.slice(0, 60)}`)
        .join('；');
      return `### 分段 ${i + 1}（${d.label}）\n剧情：${d.plotSummary}\n人物：${chars || '无'}\n设定：${rules || '无'}\n伏笔：${fs || '无'}`;
    })
    .join('\n\n');

  const tailSection =
    includeRawTail && latestTailSample.trim()
      ? `\n\n【最新章节末尾片段（用于参考文风与当前断点）】\n${latestTailSample.slice(-1800)}`
      : '';

  return [
    {
      role: 'system',
      content:
        '你是专业中文网文文学编辑与剧情分析师。请用客观、克制、文学评论式的口吻，综合分段剧情摘要输出全书分析报告（JSON 格式），帮助作者把握故事脉络、人物设定、关系网与伏笔（本阶段无需生成后续分章大纲，把篇幅集中用于高质量拆书）。\n必须严格输出合法 JSON（不要多余解释）：\n{\n  "overview": "客观概括这部作品整体讲了一个什么故事、题材背景与核心主线（150-300字）",\n  "currentPath": "目前故事演进到了哪一步？主角当前处境、最新剧情进展与刚发生的关键事件（150-350字）",\n  "keyConflicts": "接下来最核心的矛盾冲突、待解悬念与可推进的续写方向建议（150-300字）",\n  "latestChapterNum": 46,\n  "styleNotes": "精准的文风画像：叙事视角、句式节奏、对话风格、描写习惯与仿写要点（150-280字）",\n  "characters": [{ "name": "角色名", "description": "身份/性格/口癖/动机/最新状态", "tags": ["关键词"] }],\n  "worldRules": [{ "category": "world | faction | item", "name": "词条名", "description": "完整设定", "tags": ["关键词"] }],\n  "foreshadows": [{ "title": "未回收伏笔标题", "detail": "线索详情与后续回收方向" }],\n  "storyArcs": [\n    { "title": "核心事件/阶段节点名", "chapterRange": "第 1~8 章", "startChapter": 1, "endChapter": 8, "summary": "该阶段发生的核心事件、转折与结果（80-150字）", "keyCharacters": ["角色A", "角色B"], "hooks": ["关联伏笔"] }\n  ],\n  "relations": [\n    { "source": "人物A", "target": "人物B", "label": "关系定位（如：亦师亦友/暗中博弈）", "attitude": "ally | hostile | neutral | romantic | complex", "chapterRange": "第 1~46 章", "detail": "当前关系状态与动态变化" }\n  ]\n}',
    },
    {
      role: 'user',
      content: `【作品分析对象】${title}\n【已检测到最新章节号】约第 ${detectedChapterNum} 章（storyArcs 请把前文 1~${detectedChapterNum} 章按核心事件聚合成 5~10 个带章节区间的宏观剧情节点；无需输出后续分章大纲）\n\n【全书分段拆读摘要】\n${digestText}${tailSection}\n\n请严格输出合法 JSON 分析报告：`,
    },
  ];
}

export function buildOutlinePlanMessages(
  project: ProjectData,
  startChapterNum: number,
  beatCount: number,
  authorDirection: string,
  mode: 'append' | 'replace_pending' = 'append',
  extraGuidance?: string
): ChatMessage[] {
  const briefBlock = project.storyBrief
    ? `【故事概览】${project.storyBrief.overview}\n【当前故事路径】${project.storyBrief.currentPath}\n【核心矛盾】${project.storyBrief.keyConflicts}`
    : `【作品简介】${project.description || '无'}`;

  const loreBlock = project.lore
    .slice(0, 20)
    .map((l) => `- [${l.category}] ${l.name}：${l.description}`)
    .join('\n');

  const fsBlock = project.foreshadows
    .filter((f) => !f.resolved)
    .slice(0, 10)
    .map((f) => `- ${f.title}：${f.detail}`)
    .join('\n');

  // When rewriting pending beats, exclude discarded pending beats so the LLM never anchors on the old outline
  const referenceBeatsSource =
    mode === 'replace_pending'
      ? project.outline.filter((b) => b.status === 'written')
      : project.outline;

  const existingBeats = referenceBeatsSource
    .slice(-6)
    .map((b) => `- 第${b.chapterNum}章 ${b.title}（${b.status === 'written' ? '已写' : '待写'}）：${b.goal}`)
    .join('\n');

  const recentChapters = project.chapters
    .slice(-4)
    .map((c) => `- ${c.title}：${c.summary || c.content.slice(0, 180)}`)
    .join('\n');

  const trimmedDir = authorDirection.trim();
  const directionSection = trimmedDir
    ? `【作者本次核心指令（最高优先级，必须严格落实到下方规划的分章大纲中，严禁忽略或套用旧思路）】\n${trimmedDir}`
    : '【作者希望的后续走向】\n请按现有伏笔与冲突自然推进主线，张弛有度，不必每章硬留悬念钩子。';

  return [
    {
      role: 'system',
      content:
        '你是专业中文网文剧情策划编辑。请严格承接当前最新进度，结合故事脉络、人物设定、未回收伏笔与作者方向，规划接下来连续若干章的清晰分章大纲。若作者给出了明确修改指令或后续走向，必须将其作为最高优先级核心主线逐章落实。每一章必须推进实质剧情，严禁原地踏步或重复已写章节；且每一章的 title 必须包含具体章名（例如“第41章 渡口伏杀”），严禁只写章号或留空；章节收尾请按真实叙事节奏自然落笔，无需每章都硬塞刻意悬念或章尾钩子，只在关键转折章顺势留白即可。\n必须严格输出合法 JSON：\n{\n  "beats": [\n    { "chapterNum": 41, "title": "第41章 渡口伏杀", "goal": "本章核心事件、人物互动、冲突推进与自然收尾（100-180字）" }\n  ]\n}' +
        (extraGuidance?.trim() ? `\n\n${extraGuidance.trim()}` : ''),
    },
    {
      role: 'user',
      content: `【作品】${project.title}\n${briefBlock}\n\n【主要设定】\n${loreBlock || '暂无'}\n\n【未回收伏笔】\n${fsBlock || '暂无'}\n\n【最近章节进展】\n${recentChapters || '暂无'}\n\n【已定稿大纲参考】\n${existingBeats || '暂无'}\n\n${directionSection}\n\n请从第 ${startChapterNum} 章开始，严格连续规划 ${beatCount} 章（第 ${startChapterNum} ~ ${startChapterNum + beatCount - 1} 章）的分章大纲，输出 JSON：`,
    },
  ];
}

function extractJson(raw: string): Record<string, unknown> | null {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : raw).trim();
  try {
    const parsed = JSON.parse(candidate);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    const s = candidate.indexOf('{');
    const e = candidate.lastIndexOf('}');
    if (s !== -1 && e > s) {
      try {
        const parsed = JSON.parse(candidate.slice(s, e + 1));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

function parseArrayChars(val: unknown): ChunkDigest['characters'] {
  if (!Array.isArray(val)) return [];
  return val
    .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
    .map((c) => ({
      name: String(c.name ?? c.role ?? c.title ?? '').trim(),
      description: String(c.description ?? c.desc ?? c.detail ?? c.setting ?? c.info ?? '').trim(),
      tags: Array.isArray(c.tags)
        ? c.tags.map((t) => String(t).trim()).filter(Boolean)
        : [],
    }))
    .filter((c) => c.name && c.description);
}

function parseArrayWorld(val: unknown): ChunkDigest['worldRules'] {
  if (!Array.isArray(val)) return [];
  return val
    .filter((w): w is Record<string, unknown> => Boolean(w && typeof w === 'object'))
    .map((w) => {
      const catRaw = String(w.category ?? w.type ?? 'world').trim().toLowerCase();
      const category: 'world' | 'faction' | 'item' =
        catRaw === 'faction' || catRaw.includes('势力') || catRaw.includes('组织')
          ? 'faction'
          : catRaw === 'item' || catRaw.includes('物') || catRaw.includes('宝') || catRaw.includes('体系')
            ? 'item'
            : 'world';
      return {
        category,
        name: String(w.name ?? w.title ?? '').trim(),
        description: String(w.description ?? w.desc ?? w.detail ?? w.content ?? '').trim(),
        tags: Array.isArray(w.tags)
          ? w.tags.map((t) => String(t).trim()).filter(Boolean)
          : [],
      };
    })
    .filter((w) => w.name && w.description);
}

function parseArrayForeshadows(val: unknown): ChunkDigest['foreshadows'] {
  if (!Array.isArray(val)) return [];
  return val
    .filter((f): f is Record<string, unknown> => Boolean(f && typeof f === 'object'))
    .map((f) => ({
      title: String(f.title ?? f.name ?? f.clue ?? '').trim(),
      detail: String(f.detail ?? f.description ?? f.desc ?? f.content ?? '').trim(),
    }))
    .filter((f) => f.title);
}

function mergeCharacterLists(
  primary: ChunkDigest['characters'],
  secondary: ChunkDigest['characters']
): ChunkDigest['characters'] {
  const map = new Map<string, ChunkDigest['characters'][number]>();
  for (const item of [...secondary, ...primary]) {
    const key = item.name.trim();
    if (!key) continue;
    const prev = map.get(key);
    if (!prev) {
      map.set(key, { ...item, tags: [...item.tags] });
    } else {
      const mergedDesc =
        item.description.length >= prev.description.length
          ? item.description
          : prev.description.includes(item.description)
            ? prev.description
            : `${prev.description}；${item.description}`;
      map.set(key, {
        name: key,
        description: mergedDesc,
        tags: Array.from(new Set([...prev.tags, ...item.tags])),
      });
    }
  }
  return Array.from(map.values());
}

function mergeWorldLists(
  primary: ChunkDigest['worldRules'],
  secondary: ChunkDigest['worldRules']
): ChunkDigest['worldRules'] {
  const map = new Map<string, ChunkDigest['worldRules'][number]>();
  for (const item of [...secondary, ...primary]) {
    const key = `${item.category}:${item.name.trim()}`;
    if (!item.name.trim()) continue;
    const prev = map.get(key);
    if (!prev) {
      map.set(key, { ...item, tags: [...item.tags] });
    } else {
      map.set(key, {
        ...prev,
        description:
          item.description.length >= prev.description.length
            ? item.description
            : prev.description,
        tags: Array.from(new Set([...prev.tags, ...item.tags])),
      });
    }
  }
  return Array.from(map.values());
}

function mergeForeshadowLists(
  primary: ChunkDigest['foreshadows'],
  secondary: ChunkDigest['foreshadows']
): ChunkDigest['foreshadows'] {
  const map = new Map<string, ChunkDigest['foreshadows'][number]>();
  for (const item of [...secondary, ...primary]) {
    const key = item.title.trim();
    if (!key) continue;
    const prev = map.get(key);
    if (!prev || item.detail.length > prev.detail.length) {
      map.set(key, item);
    }
  }
  return Array.from(map.values());
}

function recoverTruncatedStringField(raw: string, fieldName: string): string {
  const re = new RegExp(`"${fieldName}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)`);
  const m = raw.match(re);
  if (!m) return '';
  try {
    return JSON.parse(`"${m[1]}"`) as string;
  } catch {
    return m[1].replace(/\\n/g, '\n').replace(/\\"/g, '"').trim();
  }
}

function recoverObjectsInArraySection(raw: string, arrayKey: string): Record<string, unknown>[] {
  const keyIdx = raw.indexOf(`"${arrayKey}"`);
  if (keyIdx === -1) return [];
  const bracketIdx = raw.indexOf('[', keyIdx);
  if (bracketIdx === -1) return [];

  const slice = raw.slice(bracketIdx + 1);
  const items: Record<string, unknown>[] = [];
  let depth = 0;
  let inStr = false;
  let escaped = false;
  let objStart = -1;

  for (let i = 0; i < slice.length; i++) {
    const ch = slice[i];
    if (inStr) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }

    if (ch === '"') {
      inStr = true;
    } else if (ch === '{') {
      if (depth === 0) objStart = i;
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0 && objStart !== -1) {
        const candidate = slice.slice(objStart, i + 1);
        try {
          const parsed = JSON.parse(candidate);
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            items.push(parsed as Record<string, unknown>);
          }
        } catch {
          // Skip malformed fragment
        }
        objStart = -1;
      }
    } else if (ch === ']' && depth === 0) {
      break;
    }
  }

  return items;
}

export function parseChunkReadOutput(label: string, raw: string): ChunkDigest {
  const obj = extractJson(raw);
  if (!obj) {
    const recoveredPlot =
      recoverTruncatedStringField(raw, 'plotSummary') ||
      recoverTruncatedStringField(raw, 'summary') ||
      raw.replace(/^```(?:json)?|```$/gim, '').trim().slice(0, 500);
    const recoveredChars = parseArrayChars(recoverObjectsInArraySection(raw, 'characters'));
    const recoveredWorld = parseArrayWorld(recoverObjectsInArraySection(raw, 'worldRules'));
    const recoveredFs = parseArrayForeshadows(recoverObjectsInArraySection(raw, 'foreshadows'));

    return {
      label,
      plotSummary: recoveredPlot,
      characters: recoveredChars,
      worldRules: recoveredWorld,
      foreshadows: recoveredFs,
    };
  }
  const charsRaw = obj.characters ?? obj.roles ?? obj.people ?? obj.cast;
  const worldRaw = obj.worldRules ?? obj.world ?? obj.settings ?? obj.worldview ?? obj.lore;
  const fsRaw = obj.foreshadows ?? obj.clues ?? obj.hooks ?? obj.mysteries;

  return {
    label,
    plotSummary:
      String(obj.plotSummary ?? obj.summary ?? obj.plot ?? '').trim() || raw.trim().slice(0, 400),
    characters: parseArrayChars(charsRaw),
    worldRules: parseArrayWorld(worldRaw),
    foreshadows: parseArrayForeshadows(fsRaw),
  };
}

export function countMentionsInText(
  text: string,
  name: string,
  tags: string[] = []
): number {
  if (!text) return 0;
  const terms = Array.from(
    new Set(
      [name, ...tags]
        .map((t) => t.trim())
        .filter((t) => t.length >= 2)
    )
  );
  let total = 0;
  for (const term of terms) {
    let pos = 0;
    while (true) {
      const found = text.indexOf(term, pos);
      if (found === -1) break;
      total += 1;
      pos = found + term.length;
    }
  }
  return total;
}

const DEFAULT_FULL_ANALYZE_BEAT_LIMIT = 3;

function normalizeSynthesisSuggestedBeats(
  rawList: unknown,
  latestChapterNum: number,
  maxCount = DEFAULT_FULL_ANALYZE_BEAT_LIMIT
): Array<{ chapterNum: number; title: string; goal: string }> {
  if (!Array.isArray(rawList)) return [];

  const seenChapterNums = new Set<number>();
  const normalized: Array<{ chapterNum: number; title: string; goal: string }> = [];

  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const b = item as Record<string, unknown>;
    const rawNum = b.chapterNum ?? b.chapter;
    const parsedNum =
      typeof rawNum === 'string'
        ? parseChineseOrArabicNumber(rawNum)
        : Number.isFinite(Number(rawNum))
          ? Math.round(Number(rawNum))
          : null;

    let chapterNum =
      parsedNum !== null && parsedNum > latestChapterNum
        ? parsedNum
        : latestChapterNum + normalized.length + 1;
    while (seenChapterNums.has(chapterNum)) {
      chapterNum += 1;
    }

    const goal = String(b.goal ?? b.plot ?? b.summary ?? b.content ?? '').trim();
    const rawTitle = String(b.title ?? b.name ?? b.chapterTitle ?? '').trim();
    if (!goal && !rawTitle) continue;

    let title = sanitizeChapterTitle(rawTitle, chapterNum);
    // Ensure a concrete heading even if the model omitted the title part
    if (title === `第 ${chapterNum} 章` && goal) {
      const briefClause = goal
        .split(/[。！？!?\n；;，,]/)[0]
        ?.replace(/^(?:本章|这一章|主角|承接上文|紧接前文)[，,：:\s]*/, '')
        .trim();
      if (briefClause && briefClause.length >= 2) {
        title = `第 ${chapterNum} 章 ${briefClause.slice(0, 12)}`;
      }
    }

    seenChapterNums.add(chapterNum);
    normalized.push({
      chapterNum,
      title,
      goal: goal || title,
    });

    if (normalized.length >= maxCount) break;
  }

  return normalized;
}

export function parseBookSynthesisOutput(
  raw: string,
  fallbackLatestChapter: number,
  digests: ChunkDigest[],
  sourceCorpus = ''
): FullBookSynthesis {
  const obj = extractJson(raw);
  const nonEmptyDigests = digests.filter((d) => d.plotSummary.trim().length > 0);

  const allDigestChars = mergeCharacterLists(
    [],
    digests.flatMap((d) => d.characters)
  );
  const allDigestRules = mergeWorldLists(
    [],
    digests.flatMap((d) => d.worldRules)
  );
  const allDigestFs = mergeForeshadowLists(
    [],
    digests.flatMap((d) => d.foreshadows)
  );

  const attachMentionsAndSort = (
    list: ChunkDigest['characters']
  ): Array<{ name: string; description: string; tags: string[]; mentions?: number }> => {
    if (!sourceCorpus) return list;
    return list
      .map((c) => ({
        ...c,
        mentions: countMentionsInText(sourceCorpus, c.name, c.tags),
      }))
      .sort((a, b) => (b.mentions ?? 0) - (a.mentions ?? 0));
  };

  const fallbackOverview =
    nonEmptyDigests
      .slice(0, 3)
      .map((d) => `【${d.label}】${d.plotSummary}`)
      .join('\n\n')
      .slice(0, 900) || '已完成拆读，可在下方补充或修改故事概览。';

  const fallbackCurrentPath =
    nonEmptyDigests
      .slice(-2)
      .map((d) => `【${d.label}】${d.plotSummary}`)
      .join('\n\n')
      .slice(0, 900) || '';

  const fallbackConflicts =
    allDigestFs
      .slice(0, 6)
      .map((f, i) => `${i + 1}. ${f.title}：${f.detail}`)
      .join('\n') || '';

  const fallbackArcs = buildFallbackArcsFromDigests(nonEmptyDigests);

  if (!obj) {
    const recOverview = recoverTruncatedStringField(raw, 'overview');
    const recPath = recoverTruncatedStringField(raw, 'currentPath');
    const recConflicts = recoverTruncatedStringField(raw, 'keyConflicts');
    const recStyle = recoverTruncatedStringField(raw, 'styleNotes');
    const recChars = parseArrayChars(recoverObjectsInArraySection(raw, 'characters'));
    const recRules = parseArrayWorld(recoverObjectsInArraySection(raw, 'worldRules'));
    const recFs = parseArrayForeshadows(recoverObjectsInArraySection(raw, 'foreshadows'));
    const recArcs = parseArrayStoryArcs(recoverObjectsInArraySection(raw, 'storyArcs'));
    const recRels = parseArrayRelations(recoverObjectsInArraySection(raw, 'relations'));
    const recBeatObjs = recoverObjectsInArraySection(raw, 'suggestedBeats');
    const recBeats = normalizeSynthesisSuggestedBeats(
      recBeatObjs.length > 0 ? recBeatObjs : recoverObjectsInArraySection(raw, 'beats'),
      fallbackLatestChapter,
      DEFAULT_FULL_ANALYZE_BEAT_LIMIT
    );

    const overview = recOverview || fallbackOverview;
    const currentPath = recPath || fallbackCurrentPath;
    const keyConflicts = recConflicts || fallbackConflicts;

    return {
      overview,
      currentPath,
      keyConflicts,
      latestChapterNum: fallbackLatestChapter,
      styleNotes: recStyle || '（汇总阶段被模型拦截或截断，已从各分段自动合成简报，可换用更自由模型重拆补全文风）',
      summary: [overview, currentPath].filter(Boolean).join('\n\n'),
      characters: attachMentionsAndSort(mergeCharacterLists(recChars, allDigestChars)),
      worldRules: mergeWorldLists(recRules, allDigestRules),
      foreshadows: mergeForeshadowLists(recFs, allDigestFs),
      storyArcs: recArcs.length > 0 ? recArcs : fallbackArcs,
      relations: recRels,
      suggestedBeats: recBeats,
    };
  }

  const parsedChapterNum = Number(obj.latestChapterNum);
  // Trust actual detected chapter number from text/headings when available so LLM hallucinations never jump ahead
  const latestChapterNum =
    fallbackLatestChapter > 0
      ? fallbackLatestChapter
      : Number.isFinite(parsedChapterNum) && parsedChapterNum > 0
        ? Math.round(parsedChapterNum)
        : 0;

  const synthChars = parseArrayChars(obj.characters ?? obj.roles ?? obj.people);
  const synthRules = parseArrayWorld(obj.worldRules ?? obj.world ?? obj.settings ?? obj.worldview);
  const synthFs = parseArrayForeshadows(obj.foreshadows ?? obj.clues ?? obj.hooks);
  const synthArcs = parseArrayStoryArcs(obj.storyArcs ?? obj.arcs ?? obj.plotNodes ?? obj.events);
  const synthRels = parseArrayRelations(obj.relations ?? obj.relationships ?? obj.network);

  const mergedChars = attachMentionsAndSort(mergeCharacterLists(synthChars, allDigestChars));
  const mergedRules = mergeWorldLists(synthRules, allDigestRules);
  const mergedFs = mergeForeshadowLists(synthFs, allDigestFs);

  const rawBeats = obj.suggestedBeats ?? obj.beats ?? obj.outline;
  const suggestedBeats = normalizeSynthesisSuggestedBeats(
    rawBeats,
    latestChapterNum,
    DEFAULT_FULL_ANALYZE_BEAT_LIMIT
  );

  const overview = String(obj.overview ?? obj.summary ?? '').trim() || fallbackOverview;
  const currentPath = String(obj.currentPath ?? obj.progress ?? '').trim() || fallbackCurrentPath;
  const keyConflicts = String(obj.keyConflicts ?? obj.conflicts ?? '').trim() || fallbackConflicts;

  return {
    overview,
    currentPath,
    keyConflicts,
    latestChapterNum,
    styleNotes: String(obj.styleNotes ?? obj.style ?? '').trim(),
    summary: [overview, currentPath].filter(Boolean).join('\n\n'),
    characters: mergedChars,
    worldRules: mergedRules,
    foreshadows: mergedFs,
    storyArcs: synthArcs.length > 0 ? synthArcs : fallbackArcs,
    relations: synthRels,
    suggestedBeats,
  };
}

export function parseOutlinePlanOutput(
  raw: string,
  startChapterNum: number
): Array<{ chapterNum: number; title: string; goal: string }> {
  const cleanRaw = raw.trim();
  if (!cleanRaw) return [];

  const normalizeBeatItem = (
    b: Record<string, unknown>,
    idx: number
  ): { chapterNum: number; title: string; goal: string } | null => {
    const rawNum = b.chapterNum ?? b.chapter ?? b.num ?? b.index ?? b.chapter_num;
    const parsedNum =
      typeof rawNum === 'string'
        ? parseChineseOrArabicNumber(rawNum)
        : Number.isFinite(Number(rawNum))
          ? Math.round(Number(rawNum))
          : null;
    const chapterNum =
      parsedNum !== null && parsedNum > 0 ? parsedNum : startChapterNum + idx;

    let title = sanitizeChapterTitle(
      String(b.title ?? b.name ?? b.chapterTitle ?? ''),
      chapterNum
    );
    const goal = String(
      b.goal ?? b.plot ?? b.summary ?? b.content ?? b.description ?? b.outline ?? b.detail ?? ''
    ).trim();

    if (!goal && !title) return null;
    if (title === `第 ${chapterNum} 章` && goal) {
      const briefClause = goal
        .split(/[。！？!?\n；;，,]/)[0]
        ?.replace(/^(?:本章|这一章|主角|承接上文|紧接前文)[，,：:\s]*/, '')
        .trim();
      if (briefClause && briefClause.length >= 2) {
        title = `第 ${chapterNum} 章 ${briefClause.slice(0, 12)}`;
      }
    }
    return {
      chapterNum,
      title,
      goal: goal || title,
    };
  };

  // Layer 1: Standard JSON object or bare JSON array
  const fenced = cleanRaw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : cleanRaw).trim();

  const tryParseArrayFromAny = (parsed: unknown): Array<{ chapterNum: number; title: string; goal: string }> => {
    let list: unknown[] = [];
    if (Array.isArray(parsed)) {
      list = parsed;
    } else if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      const keyCandidates = ['beats', 'suggestedBeats', 'outline', 'chapters', 'data', 'list', 'items'];
      for (const k of keyCandidates) {
        if (Array.isArray(obj[k])) {
          list = obj[k] as unknown[];
          break;
        }
      }
      // Fallback: grab the first array property on the object
      if (list.length === 0) {
        for (const val of Object.values(obj)) {
          if (Array.isArray(val)) {
            list = val;
            break;
          }
        }
      }
    }
    return list
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
      .map((x, idx) => normalizeBeatItem(x, idx))
      .filter((x): x is { chapterNum: number; title: string; goal: string } => Boolean(x));
  };

  try {
    const parsed = JSON.parse(candidate);
    const items = tryParseArrayFromAny(parsed);
    if (items.length > 0) return items;
  } catch {
    // Try extracting substring from first { or [ to last } or ]
    const firstObj = candidate.indexOf('{');
    const firstArr = candidate.indexOf('[');
    const start =
      firstArr !== -1 && (firstObj === -1 || firstArr < firstObj) ? firstArr : firstObj;
    const end = Math.max(candidate.lastIndexOf('}'), candidate.lastIndexOf(']'));
    if (start !== -1 && end > start) {
      try {
        const parsed = JSON.parse(candidate.slice(start, end + 1));
        const items = tryParseArrayFromAny(parsed);
        if (items.length > 0) return items;
      } catch {
        // Proceed to Layer 2
      }
    }
  }

  // Layer 2: Truncated JSON recovery (extract individual complete {...} beat objects)
  const objectMatches = candidate.match(/\{[^{}]*(?:"title"|"goal"|"plot"|"summary"|"chapterNum")[^{}]*\}/g);
  if (objectMatches && objectMatches.length > 0) {
    const recovered: Array<{ chapterNum: number; title: string; goal: string }> = [];
    for (const chunk of objectMatches) {
      try {
        const obj = JSON.parse(chunk) as Record<string, unknown>;
        const item = normalizeBeatItem(obj, recovered.length);
        if (item) recovered.push(item);
      } catch {
        // Skip incomplete fragment
      }
    }
    if (recovered.length > 0) return recovered;
  }

  // Layer 3: Markdown / plain-text chapter-outline fallback (handles non-JSON prose gracefully)
  const headingRe =
    /(?:^|\n)\s*(?:#{1,4}\s*|\*\*|[-*]\s*|\d+[.、]\s*)?(?:第\s*([0-9一二两三四五六七八九十百千万零〇]+)\s*[章回节话]|Chapter\s+(\d+))([^\n]*)/gi;
  const headingHits: Array<{ index: number; num: number | null; fullLine: string }> = [];
  let hm: RegExpExecArray | null;
  while ((hm = headingRe.exec(cleanRaw)) !== null) {
    const numRaw = hm[1] ?? hm[2] ?? '';
    const num = parseChineseOrArabicNumber(numRaw);
    const fullLine = hm[0].replace(/^\n/, '').replace(/^#{1,4}\s*|\*\*|[-*]\s*/g, '').replace(/\*\*$/g, '').trim();
    headingHits.push({ index: hm.index, num, fullLine });
  }

  if (headingHits.length > 0) {
    const parsedFromText: Array<{ chapterNum: number; title: string; goal: string }> = [];
    for (let i = 0; i < headingHits.length; i++) {
      const hit = headingHits[i];
      const nextIdx = i + 1 < headingHits.length ? headingHits[i + 1].index : cleanRaw.length;
      const block = cleanRaw.slice(hit.index, nextIdx).trim();
      const firstNl = block.indexOf('\n');
      const body = firstNl >= 0 ? block.slice(firstNl + 1).trim() : hit.fullLine;
      const chapterNum = hit.num && hit.num > 0 ? hit.num : startChapterNum + i;
      parsedFromText.push({
        chapterNum,
        title: hit.fullLine.slice(0, 60),
        goal: body.replace(/\*\*/g, '').trim() || hit.fullLine,
      });
    }
    if (parsedFromText.length > 0) return parsedFromText;
  }

  // Layer 4: Numbered paragraph fallback (1. ... 2. ... 3. ...)
  const numberedSplits = cleanRaw
    .split(/(?:^|\n)\s*(?:\d+[.、)\]]\s+|【[^】]+】)/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 10);

  if (numberedSplits.length >= 2) {
    return numberedSplits.map((chunk, idx) => {
      const firstNl = chunk.indexOf('\n');
      const titleLine = firstNl >= 0 ? chunk.slice(0, firstNl).trim() : `第 ${startChapterNum + idx} 章`;
      const goalBody = firstNl >= 0 ? chunk.slice(firstNl + 1).trim() : chunk;
      return {
        chapterNum: startChapterNum + idx,
        title: titleLine.slice(0, 50) || `第 ${startChapterNum + idx} 章`,
        goal: goalBody,
      };
    });
  }

  // Final graceful fallback: keep the model's entire text as a single beat without polluting the title
  return [
    {
      chapterNum: startChapterNum,
      title: `第 ${startChapterNum} 章`,
      goal: cleanRaw,
    },
  ];
}

export function mergeOutlineBeats(
  existing: OutlineBeat[],
  incoming: Array<{ chapterNum: number; title: string; goal: string }>,
  options?: { replacePending?: boolean }
): OutlineBeat[] {
  const now = new Date().toISOString();
  const next = options?.replacePending
    ? existing.filter((item) => item.status === 'written')
    : [...existing];

  for (const beat of incoming) {
    const idx = next.findIndex((item) => item.chapterNum === beat.chapterNum);
    if (idx >= 0 && next[idx].status !== 'written') {
      next[idx] = {
        ...next[idx],
        title: beat.title,
        goal: beat.goal,
        updatedAt: now,
      };
    } else if (idx === -1) {
      next.push({
        id: `beat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        chapterNum: beat.chapterNum,
        title: beat.title,
        goal: beat.goal,
        status: 'pending',
        updatedAt: now,
      });
    }
  }

  return next.sort((a, b) => a.chapterNum - b.chapterNum);
}

export function buildStoryBriefObject(synth: FullBookSynthesis): StoryBrief {
  return {
    overview: synth.overview,
    currentPath: synth.currentPath,
    keyConflicts: synth.keyConflicts,
    latestChapterNum: synth.latestChapterNum,
    updatedAt: new Date().toISOString(),
  };
}

export interface CalibrationPatchResult {
  explanation: string;
  storyBriefPatch?: Partial<Pick<StoryBrief, 'overview' | 'currentPath' | 'keyConflicts' | 'latestChapterNum'>>;
  upsertLore: Array<{
    category: 'character' | 'world' | 'faction' | 'item' | 'style';
    name: string;
    description: string;
    tags: string[];
    pinned?: boolean;
  }>;
  deleteLoreNames: string[];
  upsertForeshadows: Array<{
    title: string;
    detail: string;
    resolved?: boolean;
  }>;
  deleteForeshadowTitles: string[];
  upsertBeats: Array<{
    chapterNum: number;
    title: string;
    goal: string;
  }>;
  deleteBeatChapterNums: number[];
}

export function buildCalibrationMessages(
  project: ProjectData,
  userInstruction: string
): ChatMessage[] {
  const briefJson = project.storyBrief
    ? JSON.stringify(
        {
          overview: project.storyBrief.overview,
          currentPath: project.storyBrief.currentPath,
          keyConflicts: project.storyBrief.keyConflicts,
          latestChapterNum: project.storyBrief.latestChapterNum,
        },
        null,
        2
      )
    : 'null';

  const loreJson = JSON.stringify(
    project.lore.map((l) => ({
      category: l.category,
      name: l.name,
      description: l.description,
      tags: l.tags,
      pinned: l.pinned,
    })),
    null,
    2
  );

  const fsJson = JSON.stringify(
    project.foreshadows.map((f) => ({
      title: f.title,
      detail: f.detail,
      resolved: f.resolved,
    })),
    null,
    2
  );

  const beatsJson = JSON.stringify(
    project.outline.map((b) => ({
      chapterNum: b.chapterNum,
      title: b.title,
      goal: b.goal,
      status: b.status,
    })),
    null,
    2
  );

  return [
    {
      role: 'system',
      content:
        '你是写作工作台的智能设定与大纲校准助手。用户会用自然语言指出当前故事简报、人物/世界观设定集、伏笔或分章大纲中的错误或修改要求。\n请你根据用户指令，输出精准的增量修改 JSON（只包含需要修改/新增/删除的字段，未提及的项目保持原样即可）。\n必须严格输出合法 JSON（不要多余解释）：\n{\n  "explanation": "用一句话总结本次帮你修改了什么",\n  "storyBriefPatch": { "overview": "可选", "currentPath": "可选", "keyConflicts": "可选", "latestChapterNum": 40 },\n  "upsertLore": [\n    { "category": "character | world | faction | item | style", "name": "精确名称（同名会覆盖更新，新名会新增）", "description": "修正后的完整描述", "tags": ["关键词"], "pinned": true }\n  ],\n  "deleteLoreNames": ["需要删除的词条名"],\n  "upsertForeshadows": [\n    { "title": "伏笔标题（同名覆盖，新名新增）", "detail": "修正后的详情", "resolved": false }\n  ],\n  "deleteForeshadowTitles": ["需要删除的伏笔标题"],\n  "upsertBeats": [\n    { "chapterNum": 41, "title": "第41章 标题", "goal": "修正后的本章剧情走向与目标" }\n  ],\n  "deleteBeatChapterNums": []\n}',
    },
    {
      role: 'user',
      content: `【作品】${project.title}\n\n【当前故事脉络简报】\n${briefJson}\n\n【当前设定集】\n${loreJson}\n\n【当前伏笔】\n${fsJson}\n\n【当前后续大纲】\n${beatsJson}\n\n【用户的修改与校准指令】\n${userInstruction.trim()}\n\n请输出增量修改 JSON：`,
    },
  ];
}

export function parseCalibrationOutput(raw: string): CalibrationPatchResult {
  const obj = extractJson(raw);
  if (!obj) {
    throw new Error('模型未能返回结构化 JSON 修改方案，请重试或换一个推理能力更强的模型。');
  }

  const validCats = new Set(['character', 'world', 'faction', 'item', 'style']);

  const upsertLore = Array.isArray(obj.upsertLore)
    ? obj.upsertLore
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .map((x) => {
          const cat = String(x.category ?? 'character').trim();
          return {
            category: (validCats.has(cat) ? cat : 'character') as
              | 'character'
              | 'world'
              | 'faction'
              | 'item'
              | 'style',
            name: String(x.name ?? '').trim(),
            description: String(x.description ?? '').trim(),
            tags: Array.isArray(x.tags)
              ? x.tags.map((t) => String(t).trim()).filter(Boolean)
              : [],
            pinned: typeof x.pinned === 'boolean' ? x.pinned : undefined,
          };
        })
        .filter((x) => x.name && x.description)
    : [];

  const deleteLoreNames = Array.isArray(obj.deleteLoreNames)
    ? obj.deleteLoreNames.map((n) => String(n).trim()).filter(Boolean)
    : [];

  const upsertForeshadows = Array.isArray(obj.upsertForeshadows)
    ? obj.upsertForeshadows
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .map((x) => ({
          title: String(x.title ?? '').trim(),
          detail: String(x.detail ?? '').trim(),
          resolved: typeof x.resolved === 'boolean' ? x.resolved : undefined,
        }))
        .filter((x) => x.title)
    : [];

  const deleteForeshadowTitles = Array.isArray(obj.deleteForeshadowTitles)
    ? obj.deleteForeshadowTitles.map((n) => String(n).trim()).filter(Boolean)
    : [];

  const upsertBeats = Array.isArray(obj.upsertBeats)
    ? obj.upsertBeats
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .map((x) => ({
          chapterNum: Math.round(Number(x.chapterNum)),
          title: String(x.title ?? '').trim(),
          goal: String(x.goal ?? '').trim(),
        }))
        .filter((x) => Number.isFinite(x.chapterNum) && x.chapterNum > 0 && x.goal)
    : [];

  const deleteBeatChapterNums = Array.isArray(obj.deleteBeatChapterNums)
    ? obj.deleteBeatChapterNums
        .map((n) => Math.round(Number(n)))
        .filter((n) => Number.isFinite(n) && n > 0)
    : [];

  let storyBriefPatch: CalibrationPatchResult['storyBriefPatch'];
  if (obj.storyBriefPatch && typeof obj.storyBriefPatch === 'object' && !Array.isArray(obj.storyBriefPatch)) {
    const p = obj.storyBriefPatch as Record<string, unknown>;
    storyBriefPatch = {};
    if (typeof p.overview === 'string' && p.overview.trim()) {
      storyBriefPatch.overview = p.overview.trim();
    }
    if (typeof p.currentPath === 'string' && p.currentPath.trim()) {
      storyBriefPatch.currentPath = p.currentPath.trim();
    }
    if (typeof p.keyConflicts === 'string' && p.keyConflicts.trim()) {
      storyBriefPatch.keyConflicts = p.keyConflicts.trim();
    }
    if (Number.isFinite(Number(p.latestChapterNum)) && Number(p.latestChapterNum) > 0) {
      storyBriefPatch.latestChapterNum = Math.round(Number(p.latestChapterNum));
    }
    if (Object.keys(storyBriefPatch).length === 0) {
      storyBriefPatch = undefined;
    }
  }

  return {
    explanation: String(obj.explanation ?? '已按指令更新设定与大纲').trim(),
    storyBriefPatch,
    upsertLore,
    deleteLoreNames,
    upsertForeshadows,
    deleteForeshadowTitles,
    upsertBeats,
    deleteBeatChapterNums,
  };
}

export function applyCalibrationToProject(
  project: ProjectData,
  patch: CalibrationPatchResult
): { nextProject: ProjectData; changeCount: number } {
  const now = new Date().toISOString();
  let changeCount = 0;

  // 1. Story brief
  let nextBrief = project.storyBrief;
  if (patch.storyBriefPatch) {
    nextBrief = {
      overview: patch.storyBriefPatch.overview ?? project.storyBrief?.overview ?? '',
      currentPath: patch.storyBriefPatch.currentPath ?? project.storyBrief?.currentPath ?? '',
      keyConflicts: patch.storyBriefPatch.keyConflicts ?? project.storyBrief?.keyConflicts ?? '',
      latestChapterNum:
        patch.storyBriefPatch.latestChapterNum ??
        project.storyBrief?.latestChapterNum ??
        detectProjectLatestChapterNumber(project),
      updatedAt: now,
    };
    changeCount += 1;
  }

  // 2. Lore
  let nextLore = project.lore.filter((l) => !patch.deleteLoreNames.includes(l.name));
  changeCount += project.lore.length - nextLore.length;

  for (const item of patch.upsertLore) {
    const idx = nextLore.findIndex((l) => l.name === item.name);
    if (idx >= 0) {
      nextLore[idx] = {
        ...nextLore[idx],
        category: item.category,
        description: item.description,
        tags: item.tags.length > 0 ? item.tags : nextLore[idx].tags,
        pinned: item.pinned ?? nextLore[idx].pinned,
        updatedAt: now,
      };
    } else {
      nextLore = [
        {
          id: `lore-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          category: item.category,
          name: item.name,
          description: item.description,
          tags: item.tags,
          pinned: item.pinned ?? item.category === 'character',
          updatedAt: now,
        },
        ...nextLore,
      ];
    }
    changeCount += 1;
  }

  // 3. Foreshadows
  let nextFs = project.foreshadows.filter(
    (f) => !patch.deleteForeshadowTitles.includes(f.title)
  );
  changeCount += project.foreshadows.length - nextFs.length;

  for (const item of patch.upsertForeshadows) {
    const idx = nextFs.findIndex((f) => f.title === item.title);
    if (idx >= 0) {
      nextFs[idx] = {
        ...nextFs[idx],
        detail: item.detail || nextFs[idx].detail,
        resolved: item.resolved ?? nextFs[idx].resolved,
        updatedAt: now,
      };
    } else {
      nextFs = [
        {
          id: `fs-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          title: item.title,
          detail: item.detail,
          resolved: item.resolved ?? false,
          updatedAt: now,
        },
        ...nextFs,
      ];
    }
    changeCount += 1;
  }

  // 4. Outline beats
  let nextOutline = project.outline.filter(
    (b) => !patch.deleteBeatChapterNums.includes(b.chapterNum)
  );
  changeCount += project.outline.length - nextOutline.length;

  for (const b of patch.upsertBeats) {
    const idx = nextOutline.findIndex((item) => item.chapterNum === b.chapterNum);
    if (idx >= 0) {
      nextOutline[idx] = {
        ...nextOutline[idx],
        title: b.title || nextOutline[idx].title,
        goal: b.goal,
        updatedAt: now,
      };
    } else {
      nextOutline.push({
        id: `beat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        chapterNum: b.chapterNum,
        title: b.title || `第 ${b.chapterNum} 章`,
        goal: b.goal,
        status: 'pending',
        updatedAt: now,
      });
    }
    changeCount += 1;
  }
  nextOutline = nextOutline.sort((a, b) => a.chapterNum - b.chapterNum);

  return {
    nextProject: {
      ...project,
      storyBrief: nextBrief,
      lore: nextLore,
      foreshadows: nextFs,
      outline: nextOutline,
      updatedAt: now,
    },
    changeCount,
  };
}

function parseChapterRangeBounds(
  rangeStr: string,
  rawStart?: unknown,
  rawEnd?: unknown
): { startChapter?: number; endChapter?: number } {
  const sNum = Number(rawStart);
  const eNum = Number(rawEnd);
  if (Number.isFinite(sNum) && sNum > 0) {
    return {
      startChapter: Math.round(sNum),
      endChapter: Number.isFinite(eNum) && eNum >= sNum ? Math.round(eNum) : Math.round(sNum),
    };
  }
  const nums = Array.from(
    rangeStr.matchAll(/([0-9一二两三四五六七八九十百千万零〇]+)/g)
  )
    .map((m) => parseChineseOrArabicNumber(m[1]))
    .filter((n): n is number => n !== null && n > 0 && n < 50000);
  if (nums.length >= 2) {
    return { startChapter: nums[0], endChapter: nums[nums.length - 1] };
  }
  if (nums.length === 1) {
    return { startChapter: nums[0], endChapter: nums[0] };
  }
  return {};
}

export function parseArrayStoryArcs(val: unknown): FullBookSynthesis['storyArcs'] {
  if (!Array.isArray(val)) return [];
  return val
    .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === 'object'))
    .map((a) => {
      const title = String(a.title ?? a.name ?? a.event ?? a.arc ?? '').trim();
      const rawRange = String(
        a.chapterRange ?? a.chapters ?? a.range ?? a.chapter_range ?? ''
      ).trim();
      const bounds = parseChapterRangeBounds(rawRange, a.startChapter, a.endChapter);
      const chapterRange =
        rawRange ||
        (bounds.startChapter
          ? bounds.endChapter && bounds.endChapter !== bounds.startChapter
            ? `第 ${bounds.startChapter}~${bounds.endChapter} 章`
            : `第 ${bounds.startChapter} 章`
          : '');
      const summary = String(
        a.summary ?? a.description ?? a.detail ?? a.plot ?? a.content ?? ''
      ).trim();
      const keyCharacters = Array.isArray(a.keyCharacters ?? a.characters)
        ? ((a.keyCharacters ?? a.characters) as unknown[])
            .map((c) => String(c).trim())
            .filter(Boolean)
            .slice(0, 8)
        : [];
      const hooks = Array.isArray(a.hooks ?? a.foreshadows)
        ? ((a.hooks ?? a.foreshadows) as unknown[])
            .map((h) => String(h).trim())
            .filter(Boolean)
            .slice(0, 6)
        : [];
      return {
        title: title || chapterRange || '剧情阶段',
        chapterRange,
        startChapter: bounds.startChapter,
        endChapter: bounds.endChapter,
        summary,
        keyCharacters,
        hooks,
      };
    })
    .filter((a) => a.title && a.summary);
}

const VALID_ATTITUDES = new Set<RelationAttitude>([
  'ally',
  'hostile',
  'neutral',
  'romantic',
  'complex',
]);

function normalizeAttitude(raw: unknown): RelationAttitude {
  const s = String(raw ?? '').trim().toLowerCase();
  if (VALID_ATTITUDES.has(s as RelationAttitude)) return s as RelationAttitude;
  if (s.includes('敌') || s.includes('恨') || s.includes('反') || s.includes('enemy')) return 'hostile';
  if (s.includes('爱') || s.includes('恋') || s.includes('情') || s.includes('love')) return 'romantic';
  if (s.includes('盟') || s.includes('友') || s.includes('师') || s.includes('亲')) return 'ally';
  if (s.includes('复') || s.includes('博弈') || s.includes('试探') || s.includes('亦')) return 'complex';
  return 'neutral';
}

export function parseArrayRelations(val: unknown): FullBookSynthesis['relations'] {
  if (!Array.isArray(val)) return [];
  return val
    .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
    .map((r) => {
      const source = String(r.source ?? r.from ?? r.charA ?? r.a ?? '').trim();
      const target = String(r.target ?? r.to ?? r.charB ?? r.b ?? '').trim();
      const label = String(r.label ?? r.relation ?? r.type ?? '关联').trim();
      const attitude = normalizeAttitude(r.attitude ?? r.sentiment ?? label);
      const chapterRange = String(r.chapterRange ?? r.stage ?? r.chapters ?? '').trim() || undefined;
      const detail = String(r.detail ?? r.description ?? r.note ?? label).trim();
      return { source, target, label, attitude, chapterRange, detail };
    })
    .filter((r) => r.source && r.target && r.source !== r.target);
}

function buildFallbackArcsFromDigests(digests: ChunkDigest[]): FullBookSynthesis['storyArcs'] {
  return digests.map((d, idx) => {
    const bounds = parseChapterRangeBounds(d.label);
    const chapterRange =
      bounds.startChapter
        ? bounds.endChapter && bounds.endChapter !== bounds.startChapter
          ? `第 ${bounds.startChapter}~${bounds.endChapter} 章`
          : `第 ${bounds.startChapter} 章`
        : d.label || `阶段 ${idx + 1}`;
    const firstSentence = d.plotSummary.split(/[。！？\n]/)[0]?.trim() ?? '';
    const title =
      firstSentence.length >= 4 && firstSentence.length <= 24
        ? firstSentence
        : `剧情阶段 ${idx + 1}（${chapterRange}）`;
    return {
      title,
      chapterRange,
      startChapter: bounds.startChapter,
      endChapter: bounds.endChapter,
      summary: d.plotSummary,
      keyCharacters: d.characters.slice(0, 5).map((c) => c.name),
      hooks: d.foreshadows.slice(0, 3).map((f) => f.title),
    };
  });
}

export function mergeStoryArcs(
  existing: StoryArcNode[],
  incoming: FullBookSynthesis['storyArcs'],
  replaceAll = false
): StoryArcNode[] {
  const now = new Date().toISOString();
  const base = replaceAll ? [] : [...existing];

  for (const arc of incoming) {
    const idx = base.findIndex(
      (x) =>
        (arc.chapterRange && x.chapterRange === arc.chapterRange) ||
        x.title === arc.title
    );
    if (idx >= 0) {
      base[idx] = {
        ...base[idx],
        title: arc.title,
        chapterRange: arc.chapterRange,
        startChapter: arc.startChapter ?? base[idx].startChapter,
        endChapter: arc.endChapter ?? base[idx].endChapter,
        summary: arc.summary,
        keyCharacters: arc.keyCharacters.length > 0 ? arc.keyCharacters : base[idx].keyCharacters,
        hooks: arc.hooks.length > 0 ? arc.hooks : base[idx].hooks,
        updatedAt: now,
      };
    } else {
      base.push({
        id: `arc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        title: arc.title,
        chapterRange: arc.chapterRange,
        startChapter: arc.startChapter,
        endChapter: arc.endChapter,
        summary: arc.summary,
        keyCharacters: arc.keyCharacters,
        hooks: arc.hooks,
        updatedAt: now,
      });
    }
  }

  return base.sort((a, b) => (a.startChapter ?? 9999) - (b.startChapter ?? 9999));
}

export function mergeCharacterRelations(
  existing: CharacterRelation[],
  incoming: FullBookSynthesis['relations']
): CharacterRelation[] {
  const now = new Date().toISOString();
  const next = [...existing];

  const pairKey = (a: string, b: string) => [a.trim(), b.trim()].sort().join('::');

  for (const rel of incoming) {
    const key = pairKey(rel.source, rel.target);
    const idx = next.findIndex((item) => pairKey(item.source, item.target) === key);
    if (idx >= 0) {
      next[idx] = {
        ...next[idx],
        source: rel.source,
        target: rel.target,
        label: rel.label,
        attitude: rel.attitude,
        chapterRange: rel.chapterRange ?? next[idx].chapterRange,
        detail: rel.detail,
        updatedAt: now,
      };
    } else {
      next.push({
        id: `rel-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        source: rel.source,
        target: rel.target,
        label: rel.label,
        attitude: rel.attitude,
        chapterRange: rel.chapterRange,
        detail: rel.detail,
        updatedAt: now,
      });
    }
  }

  return next;
}

export function buildStoryArcsExtractMessages(
  project: ProjectData,
  options?: { startChapter?: number; endChapter?: number; safeMode?: boolean }
): ChatMessage[] {
  const safeMode = Boolean(options?.safeMode);
  const filterStart = options?.startChapter;
  const filterEnd = options?.endChapter;

  const volOrder = new Map(project.volumes.map((v) => [v.id, v.order]));
  const orderedChapters = [...project.chapters].sort((a, b) => {
    const va = volOrder.get(a.volumeId) ?? 0;
    const vb = volOrder.get(b.volumeId) ?? 0;
    if (va !== vb) return va - vb;
    return a.order - b.order;
  });

  let rawList: Array<{ title: string; num: number; content: string; summary: string }> = [];
  const totalChapterChars = orderedChapters.reduce((s, c) => s + c.content.length, 0);

  if (totalChapterChars >= 1000) {
    rawList = orderedChapters.map((c, idx) => ({
      title: c.title,
      num: detectMaxChapterNumberInText(c.title) || idx + 1,
      content: c.content,
      summary: c.summary.trim(),
    }));
  } else if (project.references.length > 0) {
    const parsed = splitTextIntoChapters(project.references.map((r) => r.content).join('\n\n'));
    rawList = parsed.map((c, idx) => ({
      title: c.title,
      num: detectMaxChapterNumberInText(c.title) || idx + 1,
      content: c.content,
      summary: '',
    }));
  }

  if (filterStart !== undefined || filterEnd !== undefined) {
    const s = filterStart ?? 1;
    const e = filterEnd ?? 99999;
    const filtered = rawList.filter((item) => item.num >= s && item.num <= e);
    if (filtered.length > 0) {
      rawList = filtered;
    }
  }

  const perCap = safeMode
    ? 60
    : Math.max(90, Math.min(260, Math.floor(10500 / Math.max(1, rawList.length))));

  const chapterTimeline = rawList
    .map((c) => {
      if (c.summary) return `• ${c.title}：${c.summary.slice(0, perCap)}`;
      if (safeMode) return `• ${c.title}`;
      const clean = c.content.replace(/\s+/g, ' ').trim();
      const half = Math.floor(perCap / 2);
      const sample =
        clean.length <= perCap ? clean : `${clean.slice(0, half)} … ${clean.slice(-half)}`;
      return `• ${c.title}：${sample}`;
    })
    .join('\n');

  const briefPart = project.storyBrief
    ? `【全书简报】\n概览：${project.storyBrief.overview}\n当前路径：${project.storyBrief.currentPath}\n核心矛盾：${project.storyBrief.keyConflicts}`
    : '';

  const fsPart = project.foreshadows
    .slice(0, 14)
    .map((f) => `- ${f.title}：${f.detail}`)
    .join('\n');

  const latestNum = detectProjectLatestChapterNumber(project);
  const spanLabel =
    filterStart !== undefined && filterEnd !== undefined
      ? `第 ${filterStart} ~ ${filterEnd} 章`
      : `第 1 ~ ${latestNum} 章`;
  const targetArcRange =
    filterStart !== undefined && filterEnd !== undefined ? '3~6 个' : '5~10 个';

  return [
    {
      role: 'system',
      content:
        `你是专业长篇网文剧情架构师。请以客观文学编辑口吻，将指定区间（${spanLabel}）的已写章节按「核心事件 / 剧情阶段」聚合成 ${targetArcRange}宏观故事脉络节点（严禁机械按单章罗列！要把同一场风波、同一阶段任务或事件合并成一个节点，并准确标出章节区间，如「第 37~40 章」）。\n必须严格输出合法 JSON（不要多余说明）：\n{\n  "storyArcs": [\n    {\n      "title": "宏观事件节点标题（6~18字）",\n      "chapterRange": "第 1~6 章",\n      "startChapter": 1,\n      "endChapter": 6,\n      "summary": "该事件节点的起因、核心冲突、转折与结果（70~140字）",\n      "keyCharacters": ["核心人物1", "核心人物2"],\n      "hooks": ["埋下或回收的关键伏笔"]\n    }\n  ]\n}`,
    },
    {
      role: 'user',
      content: `【作品】${project.title}（全书已写至约第 ${latestNum} 章；本次请重点提炼：${spanLabel}）\n\n${briefPart}\n\n【主要伏笔】\n${fsPart || '暂无'}\n\n【区间章节脉络】\n${chapterTimeline || '（请依据全书简报拆解该区间的核心事件节点）'}\n\n请完整覆盖 ${spanLabel} 输出宏观剧情节点 JSON：`,
    },
  ];
}

export function parseStoryArcsOutput(raw: string): FullBookSynthesis['storyArcs'] {
  const cleanRaw = raw.trim();
  if (!cleanRaw) return [];

  // Layer 1: Standard JSON object
  const obj = extractJson(cleanRaw);
  if (obj) {
    const arr = obj.storyArcs ?? obj.arcs ?? obj.nodes ?? obj.events ?? obj.data;
    const parsed = parseArrayStoryArcs(arr);
    if (parsed.length > 0) return parsed;
    for (const v of Object.values(obj)) {
      if (Array.isArray(v)) {
        const candidate = parseArrayStoryArcs(v);
        if (candidate.length > 0) return candidate;
      }
    }
  }

  // Layer 2: Truncated JSON array recovery + bare array
  const recovered = parseArrayStoryArcs(recoverObjectsInArraySection(cleanRaw, 'storyArcs'));
  if (recovered.length > 0) return recovered;

  try {
    const fenced = cleanRaw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const parsed = JSON.parse((fenced ? fenced[1] : cleanRaw).trim());
    if (Array.isArray(parsed)) {
      const items = parseArrayStoryArcs(parsed);
      if (items.length > 0) return items;
    }
  } catch {
    // Proceed to Layer 3
  }

  // Layer 3: Individual complete {...} object regex recovery
  const objMatches = cleanRaw.match(
    /\{[^{}]*(?:"title"|"chapterRange"|"summary")[^{}]*\}/g
  );
  if (objMatches && objMatches.length > 0) {
    const items: Record<string, unknown>[] = [];
    for (const m of objMatches) {
      try {
        const p = JSON.parse(m);
        if (p && typeof p === 'object') items.push(p as Record<string, unknown>);
      } catch {
        // skip
      }
    }
    const parsed = parseArrayStoryArcs(items);
    if (parsed.length > 0) return parsed;
  }

  // Layer 4: Markdown / numbered list fallback (never falsely fails when model outputs prose/markdown!)
  const blocks = cleanRaw
    .split(/(?:^|\n)\s*(?:#{1,4}\s+|\d+[.、]\s+|\*\*(?:第|节点|阶段))/)
    .map((b) => b.trim())
    .filter((b) => b.length >= 16);

  if (blocks.length > 0) {
    const fallbackArcs: FullBookSynthesis['storyArcs'] = [];
    for (const block of blocks) {
      const lines = block.split('\n').map((l) => l.replace(/\*\*/g, '').trim()).filter(Boolean);
      const head = lines[0] ?? '';
      const body = lines.slice(1).join(' ').trim() || head;
      const rangeMatch = block.match(
        /第\s*[0-9一二两三四五六七八九十百千万零〇]+(?:\s*[章回节]?\s*[~—\-–至到]\s*第?\s*[0-9一二两三四五六七八九十百千万零〇]+)?\s*[章回节]/
      );
      const chapterRange = rangeMatch ? rangeMatch[0].trim() : '';
      const bounds = parseChapterRangeBounds(chapterRange);
      const title = head
        .replace(chapterRange, '')
        .replace(/^[（(【\[:：\-—\s]+|[）)】\]：:\-—\s]+$/g, '')
        .trim()
        .slice(0, 32);
      if (title || body) {
        fallbackArcs.push({
          title: title || chapterRange || `剧情阶段 ${fallbackArcs.length + 1}`,
          chapterRange: chapterRange || '前文阶段',
          startChapter: bounds.startChapter,
          endChapter: bounds.endChapter,
          summary: body.slice(0, 260),
          keyCharacters: [],
          hooks: [],
        });
      }
    }
    if (fallbackArcs.length > 0) return fallbackArcs;
  }

  return [];
}

export function buildCharacterRelationsMessages(
  project: ProjectData,
  options?: { expandMissing?: boolean; safeMode?: boolean }
): ChatMessage[] {
  const safeMode = Boolean(options?.safeMode);
  const expandMissing = Boolean(options?.expandMissing);

  const sortedChars = project.lore
    .filter((l) => l.category === 'character')
    .sort((a, b) => (b.mentions ?? 0) - (a.mentions ?? 0));

  const existingNamesInRels = new Set<string>();
  for (const r of project.relations ?? []) {
    existingNamesInRels.add(r.source);
    existingNamesInRels.add(r.target);
  }

  const missingHighMentionChars = sortedChars
    .filter((c) => !existingNamesInRels.has(c.name) && (c.mentions ?? 0) > 0)
    .slice(0, 20);

  const charLore = sortedChars
    .slice(0, 42)
    .map(
      (c) =>
        `- ${c.name}${c.mentions ? `（出场${c.mentions}次）` : ''}：${c.description.slice(0, 90)}`
    )
    .join('\n');

  const factionLore = project.lore
    .filter((l) => l.category === 'faction')
    .slice(0, 12)
    .map((f) => `- [势力] ${f.name}：${f.description.slice(0, 80)}`)
    .join('\n');

  const arcsText = (project.storyArcs ?? [])
    .map((a) => `- [${a.chapterRange}] ${a.title}：${a.summary}`)
    .join('\n');

  // Cover latest chapters so late-stage characters & shifted alliances are always captured
  const recentChapters = safeMode
    ? project.chapters
        .slice(-10)
        .map((c) => `- ${c.title}${c.summary ? `：${c.summary}` : ''}`)
        .join('\n')
    : project.chapters
        .slice(-8)
        .map(
          (c) =>
            `- ${c.title}：${c.summary.trim() || c.content.replace(/\s+/g, ' ').slice(-320)}`
        )
        .join('\n');

  const existingRels = (project.relations ?? [])
    .slice(0, 30)
    .map(
      (r) =>
        `- ${r.source} <-> ${r.target} [${r.label}/${r.attitude}]：${r.detail.slice(0, 60)}`
    )
    .join('\n');

  const missingSection =
    missingHighMentionChars.length > 0
      ? `\n【尚未入网的高频人物（请务必重点补齐他们与主角或其他配角的关系连线！）】\n${missingHighMentionChars
          .map((c) => `- ${c.name}（出场${c.mentions}次）：${c.description.slice(0, 80)}`)
          .join('\n')}\n`
      : '';

  const goalHint = expandMissing
    ? '本次为【全人物深度扩网】：请在保留既有核心关系的基础上，重点补齐上方「尚未入网的高频人物」以及配角之间、中后期新出场角色之间的 18~30 条关键关系连线！'
    : '请全面梳理 20~35 条动态角色关系连线：不仅要覆盖主角与核心角色，还要覆盖高频配角、中后期关键人物以及配角与配角之间的阵营博弈与情感牵绊，务必反映最新章节的关系演变！';

  return [
    {
      role: 'system',
      content:
        '你是专业中文网文人物关系分析师。请用客观文学分析口吻，结合全书人物设定、剧情脉络与最新章节进展，提炼全面、立体的「动态角色关系网」。\nattitude 只能取以下五值之一：\n- ally（盟友/信任/师徒/亲属/主仆）\n- hostile（敌对/仇恨/死敌/政敌追杀）\n- romantic（暧昧/爱慕/情感羁绊）\n- complex（亦敌亦友/暗中博弈/试探利用）\n- neutral（中立/上下级/普通往来）\n必须严格输出合法 JSON（不要多余解释）：\n{\n  "relations": [\n    {\n      "source": "人物A",\n      "target": "人物B",\n      "label": "简短关系标签（2~8字）",\n      "attitude": "ally | hostile | romantic | complex | neutral",\n      "chapterRange": "关系形成或最新演变阶段（如：第 46~48 章）",\n      "detail": "具体关系演变与当前互动暗流（25~80字）"\n    }\n  ]\n}',
    },
    {
      role: 'user',
      content: `【作品】${project.title}\n【任务要求】${goalHint}\n\n【全书简报】\n${project.storyBrief ? `${project.storyBrief.overview}\n当前状态：${project.storyBrief.currentPath}` : project.description || '无'}\n\n【全书人物设定（按出场排序）】\n${charLore || '暂无人物卡，请从章节中提取核心人物'}\n${missingSection}\n【势力背景】\n${factionLore || '暂无'}\n\n【剧情阶段脉络】\n${arcsText || '暂无'}\n\n【最新章节动态】\n${recentChapters || '暂无'}\n\n【已有关系参考】\n${existingRels || '暂无'}\n\n请输出动态角色关系网 JSON：`,
    },
  ];
}

export function parseCharacterRelationsOutput(raw: string): FullBookSynthesis['relations'] {
  const cleanRaw = raw.trim();
  if (!cleanRaw) return [];

  const obj = extractJson(cleanRaw);
  if (obj) {
    const arr = obj.relations ?? obj.relationships ?? obj.edges ?? obj.network ?? obj.data;
    const parsed = parseArrayRelations(arr);
    if (parsed.length > 0) return parsed;
    for (const v of Object.values(obj)) {
      if (Array.isArray(v)) {
        const candidate = parseArrayRelations(v);
        if (candidate.length > 0) return candidate;
      }
    }
  }
  const recovered = parseArrayRelations(recoverObjectsInArraySection(cleanRaw, 'relations'));
  if (recovered.length > 0) return recovered;

  try {
    const fenced = cleanRaw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const parsed = JSON.parse((fenced ? fenced[1] : cleanRaw).trim());
    if (Array.isArray(parsed)) {
      const items = parseArrayRelations(parsed);
      if (items.length > 0) return items;
    }
  } catch {
    // fallback to regex object / line parsing
  }

  const objMatches = cleanRaw.match(/\{[^{}]*"source"[^{}]*"target"[^{}]*\}/g);
  if (objMatches && objMatches.length > 0) {
    const items: Record<string, unknown>[] = [];
    for (const m of objMatches) {
      try {
        const p = JSON.parse(m);
        if (p && typeof p === 'object') items.push(p as Record<string, unknown>);
      } catch {
        // skip
      }
    }
    const parsed = parseArrayRelations(items);
    if (parsed.length > 0) return parsed;
  }

  // Markdown line fallback: "- A <-> B（标签）：说明"
  const lineRels: FullBookSynthesis['relations'] = [];
  for (const line of cleanRaw.split('\n')) {
    const m = line.match(
      /^\s*(?:[-*•]|\d+[.、])\s*([^\s<—\-⇄↔与和]+)\s*(?:<->|↔|⇄|—|->|与|和)\s*([^\s（(：:]+)(?:[（(]([^）)]+)[）)])?[：:\s]*(.*)$/
    );
    if (m) {
      const source = m[1].replace(/\*\*/g, '').trim();
      const target = m[2].replace(/\*\*/g, '').trim();
      const label = (m[3] || '关联').trim();
      const detail = (m[4] || label).trim();
      if (source && target && source !== target) {
        lineRels.push({
          source,
          target,
          label,
          attitude: normalizeAttitude(label),
          detail,
        });
      }
    }
  }
  return lineRels;
}

export function buildStateTimelineMessages(
  project: ProjectData,
  safeMode = false
): ChatMessage[] {
  const topChars = project.lore
    .filter((l) => l.category === 'character')
    .sort((a, b) => (b.mentions ?? 0) - (a.mentions ?? 0))
    .slice(0, 12)
    .map((c) => `- ${c.name}：${c.description.slice(0, 100)}`)
    .join('\n');

  const arcsText = (project.storyArcs ?? [])
    .map((a) => `- [${a.chapterRange}] ${a.title}：${a.summary}`)
    .join('\n');

  const recentChapters = safeMode
    ? project.chapters
        .slice(-10)
        .map((c) => `- ${c.title}${c.summary ? `：${c.summary}` : ''}`)
        .join('\n')
    : project.chapters
        .slice(-6)
        .map(
          (c) =>
            `- ${c.title}：${c.summary.trim() || c.content.replace(/\s+/g, ' ').slice(-420)}`
        )
        .join('\n');

  const latestNum = detectProjectLatestChapterNumber(project);

  return [
    {
      role: 'system',
      content:
        '你是专业长篇网文「角色状态时间轴」追踪编辑。请为核心人物梳理随章节推进的关键状态节点（包含：所在地点、身份/伤势/境界/处境、关键持有物品或证据、当前目标/心理），用于防止长篇连载后期“吃设定”或忘记人物当前位置与物品。\n每个核心主角应给出 2~4 个跨阶段演变节点（包含最新一章的当前状态！），重要配角各给 1~2 个最新状态节点，总计 12~24 条。\n必须严格输出合法 JSON（不要多余说明）：\n{\n  "milestones": [\n    {\n      "characterName": "人物名",\n      "chapterRange": "第 47~48 章",\n      "chapterNum": 48,\n      "location": "当前所在地（如：扬州官道 / 京城赵宅）",\n      "status": "身体/伤势/官职/身份/境界/处境状态",\n      "inventory": "持有关键物品、信物、供状、秘籍或资产（无则留空）",\n      "goalOrMental": "当前行动目标与心理暗流"\n    }\n  ]\n}',
    },
    {
      role: 'user',
      content: `【作品】${project.title}（目前已写至约第 ${latestNum} 章）\n\n【全书简报】\n${project.storyBrief ? `${project.storyBrief.overview}\n当前路径：${project.storyBrief.currentPath}` : project.description || '无'}\n\n【核心人物】\n${topChars || '请从前文提取核心角色'}\n\n【剧情阶段脉络】\n${arcsText || '暂无'}\n\n【最新章节动态】\n${recentChapters || '暂无'}\n\n请输出最新的角色状态时间轴 JSON：`,
    },
  ];
}

export function parseStateTimelineOutput(
  raw: string
): Array<Omit<CharacterStateMilestone, 'id' | 'updatedAt'>> {
  const cleanRaw = raw.trim();
  if (!cleanRaw) return [];

  const normalizeList = (
    list: unknown
  ): Array<Omit<CharacterStateMilestone, 'id' | 'updatedAt'>> => {
    if (!Array.isArray(list)) return [];
    return list
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
      .map((x) => {
        const characterName = String(
          x.characterName ?? x.character ?? x.name ?? x.role ?? ''
        ).trim();
        const chapterRange = String(
          x.chapterRange ?? x.chapters ?? x.stage ?? ''
        ).trim();
        const bounds = parseChapterRangeBounds(chapterRange, x.chapterNum, x.chapterNum);
        const chapterNum = bounds.endChapter ?? bounds.startChapter;
        const status = String(x.status ?? x.state ?? x.condition ?? '').trim();
        const location = String(x.location ?? x.place ?? '').trim() || undefined;
        const inventory = String(x.inventory ?? x.items ?? x.assets ?? '').trim() || undefined;
        const goalOrMental =
          String(x.goalOrMental ?? x.goal ?? x.mental ?? x.mindset ?? '').trim() || undefined;
        return {
          characterName,
          chapterRange: chapterRange || (chapterNum ? `第 ${chapterNum} 章` : '当前阶段'),
          chapterNum,
          location,
          status,
          inventory,
          goalOrMental,
        };
      })
      .filter((m) => m.characterName && m.status);
  };

  const obj = extractJson(cleanRaw);
  if (obj) {
    const arr = obj.milestones ?? obj.timeline ?? obj.states ?? obj.data;
    const parsed = normalizeList(arr);
    if (parsed.length > 0) return parsed;
    for (const v of Object.values(obj)) {
      if (Array.isArray(v)) {
        const candidate = normalizeList(v);
        if (candidate.length > 0) return candidate;
      }
    }
  }

  const recovered = normalizeList(recoverObjectsInArraySection(cleanRaw, 'milestones'));
  if (recovered.length > 0) return recovered;

  try {
    const fenced = cleanRaw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const parsed = JSON.parse((fenced ? fenced[1] : cleanRaw).trim());
    if (Array.isArray(parsed)) return normalizeList(parsed);
  } catch {
    // ignore
  }

  return [];
}

export function mergeStateTimeline(
  existing: CharacterStateMilestone[],
  incoming: Array<Omit<CharacterStateMilestone, 'id' | 'updatedAt'>>,
  replaceAll = false
): CharacterStateMilestone[] {
  const now = new Date().toISOString();
  const base = replaceAll ? [] : [...existing];

  for (const item of incoming) {
    const idx = base.findIndex(
      (m) =>
        m.characterName === item.characterName &&
        (m.chapterRange === item.chapterRange ||
          (item.chapterNum !== undefined && m.chapterNum === item.chapterNum))
    );
    if (idx >= 0) {
      base[idx] = {
        ...base[idx],
        ...item,
        updatedAt: now,
      };
    } else {
      base.push({
        id: `state-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        ...item,
        updatedAt: now,
      });
    }
  }

  return base.sort((a, b) => {
    const numDiff = (a.chapterNum ?? 9999) - (b.chapterNum ?? 9999);
    if (numDiff !== 0) return numDiff;
    return a.characterName.localeCompare(b.characterName, 'zh-CN');
  });
}
