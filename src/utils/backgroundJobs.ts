import type { ProjectData } from '../types/models';
import {
  buildBookSynthesisMessages,
  buildCharacterRelationsMessages,
  buildChunkReadMessages,
  buildOutlinePlanMessages,
  buildStateTimelineMessages,
  buildStoryArcsExtractMessages,
  buildStoryBriefObject,
  detectMaxChapterNumberInText,
  detectProjectLatestChapterNumber,
  mergeCharacterRelations,
  mergeOutlineBeats,
  mergeStateTimeline,
  mergeStoryArcs,
  parseBookSynthesisOutput,
  parseCharacterRelationsOutput,
  parseChunkReadOutput,
  parseOutlinePlanOutput,
  parseStateTimelineOutput,
  parseStoryArcsOutput,
  splitBookIntoChunks,
  type ChunkDigest,
  type FullBookSynthesis,
} from './bookAnalyzer';
import { mergeExtractedForeshadows, mergeExtractedLore } from './analysisParser';
import { runAiStreamOnce } from './streamRunner';

export type BackgroundJobKind =
  | 'full_analyze'
  | 'story_arcs'
  | 'relations'
  | 'state_timeline'
  | 'outline_plan'
  | 'research'
  | 'fine_write'
  | 'library'
  | 'quick_play';

export interface BackgroundJobState {
  key: string;
  projectId: string;
  projectTitle: string;
  kind: BackgroundJobKind;
  chapterId?: string;
  running: boolean;
  stage: string;
  streamPreview?: string;
  label?: string;
  progress?: { done: number; total: number };
  endedAt?: number;
  error: string | null;
  banner: string | null;
  startedAt: number;
  attention?: boolean;
}

export const KIND_LABELS: Record<BackgroundJobKind, string> = {
  full_analyze: '全书分析',
  story_arcs: '剧情线',
  relations: '人物关系',
  state_timeline: '状态时间线',
  outline_plan: '大纲规划',
  research: '拆书分析',
  quick_play: '耍一本生成',
  fine_write: '精细拆写',
  library: '批量研读',
};

export interface TaskMeta {
  view?: () => void;
  resume?: () => void;
}

export type ProjectPatchApplier = (
  projectId: string,
  mutator: (prev: ProjectData) => ProjectData,
  toastMessage: string
) => Promise<void>;

type Listener = () => void;

const jobsMap = new Map<string, BackgroundJobState>();
const controllersMap = new Map<string, AbortController>();
const metaMap = new Map<string, TaskMeta>();
const listeners = new Set<Listener>();
let snapshotCache: BackgroundJobState[] = [];

function makeKey(projectId: string, kind: BackgroundJobKind): string {
  return `${projectId}::${kind}`;
}

function emit(): void {
  snapshotCache = Array.from(jobsMap.values());
  for (const l of listeners) l();
}

function upsertJob(
  projectId: string,
  projectTitle: string,
  kind: BackgroundJobKind,
  patch: Partial<BackgroundJobState>
): BackgroundJobState {
  const key = makeKey(projectId, kind);
  const prev = jobsMap.get(key) ?? {
    key,
    projectId,
    projectTitle,
    kind,
    running: false,
    stage: '',
    streamPreview: '',
    error: null,
    banner: null,
    startedAt: Date.now(),
  };
  const next: BackgroundJobState = { ...prev, ...patch, projectTitle };
  if (patch.error) {
    next.attention = true;
  } else if (patch.banner || patch.running === true) {
    next.attention = false;
  }
  jobsMap.set(key, next);
  if (patch.error) {
    void window.inkforge?.writeDiagnosticLog('error', 'job', `${kind} error`, {
      projectId,
      error: patch.error,
    });
  } else if (patch.running === true && !prev.running) {
    void window.inkforge?.writeDiagnosticLog('info', 'job', `${kind} started`, { projectId });
  } else if (patch.banner) {
    void window.inkforge?.writeDiagnosticLog('info', 'job', `${kind} completed`, {
      projectId,
      banner: patch.banner,
    });
  }
  emit();
  return next;
}

