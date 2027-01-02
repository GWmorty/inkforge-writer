import type { ChatMessage } from '../types/ai';
import type { Chapter, ProjectData, StyleGuardConfig } from '../types/models';
import { buildAntiAiPromptBlock } from './antiAiStyle';

export type LogicIssueSeverity = 'hard' | 'risk';

export type LogicIssueCategory =
  | 'continuity'
  | 'info_gap'
  | 'setting'
  | 'character'
  | 'pacing';

export interface LogicAuditIssue {
  id: string;
  severity: LogicIssueSeverity;
  category: LogicIssueCategory;
  title: string;
  quote: string;
  evidence: string;
  suggestion: string;
}

export interface LogicAuditReport {
  verdict: 'pass' | 'issues';
  summary: string;
  issues: LogicAuditIssue[];
}

export interface WordFidelityReport {
  originalWords: number;
  revisedWords: number;
  ratio: number; // percentage, e.g. 98.5
  status: 'ideal' | 'acceptable' | 'drift';
  label: string;
}

export const LOGIC_CATEGORY_LABELS: Record<LogicIssueCategory, string> = {
  continuity: '连续性',
  info_gap: '信息差',
  setting: '设定冲突',
  character: '人设言行',
  pacing: '节奏重复',
};

function countNonWhitespace(text: string): number {
  return text.replace(/\s+/g, '').length;
}

function getOrderedChapters(project: ProjectData): Chapter[] {
  const volOrder = new Map(project.volumes.map((v) => [v.id, v.order]));
  return [...project.chapters].sort((a, b) => {
    const va = volOrder.get(a.volumeId) ?? 0;
    const vb = volOrder.get(b.volumeId) ?? 0;
    if (va !== vb) return va - vb;
    return a.order - b.order;
  });
}

/**
 * 构建当前章节的写后逻辑审稿基准：
 * - 上一章末尾正文（最多 1800 字）及更早 2 章摘要/结尾，用于核对承接与连续性
 * - 置顶或本章命中的设定卡、相邻大纲、未回收伏笔及人物状态时间线，用于核对设定与信息差
 */
export function buildLogicReviewContext(project: ProjectData, chapter: Chapter): string {
  const ordered = getOrderedChapters(project);
  const idx = ordered.findIndex((c) => c.id === chapter.id);
  const sections: string[] = [];

  if (idx > 0) {
    const prevLines: string[] = [];
    const earlierStart = Math.max(0, idx - 3);
    for (let i = earlierStart; i < idx - 1; i += 1) {
      const ch = ordered[i];
      const brief =
        ch.summary?.trim() ||
        (ch.content ?? '').trim().slice(-240).replace(/\s+/g, ' ');
      if (brief) {
        prevLines.push(`- 《${ch.title}》：${brief}`);
      }
    }
    const immediatePrev = ordered[idx - 1];
    const tail = (immediatePrev.content ?? '').trim().slice(-1800);
    if (tail) {
      prevLines.push(`- 上一章《${immediatePrev.title}》末尾参考：\n${tail}`);
    }
    if (prevLines.length > 0) {
      sections.push(`【前文连续性基准（只读事实，不可修改）】\n${prevLines.join('\n')}`);
    }
  } else {
    sections.push('【前文连续性基准】\n当前为本书开篇第一章，重点核对章内自洽、设定一致与人物行为动机。');
  }

  const chapterText = `${chapter.title}\n${chapter.content ?? ''}`;
  const matchedLore = project.lore
    .filter((item) => item.pinned || (item.name && chapterText.includes(item.name)))
    .slice(0, 18);
  if (matchedLore.length > 0) {
    const lines = matchedLore.map((item) => {
      const desc = (item.description ?? '').trim().slice(0, 180);
      return `- [${item.category}] ${item.name}：${desc}`;
    });
    sections.push(`【核心设定与人物档案】\n${lines.join('\n')}`);
  }

  const timeline = (project.stateTimeline ?? []).slice(-12);
  if (timeline.length > 0) {
    const lines = timeline.map(
      (m) =>
        `- ${m.characterName}（${m.chapterRange}）：状态=${m.status}${m.location ? `，位置=${m.location}` : ''}${m.inventory ? `，携带=${m.inventory}` : ''}`
    );
    sections.push(`【近期人物状态与信息差参考】\n${lines.join('\n')}`);
  }

  const chapterNum = idx >= 0 ? idx + 1 : 1;
  const relevantOutline = project.outline
    .filter((b) => Math.abs(b.chapterNum - chapterNum) <= 1 || b.linkedChapterId === chapter.id)
    .sort((a, b) => a.chapterNum - b.chapterNum);
  if (relevantOutline.length > 0) {
    const lines = relevantOutline.map(
      (b) => `- 第${b.chapterNum}章《${b.title}》：${b.goal}`
    );
    sections.push(`【相邻章节大纲】\n${lines.join('\n')}`);
  }

  const openForeshadows = project.foreshadows.filter((f) => !f.resolved).slice(0, 12);
  if (openForeshadows.length > 0) {
    const lines = openForeshadows.map((f) => `- ${f.title}：${(f.detail ?? '').slice(0, 120)}`);
    sections.push(`【未回收伏笔】\n${lines.join('\n')}`);
  }

  return sections.join('\n\n');
}

