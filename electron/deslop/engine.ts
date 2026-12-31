/**
 * Deslop engine wrapper.
 *
 * 去 AI 味检测 / 退化检测 / 标点规范化核心移植自 zenstory-ai/oh-story 的
 * skills/story-deslop/scripts（MIT License，见同目录 LICENSE.oh-story.txt）。
 * 仅在主进程运行，通过 IPC 暴露给渲染层。
 */
import type {
  DeslopCheckInput,
  DeslopFinding,
  DeslopMode,
  DeslopNormalizeInput,
  DeslopNormalizeResult,
  DeslopReport,
  DeslopSeverity,
} from '../../src/types/ai';

interface RawFinding {
  line?: number;
  column?: number;
  type: string;
  severity: DeslopSeverity;
  message: string;
  excerpt?: string;
  review?: 'mechanical' | 'semantic';
}

const aiPatterns = require('./check-ai-patterns.core.cjs') as {
  scanDocument: (input: string, unclosedOpenings?: Set<string>, mode?: 'long' | 'short') => RawFinding[];
  reviewClass: (type: string) => 'mechanical' | 'semantic';
};

const degeneration = require('./check-degeneration.core.cjs') as {
  scanDocument: (input: string) => RawFinding[];
};

const punctuation = require('./normalize-punctuation.core.cjs') as {
  normalizeDocument: (
    input: string,
    quoteMode: 'keep' | 'curly' | 'ascii' | 'yan',
    whitelist: string[]
  ) => {
    output: string;
    findings: Array<{ line: number; column: number; type: string; message: string }>;
  };
};

const { maskStyleText } = require('./style-whitelist.js') as {
  maskStyleText: (text: string, whitelist: string[]) => string;
};

const SEVERITY_ORDER: Record<DeslopSeverity, number> = {
  blocking: 0,
  review_required: 1,
  advisory: 2,
};

function cleanWhitelist(input: unknown): string[] {
  if (!Array.isArray(input)) return [];
  return Array.from(
    new Set(
      input
        .map((s) => String(s ?? '').trim())
        .filter((s) => s.length > 0 && !s.startsWith('#'))
    )
  ).sort((a, b) => b.length - a.length);
}

function resolveMode(mode: DeslopMode | undefined, text: string): 'long' | 'short' {
  if (mode === 'long' || mode === 'short') return mode;
  // auto：整篇 6000 字以上按短篇整篇阈值处理，否则按长篇单章处理。
  // 应用内会优先按项目类型（article → short，其它 → long）显式传入 mode。
  const visible = String(text ?? '').replace(/\s+/g, '').length;
  return visible >= 6000 ? 'short' : 'long';
}

interface ParagraphRange {
  index: number;
  start: number;
  end: number;
  lineStart: number;
  lineEnd: number;
  text: string;
}

function buildParagraphRanges(text: string): ParagraphRange[] {
  const ranges: ParagraphRange[] = [];
  const lines = text.split('\n');
  let offset = 0;
  let current: { start: number; end: number; lineStart: number; lineEnd: number } | null = null;
  const push = (range: { start: number; end: number; lineStart: number; lineEnd: number }) => {
    ranges.push({
      index: ranges.length + 1,
      start: range.start,
      end: range.end,
      lineStart: range.lineStart,
      lineEnd: range.lineEnd,
      text: text.slice(range.start, range.end),
    });
  };
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const lineStart = offset;
    const lineEnd = offset + line.length;
    offset = lineEnd + 1;
    if (line.trim() === '') {
      if (current) {
        push(current);
        current = null;
      }
    } else if (!current) {
      current = { start: lineStart, end: lineEnd, lineStart: i + 1, lineEnd: i + 1 };
    } else {
      current.end = lineEnd;
      current.lineEnd = i + 1;
    }
  }
  if (current) push(current);
  return ranges;
}

function paragraphForFinding(
  line: number,
  paragraphs: ParagraphRange[]
): { paragraphIndex: number; paragraphStart: number; paragraphEnd: number; paragraphText: string } {
  if (paragraphs.length === 0) {
    return { paragraphIndex: 0, paragraphStart: 0, paragraphEnd: 0, paragraphText: '' };
  }
  let target = paragraphs.find((p) => line >= p.lineStart && line <= p.lineEnd);
  if (!target) {
    // 行号指向空行或文末时，取它前面最近的一段
    for (const p of paragraphs) {
      if (p.lineStart <= line) target = p;
      else break;
    }
  }
  if (!target) target = paragraphs[0];
  const fullText = target.text;
  return {
    paragraphIndex: target.index,
    paragraphStart: target.start,
    paragraphEnd: target.end,
    paragraphText: fullText.length > 1200 ? `${fullText.slice(0, 1200)}…` : fullText,
  };
}

function normalizeFinding(
  f: RawFinding,
  source: DeslopFinding['source'],
  paragraphs: ParagraphRange[],
  text: string
): DeslopFinding {
  const severity = f.severity ?? 'advisory';
  const line = f.line ?? 1;
  const para = paragraphForFinding(line, paragraphs);
  return {
    source,
    line,
    column: f.column ?? 1,
    type: f.type ?? 'unknown',
    severity,
    review:
      f.review ??
      (source === 'style'
        ? aiPatterns.reviewClass(f.type)
        : severity === 'advisory'
          ? 'semantic'
          : 'mechanical'),
    message: f.message ?? '',
    excerpt: f.excerpt ?? '',
    ...para,
  };
}

export function checkDeslop(input: DeslopCheckInput): DeslopReport {
  const text = String(input?.text ?? '');
  const whitelist = cleanWhitelist(input?.whitelist);
  const mode = resolveMode(input?.mode, text);
  const paragraphs = buildParagraphRanges(text);

  let styleFindings: DeslopFinding[] = [];
  if (text.trim()) {
    const masked = whitelist.length > 0 ? maskStyleText(text, whitelist) : text;
    let raw: RawFinding[] = [];
    try {
      raw = aiPatterns.scanDocument(masked, new Set<string>(), mode);
    } catch (err) {
      // 检测器异常不应影响写作：记录到 stderr，返回空结果
      console.error('[deslop] style scan failed:', err);
    }
    styleFindings = raw.map((f) => normalizeFinding(f, 'style', paragraphs, text));
  }

  let degenerationFindings: DeslopFinding[] = [];
  if (text.trim()) {
    try {
      degenerationFindings = degeneration
        .scanDocument(text)
        .map((f) => normalizeFinding(f, 'degeneration', paragraphs, text));
    } catch (err) {
      console.error('[deslop] degeneration scan failed:', err);
    }
  }

  const findings = [...styleFindings, ...degenerationFindings].sort((a, b) => {
    const sev = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    if (sev !== 0) return sev;
    if (a.line !== b.line) return a.line - b.line;
    return a.column - b.column;
  });

  const counts = {
    total: findings.length,
    blocking: findings.filter((f) => f.severity === 'blocking').length,
    review_required: findings.filter((f) => f.severity === 'review_required').length,
    advisory: findings.filter((f) => f.severity === 'advisory').length,
    style: styleFindings.length,
    degeneration: degenerationFindings.length,
  };

  return { mode, findings, styleFindings, degenerationFindings, counts };
}

export function normalizeDeslop(input: DeslopNormalizeInput): DeslopNormalizeResult {
  const text = String(input?.text ?? '');
  const whitelist = cleanWhitelist(input?.whitelist);
  const result = punctuation.normalizeDocument(text, 'keep', whitelist);
  return {
    output: result.output,
    findings: result.findings,
    changed: result.output !== text,
  };
}
