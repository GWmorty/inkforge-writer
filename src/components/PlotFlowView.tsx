import { useMemo, useState } from 'react';
import {
  BookOpen,
  Check,
  Compass,
  Edit3,
  Flag,
  GitCommitHorizontal,
  Loader2,
  Maximize2,
  Play,
  Plus,
  Sparkles,
  Square,
  Trash2,
  Users,
} from 'lucide-react';
import {
  type Chapter,
  type OutlineBeat,
  type ProjectData,
  type StoryArcNode,
} from '../types/models';
import {
  detectMaxChapterNumberInText,
  detectProjectLatestChapterNumber,
  sanitizeChapterTitle,
} from '../utils/bookAnalyzer';
import { AutoResizeTextarea } from './AutoResizeTextarea';

interface PlotFlowViewProps {
  project: ProjectData;
  activeChapterId?: string;
  expanded?: boolean;
  extracting: boolean;
  extractStage?: string;
  extractError: string | null;
  onExtractArcs: () => void;
  onStopExtract: () => void;
  onSelectChapter: (chapterId: string) => void;
  onWriteFromBeat: (beat: OutlineBeat) => void;
  onUpdateStoryArcs: (nextArcs: StoryArcNode[]) => void;
  onEditOutline: () => void;
  onEditBrief: () => void;
  onShowToast: (msg: string) => void;
  onRequestExpand?: () => void;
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

export function PlotFlowView({
  project,
  activeChapterId,
  expanded = false,
  extracting,
  extractStage,
  extractError,
  onExtractArcs,
  onStopExtract,
  onSelectChapter,
  onWriteFromBeat,
  onUpdateStoryArcs,
  onEditOutline,
  onEditBrief,
  onShowToast,
  onRequestExpand,
}: PlotFlowViewProps) {
  const [editingArcId, setEditingArcId] = useState<string | null>(null);
  const [addingArc, setAddingArc] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftRange, setDraftRange] = useState('');
  const [draftSummary, setDraftSummary] = useState('');
  const [draftChars, setDraftChars] = useState('');

  const orderedChapters = useMemo(() => getOrderedChapters(project), [project]);
  const chapterNumIndex = useMemo(() => {
    return orderedChapters.map((ch) => ({
      chapter: ch,
      num: detectMaxChapterNumberInText(ch.title),
    }));
  }, [orderedChapters]);

  const latestChapterNum = useMemo(
    () => detectProjectLatestChapterNumber(project),
    [project]
  );

  const storyArcs = useMemo(
    () =>
      [...(project.storyArcs ?? [])].sort(
        (a, b) => (a.startChapter ?? 9999) - (b.startChapter ?? 9999)
      ),
    [project.storyArcs]
  );

  const openForeshadows = useMemo(
    () => project.foreshadows.filter((f) => !f.resolved),
    [project.foreshadows]
  );

  const pendingBeats = useMemo(
    () =>
      [...project.outline]
        .filter((b) => b.status !== 'written')
        .sort((a, b) => a.chapterNum - b.chapterNum),
    [project.outline]
  );