export function buildLogicAuditMessages(
  project: ProjectData,
  chapter: Chapter
): ChatMessage[] {
  const contextBlock = buildLogicReviewContext(project, chapter);

  const system = [
    '你是墨枢写文助手的逻辑审稿编辑，任务是对当前章节初稿做客观、克制的「事实连续性与信息差审查」。',
    '审查分为两级：',
    '1. hard（客观硬伤）：必须是有明确文本依据的错误，包括：开头与上一章结尾衔接断裂、时间线/地点/站位矛盾、手中物品或伤病凭空变化、角色得知无来源的信息（信息差越界）或遗忘已知事实、与设定卡/年代制度/基本常识直接冲突。',
    '2. risk（阅读风险）：有明确证据但非绝对错误的问题，例如：人物态度无铺垫突变、同场对话原地绕圈重复信息、旁白生硬灌输已知设定、关键冲突缺少必要因果过程。',
    '严格边界：',
    '- 绝不把个人文风偏好、主观审美（如“可以更燃”“描写还能更华丽”“钩子不够刺激”）当作问题报告。',
    '- 没有客观硬伤且没有明确阅读风险时，必须直接判定通过（verdict: "pass", issues: []），不要为了凑数硬挑毛病。',
    '- 前文资料只用于核对事实，绝不要求修改前文。',
    '- 只输出合法 JSON，不要附带任何解释文字或 Markdown 围栏，结构如下：',
    '{"verdict":"pass|issues","summary":"一句话结论","issues":[{"severity":"hard|risk","category":"continuity|info_gap|setting|character|pacing","title":"简短标题","quote":"当前章中命中的原句片段","evidence":"冲突依据或问题说明","suggestion":"最小改动修复建议"}]}',
  ].join('\n');

  const user = [
    contextBlock,
    `【待审查章节】《${chapter.title}》\n${(chapter.content ?? '').trim()}`,
    '请输出审查 JSON：',
  ].join('\n\n');

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

function normalizeCategory(raw: unknown): LogicIssueCategory {
  if (
    raw === 'continuity' ||
    raw === 'info_gap' ||
    raw === 'setting' ||
    raw === 'character' ||
    raw === 'pacing'
  ) {
    return raw;
  }
  return 'continuity';
}

function extractJsonObject(raw: string): string | null {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  return cleaned.slice(start, end + 1);
}

export function parseLogicAuditOutput(raw: string): LogicAuditReport {
  const jsonText = extractJsonObject(raw);
  if (!jsonText) {
    return {
      verdict: 'pass',
      summary: '模型未返回结构化 JSON，暂未解析出明确硬伤。',
      issues: [],
    };
  }

  try {
    const parsed = JSON.parse(jsonText) as {
      verdict?: unknown;
      summary?: unknown;
      issues?: unknown;
    };
    const rawIssues = Array.isArray(parsed.issues) ? parsed.issues : [];
    const issues: LogicAuditIssue[] = rawIssues
      .map((item, idx) => {
        if (!item || typeof item !== 'object') return null;
        const obj = item as Record<string, unknown>;
        const title = typeof obj.title === 'string' ? obj.title.trim() : '';
        const evidence = typeof obj.evidence === 'string' ? obj.evidence.trim() : '';
        if (!title && !evidence) return null;
        return {
          id: `audit-${idx + 1}`,
          severity: (obj.severity === 'risk' ? 'risk' : 'hard') as LogicIssueSeverity,
          category: normalizeCategory(obj.category),
          title: title || `问题 ${idx + 1}`,
          quote: typeof obj.quote === 'string' ? obj.quote.trim() : '',
          evidence,
          suggestion: typeof obj.suggestion === 'string' ? obj.suggestion.trim() : '',
        };
      })
      .filter((x): x is LogicAuditIssue => x !== null);

    const verdict: 'pass' | 'issues' =
      issues.length > 0 && parsed.verdict !== 'pass'
        ? 'issues'
        : issues.length > 0
          ? 'issues'
          : 'pass';

    const defaultSummary =
      verdict === 'pass'
        ? '未发现客观逻辑硬伤或明显信息差冲突，可以安心定稿。'
        : `共发现 ${issues.filter((i) => i.severity === 'hard').length} 处硬伤、${issues.filter((i) => i.severity === 'risk').length} 处阅读风险。`;

    return {
      verdict,
      summary:
        typeof parsed.summary === 'string' && parsed.summary.trim()
          ? parsed.summary.trim()
          : defaultSummary,
      issues,
    };
  } catch {
    return {
      verdict: 'pass',
      summary: '审稿结果 JSON 解析失败，请重试或检查当前模型输出稳定性。',
      issues: [],
    };
  }
}

export function buildLogicFixMessages(
  project: ProjectData,
  chapter: Chapter,
  selectedIssues: LogicAuditIssue[],
  styleGuard: StyleGuardConfig
): ChatMessage[] {
  const original = (chapter.content ?? '').trim();
  const originalWords = countNonWhitespace(original);
  const minWords = Math.max(1, Math.round(originalWords * 0.97));
  const maxWords = Math.max(minWords, Math.round(originalWords * 1.01));
  const contextBlock = buildLogicReviewContext(project, chapter);
  const styleBlock = styleGuard.enabled
    ? buildAntiAiPromptBlock(project, styleGuard)
    : '';

  const issueLines = selectedIssues.map((issue, idx) => {
    const tag = issue.severity === 'hard' ? '硬伤' : '风险';
    const cat = LOGIC_CATEGORY_LABELS[issue.category];
    const parts = [`${idx + 1}. [${tag}·${cat}] ${issue.title}`];
    if (issue.quote) parts.push(`   原句：${issue.quote}`);
    if (issue.evidence) parts.push(`   依据：${issue.evidence}`);
    if (issue.suggestion) parts.push(`   建议：${issue.suggestion}`);
    return parts.join('\n');
  });

  const system = [
    '你是墨枢写文助手的定稿修订编辑，负责根据审稿清单对本章正文做「最小改动、字数保真」的定向修复。',
    '修订铁律：',
    '1. 只修复下面清单列出的问题，未涉及的段落尽量原样保留，不要借机整章重写。',
    '2. 绝对不得改动剧情走向、人物立场、既有伏笔和章末落点；不新增无关人物、道具或新支线。',
    `3. 严格字数保真：原文约 ${originalWords} 字，修订后正文必须控制在 ${minWords}~${maxWords} 字之间（原文的 97%–101%），不得大幅扩写或缩写。`,
    '4. 不要在输出中夹带章节标题、修改说明、问题清单或前后对比，直接输出修订后的完整正文。',
  ].join('\n');

  const user = [
    contextBlock,
    styleBlock,
    `【本次必须修复的问题清单（共 ${selectedIssues.length} 项）】\n${issueLines.join('\n')}`,
    `【待修订章节正文（原文 ${originalWords} 字，目标 ${minWords}~${maxWords} 字）】\n${original}`,
    '请直接输出修订后的完整正文：',
  ]
    .filter(Boolean)
    .join('\n\n');

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

export function evaluateWordFidelity(
  original: string,
  revised: string
): WordFidelityReport {
  const originalWords = countNonWhitespace(original);
  const revisedWords = countNonWhitespace(revised);
  const ratio =
    originalWords === 0
      ? 100
      : Math.round((revisedWords / originalWords) * 1000) / 10;

  if (ratio >= 97 && ratio <= 101) {
    return {
      originalWords,
      revisedWords,
      ratio,
      status: 'ideal',
      label: '字数保真达标（97%–101%）',
    };
  }
  if (ratio >= 93 && ratio <= 105) {
    return {
      originalWords,
      revisedWords,
      ratio,
      status: 'acceptable',
      label: '轻度偏移（仍在可用范围）',
    };
  }
  return {
    originalWords,
    revisedWords,
    ratio,
    status: 'drift',
    label: '篇幅偏移较大，建议核对 Diff 后再应用',
  };
}
