import { useMemo, useEffect, useState, useSyncExternalStore } from 'react';
import {
  ArrowRight,
  BookMarked,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Circle,
  Compass,
  Edit3,
  FileUp,
  GitBranch,
  ListChecks,
  Loader2,
  Maximize2,
  Play,
  Plus,
  RefreshCw,
  Scissors,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import type { AiSettings } from '../types/ai';
import {
  type GuidanceRule,
  type OutlineBeat,
  type ProjectData,
  type ReferenceText,
  type StoryArcNode,
  type StoryBrief,
} from '../types/models';
import {
  cancelBackgroundJob,
  getBackgroundJobsSnapshot,
  startFullAnalyzeJob,
  startOutlinePlanJob,
  startStoryArcsJob,
  subscribeBackgroundJobs,
  type ProjectPatchApplier,
} from '../utils/backgroundJobs';
import {
  buildStoryBriefObject,
  detectMaxChapterNumberInText,
  detectProjectLatestChapterNumber,
  splitTextIntoChapters,
} from '../utils/bookAnalyzer';
import { resolveTaskProfileId } from '../utils/taskProfiles';
import { AiCalibrationBox } from './AiCalibrationBox';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { ModalDialog } from './ModalDialog';
import { PlotFlowView } from './PlotFlowView';

interface BookOutlineHubProps {
  jobRequest?: Pick<import('../utils/backgroundJobs').BackgroundJobState, 'kind'> | null;
  project: ProjectData;
  activeChapterId?: string;
  aiSettings: AiSettings;
  onAddReference: (title: string, content: string, sourceFileName?: string) => void;
  onUpdateReference: (id: string, patch: Partial<ReferenceText>) => void;
  onDeleteReference: (id: string) => void;
  onImportReferenceFile: () => Promise<void>;
  onSplitImportChapters: (
    chapters: Array<{ title: string; content: string }>,
    sourceTitle: string
  ) => void;
  onUpdateStoryBrief: (patch: Partial<StoryBrief>) => void;
  onUpdateOutline: (nextOutline: OutlineBeat[]) => void;
  onUpdateStoryArcs: (nextArcs: StoryArcNode[]) => void;
  onUpdateGuidanceRules: (next: GuidanceRule[]) => void;
  onApplyBackgroundPatch: ProjectPatchApplier;
  onApplyCalibratedProject: (nextProject: ProjectData, explanation: string) => void;
  onWriteFromBeat: (beat: OutlineBeat) => void;
  onSelectChapter: (chapterId: string) => void;
  onJumpToWorldHub: () => void;
  onJumpToBeatsOutline?: () => void;
  onShowToast: (msg: string) => void;
}

const LARGE_TEXT_THRESHOLD = 6000;

export function BookOutlineHub({
  jobRequest,
  project,
  activeChapterId,
  aiSettings,
  onAddReference,
  onUpdateReference,
  onDeleteReference,
  onImportReferenceFile,
  onSplitImportChapters,
  onUpdateStoryBrief,
  onUpdateOutline,
  onUpdateStoryArcs,
  onUpdateGuidanceRules,
  onApplyBackgroundPatch,
  onApplyCalibratedProject,
  onWriteFromBeat,
  onSelectChapter,
  onJumpToWorldHub,
  onJumpToBeatsOutline,
  onShowToast,
}: BookOutlineHubProps) {
  const [subView, setSubView] = useState<'outline' | 'brief' | 'source' | 'flow' | 'guidance'>(
    project.outline.length > 0 ? 'outline' : project.storyBrief ? 'brief' : 'source'
  );
  useEffect(() => {
    if (jobRequest?.kind === 'story_arcs') setSubView('flow');
    if (jobRequest?.kind === 'full_analyze') setSubView('brief');
    if (jobRequest?.kind === 'outline_plan') setSubView('outline');
  }, [jobRequest]);
  const [selectedRefId, setSelectedRefId] = useState<string | null>(
    project.references[0]?.id ?? null
  );
  const [addingManual, setAddingManual] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftContent, setDraftContent] = useState('');
  const [editingLargeRefId, setEditingLargeRefId] = useState<string | null>(null);
  const [sourceModalOpen, setSourceModalOpen] = useState(false);
  const [briefModalOpen, setBriefModalOpen] = useState(false);
  const [outlineModalOpen, setOutlineModalOpen] = useState(false);
  const [flowModalOpen, setFlowModalOpen] = useState(false);

  const [authorDirection, setAuthorDirection] = useState('');
  const [beatCount, setBeatCount] = useState(3);
  const [showWrittenArchive, setShowWrittenArchive] = useState(false);

  // Subscribe to global detached background jobs (survives tab switches, modal closes, and book switches!)
  const allJobs = useSyncExternalStore(subscribeBackgroundJobs, getBackgroundJobsSnapshot);
  const analyzeJob = allJobs.find(
    (j) => j.projectId === project.id && j.kind === 'full_analyze'
  );
  const outlineJob = allJobs.find(
    (j) => j.projectId === project.id && j.kind === 'outline_plan'
  );
  const arcsJob = allJobs.find(
    (j) => j.projectId === project.id && j.kind === 'story_arcs'
  );

  const analyzing = Boolean(analyzeJob?.running);
  const analyzeStage = analyzeJob?.stage ?? '';
  const analyzeError = analyzeJob?.error ?? null;
  const lastSyncBanner = analyzeJob?.banner ?? null;

  const planningOutline = Boolean(outlineJob?.running);
  const outlineStreamPreview = outlineJob?.streamPreview ?? '';
  const outlineError = outlineJob?.error ?? null;

  const extractingArcs = Boolean(arcsJob?.running);
  const extractArcsStage = arcsJob?.stage ?? '';
  const extractArcsError = arcsJob?.error ?? null;

  const activeRef =
    project.references.find((r) => r.id === selectedRefId) ?? project.references[0] ?? null;

  const refStatsMap = useMemo(() => {
    const map = new Map<string, { charLen: number; maxChapter: number }>();
    for (const ref of project.references) {
      map.set(ref.id, {
        charLen: ref.content.length,
        maxChapter: detectMaxChapterNumberInText(ref.content),
      });
    }
    return map;
  }, [project.references]);

  const latestChapterNum = useMemo(
    () => detectProjectLatestChapterNumber(project),
    [project]
  );

  const highestOutlineNum = useMemo(
    () => project.outline.reduce((max, b) => Math.max(max, b.chapterNum), latestChapterNum),
    [project.outline, latestChapterNum]
  );

  const defaultAnalysisFallback =
    aiSettings.analysisProfileId ?? aiSettings.activeProfileId ?? undefined;
  const extractProfileId =
    resolveTaskProfileId(aiSettings, 'extract', defaultAnalysisFallback) ?? undefined;
  const planningProfileId =
    resolveTaskProfileId(aiSettings, 'planning', defaultAnalysisFallback) ?? undefined;

  const handleSaveManualRef = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftTitle.trim() && !draftContent.trim()) return;
    onAddReference(
      draftTitle.trim() || `参考原文 ${project.references.length + 1}`,
      draftContent
    );
    setDraftTitle('');
    setDraftContent('');
    setAddingManual(false);
  };

  const [parallelRead, setParallelRead] = useState(false);
  const handleFullBookAnalyze = (sourceMode: 'ref' | 'all_chapters') => {
    void startFullAnalyzeJob({
      concurrency: parallelRead ? 2 : 1,
      project,
      sourceMode,
      activeRefId: activeRef?.id,
      profileId: extractProfileId,
      applyPatch: onApplyBackgroundPatch,
    });
  };

  const handleGenerateOutline = (mode: 'append' | 'replace_pending', e?: React.FormEvent) => {
    e?.preventDefault();
    const startNum =
      mode === 'replace_pending'
        ? latestChapterNum + 1
        : Math.max(latestChapterNum, highestOutlineNum) + 1;
    // Keep authorDirection visible in the input box so the user knows their exact instruction is being applied
    void startOutlinePlanJob({
      project,
      startNum,
      beatCount,
      authorDirection,
      mode,
      profileId: planningProfileId,
      applyPatch: onApplyBackgroundPatch,
    });
  };

  const handleClearPendingOutline = () => {
    const writtenOnly = project.outline.filter((b) => b.status === 'written');
    onUpdateOutline(writtenOnly);
    onShowToast('已清空所有待写大纲（已写完归档保留）');
  };

  const handleClearWrittenArchive = () => {
    const pendingOnly = project.outline.filter((b) => b.status !== 'written');
    onUpdateOutline(pendingOnly);
    setShowWrittenArchive(false);
    onShowToast('已清理所有已写完大纲归档');
  };

  const handleExtractArcs = () => {
    void startStoryArcsJob({
      project,
      profileId: extractProfileId,
      applyPatch: onApplyBackgroundPatch,
    });
  };

  const handleAddBlankBeat = () => {
    const nextNum = highestOutlineNum + 1;
    const now = new Date().toISOString();
    const beat: OutlineBeat = {
      id: `beat-${Date.now().toString(36)}`,
      chapterNum: nextNum,
      title: `第 ${nextNum} 章`,
      goal: '',
      status: 'pending',
      updatedAt: now,
    };
    onUpdateOutline([...project.outline, beat]);
  };

  const handleUpdateBeat = (id: string, patch: Partial<OutlineBeat>) => {
    const now = new Date().toISOString();
    onUpdateOutline(
      project.outline.map((b) => (b.id === id ? { ...b, ...patch, updatedAt: now } : b))
    );
  };

  const handleDeleteBeat = (id: string) => {
    onUpdateOutline(project.outline.filter((b) => b.id !== id));
  };

  const handleSplitRefToChapters = (ref: ReferenceText) => {
    const parts = splitTextIntoChapters(ref.content);
    if (parts.length < 2) {
      onShowToast('未识别出多个「第X章」标题，请检查原文格式或直接使用全书拆读');
      return;
    }
    onSplitImportChapters(parts, ref.title);
  };

  const pendingOutlineBeats = useMemo(
    () => project.outline.filter((b) => b.status !== 'written'),
    [project.outline]
  );
  const writtenOutlineBeats = useMemo(
    () => project.outline.filter((b) => b.status === 'written'),
    [project.outline]
  );
  const pendingBeats = pendingOutlineBeats.length;
  const activeRefIsLarge = Boolean(
    activeRef &&
      activeRef.content.length > LARGE_TEXT_THRESHOLD &&
      editingLargeRefId !== activeRef.id
  );

  const renderOutlineWorkspace = (expanded: boolean) => (
    <div className={`outline-hub ${expanded ? 'outline-hub-expanded' : ''}`}>
      <div className="plot-flow-topbar">
        <div className="plot-flow-summary">
          <ListChecks size={13} />
          <span>
            待写 {pendingBeats} 章 · 最新进度第 {latestChapterNum} 章
          </span>
        </div>
        <div className="plot-flow-top-actions">
          {pendingBeats > 0 && (
            <button
              type="button"
              className="btn-ghost-sm"
              onClick={handleClearPendingOutline}
              title="清空所有待续写大纲（不影响已写完的记录）"
            >
              <Trash2 size={11} />
              <span>清空待写</span>
            </button>
          )}
          {!expanded && (
            <button
              type="button"
              className="btn-secondary-sm"
              onClick={() => setOutlineModalOpen(true)}
              title="打开大屏窗口编写与调整分章大纲"
            >
              <Maximize2 size={12} />
              <span>大屏编辑</span>
            </button>
          )}
        </div>
      </div>

      <form
        className="outline-gen-box"
        onSubmit={(e) =>
          handleGenerateOutline(pendingBeats > 0 ? 'replace_pending' : 'append', e)
        }
      >
        <AutoResizeTextarea
          className="textarea-input-sm outline-direction-input"
          minRows={expanded ? 3 : 2}
          maxHeight={expanded ? 220 : 140}
          expandTitle="大纲规划与修改要求"
          value={authorDirection}
          onChange={(e) => setAuthorDirection(e.target.value)}
          placeholder={
            pendingBeats > 0
              ? '输入你想要的修改方向或新剧情走向：点「重写待写大纲」会覆盖重做当前待写章，点「往后追加」则顺延新增…'
              : '【可选，留空也可直接规划】输入后续剧情方向（如：主角反杀跟踪者并查出幕后黑手）…'
          }
        />
        <div className="outline-gen-actions">
          <select
            className="mini-select"
            value={beatCount}
            onChange={(e) => setBeatCount(Number(e.target.value))}
            aria-label="规划章数"
          >
            <option value={3}>规划 3 章</option>
            <option value={5}>规划 5 章</option>
            <option value={8}>规划 8 章</option>
          </select>

          <button type="button" className="btn-ghost-sm" onClick={handleAddBlankBeat}>
            <Plus size={12} /> 手动加一章
          </button>

          {authorDirection.trim() && (
            <button
              type="button"
              className="btn-ghost-sm"
              onClick={() => setAuthorDirection('')}
              title="清空上方指令输入框"
            >
              清空指令
            </button>
          )}

          <div className="outline-gen-submit-group">
            {planningOutline ? (
              <button
                type="button"
                className="btn-danger-sm"
                onClick={() => cancelBackgroundJob(project.id, 'outline_plan')}
              >
                <Square size={11} /> 停止
              </button>
            ) : pendingBeats > 0 ? (
              <>
                <button
                  type="button"
                  className="btn-secondary-sm"
                  onClick={() => handleGenerateOutline('append')}
                  title={`保留现有待写大纲，从第 ${Math.max(latestChapterNum, highestOutlineNum) + 1} 章往后追加 ${beatCount} 章`}
                >
                  <Plus size={12} />
                  <span>往后追加</span>
                </button>
                <button
                  type="submit"
                  className="btn-primary-sm"
                  title={`覆盖重做当前所有待写大纲，从第 ${latestChapterNum + 1} 章重新规划 ${beatCount} 章`}
                >
                  <RefreshCw size={12} />
                  <span>重写待写大纲</span>
                </button>
              </>
            ) : (
              <button type="submit" className="btn-primary-sm">
                <Sparkles size={12} />
                <span>AI 规划大纲</span>
              </button>
            )}
          </div>
        </div>
      </form>

      {planningOutline && (
        <div className="analysis-progress-box">
          <div className="analysis-progress-head">
            <Loader2 size={13} className="spin" />
            <span>{outlineJob?.stage || `正在规划接下来 ${beatCount} 章分章大纲…`}</span>
          </div>
          {outlineStreamPreview && (
            <pre className="analysis-stream-log">{outlineStreamPreview}</pre>
          )}
        </div>
      )}

      {outlineError && <div className="inline-error">{outlineError}</div>}

      {pendingOutlineBeats.length === 0 ? (
        <div className="empty-box">
          <ListChecks size={22} />
          <p>{writtenOutlineBeats.length > 0 ? '当前待写大纲已全部写完' : '还没有后续分章大纲'}</p>
          <span>
            {writtenOutlineBeats.length > 0
              ? '已完成章节已自动折叠收纳在下方归档中，直接点击上方「AI 规划大纲」继续规划接下来的 3 章吧。'
              : '拆读完成后不再自动塞入粗糙大纲；需要续写规划时，直接在上方点「AI 规划大纲」（默认 3 章），或点右上角「大屏编辑」宽敞编排。'}
          </span>
        </div>
      ) : (
        <div className="beat-list">
          {pendingOutlineBeats.map((beat) => (
            <div key={beat.id} className="beat-card">
              <div className="beat-card-head">
                <button
                  type="button"
                  className="foreshadow-check-btn"
                  onClick={() => handleUpdateBeat(beat.id, { status: 'written' })}
                  title="标记为已写完（自动折叠收进下方归档）"
                >
                  <Circle size={14} />
                  <span className="beat-num-badge">第 {beat.chapterNum} 章</span>
                </button>

                <input
                  type="text"
                  className="beat-title-input"
                  value={beat.title}
                  onChange={(e) =>
                    handleUpdateBeat(beat.id, { title: e.target.value })
                  }
                  aria-label="章节大纲标题"
                />

                <button
                  type="button"
                  className="icon-btn-xs"
                  title="删除此章大纲"
                  onClick={() => handleDeleteBeat(beat.id)}
                >
                  <Trash2 size={12} />
                </button>
              </div>

              <AutoResizeTextarea
                className="textarea-input-sm beat-goal-input"
                minRows={expanded ? 4 : 3}
                maxHeight={expanded ? 320 : 220}
                expandTitle={`第 ${beat.chapterNum} 章大纲编辑`}
                expandHeaderValue={beat.title}
                expandHeaderPlaceholder={`第 ${beat.chapterNum} 章 章节标题…`}
                onExpandHeaderChange={(nextTitle) =>
                  handleUpdateBeat(beat.id, { title: nextTitle })
                }
                value={beat.goal}
                onChange={(e) =>
                  handleUpdateBeat(beat.id, { goal: e.target.value })
                }
                placeholder="本章剧情走向、核心冲突与收尾节奏…"
              />

              <div className="beat-card-footer">
                <span className="beat-status-text">待续写</span>
                <button
                  type="button"
                  className="btn-primary-sm"
                  onClick={() => {
                    if (expanded) setOutlineModalOpen(false);
                    onWriteFromBeat(beat);
                  }}
                >
                  <Play size={11} />
                  <span>按此大纲开写第 {beat.chapterNum} 章</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {writtenOutlineBeats.length > 0 && (
        <div className="written-archive-box">
          <div className="written-archive-head">
            <button
              type="button"
              className="written-archive-toggle"
              onClick={() => setShowWrittenArchive((v) => !v)}
              aria-expanded={showWrittenArchive}
            >
              {showWrittenArchive ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
              <CheckCircle2 size={13} className="resolved-icon" />
              <span>已写完大纲归档（{writtenOutlineBeats.length} 章，自动折叠）</span>
            </button>
            <button
              type="button"
              className="btn-ghost-sm"
              onClick={handleClearWrittenArchive}
              title="清理已写完的大纲记录（不影响已保存的正文章节）"
            >
              <Trash2 size={11} />
              <span>清理归档</span>
            </button>
          </div>

          {showWrittenArchive && (
            <div className="written-archive-list">
              {writtenOutlineBeats.map((beat) => (
                <div key={beat.id} className="written-archive-row">
                  <button
                    type="button"
                    className="foreshadow-check-btn"
                    onClick={() => handleUpdateBeat(beat.id, { status: 'pending' })}
                    title="点击移回待写列表"
                  >
                    <CheckCircle2 size={13} className="resolved-icon" />
                    <span className="beat-num-badge">第 {beat.chapterNum} 章</span>
                  </button>
                  <span className="written-archive-title" title={beat.goal}>
                    {beat.title}
                  </span>
                  <button
                    type="button"
                    className="icon-btn-xs"
                    title="删除此条归档"
                    onClick={() => handleDeleteBeat(beat.id)}
                  >
                    <Trash2 size={11} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="hub-panel">
      <div className={`subtab-bar ${onJumpToBeatsOutline ? 'subtab-3' : 'subtab-4'}`}>
        <button
          type="button"
          className={`subtab-btn ${subView === 'guidance' ? 'active' : ''}`}
          onClick={() => setSubView('guidance')}
        >
          <Sparkles size={12} />
          <span>创作指导 ({project.guidanceRules?.length ?? 0})</span>
        </button>
        <button
          type="button"
          className={`subtab-btn ${subView === 'source' ? 'active' : ''}`}
          onClick={() => setSubView('source')}
        >
          <BookMarked size={12} />
          <span>参考作品 ({project.references.length})</span>
          {analyzing && <span className="busy-pulse-dot" title="后台拆读中" />}
        </button>
        <button
          type="button"
          className={`subtab-btn ${subView === 'brief' ? 'active' : ''}`}
          onClick={() => setSubView('brief')}
        >
          <Compass size={12} />
          <span>全书简报</span>
        </button>
        {!onJumpToBeatsOutline && (
          <button
            type="button"
            className={`subtab-btn ${subView === 'outline' ? 'active' : ''}`}
            onClick={() => setSubView('outline')}
          >
            <ListChecks size={12} />
            <span>大纲 ({pendingBeats})</span>
            {planningOutline && <span className="busy-pulse-dot" title="后台规划大纲中" />}
          </button>
        )}
        <button
          type="button"
          className={`subtab-btn ${subView === 'flow' ? 'active' : ''}`}
          onClick={() => setSubView('flow')}
          title="以宏观事件 + 章节区间节点查看全书脉络与后续大纲"
        >
          <GitBranch size={12} />
          <span>剧情线</span>
          {extractingArcs && <span className="busy-pulse-dot" title="后台提炼脉络中" />}
        </button>
      </div>

      {analyzing && (
        <div className="analysis-progress-box">
          <div className="analysis-progress-head">
            <Loader2 size={13} className="spin" />
            <span>{analyzeStage || '正在拆读全书…'}</span>
          </div>
          <button
            type="button"
            className="btn-danger-sm"
            onClick={() => cancelBackgroundJob(project.id, 'full_analyze')}
          >
            <Square size={11} />
            <span>停止拆读</span>
          </button>
        </div>
      )}

      {analyzeError && <div className="inline-error">{analyzeError}</div>}

      {lastSyncBanner && (
        <div className="sync-success-banner">
          <span>{lastSyncBanner}</span>
          <button
            type="button"
            className="btn-ghost-sm sync-jump-btn"
            onClick={onJumpToWorldHub}
          >
            <span>查看设定与关系网</span>
            <ArrowRight size={12} />
          </button>
        </div>
      )}

      <div className="hub-scroll-area">
        <div className={`tab-keepalive-pane ${subView === 'guidance' ? 'is-visible' : ''}`}>
          <div className="ref-panel guidance-panel">
            {(project.guidanceRules?.length ?? 0) === 0 ? (
              <div className="empty-box">
                <Sparkles size={22} />
                <p>暂无创作指导规则。在「选材拆书」完成拆解后，可把技法应用到这本书。</p>
              </div>
            ) : (
              <div className="guidance-list">
                {(project.guidanceRules ?? []).map((rule) => (
                  <div key={rule.id} className="form-field guidance-card">
                    <div className="guidance-card-head">
                      <label className="check-chip">
                        <input
                          type="checkbox"
                          checked={rule.enabled}
                          onChange={(e) =>
                            onUpdateGuidanceRules(
                              (project.guidanceRules ?? []).map((r) =>
                                r.id === rule.id ? { ...r, enabled: e.target.checked } : r
                              )
                            )
                          }
                        />
                        <span>启用</span>
                      </label>
                      <strong>{rule.title}</strong>
                      <button
                        type="button"
                        className="icon-btn-xs"
                        title="删除规则"
                        onClick={() =>
                          onUpdateGuidanceRules(
                            (project.guidanceRules ?? []).filter((r) => r.id !== rule.id)
                          )
                        }
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                    <div className="guidance-card-meta">
                      {rule.sourceBook && <span>来源《{rule.sourceBook}》</span>}
                      <span>
                        {rule.scope === 'once'
                          ? '仅下一次生成'
                          : rule.scope === 'chapter'
                            ? '当前章节'
                            : '当前作品'}
                      </span>
                    </div>
                    <div className="guidance-card-techniques">
                      {rule.techniques.map((t) => (
                        <span key={t} className="guidance-chip">
                          {t}
                        </span>
                      ))}
                    </div>
                    <details>
                      <summary>查看规则内容</summary>
                      <article>{rule.content}</article>
                    </details>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className={`tab-keepalive-pane ${subView === 'source' ? 'is-visible' : ''}`}>
          <div className="ref-panel">
            <div className="ref-toolbar">
              <button
                type="button"
                className="btn-secondary-sm"
                onClick={onImportReferenceFile}
                title="导入原著 TXT / MD（自动识别 UTF-8 与 GBK）"
              >
                <FileUp size={13} />
                <span>导入原文</span>
              </button>
              <button
                type="button"
                className="btn-secondary-sm"
                onClick={() => setAddingManual((v) => !v)}
              >
                <Plus size={13} />
                <span>粘贴投喂</span>
              </button>
            </div>

            <label className="book-read-options">
              <input type="checkbox" disabled={analyzing} checked={parallelRead}
                onChange={e => setParallelRead(e.target.checked)} />
              双路并行拆读（限流后转单路）
            </label>
            <small className="book-read-note">长文最多取 16 段，保留开头和结尾并抽样中段。并行会同时发送两段，请确认接口支持。</small>
            {addingManual && (
              <form className="ref-add-form" onSubmit={handleSaveManualRef}>
                <input
                  type="text"
                  className="text-input-sm"
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  placeholder="原文标题（如：原著前40章）"
                />
                <AutoResizeTextarea
                  className="textarea-input-sm"
                  minRows={5}
                  maxHeight={220}
                  expandTitle="粘贴投喂参考原文"
                  value={draftContent}
                  onChange={(e) => setDraftContent(e.target.value)}
                  placeholder="粘贴要投喂的原文内容（支持多章长文本自动分块拆读）…"
                />
                <div className="ref-add-actions">
                  <button
                    type="button"
                    className="btn-ghost-sm"
                    onClick={() => setAddingManual(false)}
                  >
                    取消
                  </button>
                  <button type="submit" className="btn-primary-sm">
                    保存到本地
                  </button>
                </div>
              </form>
            )}

            {project.references.length === 0 ? (
              <div className="empty-box">
                <BookMarked size={22} />
                <p>投喂你想续写的原著或前文</p>
                <span>
                  支持导入几十章长文本，点击「一键全书拆读」即可自动生成故事简报、事件脉络、全量人物、关系网、伏笔（切页或切书都会继续后台运行）。
                </span>
                {project.chapters.some((c) => c.content.trim().length > 40) && (
                  <button
                    type="button"
                    className="btn-primary-sm"
                    disabled={analyzing}
                    onClick={() => handleFullBookAnalyze('all_chapters')}
                  >
                    <Sparkles size={12} />
                    <span>直接拆读左侧已有章节</span>
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className="ref-list">
                  {project.references.map((ref) => {
                    const stats = refStatsMap.get(ref.id);
                    return (
                      <div
                        key={ref.id}
                        className={`ref-chip ${activeRef?.id === ref.id ? 'active' : ''}`}
                        onClick={() => {
                          setSelectedRefId(ref.id);
                          setEditingLargeRefId(null);
                        }}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedRefId(ref.id);
                            setEditingLargeRefId(null);
                          }
                        }}
                      >
                        <div className="ref-chip-info">
                          <span className="ref-chip-title">
                            {ref.title}
                            {ref.analysis && <span className="analyzed-dot" />}
                          </span>
                          <span className="ref-chip-meta">
                            {(stats?.charLen ?? 0).toLocaleString()} 字符
                            {stats && stats.maxChapter > 0
                              ? ` · 检测到约 ${stats.maxChapter} 章`
                              : ''}
                          </span>
                        </div>
                        <button
                          type="button"
                          className="icon-btn-xs"
                          title="删除原文"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDeleteReference(ref.id);
                          }}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    );
                  })}
                </div>

                {activeRef && (
                  <div className="ref-editor">
                    <div className="ref-action-strip">
                      <button
                        type="button"
                        className="btn-primary-sm"
                        disabled={analyzing}
                        onClick={() => handleFullBookAnalyze('ref')}
                        title="自动分段分析长文，提取简报、事件脉络、全量人物、关系网与伏笔（支持切页/切书后台运行）"
                      >
                        <Sparkles size={13} />
                        <span>一键全书拆读（简报+脉络+设定+伏笔）</span>
                      </button>
                      <button
                        type="button"
                        className="btn-ghost-sm"
                        onClick={() => setSourceModalOpen(true)}
                        title="在大屏弹窗中阅读或编辑参考原文"
                      >
                        <Maximize2 size={12} />
                      </button>
                    </div>

                    <div className="ref-action-strip">
                      <button
                        type="button"
                        className="btn-secondary-sm"
                        onClick={() => handleSplitRefToChapters(activeRef)}
                        title="按「第X章」标题自动拆成多章导入左侧目录"
                      >
                        <Scissors size={12} />
                        <span>按章拆分导入目录</span>
                      </button>
                      <button
                        type="button"
                        className="btn-secondary-sm"
                        disabled={analyzing}
                        onClick={() => handleFullBookAnalyze('all_chapters')}
                        title="通读左侧全部章节更新全书简报与设定"
                      >
                        <Sparkles size={12} />
                        <span>拆读左侧全书</span>
                      </button>
                    </div>

                    {activeRefIsLarge ? (
                      <div className="large-ref-preview">
                        <div className="large-ref-head">
                          <span>
                            长篇原文已就绪（{activeRef.content.length.toLocaleString()} 字，已开启轻量预览防卡顿）
                          </span>
                          <button
                            type="button"
                            className="btn-ghost-sm"
                            onClick={() => setEditingLargeRefId(activeRef.id)}
                          >
                            <Edit3 size={12} />
                            <span>展开编辑全文</span>
                          </button>
                        </div>
                        <div className="large-ref-snippet">
                          <div className="snippet-tag">开头节选</div>
                          <p>{activeRef.content.slice(0, 320).trim()}…</p>
                          <div className="snippet-tag">末尾节选</div>
                          <p>…{activeRef.content.slice(-320).trim()}</p>
                        </div>
                      </div>
                    ) : (
                      <textarea
                        className="ref-textarea"
                        value={activeRef.content}
                        onChange={(e) =>
                          onUpdateReference(activeRef.id, { content: e.target.value })
                        }
                        placeholder="参考原文内容…"
                        spellCheck={false}
                      />
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        <div className={`tab-keepalive-pane ${subView === 'brief' ? 'is-visible' : ''}`}>
          <div className="brief-panel">
            <div className="brief-header-row">
              <span>最新进度：第 {latestChapterNum} 章</span>
              <div className="brief-header-actions">
                <button
                  type="button"
                  className="btn-ghost-sm"
                  onClick={() => setBriefModalOpen(true)}
                  title="放大弹窗全屏阅读和编辑简报与大纲"
                >
                  <Maximize2 size={12} />
                  <span>放大查看</span>
                </button>
                <button
                  type="button"
                  className="btn-ghost-sm"
                  disabled={analyzing}
                  onClick={() =>
                    handleFullBookAnalyze(
                      project.references.length > 0 ? 'ref' : 'all_chapters'
                    )
                  }
                >
                  <Sparkles size={12} />
                  <span>重拆</span>
                </button>
              </div>
            </div>

            <div className="form-field">
              <label>故事讲了什么（全书概览 · 自动完整显示，可直接修改）</label>
              <AutoResizeTextarea
                className="textarea-input-sm brief-auto-area"
                minRows={4}
                maxHeight={260}
                expandTitle="故事讲了什么（全书概览）"
                value={project.storyBrief?.overview ?? ''}
                onChange={(e) =>
                  onUpdateStoryBrief({
                    overview: e.target.value,
                    latestChapterNum,
                  })
                }
                placeholder="点击「拆读 → 一键全书拆读」自动生成，或直接手动填写故事核心主线…"
              />
            </div>

            <div className="form-field">
              <label>当前故事路径（目前写到哪里、主角处境）</label>
              <AutoResizeTextarea
                className="textarea-input-sm brief-auto-area"
                minRows={4}
                maxHeight={260}
                expandTitle="当前故事路径"
                value={project.storyBrief?.currentPath ?? ''}
                onChange={(e) =>
                  onUpdateStoryBrief({
                    currentPath: e.target.value,
                    latestChapterNum,
                  })
                }
                placeholder="展示 AI 对当前剧情进度的理解，方便你核对并构思下一步续写方向…"
              />
            </div>

            <div className="form-field">
              <label>核心矛盾与续写方向建议</label>
              <AutoResizeTextarea
                className="textarea-input-sm brief-auto-area"
                minRows={3}
                maxHeight={260}
                expandTitle="核心矛盾与续写方向建议"
                value={project.storyBrief?.keyConflicts ?? ''}
                onChange={(e) =>
                  onUpdateStoryBrief({
                    keyConflicts: e.target.value,
                    latestChapterNum,
                  })
                }
                placeholder="待解冲突、伏笔走向与后续爆点建议…"
              />
            </div>

            <div className="brief-footer-actions">
              <button
                type="button"
                className="btn-secondary-sm"
                onClick={onJumpToWorldHub}
              >
                <span>设定与关系网 ({project.lore.length})</span>
              </button>
              <button
                type="button"
                className="btn-primary-sm"
                onClick={() => setSubView('flow')}
              >
                <GitBranch size={13} />
                <span>查看剧情脉络图</span>
              </button>
            </div>
          </div>
        </div>

        <div className={`tab-keepalive-pane ${subView === 'outline' ? 'is-visible' : ''}`}>
          {renderOutlineWorkspace(false)}
        </div>

        <div className={`tab-keepalive-pane ${subView === 'flow' ? 'is-visible' : ''}`}>
          <PlotFlowView
            project={project}
            activeChapterId={activeChapterId}
            extracting={extractingArcs}
            extractStage={extractArcsStage}
            extractError={extractArcsError}
            onExtractArcs={handleExtractArcs}
            onStopExtract={() => cancelBackgroundJob(project.id, 'story_arcs')}
            onSelectChapter={onSelectChapter}
            onWriteFromBeat={onWriteFromBeat}
            onUpdateStoryArcs={onUpdateStoryArcs}
            onEditOutline={() => {
              if (onJumpToBeatsOutline) {
                onJumpToBeatsOutline();
              } else {
                setSubView('outline');
              }
            }}
            onEditBrief={() => setSubView('brief')}
            onShowToast={onShowToast}
            onRequestExpand={() => setFlowModalOpen(true)}
          />
        </div>
      </div>

      <AiCalibrationBox
        project={project}
        aiSettings={aiSettings}
        onApplyCalibratedProject={onApplyCalibratedProject}
      />

      <ModalDialog
        open={outlineModalOpen}
        title={`分章大纲编排工作台 · ${project.title}`}
        onClose={() => setOutlineModalOpen(false)}
        width="xl"
      >
        {renderOutlineWorkspace(true)}
      </ModalDialog>

      <ModalDialog
        open={sourceModalOpen}
        title={`参考原文阅读与编辑 · ${activeRef?.title ?? project.title}`}
        onClose={() => setSourceModalOpen(false)}
        width="xl"
      >
        {activeRef ? (
          <div className="ref-modal-body">
            <div className="form-field">
              <label>原文标题</label>
              <input
                type="text"
                className="text-input"
                value={activeRef.title}
                onChange={(e) => onUpdateReference(activeRef.id, { title: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label>原文内容（共 {activeRef.content.length.toLocaleString()} 字）</label>
              <textarea
                className="ref-textarea ref-modal-textarea"
                value={activeRef.content}
                onChange={(e) => onUpdateReference(activeRef.id, { content: e.target.value })}
                spellCheck={false}
              />
            </div>
          </div>
        ) : (
          <div className="empty-box">
            <p>暂无参考原文</p>
          </div>
        )}
      </ModalDialog>

      <ModalDialog
        open={flowModalOpen}
        title={`故事脉络节点流程图 · ${project.title}`}
        onClose={() => setFlowModalOpen(false)}
        width="xl"
      >
        <PlotFlowView
          project={project}
          activeChapterId={activeChapterId}
          expanded
          extracting={extractingArcs}
          extractStage={extractArcsStage}
          extractError={extractArcsError}
          onExtractArcs={handleExtractArcs}
          onStopExtract={() => cancelBackgroundJob(project.id, 'story_arcs')}
          onSelectChapter={(chId) => {
            onSelectChapter(chId);
            setFlowModalOpen(false);
          }}
          onWriteFromBeat={(beat) => {
            setFlowModalOpen(false);
            onWriteFromBeat(beat);
          }}
          onUpdateStoryArcs={onUpdateStoryArcs}
          onEditOutline={() => {
            setFlowModalOpen(false);
            if (onJumpToBeatsOutline) {
              onJumpToBeatsOutline();
            } else {
              setSubView('outline');
            }
          }}
          onEditBrief={() => {
            setFlowModalOpen(false);
            setSubView('brief');
          }}
          onShowToast={onShowToast}
        />
      </ModalDialog>

      <ModalDialog
        open={briefModalOpen}
        title={`全书简报与总览 · ${project.title}`}
        onClose={() => setBriefModalOpen(false)}
        width="xl"
      >
        <div className="brief-panel">
          <div className="form-field">
            <label>故事讲了什么（全书概览）</label>
            <AutoResizeTextarea
              className="textarea-input brief-auto-area"
              minRows={5}
              value={project.storyBrief?.overview ?? ''}
              onChange={(e) =>
                onUpdateStoryBrief({
                  overview: e.target.value,
                  latestChapterNum,
                })
              }
            />
          </div>
          <div className="form-field">
            <label>当前故事路径（目前写到哪里、主角处境）</label>
            <AutoResizeTextarea
              className="textarea-input brief-auto-area"
              minRows={5}
              value={project.storyBrief?.currentPath ?? ''}
              onChange={(e) =>
                onUpdateStoryBrief({
                  currentPath: e.target.value,
                  latestChapterNum,
                })
              }
            />
          </div>
          <div className="form-field">
            <label>核心矛盾与续写方向建议</label>
            <AutoResizeTextarea
              className="textarea-input brief-auto-area"
              minRows={4}
              value={project.storyBrief?.keyConflicts ?? ''}
              onChange={(e) =>
                onUpdateStoryBrief({
                  keyConflicts: e.target.value,
                  latestChapterNum,
                })
              }
            />
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}

export { buildStoryBriefObject };