  const handleAddManualArc = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftTitle.trim() && !draftSummary.trim()) return;
    const now = new Date().toISOString();
    const rangeNums = Array.from(draftRange.matchAll(/\d+/g)).map((m) => Number(m[0]));
    const newNode: StoryArcNode = {
      id: `arc-${Date.now().toString(36)}`,
      title: draftTitle.trim() || '新建剧情事件节点',
      chapterRange: draftRange.trim() || `第 ${latestChapterNum} 章`,
      startChapter: rangeNums[0],
      endChapter: rangeNums[rangeNums.length - 1] ?? rangeNums[0],
      summary: draftSummary.trim(),
      keyCharacters: draftChars
        .split(/[，,、\s]+/)
        .map((s) => s.trim())
        .filter(Boolean),
      hooks: [],
      updatedAt: now,
    };
    onUpdateStoryArcs([...storyArcs, newNode]);
    setDraftTitle('');
    setDraftRange('');
    setDraftSummary('');
    setDraftChars('');
    setAddingArc(false);
    onShowToast('已添加剧情事件节点');
  };

  const handleUpdateArc = (id: string, patch: Partial<StoryArcNode>) => {
    const now = new Date().toISOString();
    onUpdateStoryArcs(
      storyArcs.map((a) => (a.id === id ? { ...a, ...patch, updatedAt: now } : a))
    );
  };

  const handleDeleteArc = (id: string) => {
    onUpdateStoryArcs(storyArcs.filter((a) => a.id !== id));
    if (editingArcId === id) setEditingArcId(null);
  };

  const findChaptersForArc = (arc: StoryArcNode): Chapter[] => {
    if (!arc.startChapter) return [];
    const start = arc.startChapter;
    const end = arc.endChapter ?? start;
    return chapterNumIndex
      .filter((item) => item.num >= start && item.num <= end)
      .map((item) => item.chapter);
  };

  return (
    <div className={`plot-flow-root ${expanded ? 'plot-flow-expanded' : ''}`}>
      <div className="plot-flow-topbar">
        <div className="plot-flow-summary">
          <GitCommitHorizontal size={14} />
          <span>
            前文事件 {storyArcs.length} 节点 · 待续 {pendingBeats.length} 节点
          </span>
        </div>
        <div className="plot-flow-top-actions">
          {extracting ? (
            <button
              type="button"
              className="btn-danger-sm"
              onClick={onStopExtract}
            >
              <Square size={11} />
              <span>停止</span>
            </button>
          ) : (
            <button
              type="button"
              className="btn-primary-sm"
              onClick={onExtractArcs}
              title="按核心事件与章节区间自动聚合前文已完成章节（支持切换其他页面后台运行）"
            >
              <Sparkles size={12} />
              <span>{storyArcs.length > 0 ? '重整前文脉络' : 'AI 提炼前文脉络'}</span>
            </button>
          )}

          <button
            type="button"
            className="btn-ghost-sm"
            onClick={() => setAddingArc((v) => !v)}
            title="手动添加一个剧情阶段节点"
          >
            <Plus size={12} />
          </button>

          {!expanded && onRequestExpand && (
            <button
              type="button"
              className="btn-ghost-sm"
              onClick={onRequestExpand}
              title="大屏查看完整故事脉络节点图"
            >
              <Maximize2 size={12} />
            </button>
          )}
        </div>
      </div>

      {extracting && (
        <div className="analysis-progress-box">
          <div className="analysis-progress-head">
            <Loader2 size={13} className="spin" />
            <span>
              {extractStage || '正在将已写完的前文按「核心事件 + 章节区间」提炼为宏观剧情节点…'}
            </span>
          </div>
        </div>
      )}

      {extractError && <div className="inline-error">{extractError}</div>}

      {addingArc && (
        <form className="lore-form" onSubmit={handleAddManualArc}>
          <div className="flow-form-row">
            <input
              type="text"
              className="text-input-sm"
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              placeholder="事件节点名（如：扬州查案与假死脱身）"
            />
            <input
              type="text"
              className="text-input-sm flow-range-input"
              value={draftRange}
              onChange={(e) => setDraftRange(e.target.value)}
              placeholder="第 37~40 章"
            />
          </div>
          <AutoResizeTextarea
            className="textarea-input-sm"
            minRows={2}
            maxHeight={160}
            expandTitle="编辑新建剧情事件节点摘要"
            value={draftSummary}
            onChange={(e) => setDraftSummary(e.target.value)}
            placeholder="概括该阶段发生了什么大事、转折与结果…"
          />
          <input
            type="text"
            className="text-input-sm"
            value={draftChars}
            onChange={(e) => setDraftChars(e.target.value)}
            placeholder="关键人物（逗号分隔，可选）"
          />
          <div className="ref-add-actions">
            <button type="button" className="btn-ghost-sm" onClick={() => setAddingArc(false)}>
              取消
            </button>
            <button type="submit" className="btn-primary-sm">
              保存节点
            </button>
          </div>
        </form>
      )}

      <div className="plot-flow-timeline">
        {/* 1. Story Origin / Overview Node */}
        <div className="flow-node flow-node-origin">
          <div className="flow-rail">
            <span className="flow-dot flow-dot-origin" />
            <span className="flow-line" />
          </div>
          <div className="flow-card flow-card-origin">
            <div className="flow-card-head">
              <span className="flow-badge badge-origin">
                <Compass size={11} /> 故事主轴
              </span>
              <button
                type="button"
                className="btn-ghost-sm"
                onClick={onEditBrief}
                title="编辑全书简报"
              >
                <Edit3 size={11} />
                <span>简报</span>
              </button>
            </div>
            <p className="flow-card-text">
              {project.storyBrief?.overview ||
                project.description ||
                '尚未生成全书简报，可在「拆读」中一键拆读原文自动建立脉络。'}
            </p>
            {openForeshadows.length > 0 && (
              <div className="flow-chip-row">
                {openForeshadows.slice(0, expanded ? 8 : 4).map((fs) => (
                  <span key={fs.id} className="flow-hook-chip" title={fs.detail}>
                    <Flag size={10} /> {fs.title}
                  </span>
                ))}
                {openForeshadows.length > (expanded ? 8 : 4) && (
                  <span className="flow-hook-chip muted">
                    +{openForeshadows.length - (expanded ? 8 : 4)} 伏笔
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* 2. Completed Story Macro Event Arcs (grouped by events & chapter ranges like 第 37~40 章) */}
        {storyArcs.length === 0 ? (
          <div className="flow-node flow-node-empty">
            <div className="flow-rail">
              <span className="flow-dot flow-dot-written" />
              <span className="flow-line" />
            </div>
            <div className="flow-card flow-card-arc-cta">
              <div className="flow-card-head">
                <strong className="flow-card-title">前文已完成章节事件脉络（共 {orderedChapters.length} 章）</strong>
              </div>
              <p className="flow-card-text">
                点击下方按钮，AI 会把前面已写完的章节按「核心事件 + 章节区间（例如：第 1~6 章、第 37~40 章）」聚合成宏观剧情节点，与后续待写大纲自然衔接。
              </p>
              <button
                type="button"
                className="btn-primary-sm"
                disabled={extracting}
                onClick={onExtractArcs}
              >
                <Sparkles size={12} />
                <span>一键提炼前文宏观剧情节点</span>
              </button>
            </div>
          </div>
        ) : (
          storyArcs.map((arc) => {
            const isEditing = editingArcId === arc.id;
            const matchedChapters = findChaptersForArc(arc);
            const containsActive = matchedChapters.some((c) => c.id === activeChapterId);

            return (
              <div key={arc.id} className="flow-node flow-node-written">
                <div className="flow-rail">
                  <span
                    className={`flow-dot ${containsActive ? 'flow-dot-active' : 'flow-dot-written'}`}
                  />
                  <span className="flow-line" />
                </div>
                <div className={`flow-card flow-card-arc ${containsActive ? 'is-active' : ''}`}>
                  {isEditing ? (
                    <>
                      <div className="flow-form-row">
                        <input
                          type="text"
                          className="text-input-sm"
                          value={arc.title}
                          onChange={(e) => handleUpdateArc(arc.id, { title: e.target.value })}
                          placeholder="事件节点名"
                        />
                        <input
                          type="text"
                          className="text-input-sm flow-range-input"
                          value={arc.chapterRange}
                          onChange={(e) =>
                            handleUpdateArc(arc.id, { chapterRange: e.target.value })
                          }
                          placeholder="第 37~40 章"
                        />
                      </div>
                      <AutoResizeTextarea
                        className="textarea-input-sm"
                        minRows={3}
                        maxHeight={260}
                        expandTitle={`编辑事件节点 · ${arc.title}`}
                        value={arc.summary}
                        onChange={(e) => handleUpdateArc(arc.id, { summary: e.target.value })}
                      />
                      <div className="flow-card-actions">
                        <button
                          type="button"
                          className="btn-primary-sm"
                          onClick={() => setEditingArcId(null)}
                        >
                          <Check size={11} />
                          <span>完成</span>
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flow-card-head">
                        <div className="flow-card-title-group">
                          {arc.chapterRange && (
                            <span className="flow-range-badge">{arc.chapterRange}</span>
                          )}
                          <strong className="flow-card-title">{arc.title}</strong>
                        </div>
                        <div className="lore-card-actions">
                          <button
                            type="button"
                            className="icon-btn-xs"
                            title="编辑节点"
                            onClick={() => setEditingArcId(arc.id)}
                          >
                            <Edit3 size={11} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn-xs"
                            title="删除节点"
                            onClick={() => handleDeleteArc(arc.id)}
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                      </div>

                      <p className="flow-card-text">{arc.summary}</p>

                      {(arc.keyCharacters.length > 0 || arc.hooks.length > 0) && (
                        <div className="flow-chip-row">
                          {arc.keyCharacters.slice(0, expanded ? 8 : 5).map((name) => (
                            <span key={name} className="flow-char-chip">
                              <Users size={9} /> {name}
                            </span>
                          ))}
                          {arc.hooks.slice(0, expanded ? 5 : 3).map((hk) => (
                            <span key={hk} className="flow-hook-chip">
                              <Flag size={9} /> {hk}
                            </span>
                          ))}
                        </div>
                      )}

                      {matchedChapters.length > 0 && (
                        <div className="flow-jump-row">
                          <span className="flow-jump-label">定位原文：</span>
                          <button
                            type="button"
                            className="flow-jump-pill"
                            onClick={() => onSelectChapter(matchedChapters[0].id)}
                          >
                            {matchedChapters[0].title}
                          </button>
                          {matchedChapters.length > 1 && (
                            <button
                              type="button"
                              className="flow-jump-pill"
                              onClick={() =>
                                onSelectChapter(matchedChapters[matchedChapters.length - 1].id)
                              }
                            >
                              {matchedChapters[matchedChapters.length - 1].title}
                            </button>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })
        )}

        {/* 3. Current Frontier Anchor */}
        <div className="flow-node flow-node-frontier">
          <div className="flow-rail">
            <span className="flow-dot flow-dot-frontier" />
            <span className="flow-line flow-line-dashed" />
          </div>
          <div className="flow-frontier-banner">
            <div className="flow-frontier-head">
              <BookOpen size={12} />
              <span>当前最新进度：第 {latestChapterNum} 章</span>
            </div>
            {project.storyBrief?.currentPath && (
              <p className="flow-frontier-desc">
                {expanded
                  ? project.storyBrief.currentPath
                  : project.storyBrief.currentPath.slice(0, 120) +
                    (project.storyBrief.currentPath.length > 120 ? '…' : '')}
              </p>
            )}
          </div>
        </div>

        {/* 4. Planned Pending Outline Beat Nodes */}
        {pendingBeats.length === 0 ? (
          <div className="flow-node flow-node-empty">
            <div className="flow-rail">
              <span className="flow-dot flow-dot-pending" />
            </div>
            <div className="flow-card flow-card-empty">
              <p className="flow-card-text">
                还没有待续写的后续剧情节点，去「大纲」点一下「AI 续编大纲」即可自动推演接下来的故事分支。
              </p>
              <button type="button" className="btn-primary-sm" onClick={onEditOutline}>
                <Sparkles size={12} />
                <span>去规划后续剧情节点</span>
              </button>
            </div>
          </div>
        ) : (
          pendingBeats.map((beat, idx) => {
            const isLast = idx === pendingBeats.length - 1;
            const matchedHooks = openForeshadows.filter(
              (fs) =>
                beat.goal.includes(fs.title) ||
                beat.title.includes(fs.title) ||
                (fs.title.length >= 2 && beat.goal.includes(fs.title.slice(0, 4)))
            );

            return (
              <div key={beat.id} className="flow-node flow-node-pending">
                <div className="flow-rail">
                  <span className="flow-dot flow-dot-pending" />
                  {!isLast && <span className="flow-line flow-line-dashed" />}
                </div>
                <div className="flow-card flow-card-pending">
                  <div className="flow-card-head">
                    <div className="flow-card-title-group">
                      <span className="beat-num-badge">第 {beat.chapterNum} 章</span>
                      <strong className="flow-card-title">
                        {sanitizeChapterTitle(beat.title, beat.chapterNum)}
                      </strong>
                    </div>
                    <span className="flow-status-pill">待续写</span>
                  </div>

                  <p className="flow-card-text">
                    {beat.goal || '（尚未填写本章剧情节点说明）'}
                  </p>

                  {matchedHooks.length > 0 && (
                    <div className="flow-chip-row">
                      {matchedHooks.map((h) => (
                        <span key={h.id} className="flow-hook-chip">
                          <Flag size={10} /> 关联伏笔：{h.title}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flow-card-actions">
                    <button
                      type="button"
                      className="btn-ghost-sm"
                      onClick={onEditOutline}
                    >
                      <Edit3 size={11} />
                      <span>编辑节点</span>
                    </button>
                    <button
                      type="button"
                      className="btn-primary-sm"
                      onClick={() => onWriteFromBeat(beat)}
                    >
                      <Play size={11} />
                      <span>按此节点开写</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
