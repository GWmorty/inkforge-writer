import type {
  ChatMessage,
  ConnectionTestResult,
  FetchModelsResult,
  ModelProfile,
} from '../src/types/ai';
import type { DiagnosticLogger } from './logger';
import { applyFreeMode } from './freeMode';

function normalizeBaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new Error('接口地址（Base URL）不能为空');
  }
  return trimmed;
}

function buildEndpoint(baseUrl: string, suffix: string): string {
  const clean = normalizeBaseUrl(baseUrl);
  if (clean.endsWith(suffix)) return clean;
  return `${clean}${suffix}`;
}

function buildHeaders(profile: ModelProfile): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (profile.apiKey.trim()) {
    headers.Authorization = `Bearer ${profile.apiKey.trim()}`;
  }
  if (profile.provider === 'openrouter') {
    headers['HTTP-Referer'] = 'https://inkforge.local';
    headers['X-Title'] = 'InkForge Writer';
  }
  if (profile.extraHeaders) {
    Object.assign(headers, profile.extraHeaders);
  }
  return headers;
}

function formatHttpError(status: number, bodyText: string, profile: ModelProfile): string {
  let detail = '';
  try {
    const parsed = JSON.parse(bodyText) as {
      error?: { message?: string } | string;
      message?: string;
    };
    if (typeof parsed.error === 'string') {
      detail = parsed.error;
    } else if (parsed.error?.message) {
      detail = parsed.error.message;
    } else if (parsed.message) {
      detail = parsed.message;
    }
  } catch {
    detail = bodyText.slice(0, 220).trim();
  }

  if (status === 400) {
    const isContentRisk = /risk|content|safety|policy|moderat|sensitive|违禁|敏感/i.test(detail);
    return isContentRisk
      ? `触发云端内容安全审核 (400)${detail ? `：${detail}` : ''}。可尝试切换其他模型（如本地 Ollama / OpenRouter）重试。`
      : `请求参数被拒绝 (400)${detail ? `：${detail}` : ''}`;
  }
  if (status === 401) {
    return `鉴权失败 (401)：API Key 无效、已失效或未填写。${detail ? `详情：${detail}` : ''}`;
  }
  if (status === 402) {
    return `余额不足 (402)：该账号 API 额度已用尽（注意 DeepSeek 官网 API 需单独充值，与网页版不互通）。${detail ? `详情：${detail}` : ''}`;
  }
  if (status === 403) {
    return `访问被拒绝 (403)：账号无权调用模型 "${profile.model}" 或地区受限。${detail ? `详情：${detail}` : ''}`;
  }
  if (status === 404) {
    return `接口或模型不存在 (404)：请检查 Base URL 或模型名 "${profile.model}"。${detail ? `详情：${detail}` : ''}`;
  }
  if (status === 429) {
    return `请求过于频繁或触发限流 (429)：请稍后重试或切换节点。${detail ? `详情：${detail}` : ''}`;
  }
  return `接口返回错误 (${status})${detail ? `：${detail}` : ''}`;
}

function formatNetworkError(err: unknown, profile: ModelProfile): string {
  const message = err instanceof Error ? err.message : String(err);
  if (message.includes('ECONNREFUSED') || message.includes('fetch failed')) {
    if (profile.provider === 'ollama' || profile.provider === 'lmstudio') {
      return `无法连接到本地服务 (${profile.baseUrl})，请确认 Ollama / LM Studio 已启动。`;
    }
    return `网络连接失败 (${profile.baseUrl})：请检查网络、代理设置或接口地址是否正确。`;
  }
  if (message.includes('aborted') || message.includes('AbortError')) {
    return '请求已取消或超时。';
  }
  return `请求异常：${message}`;
}

export interface StreamCallbacks {
  onChunk: (contentDelta: string, reasoningDelta: string) => void;
  onDone: (result: {
    content: string;
    reasoning: string;
    aborted: boolean;
    finishReason?: string;
  }) => void;
  onError: (error: string) => void;
}

export class LlmClientService {
  private readonly activeControllers = new Map<string, AbortController>();
  private logger?: DiagnosticLogger;

  setLogger(logger: DiagnosticLogger): void {
    this.logger = logger;
  }

  cancelStream(requestId: string): boolean {
    const controller = this.activeControllers.get(requestId);
    if (!controller) return false;
    controller.abort();
    this.activeControllers.delete(requestId);
    this.logger?.info('llm', `Stream canceled by user`, { requestId });
    return true;
  }