export function subscribeBackgroundJobs(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getBackgroundJobsSnapshot(): BackgroundJobState[] {
  return snapshotCache;
}

export function getProjectJobState(
  projectId: string,
  kind: BackgroundJobKind
): BackgroundJobState | undefined {
  return jobsMap.get(makeKey(projectId, kind));
}

export function cancelBackgroundJob(projectId: string, kind: BackgroundJobKind): void {
  const key = makeKey(projectId, kind);
  const ctrl = controllersMap.get(key);
  if (ctrl) {
    ctrl.abort();
    if (['fine_write', 'library', 'full_analyze'].includes(jobsMap.get(key)?.kind ?? '')) {
      updateTask(key, { stage: '正在停止…' });
      return;
    }
    controllersMap.delete(key);
  }
  metaMap.delete(key);
  const existing = jobsMap.get(key);
  if (existing && existing.running) {
    jobsMap.set(key, { ...existing, running: false, stage: '', streamPreview: '' });
    emit();
  }
}

export function clearJobMessage(projectId: string, kind: BackgroundJobKind): void {
  const key = makeKey(projectId, kind);
  const existing = jobsMap.get(key);
  if (existing) {
    jobsMap.set(key, { ...existing, error: null, banner: null });
    emit();
  }
}

/**
 * 通用任务注册表 API：供任意后台任务（包括非项目级任务，projectId 用空字符串）接入。
 */
export function beginTask(input: {
  key: string;
  kind: BackgroundJobKind;
  chapterId?: string;
  projectId?: string;
  projectTitle: string;
  label?: string;
  controller: AbortController;
  onView?: () => void;
  onResume?: () => void;
}): void {
  const { key, kind, projectTitle, label, controller, onView, onResume } = input;
  if (jobsMap.get(key)?.running) throw Error(`任务 ${key} 正在运行中`);
  const projectId = input.projectId ?? '';
  controllersMap.set(key, controller);
  if (onView || onResume) {
    metaMap.set(key, { view: onView, resume: onResume });
  } else {
    metaMap.delete(key);
  }
  const next: BackgroundJobState = {
    key,
    projectId,
    projectTitle,
    kind,
    chapterId: input.chapterId,
    running: true,
    stage: '',
    streamPreview: '',
    error: null,
    banner: null,
    startedAt: Date.now(),
  };
  if (label !== undefined) next.label = label;
  jobsMap.set(key, next);
  void window.inkforge?.writeDiagnosticLog('info', 'job', `${kind} started`, {
    projectId,
  });
  emit();
}

export function updateTask(
  key: string,
  patch: Partial<Pick<BackgroundJobState, 'stage' | 'streamPreview' | 'progress' | 'label'>>
): void {
  const existing = jobsMap.get(key);
  if (!existing) return;
  jobsMap.set(key, { ...existing, ...patch });
  emit();
}

export function endTask(
  key: string,
  result: { error?: string | null; banner?: string | null } = {}
): void {
  const existing = jobsMap.get(key);
  controllersMap.delete(key);
  // 出错时保留 meta（含 onResume），供任务中心提供「继续任务」；正常结束才清理
  if (!result.error) metaMap.delete(key);
  if (!existing) return;
  const next: BackgroundJobState = {
    ...existing,
    running: false,
    stage: '',
    streamPreview: '',
    endedAt: Date.now(),
    error: result.error ?? null,
    banner: result.banner ?? null,
    attention: Boolean(result.error),
  };
  jobsMap.set(key, next);
  if (next.error) {
    void window.inkforge?.writeDiagnosticLog('error', 'job', `${existing.kind} error`, {
      projectId: existing.projectId,
      error: next.error,
    });
  } else if (next.banner) {
    void window.inkforge?.writeDiagnosticLog('info', 'job', `${existing.kind} completed`, {
      projectId: existing.projectId,
      banner: next.banner,
    });
  }
  emit();
}

export function cancelTask(key: string): void {
  const ctrl = controllersMap.get(key);
  if (ctrl) {
    ctrl.abort();
    if (['fine_write', 'library', 'full_analyze'].includes(jobsMap.get(key)?.kind ?? '')) {
      updateTask(key, { stage: '正在停止…' });
      return;
    }
    controllersMap.delete(key);
  }
  metaMap.delete(key);
  const existing = jobsMap.get(key);
  if (existing && existing.running) {
    jobsMap.set(key, { ...existing, running: false, stage: '', streamPreview: '' });
    emit();
  }
}

export function isTaskRunning(key: string): boolean {
  return jobsMap.get(key)?.running === true;
}

export function getRunningTaskCount(): number {
  let count = 0;
  for (const job of jobsMap.values()) {
    if (job.running) count += 1;
  }
  return count;
}

export function releaseTask(key: string): void {
  controllersMap.delete(key);
  metaMap.delete(key);
  if (jobsMap.delete(key)) emit();
}

export function getTaskMeta(key: string): TaskMeta | undefined {
  return metaMap.get(key);
}

export function acknowledgeTask(key: string): void {
  const existing = jobsMap.get(key);
  if (!existing) return;
  const next: BackgroundJobState = { ...existing, attention: false };
  if (existing.projectId) {
    next.error = null;
    next.banner = null;
  }
  jobsMap.set(key, next);
  emit();
}

export function dismissTask(key: string): void {
  const existing = jobsMap.get(key);
  if (!existing || existing.running) return;
  releaseTask(key);
}

function isFatalApiError(message: string): boolean {
  return /\(401\)|\(402\)|\(403\)|\(404\)|鉴权失败|余额不足|访问被拒绝|接口或模型不存在|未填写 Model ID|网络连接失败|无法连接到本地服务/.test(
    message
  );
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * 1. Extract macro Story Arcs (auto-batched across 1..latestChapterNum so long books never truncate at Ch 30,
 *    with automatic safe-mode fallback if raw prose hits cloud filtering).
 */
export async function startStoryArcsJob(params: {
  project: ProjectData;
  profileId?: string;
  applyPatch: ProjectPatchApplier;
}): Promise<void> {
  const { project, profileId, applyPatch } = params;
  const key = makeKey(project.id, 'story_arcs');
  if (jobsMap.get(key)?.running) return;

  const controller = new AbortController();
  controllersMap.set(key, controller);
  upsertJob(project.id, project.title, 'story_arcs', {
    running: true,
    stage: '正在提炼全书宏观剧情事件节点（切页/切书不会中断）…',
    error: null,
    banner: null,
    startedAt: Date.now(),
  });

  let snapshotId: string | undefined;
  try {
    snapshotId = (await window.inkforge?.createProfileSnapshot(profileId))?.snapshotId;
    const latestNum = Math.max(1, detectProjectLatestChapterNumber(project));
    // Split into clean 25-chapter windows when > 28 chapters so the model never truncates at Ch 30!
    const ranges: Array<{ start: number; end: number }> = [];
    if (latestNum > 28) {
      const step = 24;
      for (let s = 1; s <= latestNum; s += step) {
        ranges.push({ start: s, end: Math.min(latestNum, s + step - 1) });
      }
    } else {
      ranges.push({ start: 1, end: latestNum });
    }

    const collected: FullBookSynthesis['storyArcs'] = [];

    for (let i = 0; i < ranges.length; i++) {
      if (controller.signal.aborted) return;
      const r = ranges[i];
      upsertJob(project.id, project.title, 'story_arcs', {
        stage:
          ranges.length > 1
            ? `正在提炼第 ${r.start}~${r.end} 章事件脉络（第 ${i + 1}/${ranges.length} 批，后台持续运行）…`
            : `正在提炼第 1~${latestNum} 章宏观事件脉络…`,
      });

      let raw = '';
      let lastBatchErr: string | null = null;
      try {
        const res = await runAiStreamOnce({
          profileId,
          profileSnapshotId: snapshotId,
          messages: buildStoryArcsExtractMessages(project, {
            startChapter: r.start,
            endChapter: r.end,
            safeMode: false,
          }),
          temperature: 0.3,
          maxTokens: 6144,
          signal: controller.signal,
        });
        if (res.aborted) return;
        raw = res.content;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        lastBatchErr = msg;
        if (isFatalApiError(msg)) {
          upsertJob(project.id, project.title, 'story_arcs', { error: msg });
          return;
        }
        raw = '';
      }

      let batchArcs = parseStoryArcsOutput(raw);

      // Automatic safe-mode retry (titles + storyBrief only, no raw body excerpts)
      if (batchArcs.length === 0 && !controller.signal.aborted) {
        upsertJob(project.id, project.title, 'story_arcs', {
          stage: `第 ${r.start}~${r.end} 章尝试纯净提炼模式重试中…`,
        });
        try {
          const retryRes = await runAiStreamOnce({
            profileId,
            profileSnapshotId: snapshotId,
            messages: buildStoryArcsExtractMessages(project, {
              startChapter: r.start,
              endChapter: r.end,
              safeMode: true,
            }),
            temperature: 0.3,
            maxTokens: 6144,
            signal: controller.signal,
          });
          if (retryRes.aborted) return;
          batchArcs = parseStoryArcsOutput(retryRes.content);
        } catch (err) {
          lastBatchErr = err instanceof Error ? err.message : String(err);
        }
      }

      if (batchArcs.length === 0 && lastBatchErr && collected.length === 0 && i === ranges.length - 1) {
        upsertJob(project.id, project.title, 'story_arcs', { error: lastBatchErr });
        return;
      }

      collected.push(...batchArcs);
    }

    if (controller.signal.aborted) return;
    if (collected.length === 0) {
      upsertJob(project.id, project.title, 'story_arcs', {
        error: '模型未能返回剧情事件节点，请检查模型配置或切换 DeepSeek-chat 后重试。',
      });
      return;
    }

    await applyPatch(
      project.id,
      (prev) => ({
        ...prev,
        storyArcs: mergeStoryArcs([], collected, true),
      }),
      `《${project.title}》前文脉络已更新：共 ${collected.length} 个宏观事件节点（覆盖至第 ${latestNum} 章）`
    );

    upsertJob(project.id, project.title, 'story_arcs', {
      banner: `已提炼 ${collected.length} 个宏观事件节点（覆盖第 1~${latestNum} 章）`,
    });
  } catch (err) {
    if (!controller.signal.aborted) {
      upsertJob(project.id, project.title, 'story_arcs', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  } finally {
    if (snapshotId) await window.inkforge?.releaseProfileSnapshot(snapshotId).catch(() => undefined);
    controllersMap.delete(key);
    upsertJob(project.id, project.title, 'story_arcs', { running: false, stage: '' });
  }
}

/**
 * 2. Extract / Deep-Expand Dynamic Character Relations (detached from view & active book).
 */
export async function startCharacterRelationsJob(params: {
  project: ProjectData;
  profileId?: string;
  expandMissing?: boolean;
  applyPatch: ProjectPatchApplier;
}): Promise<void> {
  const { project, profileId, expandMissing = false, applyPatch } = params;
  const key = makeKey(project.id, 'relations');
  if (jobsMap.get(key)?.running) return;

  const controller = new AbortController();
  controllersMap.set(key, controller);
  upsertJob(project.id, project.title, 'relations', {
    running: true,
    stage: expandMissing
      ? '正在深度补全更多人物与配角关系网（切页/切书不会中断）…'
      : '正在结合全书人物与最新剧情提炼动态关系网（切页/切书不会中断）…',
    error: null,
    banner: null,
    startedAt: Date.now(),
  });

  let snapshotId: string | undefined;
  try {
    snapshotId = (await window.inkforge?.createProfileSnapshot(profileId))?.snapshotId;
    let raw = '';
    let lastErr: string | null = null;
    try {
      const res = await runAiStreamOnce({
        profileId,
        profileSnapshotId: snapshotId,
        messages: buildCharacterRelationsMessages(project, {
          expandMissing,
          safeMode: false,
        }),
        temperature: 0.35,
        maxTokens: 6144,
        signal: controller.signal,
      });
      if (res.aborted) return;
      raw = res.content;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      lastErr = msg;
      if (isFatalApiError(msg)) {
        upsertJob(project.id, project.title, 'relations', { error: msg });
        return;
      }
      raw = '';
    }

    let parsed = parseCharacterRelationsOutput(raw);

    if (parsed.length === 0 && !controller.signal.aborted) {
      upsertJob(project.id, project.title, 'relations', {
        stage: '自动切换纯净摘要模式重试提炼关系网…',
      });
      try {
        const retryRes = await runAiStreamOnce({
          profileId,
          profileSnapshotId: snapshotId,
          messages: buildCharacterRelationsMessages(project, {
            expandMissing,
            safeMode: true,
          }),
          temperature: 0.35,
          maxTokens: 6144,
          signal: controller.signal,
        });
        if (retryRes.aborted) return;
        parsed = parseCharacterRelationsOutput(retryRes.content);
      } catch (err) {
        lastErr = err instanceof Error ? err.message : String(err);
      }
    }

    if (controller.signal.aborted) return;
    if (parsed.length === 0) {
      upsertJob(project.id, project.title, 'relations', {
        error: lastErr || '模型未能提炼出人物关系网，请先拆读原文或确认已有人物设定后再试。',
      });
      return;
    }

    let totalCount = parsed.length;
    await applyPatch(
      project.id,
      (prev) => {
        const merged = mergeCharacterRelations(prev.relations ?? [], parsed);
        totalCount = merged.length;
        return { ...prev, relations: merged };
      },
      `《${project.title}》动态角色关系网已更新（共 ${totalCount} 条关系连线）`
    );

    upsertJob(project.id, project.title, 'relations', {
      banner: `已同步 ${totalCount} 条动态人物关系连线`,
    });
  } catch (err) {
    if (!controller.signal.aborted) {
      upsertJob(project.id, project.title, 'relations', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  } finally {
    if (snapshotId) await window.inkforge?.releaseProfileSnapshot(snapshotId).catch(() => undefined);
    controllersMap.delete(key);
    upsertJob(project.id, project.title, 'relations', { running: false, stage: '' });
  }
}

/**
 * 3. Extract / Update Character State Timeline (detached from view & active book).
 */
export async function startStateTimelineJob(params: {
  project: ProjectData;
  profileId?: string;
  applyPatch: ProjectPatchApplier;
}): Promise<void> {
  const { project, profileId, applyPatch } = params;
  const key = makeKey(project.id, 'state_timeline');
  if (jobsMap.get(key)?.running) return;

  const controller = new AbortController();
  controllersMap.set(key, controller);
  upsertJob(project.id, project.title, 'state_timeline', {
    running: true,
    stage: '正在追踪核心人物的位置、状态、持有物与阶段目标（后台运行）…',
    error: null,
    banner: null,
    startedAt: Date.now(),
  });

  let snapshotId: string | undefined;
  try {
    snapshotId = (await window.inkforge?.createProfileSnapshot(profileId))?.snapshotId;
    let raw = '';
    let lastErr: string | null = null;
    try {
      const res = await runAiStreamOnce({
        profileId,
        profileSnapshotId: snapshotId,
        messages: buildStateTimelineMessages(project, false),
        temperature: 0.3,
        maxTokens: 6144,
        signal: controller.signal,
      });
      if (res.aborted) return;
      raw = res.content;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      lastErr = msg;
      if (isFatalApiError(msg)) {
        upsertJob(project.id, project.title, 'state_timeline', { error: msg });
        return;
      }
      raw = '';
    }

    let parsed = parseStateTimelineOutput(raw);

    if (parsed.length === 0 && !controller.signal.aborted) {
      upsertJob(project.id, project.title, 'state_timeline', {
        stage: '切换纯净模式重试提炼角色状态时间轴…',
      });
      try {
        const retryRes = await runAiStreamOnce({
          profileId,
          profileSnapshotId: snapshotId,
          messages: buildStateTimelineMessages(project, true),
          temperature: 0.3,
          maxTokens: 6144,
          signal: controller.signal,
        });
        if (retryRes.aborted) return;
        parsed = parseStateTimelineOutput(retryRes.content);
      } catch (err) {
        lastErr = err instanceof Error ? err.message : String(err);
      }
    }

    if (controller.signal.aborted) return;
    if (parsed.length === 0) {
      upsertJob(project.id, project.title, 'state_timeline', {
        error: lastErr || '模型未能返回结构化角色状态时间轴，请稍后重试。',
      });
      return;
    }

    let totalCount = parsed.length;
    await applyPatch(
      project.id,
      (prev) => {
        const merged = mergeStateTimeline(prev.stateTimeline ?? [], parsed, false);
        totalCount = merged.length;
        return { ...prev, stateTimeline: merged };
      },
      `《${project.title}》角色状态时间轴已更新（共 ${totalCount} 个状态里程碑）`
    );

    upsertJob(project.id, project.title, 'state_timeline', {
      banner: `已更新 ${totalCount} 条角色状态时间轴记录`,
    });
  } catch (err) {
    if (!controller.signal.aborted) {
      upsertJob(project.id, project.title, 'state_timeline', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  } finally {
    if (snapshotId) await window.inkforge?.releaseProfileSnapshot(snapshotId).catch(() => undefined);
    controllersMap.delete(key);
    upsertJob(project.id, project.title, 'state_timeline', { running: false, stage: '' });
  }
}

/**
 * 4. Full-Book Analysis Job (detached so switching tabs or books never aborts long 16-chunk reads!).
 */
export async function startFullAnalyzeJob(params: {
  project: ProjectData;
  sourceMode: 'ref' | 'all_chapters';
  concurrency?: 1 | 2;
  activeRefId?: string;
  profileId?: string;
  applyPatch: ProjectPatchApplier;
}): Promise<void> {
  const { project, sourceMode, activeRefId, profileId, applyPatch } = params;
  const key = makeKey(project.id, 'full_analyze');
  if (jobsMap.get(key)?.running) return;

  const activeRef =
    project.references.find((r) => r.id === activeRefId) ?? project.references[0] ?? null;
  let combinedTitle = project.title;
  let combinedText = '';
  let targetRefId = activeRef?.id ?? 'project-chapters';

  if (sourceMode === 'ref' && activeRef) {
    combinedTitle = activeRef.title;
    combinedText = activeRef.content.trim();
    targetRefId = activeRef.id;
  } else {
    combinedText = project.chapters
      .map((c) => `${c.title}\n${c.content}`)
      .join('\n\n')
      .trim();
  }

  if (combinedText.length < 30) {
    upsertJob(project.id, project.title, 'full_analyze', {
      error: '文本内容过短（少于 30 字），请先导入或粘贴原文。',
    });
    return;
  }

  const controller = new AbortController();
  controllersMap.set(key, controller);
  upsertJob(project.id, project.title, 'full_analyze', {
    running: true,
    stage: '正在计算拆读范围…', progress: undefined,
    error: null,
    banner: null,
    startedAt: Date.now(),
  });

  let snapshotId: string | undefined;
  try {
    snapshotId = (await window.inkforge?.createProfileSnapshot(profileId))?.snapshotId;
    const latestChapterNum = detectProjectLatestChapterNumber(project);
    const detectedNum = Math.max(detectMaxChapterNumberInText(combinedText), latestChapterNum);
    const chunks = splitBookIntoChunks(combinedText, 13500);
    const ordered: Array<ChunkDigest | undefined> = [];
    let filteredChunks = 0;
    let lastChunkError: string | null = null;
    let parallel = params.concurrency === 2;
    const started = Date.now();
    const coverage = chunks.reduce((n, c) => n + c.text.length, 0);
    const retries = new Set<number>();
    const readChunk = async (chunk: (typeof chunks)[number], retry = false) => {
      const runOneChunk = () =>
        runAiStreamOnce({
          profileId,
          profileSnapshotId: snapshotId,
          messages: buildChunkReadMessages(combinedTitle, chunk),
          temperature: 0.25,
          maxTokens: 3200,
          signal: controller.signal,
        });

      try {
        const res = await runOneChunk();
        if (res.aborted) return;
        if (!res.content.trim()) {
          filteredChunks += 1;
          lastChunkError =
            lastChunkError || '接口返回空内容（可能触发了云端敏感词静默拦截或模型输出为空）';
          return;
        }
        ordered[chunk.index] = parseChunkReadOutput(chunk.label, res.content);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        lastChunkError = msg;

        // Immediately abort & surface fatal auth / quota / model-not-found / network errors
        if (isFatalApiError(msg)) {
          controller.abort();
          upsertJob(project.id, project.title, 'full_analyze', {
            error: `拆读中断：${msg}（请先在右上角「模型配置」点击「测试连接」并点击「保存配置」）`,
          });
          return;
        }

        // 等在途请求全部结束后，再从主队列单路重试，避免在限流期继续发请求。
        if (!retry && /\b429\b|限流/.test(msg) && !controller.signal.aborted) {
          parallel = false;
          retries.add(chunk.index);
          return;
        }

        filteredChunks += 1;
      }
    };
    let next = 0;
    let done = 0;
    const worker = async (secondary: boolean) => {
      while (!controller.signal.aborted && !retries.size && next < chunks.length && (!secondary || parallel)) {
        const chunk = chunks[next++];
        upsertJob(project.id, project.title, 'full_analyze', {
          stage: `${parallel ? '双路' : '单路'}拆读 · 已完成 ${done}/${chunks.length} 段 · 取材约 ${coverage.toLocaleString()}/${combinedText.length.toLocaleString()} 字 · ${Math.round((Date.now() - started) / 1000)} 秒`,
          progress: { done, total: chunks.length + 1 },
        });
        await readChunk(chunk);
        if (!retries.has(chunk.index)) done++;
      }
    };
    await Promise.all([worker(false), worker(true)]);
    while (retries.size && !controller.signal.aborted) {
      upsertJob(project.id, project.title, 'full_analyze', {
        stage: '接口限流，等待 2 秒后单路重试…',
      });
      await sleepMs(2000);
      for (const index of retries) {
        if (controller.signal.aborted) return;
        await readChunk(chunks[index], true);
        done++;
      }
      retries.clear();
      await worker(false);
    }
    if (controller.signal.aborted) return;
    const digests = ordered.filter((d): d is ChunkDigest => !!d);
    if (digests.length === 0) {
      upsertJob(project.id, project.title, 'full_analyze', {
        error: lastChunkError
          ? `全书拆读未能获取有效结果，接口返回：${lastChunkError}。请检查「模型配置 → 测试连接 / 拉取模型」或切换其他模型后重试。`
          : '当前模型接口对原文全部返回空结果，建议在「模型配置」点击「拉取模型」并「测试连接」后重试。',
      });
      return;
    }

    upsertJob(project.id, project.title, 'full_analyze', {
      stage: '正在汇总故事简报、事件脉络、全量人物、关系网与伏笔…',
      progress: { done, total: chunks.length + 1 },
    });

    let synthContent = '';
    try {
      const synthRes = await runAiStreamOnce({
        profileId,
        profileSnapshotId: snapshotId,
        messages: buildBookSynthesisMessages(combinedTitle, digests, combinedText, detectedNum, true),
        temperature: 0.35,
        maxTokens: 6144,
        signal: controller.signal,
      });
      if (synthRes.aborted) return;
      synthContent = synthRes.content.trim();
    } catch {
      synthContent = '';
    }

    if (!synthContent && !controller.signal.aborted) {
      upsertJob(project.id, project.title, 'full_analyze', {
        stage: '首次汇总未返回结果，正在仅使用分段笔记重试…',
      });
      try {
        const retryRes = await runAiStreamOnce({
          profileId,
          profileSnapshotId: snapshotId,
          messages: buildBookSynthesisMessages(combinedTitle, digests, '', detectedNum, false),
          temperature: 0.35,
          maxTokens: 6144,
          signal: controller.signal,
        });
        if (retryRes.aborted) return;
        synthContent = retryRes.content.trim();
      } catch {
        synthContent = '';
      }
    }

    const synthesis = parseBookSynthesisOutput(synthContent, detectedNum, digests, combinedText);
    const now = new Date().toISOString();
    const filterNote =
      filteredChunks > 0 ? `（其中 ${filteredChunks} 段未获取结果，已跳过）` : '';

    await applyPatch(
      project.id,
      (prev) => {
        const { nextLore } = mergeExtractedLore(prev.lore, synthesis, targetRefId, combinedTitle);
        const { nextForeshadows } = mergeExtractedForeshadows(prev.foreshadows, synthesis);
        const nextArcs =
          synthesis.storyArcs.length > 0
            ? mergeStoryArcs(prev.storyArcs ?? [], synthesis.storyArcs, true)
            : prev.storyArcs ?? [];
        const nextRelations =
          synthesis.relations.length > 0
            ? mergeCharacterRelations(prev.relations ?? [], synthesis.relations)
            : prev.relations ?? [];
        const nextBrief = buildStoryBriefObject(synthesis);

        return {
          ...prev,
          storyBrief: nextBrief,
          storyArcs: nextArcs,
          relations: nextRelations,
          references: prev.references.map((r) =>
            r.id === targetRefId
              ? {
                  ...r,
                  analysis: {
                    styleNotes: synthesis.styleNotes,
                    summary: synthesis.summary,
                    extractedAt: now,
                  },
                  updatedAt: now,
                }
              : r
          ),
          lore: nextLore,
          foreshadows: nextForeshadows,
        };
      },
      `《${project.title}》全书拆读完成：${synthesis.characters.length} 位人物、${synthesis.storyArcs.length} 个事件节点、${synthesis.foreshadows.length} 条伏笔（可前往「大纲」按需规划后续章节）`
    );

    upsertJob(project.id, project.title, 'full_analyze', {
      banner: `已同步 ${synthesis.characters.length} 位人物、${synthesis.worldRules.length} 条设定、${synthesis.storyArcs.length} 个事件脉络节点与 ${synthesis.foreshadows.length} 条伏笔（不自动硬塞大纲，可在「大纲」页按需规划）。${filterNote}`,
    });
  } catch (err) {
    if (!controller.signal.aborted) {
      upsertJob(project.id, project.title, 'full_analyze', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  } finally {
    if (snapshotId) await window.inkforge?.releaseProfileSnapshot(snapshotId).catch(() => undefined);
    controllersMap.delete(key);
    upsertJob(project.id, project.title, 'full_analyze', { running: false, stage: '', progress: undefined });
  }
}

/**
 * 5. Outline Planning Job (detached from view & active book).
 */
export async function startOutlinePlanJob(params: {
  project: ProjectData;
  startNum: number;
  beatCount: number;
  authorDirection: string;
  mode?: 'append' | 'replace_pending';
  extraGuidance?: string;
  profileId?: string;
  applyPatch: ProjectPatchApplier;
}): Promise<void> {
  const {
    project,
    startNum,
    beatCount,
    authorDirection,
    mode = 'append',
    extraGuidance,
    profileId,
    applyPatch,
  } = params;
  const key = makeKey(project.id, 'outline_plan');
  if (jobsMap.get(key)?.running) return;

  const controller = new AbortController();
  controllersMap.set(key, controller);
  const dirSnippet = authorDirection.trim().slice(0, 26);
  const dirLabel = dirSnippet ? `（按指令「${dirSnippet}${authorDirection.trim().length > 26 ? '…' : ''}」）` : '';
  upsertJob(project.id, project.title, 'outline_plan', {
    running: true,
    stage:
      mode === 'replace_pending'
        ? `正在重写第 ${startNum} ~ ${startNum + beatCount - 1} 章待写大纲${dirLabel}…`
        : `正在规划第 ${startNum} ~ ${startNum + beatCount - 1} 章后续大纲${dirLabel}…`,
    streamPreview: '',
    error: null,
    banner: null,
    startedAt: Date.now(),
  });

  let snapshotId: string | undefined;
  try {
    snapshotId = (await window.inkforge?.createProfileSnapshot(profileId))?.snapshotId;
    let lastPreviewEmit = 0;
    const res = await runAiStreamOnce({
      profileId,
      profileSnapshotId: snapshotId,
      messages: buildOutlinePlanMessages(
        project,
        startNum,
        beatCount,
        authorDirection,
        mode,
        extraGuidance
      ),
      temperature: 0.65,
      maxTokens: 4096,
      signal: controller.signal,
      onChunk: (acc) => {
        const now = Date.now();
        if (now - lastPreviewEmit < 180) return;
        lastPreviewEmit = now;
        upsertJob(project.id, project.title, 'outline_plan', {
          streamPreview: acc.slice(-360),
        });
      },
    });
    if (res.aborted) return;

    const incoming = parseOutlinePlanOutput(res.content, startNum).slice(0, beatCount);
    if (incoming.length === 0) {
      upsertJob(project.id, project.title, 'outline_plan', {
        error: '本次模型返回为空，请检查模型配置或稍后重试。',
      });
      return;
    }

    await applyPatch(
      project.id,
      (prev) => ({
        ...prev,
        outline: mergeOutlineBeats(prev.outline, incoming, {
          replacePending: mode === 'replace_pending',
        }),
      }),
      mode === 'replace_pending'
        ? `《${project.title}》已重写第 ${startNum} ~ ${startNum + incoming.length - 1} 章待写大纲`
        : `《${project.title}》已生成第 ${startNum} ~ ${startNum + incoming.length - 1} 章后续大纲`
    );
  } catch (err) {
    if (!controller.signal.aborted) {
      upsertJob(project.id, project.title, 'outline_plan', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  } finally {
    if (snapshotId) await window.inkforge?.releaseProfileSnapshot(snapshotId).catch(() => undefined);
    controllersMap.delete(key);
    upsertJob(project.id, project.title, 'outline_plan', {
      running: false,
      stage: '',
      streamPreview: '',
    });
  }
}
