import type { ChatMessage } from '../types/ai';
import { runAiStreamOnce } from './streamRunner';

function stripCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced && fenced[1]) {
    return fenced[1].trim();
  }
  const openFenceIdx = trimmed.search(/```(?:json)?\s*/i);
  if (openFenceIdx >= 0) {
    const afterOpen = trimmed.slice(openFenceIdx).replace(/^```(?:json)?\s*/i, '');
    return afterOpen.replace(/```$/i, '').trim();
  }
  return trimmed;
}

function extractBalancedObject(text: string): string | null {
  const start = text.indexOf('{');
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return text.slice(start, i + 1);
      }
    }
  }
  const lastBrace = text.lastIndexOf('}');
  if (lastBrace > start) {
    return text.slice(start, lastBrace + 1);
  }
  return null;
}

function isLikelyClosingQuote(text: string, quoteIndex: number): boolean {
  let j = quoteIndex + 1;
  while (j < text.length) {
    const c = text[j];
    if (c === ' ' || c === '\n' || c === '\r' || c === '\t') {
      j += 1;
      continue;
    }
    return c === ':' || c === ',' || c === '}' || c === ']';
  }
  return true;
}

function repairJsonText(candidate: string): string {
  // Replace raw newlines/control chars inside strings, escape stray inner ASCII double quotes, and strip trailing commas
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < candidate.length; i += 1) {
    const ch = candidate[i];
    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
      } else if (ch === '\\') {
        out += ch;
        escaped = true;
      } else if (ch === '"') {
        if (isLikelyClosingQuote(candidate, i)) {
          out += ch;
          inString = false;
        } else {
          out += '\\"';
        }
      } else if (ch === '\n') {
        out += '\\n';
      } else if (ch === '\r') {
        // skip CR inside strings
      } else if (ch === '\t') {
        out += '\\t';
      } else if (ch.charCodeAt(0) < 0x20) {
        out += ' ';
      } else {
        out += ch;
      }
    } else {
      if (ch === '"') {
        inString = true;
      }
      out += ch;
    }
  }
  return out.replace(/,\s*([}\]])/g, '$1');
}

function closeTruncatedJson(candidate: string): string | null {
  const start = candidate.indexOf('{');
  if (start < 0) return null;
  let src = candidate.slice(start);
  let inString = false;
  let escaped = false;
  const stack: string[] = [];
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') stack.push('}');
    else if (ch === '[') stack.push(']');
    else if (ch === '}' || ch === ']') {
      if (stack.length > 0 && stack[stack.length - 1] === ch) stack.pop();
    }
  }
  if (inString) src += '"';
  src = src.replace(/,\s*$/, '');
  while (stack.length > 0) {
    src += stack.pop();
  }
  return src.replace(/,\s*([}\]])/g, '$1');
}

export function parseModelJson<T>(rawText: string): { ok: true; data: T } | { ok: false; error: string } {
  const cleaned = stripCodeFences(rawText);
  if (!cleaned) {
    return { ok: false, error: '模型返回为空' };
  }

  const attempts: string[] = [cleaned];
  const balanced = extractBalancedObject(cleaned);
  if (balanced && balanced !== cleaned) {
    attempts.push(balanced);
  }

  for (const cand of attempts) {
    try {
      const parsed = JSON.parse(cand) as T;
      if (parsed && typeof parsed === 'object') {
        return { ok: true, data: parsed };
      }
    } catch {
      try {
        const repaired = repairJsonText(cand);
        const parsed = JSON.parse(repaired) as T;
        if (parsed && typeof parsed === 'object') {
          return { ok: true, data: parsed };
        }
      } catch {
        const closed = closeTruncatedJson(repairJsonText(cand));
        if (closed) {
          try {
            const parsed = JSON.parse(closed) as T;
            if (parsed && typeof parsed === 'object') {
              return { ok: true, data: parsed };
            }
          } catch {
            // continue
          }
        }
      }
    }
  }

  if (!cleaned.includes('{')) {
    const brief = cleaned.replace(/\s+/g, ' ').slice(0, 80);
    return { ok: false, error: `模型返回了非 JSON 说明文本（${brief}${cleaned.length > 80 ? '…' : ''}）` };
  }
  return { ok: false, error: '未能从模型输出中提取有效 JSON 对象' };
}

export interface StructuredJsonCallOptions<T> {
  taskLabel: string;
  profileId?: string | null;
  profileSnapshotId?: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  signal?: AbortSignal;
  onChunk?: (accContent: string) => void;
  validate?: (data: T) => string | null;
}

export async function runStructuredJsonPrompt<T>(
  options: StructuredJsonCallOptions<T>
): Promise<{ data: T; raw: string; retried: boolean }> {
  const firstRes = await runAiStreamOnce({
    profileId: options.profileId,
    profileSnapshotId: options.profileSnapshotId,
    messages: options.messages,
    temperature: options.temperature,
    maxTokens: options.maxTokens,
    signal: options.signal,
    onChunk: (acc) => options.onChunk?.(acc),
  });

  if (firstRes.aborted) {
    throw new Error('已取消本次生成');
  }

  const parsed1 = parseModelJson<T>(firstRes.content);
  const firstTruncated =
    firstRes.finishReason === 'length' || firstRes.finishReason === 'max_tokens';
  let firstReason = '';
  if (parsed1.ok) {
    const valErr = options.validate?.(parsed1.data) ?? null;
    if (!valErr) {
      return { data: parsed1.data, raw: firstRes.content, retried: false };
    }
    firstReason = firstTruncated ? `输出达到长度上限被截断，导致${valErr}` : valErr;
    void window.inkforge?.writeDiagnosticLog(
      'warn',
      'book-creation',
      `${options.taskLabel} 首次 JSON 校验未通过，触发修复重试`,
      { reason: firstReason, finishReason: firstRes.finishReason }
    );
  } else {
    firstReason = firstTruncated
      ? `输出达到长度上限被截断，导致${parsed1.error}`
      : parsed1.error;
    void window.inkforge?.writeDiagnosticLog(
      'warn',
      'book-creation',
      `${options.taskLabel} 首次 JSON 解析失败，触发修复重试`,
      {
        reason: firstReason,
        finishReason: firstRes.finishReason,
        snippet: firstRes.content.slice(0, 200),
      }
    );
  }

  const originalSystem = options.messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content.trim())
    .filter(Boolean)
    .join('\n')
    .slice(0, 4000);
  const retryMaxTokens = Math.max(
    options.maxTokens ?? 4096,
    Math.min(16384, Math.max(8192, (options.maxTokens ?? 4096) * 2))
  );

  const repairMessages: ChatMessage[] = [
    {
      role: 'system',
      content: [
        '你是严格 JSON 修复器。只输出一个合法、完整的 JSON 对象，不要任何解释、不要 Markdown 代码块、不要多余前缀后缀。',
        originalSystem ? `【原始 JSON 结构要求】\n${originalSystem}` : '',
      ]
        .filter(Boolean)
        .join('\n\n'),
    },
    {
      role: 'user',
      content: [
        `上一次生成结果未能通过 JSON 解析或结构校验（具体原因：${firstReason}）。`,
        '请保留已有合理内容，补齐全部缺失字段（若上次被截断，请精简单条描述与思考过程，确保输出完整收尾的 JSON 对象）：',
        `【上次输出】\n${firstRes.content.slice(0, 12000)}`,
      ].join('\n\n'),
    },
  ];

  const secondRes = await runAiStreamOnce({
    profileId: options.profileId,
    profileSnapshotId: options.profileSnapshotId,
    messages: repairMessages,
    temperature: 0.2,
    maxTokens: retryMaxTokens,
    signal: options.signal,
    onChunk: (acc) => options.onChunk?.(acc),
  });

  if (secondRes.aborted) {
    throw new Error('已取消本次生成');
  }

  const parsed2 = parseModelJson<T>(secondRes.content);
  if (!parsed2.ok) {
    void window.inkforge?.writeDiagnosticLog(
      'error',
      'book-creation',
      `${options.taskLabel} 修复重试后仍无法解析 JSON`,
      { reason: parsed2.error, snippet: secondRes.content.slice(0, 260) }
    );
    throw new Error(`结构化解析失败：${parsed2.error}（请重试或切换指令遵循能力更强的模型）`);
  }

  const valErr2 = options.validate?.(parsed2.data) ?? null;
  if (valErr2) {
    void window.inkforge?.writeDiagnosticLog(
      'error',
      'book-creation',
      `${options.taskLabel} 修复重试后字段校验仍失败`,
      { reason: valErr2 }
    );
    throw new Error(`生成结果缺少必要字段：${valErr2}`);
  }

  return { data: parsed2.data, raw: secondRes.content, retried: true };
}
