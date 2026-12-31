import type { ChatMessage } from '../types/ai';
import type { ForeshadowItem, LoreEntry } from '../types/models';

export interface ParsedReferenceAnalysis {
  styleNotes: string;
  summary: string;
  characters: Array<{ name: string; description: string; tags: string[]; mentions?: number }>;
  worldRules: Array<{
    category: 'world' | 'faction' | 'item';
    name: string;
    description: string;
    tags: string[];
  }>;
  foreshadows: Array<{ title: string; detail: string }>;
}

export function buildReferenceAnalysisMessages(
  title: string,
  content: string
): ChatMessage[] {
  const maxSample = 12000;
  let sample = content.trim();
  if (sample.length > maxSample) {
    const head = sample.slice(0, 5500);
    const tail = sample.slice(sample.length - 5500);
    sample = `${head}\n\n……（中段较长已节选省略）……\n\n${tail}`;
  }

  return [
    {
      role: 'system',
      content:
        '你是专业中文网文拆书与同人续写分析师。请深度剖析用户提供的原文，精准提炼其文风画像、角色设定、世界观/势力/关键物品以及可供后续续写的伏笔线索。\n必须严格输出一个合法的 JSON 对象（不要输出多余解释），结构如下：\n{\n  "styleNotes": "详细描述叙事视角、句式长短、用词质感、对话风格、节奏特点与仿写注意事项（150-350字）",\n  "summary": "梳理原文已有剧情脉络、当前停留的剧情节点与矛盾焦点（150-300字）",\n  "characters": [\n    { "name": "角色名", "description": "身份、性格特征、说话口癖、核心动机及与其他角色关系", "tags": ["别名或标签"] }\n  ],\n  "worldRules": [\n    { "category": "world | faction | item", "name": "词条名", "description": "规则/背景/功能说明", "tags": ["关键词"] }\n  ],\n  "foreshadows": [\n    { "title": "伏笔或悬念标题", "detail": "具体线索内容与潜在后续发展方向" }\n  ]\n}',
    },
    {
      role: 'user',
      content: `请拆解分析以下参考原文，输出 JSON：\n\n【标题】${title}\n【正文】\n${sample}`,
    },
  ];
}

export function buildChapterSummaryMessages(
  projectTitle: string,
  chapterTitle: string,
  content: string
): ChatMessage[] {
  const trimmed = content.trim();
  const sample =
    trimmed.length > 8000
      ? `${trimmed.slice(0, 3800)}\n……\n${trimmed.slice(trimmed.length - 3800)}`
      : trimmed;

  return [
    {
      role: 'system',
      content:
        '你是长篇小说连载记忆助手。请将本章内容浓缩为 100~200 字的客观剧情摘要，重点保留：出场人物、关键事件、状态/关系变化、新出现的重要物件或线索。直接输出摘要正文，不要标题和套话。',
    },
    {
      role: 'user',
      content: `【作品】${projectTitle}\n【章节】${chapterTitle}\n【正文】\n${sample}`,
    },
  ];
}

