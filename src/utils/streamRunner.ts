import type { ChatMessage } from '../types/ai';

export interface RunStreamOptions {
  profileId?: string | null;
  profileSnapshotId?: string;
  messages: ChatMessage[];
  temperature?: number;
  maxTokens?: number;
  idleTimeoutMs?: number;
  signal?: AbortSignal;
  onChunk?: (accContent: string, contentDelta: string, reasoningDelta: string) => void;
}

export interface RunStreamResult {
  content: string;
  reasoning: string;
  aborted: boolean;
  finishReason?: string;
}

export function runAiStreamOnce(options: RunStreamOptions): Promise<RunStreamResult> {
  return new Promise((resolve, reject) => {
    if (!window.inkforge) {
      reject(new Error('当前未运行在 Electron 客户端环境中，无法发起模型请求。'));
      return;
    }

    if (options.signal?.aborted) {
      resolve({ content: '', reasoning: '', aborted: true, finishReason: 'aborted' });
      return;
    }

    const reqId = `job-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    let accContent = '';
    let accReasoning = '';
    let settled = false;
    let idleTimer: number | null = null;
    let abortFallbackTimer: number | null = null;
    const idleTimeoutMs = options.idleTimeoutMs ?? 90_000;

    const cleanup = () => {
      if (idleTimer !== null) {
        window.clearTimeout(idleTimer);
        idleTimer = null;
      }
      if (abortFallbackTimer !== null) {
        window.clearTimeout(abortFallbackTimer);
        abortFallbackTimer = null;
      }
      offChunk();
      offDone();
      offErr();
      options.signal?.removeEventListener('abort', onAbort);
    };

    const finishResolve = (res: RunStreamResult) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(res);
    };

    const finishReject = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const resetIdleTimer = () => {
      if (idleTimer !== null) {
        window.clearTimeout(idleTimer);
      }
      idleTimer = window.setTimeout(() => {
        void window.inkforge?.cancelAiStream(reqId);
        finishReject(
          new Error(
            `模型长时间无响应（超过 ${Math.round(idleTimeoutMs / 1000)} 秒无新输出），已自动停止，请重试或切换其他模型。`
          )
        );
      }, idleTimeoutMs);
    };

    const onAbort = () => {
      void window.inkforge?.cancelAiStream(reqId);
      abortFallbackTimer = window.setTimeout(() => {
        finishResolve({
          content: accContent,
          reasoning: accReasoning,
          aborted: true,
          finishReason: 'aborted',
        });
      }, 300);
    };

    const offChunk = window.inkforge.onAiStreamChunk((ev) => {
      if (ev.requestId !== reqId || settled) return;
      resetIdleTimer();
      if (ev.contentDelta) accContent += ev.contentDelta;
      if (ev.reasoningDelta) accReasoning += ev.reasoningDelta;
      options.onChunk?.(accContent, ev.contentDelta, ev.reasoningDelta);
    });

    const offDone = window.inkforge.onAiStreamDone((ev) => {
      if (ev.requestId !== reqId || settled) return;
      finishResolve({
        content: ev.content || accContent,
        reasoning: ev.reasoning || accReasoning,
        aborted: ev.aborted,
        finishReason: ev.finishReason,
      });
    });

    const offErr = window.inkforge.onAiStreamError((ev) => {
      if (ev.requestId !== reqId || settled) return;
      finishReject(new Error(ev.error));
    });

    options.signal?.addEventListener('abort', onAbort, { once: true });
    resetIdleTimer();

    void window.inkforge
      .startAiStream({
        requestId: reqId,
        profileId: options.profileId ?? undefined,
        profileSnapshotId: options.profileSnapshotId,
        messages: options.messages,
        temperature: options.temperature,
        maxTokens: options.maxTokens,
      })
      .then((res) => {
        if (res && res.started === false) {
          finishReject(new Error('未能启动模型流式输出，请检查当前模型与 API Key 配置。'));
        }
      })
      .catch((err) => {
        finishReject(err instanceof Error ? err : new Error(String(err)));
      });
  });
}