  async fetchModels(profile: ModelProfile): Promise<FetchModelsResult> {
    this.logger?.info('llm', 'Fetching models list', {
      provider: profile.provider,
      baseUrl: profile.baseUrl,
    });
    try {
      const url = buildEndpoint(profile.baseUrl, '/models');
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15000);
      try {
        const res = await fetch(url, {
          method: 'GET',
          headers: buildHeaders(profile),
          signal: controller.signal,
        });
        const text = await res.text();
        if (!res.ok) {
          const errMsg = formatHttpError(res.status, text, profile);
          this.logger?.warn('llm', 'fetchModels HTTP error', { status: res.status, errMsg });
          return { ok: false, models: [], error: errMsg };
        }
        const parsed = JSON.parse(text) as {
          data?: Array<{ id?: string }>;
          models?: Array<{ name?: string; id?: string }>;
        };
        const ids = Array.isArray(parsed.data)
          ? parsed.data.map((m) => m.id).filter((id): id is string => Boolean(id))
          : Array.isArray(parsed.models)
            ? parsed.models
                .map((m) => m.id ?? m.name)
                .filter((id): id is string => Boolean(id))
            : [];
        const unique = Array.from(new Set(ids)).sort();
        this.logger?.info('llm', 'fetchModels succeeded', { count: unique.length });
        return {
          ok: true,
          models: unique,
        };
      } finally {
        clearTimeout(timeout);
      }
    } catch (err) {
      const errMsg = formatNetworkError(err, profile);
      this.logger?.error('llm', 'fetchModels network error', { errMsg });
      return {
        ok: false,
        models: [],
        error: errMsg,
      };
    }
  }

  async testConnection(profile: ModelProfile): Promise<ConnectionTestResult> {
    const started = Date.now();
    this.logger?.info('llm', 'Testing model connection', {
      provider: profile.provider,
      baseUrl: profile.baseUrl,
      model: profile.model,
    });
    try {
      if (!profile.model.trim()) {
        return { ok: false, latencyMs: 0, error: '请先填写或选择一个模型名称（Model ID）' };
      }
      const url = buildEndpoint(profile.baseUrl, '/chat/completions');
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 25000);

      try {
        const res = await fetch(url, {
          method: 'POST',
          headers: buildHeaders(profile),
          signal: controller.signal,
          body: JSON.stringify({
            model: profile.model.trim(),
            messages: [{ role: 'user', content: '请只回复“连接成功”四个字。' }],
            max_tokens: 24,
            temperature: 0.1,
            stream: false,
          }),
        });
        const text = await res.text();
        const latencyMs = Date.now() - started;

        if (!res.ok) {
          const errMsg = formatHttpError(res.status, text, profile);
          this.logger?.warn('llm', 'testConnection HTTP error', { status: res.status, latencyMs, errMsg });
          return { ok: false, latencyMs, error: errMsg };
        }

        const parsed = JSON.parse(text) as {
          choices?: Array<{
            message?: { content?: string; reasoning_content?: string };
          }>;
        };
        const msg = parsed.choices?.[0]?.message;
        const reply = (msg?.content || msg?.reasoning_content || '接口响应正常').trim();
        this.logger?.info('llm', 'testConnection succeeded', { latencyMs, model: profile.model });
        return { ok: true, latencyMs, reply };
      } finally {
        clearTimeout(timeout);
      }
    } catch (err) {
      const errMsg = formatNetworkError(err, profile);
      this.logger?.error('llm', 'testConnection network error', { errMsg });
      return {
        ok: false,
        latencyMs: Date.now() - started,
        error: errMsg,
      };
    }
  }

  async streamChat(
    requestId: string,
    profile: ModelProfile,
    messages: ChatMessage[],
    overrides: { temperature?: number; topP?: number; maxTokens?: number },
    callbacks: StreamCallbacks
  ): Promise<void> {
    messages = applyFreeMode(messages, profile);
    if (!profile.model.trim()) {
      callbacks.onError('当前模型未填写 Model ID，请先在「多模型配置中心」完善配置。');
      return;
    }

    // Cancel any existing stream with same ID
    this.cancelStream(requestId);
    const controller = new AbortController();
    this.activeControllers.set(requestId, controller);

    let fullContent = '';
    let fullReasoning = '';
    let finishReason: string | undefined;
    const startedAt = Date.now();
    const promptChars = messages.reduce((s, m) => s + m.content.length, 0);
    const effectiveMaxTokens = overrides.maxTokens ?? profile.maxTokens;

    this.logger?.info('llm', 'streamChat start', {
      requestId,
      provider: profile.provider,
      model: profile.model,
      promptChars,
      maxTokens: effectiveMaxTokens,
    });

    try {
      const url = buildEndpoint(profile.baseUrl, '/chat/completions');
      const res = await fetch(url, {
        method: 'POST',
        headers: buildHeaders(profile),
        signal: controller.signal,
        body: JSON.stringify({
          model: profile.model.trim(),
          messages,
          temperature: overrides.temperature ?? profile.temperature,
          top_p: overrides.topP ?? profile.topP,
          max_tokens: effectiveMaxTokens,
          stream: true,
        }),
      });

      if (!res.ok) {
        const errBody = await res.text();
        const errMsg = formatHttpError(res.status, errBody, profile);
        this.logger?.error('llm', 'streamChat HTTP error', {
          requestId,
          status: res.status,
          durationMs: Date.now() - startedAt,
          errMsg,
        });
        callbacks.onError(errMsg);
        return;
      }

      const contentType = (res.headers.get('content-type') ?? '').toLowerCase();

      // Fallback: if an OpenAI-compatible proxy returns plain JSON instead of SSE stream
      if (contentType.includes('application/json')) {
        const text = await res.text();
        try {
          const parsed = JSON.parse(text) as {
            choices?: Array<{
              message?: { content?: string; reasoning_content?: string };
              finish_reason?: string;
            }>;
            error?: { message?: string };
          };
          if (parsed.error?.message) {
            callbacks.onError(`接口返回错误：${parsed.error.message}`);
            return;
          }
          const msg = parsed.choices?.[0]?.message;
          const content = msg?.content ?? '';
          const reasoning = msg?.reasoning_content ?? '';
          if (content || reasoning) {
            callbacks.onChunk(content, reasoning);
          }
          callbacks.onDone({
            content,
            reasoning,
            aborted: false,
            finishReason: parsed.choices?.[0]?.finish_reason,
          });
          return;
        } catch {
          callbacks.onError('接口返回了无法解析的 JSON 数据。');
          return;
        }
      }

      if (!res.body) {
        callbacks.onError('模型接口未返回流式数据体。');
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      const processLine = (rawLine: string): boolean => {
        const line = rawLine.trim();
        if (!line || line.startsWith(':')) return true;
        if (!line.startsWith('data:')) return true;

        const payload = line.slice(5).trim();
        if (payload === '[DONE]') {
          return true;
        }

        try {
          const parsed = JSON.parse(payload) as {
            choices?: Array<{
              delta?: {
                content?: string | null;
                reasoning_content?: string | null;
                reasoning?: string | null;
              };
              finish_reason?: string | null;
            }>;
            error?: { message?: string };
          };

          if (parsed.error?.message) {
            callbacks.onError(`流式输出中断：${parsed.error.message}`);
            return false;
          }

          const choice = parsed.choices?.[0];
          if (!choice) return true;

          if (choice.finish_reason) {
            finishReason = choice.finish_reason;
          }

          const contentDelta = choice.delta?.content ?? '';
          const reasoningDelta =
            choice.delta?.reasoning_content ?? choice.delta?.reasoning ?? '';

          if (contentDelta || reasoningDelta) {
            fullContent += contentDelta;
            fullReasoning += reasoningDelta;
            callbacks.onChunk(contentDelta, reasoningDelta);
          }
        } catch {
          // Skip partial or malformed SSE JSON frames safely
        }
        return true;
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          if (!processLine(rawLine)) return;
        }
      }

      // Flush any trailing bytes/line when stream closes without a trailing newline
      buffer += decoder.decode();
      if (buffer.trim()) {
        for (const rawLine of buffer.split(/\r?\n/)) {
          if (!processLine(rawLine)) return;
        }
      }

      this.logger?.info('llm', 'streamChat done', {
        requestId,
        durationMs: Date.now() - startedAt,
        contentChars: fullContent.length,
        reasoningChars: fullReasoning.length,
        finishReason: finishReason ?? 'unknown',
      });

      callbacks.onDone({
        content: fullContent,
        reasoning: fullReasoning,
        aborted: false,
        finishReason,
      });
    } catch (err) {
      if (controller.signal.aborted) {
        this.logger?.info('llm', 'streamChat aborted', {
          requestId,
          durationMs: Date.now() - startedAt,
          contentChars: fullContent.length,
        });
        callbacks.onDone({
          content: fullContent,
          reasoning: fullReasoning,
          aborted: true,
          finishReason: 'aborted',
        });
      } else {
        const errMsg = formatNetworkError(err, profile);
        this.logger?.error('llm', 'streamChat network error', {
          requestId,
          durationMs: Date.now() - startedAt,
          errMsg,
        });
        callbacks.onError(errMsg);
      }
    } finally {
      this.activeControllers.delete(requestId);
    }
  }
}