function tryExtractJsonObject(raw: string): Record<string, unknown> | null {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = (fenced ? fenced[1] : raw).trim();

  try {
    const parsed = JSON.parse(candidate);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Try substring between first { and last }
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        const parsed = JSON.parse(candidate.slice(start, end + 1));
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

export function parseReferenceAnalysisOutput(raw: string): ParsedReferenceAnalysis {
  const obj = tryExtractJsonObject(raw);
  if (!obj) {
    return {
      styleNotes: raw.trim().slice(0, 1200) || '未能解析出结构化文风说明。',
      summary: '模型未按 JSON 格式返回，已将原始分析结果保存在文风说明中，你可以手动编辑调整。',
      characters: [],
      worldRules: [],
      foreshadows: [],
    };
  }

  const styleNotes = typeof obj.styleNotes === 'string' ? obj.styleNotes.trim() : '';
  const summary = typeof obj.summary === 'string' ? obj.summary.trim() : '';

  const characters = Array.isArray(obj.characters)
    ? obj.characters
        .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
        .map((c) => ({
          name: String(c.name ?? '').trim(),
          description: String(c.description ?? '').trim(),
          tags: Array.isArray(c.tags)
            ? c.tags.map((t) => String(t).trim()).filter(Boolean)
            : [],
        }))
        .filter((c) => c.name && c.description)
    : [];

  const worldRules = Array.isArray(obj.worldRules)
    ? obj.worldRules
        .filter((w): w is Record<string, unknown> => Boolean(w && typeof w === 'object'))
        .map((w) => {
          const catRaw = String(w.category ?? 'world').trim();
          const category: 'world' | 'faction' | 'item' =
            catRaw === 'faction' || catRaw === 'item' ? catRaw : 'world';
          return {
            category,
            name: String(w.name ?? '').trim(),
            description: String(w.description ?? '').trim(),
            tags: Array.isArray(w.tags)
              ? w.tags.map((t) => String(t).trim()).filter(Boolean)
              : [],
          };
        })
        .filter((w) => w.name && w.description)
    : [];

  const foreshadows = Array.isArray(obj.foreshadows)
    ? obj.foreshadows
        .filter((f): f is Record<string, unknown> => Boolean(f && typeof f === 'object'))
        .map((f) => ({
          title: String(f.title ?? '').trim(),
          detail: String(f.detail ?? '').trim(),
        }))
        .filter((f) => f.title)
    : [];

  return {
    styleNotes,
    summary,
    characters,
    worldRules,
    foreshadows,
  };
}

export function mergeExtractedLore(
  existing: LoreEntry[],
  parsed: ParsedReferenceAnalysis,
  refId: string,
  refTitle: string
): { nextLore: LoreEntry[]; addedCount: number; updatedCount: number } {
  const now = new Date().toISOString();
  const next = [...existing];
  let addedCount = 0;
  let updatedCount = 0;

  const upsert = (entry: Omit<LoreEntry, 'id' | 'updatedAt'>) => {
    const idx = next.findIndex(
      (item) => item.category === entry.category && item.name === entry.name
    );
    if (idx >= 0) {
      next[idx] = {
        ...next[idx],
        description: entry.description,
        tags: Array.from(new Set([...next[idx].tags, ...entry.tags])),
        mentions: entry.mentions ?? next[idx].mentions,
        sourceRefId: refId,
        updatedAt: now,
      };
      updatedCount += 1;
    } else {
      next.push({
        ...entry,
        id: `lore-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        updatedAt: now,
      });
      addedCount += 1;
    }
  };

  if (parsed.styleNotes) {
    upsert({
      category: 'style',
      name: `文风档案 · ${refTitle}`,
      description: parsed.styleNotes,
      tags: ['拆书文风', '仿写'],
      pinned: true,
      sourceRefId: refId,
    });
  }

  // Sort characters by mention count descending so the protagonist is ALWAYS #1 at the top!
  const sortedChars = [...parsed.characters].sort(
    (a, b) => (b.mentions ?? 0) - (a.mentions ?? 0)
  );

  // Pin top 8 most-mentioned characters so they are always in context; keep all remaining characters in Lorebook with automatic keyword-trigger!
  sortedChars.forEach((ch, idx) => {
    upsert({
      category: 'character',
      name: ch.name,
      description: ch.description,
      tags: ch.tags,
      mentions: ch.mentions,
      pinned: idx < 8,
      sourceRefId: refId,
    });
  });

  for (const w of parsed.worldRules) {
    upsert({
      category: w.category,
      name: w.name,
      description: w.description,
      tags: w.tags,
      pinned: false,
      sourceRefId: refId,
    });
  }

  return { nextLore: next, addedCount, updatedCount };
}

export function mergeExtractedForeshadows(
  existing: ForeshadowItem[],
  parsed: ParsedReferenceAnalysis
): { nextForeshadows: ForeshadowItem[]; addedCount: number } {
  const now = new Date().toISOString();
  const next = [...existing];
  let addedCount = 0;

  for (const f of parsed.foreshadows) {
    const exists = next.some((item) => item.title === f.title);
    if (!exists) {
      next.push({
        id: `fs-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        title: f.title,
        detail: f.detail,
        resolved: false,
        updatedAt: now,
      });
      addedCount += 1;
    }
  }

  return { nextForeshadows: next, addedCount };
}
