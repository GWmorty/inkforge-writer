import { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Brain,
  CheckCircle2,
  Circle,
  Loader2,
  Maximize2,
  Plus,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import type { AiSettings } from '../types/ai';
import type { Chapter, ForeshadowItem, ProjectData } from '../types/models';
import { buildChapterSummaryMessages } from '../utils/analysisParser';
import { resolveTaskProfileId } from '../utils/taskProfiles';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { ModalDialog } from './ModalDialog';

interface ForeshadowPanelProps {
  project: ProjectData;
  activeChapter: Chapter | null;
  aiSettings: AiSettings;
  onAddForeshadow: (title: string, detail: string, chapterId?: string) => void;
  onUpdateForeshadow: (id: string, patch: Partial<ForeshadowItem>) => void;
  onDeleteForeshadow: (id: string) => void;
  onUpdateChapterSummary: (chapterId: string, summary: string) => void;
  onShowToast: (msg: string) => void;
}

export function ForeshadowPanel({
  project,
  activeChapter,
  aiSettings,
  onAddForeshadow,
  onUpdateForeshadow,
  onDeleteForeshadow,
  onUpdateChapterSummary,
  onShowToast,
}: ForeshadowPanelProps) {
  const [subTab, setSubTab] = useState<'foreshadow' | 'memory'>('foreshadow');
  const [expandedMemoryId, setExpandedMemoryId] = useState<string | null>(
    activeChapter?.id ?? null
  );
  const [editingForeshadowId, setEditingForeshadowId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const [detail, setDetail] = useState('');

  const [summarizingId, setSummarizingId] = useState<string | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const activeReqIdRef = useRef<string | null>(null);
  const bufferRef = useRef('');

  useEffect(() => {
    if (!window.inkforge) return;

    const offChunk = window.inkforge.onAiStreamChunk((ev) => {
      if (ev.requestId !== activeReqIdRef.current) return;
      if (ev.contentDelta) {
        bufferRef.current += ev.contentDelta;
      }
    });

    const offDone = window.inkforge.onAiStreamDone((ev) => {
      if (ev.requestId !== activeReqIdRef.current) return;
      const targetChapterId = summarizingId;
      activeReqIdRef.current = null;
      setSummarizingId(null);
      const finalSummary = (ev.content || bufferRef.current).trim();
      if (targetChapterId && finalSummary && !ev.aborted) {
        onUpdateChapterSummary(targetChapterId, finalSummary);
        onShowToast('本章剧情摘要已生成并写入长文记忆');
      }
    });

    const offErr = window.inkforge.onAiStreamError((ev) => {
      if (ev.requestId !== activeReqIdRef.current) return;
      activeReqIdRef.current = null;
      setSummarizingId(null);
      setSummaryError(ev.error);
    });

    return () => {
      offChunk();
      offDone();
      offErr();
    };
  }, [summarizingId, onUpdateChapterSummary, onShowToast]);

  const handleCreateForeshadow = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onAddForeshadow(title.trim(), detail.trim(), activeChapter?.id);
    setTitle('');
    setDetail('');
    setAdding(false);
  };

  const handleGenerateSummary = async (ch: Chapter) => {
    if (!window.inkforge || summarizingId) return;
    if (!ch.content.trim()) {
      setSummaryError('该章节正文为空，无法生成摘要。');
      return;
    }

    const profileId =
      resolveTaskProfileId(
        aiSettings,
        'extract',
        aiSettings.analysisProfileId ?? aiSettings.activeProfileId ?? undefined
      ) ?? undefined;
    const reqId = `sum-${Date.now().toString(36)}`;
    activeReqIdRef.current = reqId;
    bufferRef.current = '';
    setSummaryError(null);
    setSummarizingId(ch.id);

    await window.inkforge.startAiStream({
      requestId: reqId,
      profileId,
      messages: buildChapterSummaryMessages(project.title, ch.title, ch.content),
      temperature: 0.35,
      maxTokens: 512,
    });
  };

  const handleStopSummary = () => {
    if (activeReqIdRef.current && window.inkforge) {
      void window.inkforge.cancelAiStream(activeReqIdRef.current);
    }
  };

  const openCount = project.foreshadows.filter((f) => !f.resolved).length;
  const chapterNameMap = new Map(project.chapters.map((c) => [c.id, c.title]));
  const editingForeshadow =
    project.foreshadows.find((f) => f.id === editingForeshadowId) ?? null;

  return (
    <div className="lore-panel">
      <div className="subtab-bar">
        <button
          type="button"
          className={`subtab-btn ${subTab === 'foreshadow' ? 'active' : ''}`}
          onClick={() => setSubTab('foreshadow')}
        >
          <Bookmark size={13} />
          <span>伏笔追踪（待回收 {openCount}）</span>
        </button>
        <button
          type="button"
          className={`subtab-btn ${subTab === 'memory' ? 'active' : ''}`}
          onClick={() => setSubTab('memory')}
        >
          <Brain size={13} />
          <span>章节记忆摘要</span>
        </button>
      </div>

      {subTab === 'foreshadow' ? (
        <>
          <div className="ref-toolbar">
            <button
              type="button"
              className="btn-primary-sm"
              onClick={() => setAdding((v) => !v)}
            >
              <Plus size={13} />
              <span>记录新伏笔</span>
            </button>
          </div>

          {adding && (
            <form className="lore-form" onSubmit={handleCreateForeshadow}>
              <input
                type="text"
                className="text-input-sm"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="伏笔/悬念标题（如：断剑纹章的来历）"
                required
              />
              <AutoResizeTextarea
                className="textarea-input-sm"
                minRows={3}
                maxHeight={200}
                expandTitle={title.trim() ? `编辑伏笔 · ${title.trim()}` : '编辑伏笔详情'}
                value={detail}
                onChange={(e) => setDetail(e.target.value)}
                placeholder="埋笔细节、预计回收时机或反转设想…"
              />
              <div className="ref-add-actions">
                <button
                  type="button"
                  className="btn-ghost-sm"
                  onClick={() => setAdding(false)}
                >
                  取消
                </button>
                <button type="submit" className="btn-primary-sm">
                  保存伏笔
                </button>
              </div>
            </form>
          )}

          {project.foreshadows.length === 0 ? (
            <div className="empty-box">
              <Bookmark size={22} />
              <p>还没有伏笔记录</p>
              <span>未回收的伏笔会在 AI 续写时自动提醒模型，避免写到后面忘掉前文埋的坑。</span>
            </div>
          ) : (
            <div className="lore-list">
              {project.foreshadows.map((item) => (
                <div
                  key={item.id}
                  className={`lore-card foreshadow-clickable-card ${item.resolved ? 'resolved-card' : ''}`}
                  onClick={() => setEditingForeshadowId(item.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setEditingForeshadowId(item.id);
                    }
                  }}
                  title="点击放大查看与编辑这条伏笔"
                >
                  <div className="lore-card-head">
                    <button
                      type="button"
                      className="foreshadow-check-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        onUpdateForeshadow(item.id, { resolved: !item.resolved });
                      }}
                      title={item.resolved ? '点击标回未回收' : '点击标记为已回收'}
                    >
                      {item.resolved ? (
                        <CheckCircle2 size={15} className="resolved-icon" />
                      ) : (
                        <Circle size={15} />
                      )}
                      <strong className={item.resolved ? 'line-through' : ''}>
                        {item.title}
                      </strong>
                    </button>

                    <div className="lore-card-actions">
                      <button
                        type="button"
                        className="icon-btn-xs"
                        title="放大编辑这条伏笔"
                        onClick={(e) => {
                          e.stopPropagation();
                          setEditingForeshadowId(item.id);
                        }}
                      >
                        <Maximize2 size={11} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn-xs"
                        title="删除伏笔"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDeleteForeshadow(item.id);
                        }}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>

                  {item.detail && <p className="lore-card-desc">{item.detail}</p>}

                  {item.chapterId && chapterNameMap.has(item.chapterId) && (
                    <span className="foreshadow-meta">
                      埋笔章节：{chapterNameMap.get(item.chapterId)}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="memory-list">
          {summaryError && <div className="inline-error">{summaryError}</div>}

          {activeChapter && (
            <div className="memory-active-action">
              <span>当前章节：{activeChapter.title}</span>
              {summarizingId === activeChapter.id ? (
                <button
                  type="button"
                  className="btn-danger-sm"
                  onClick={handleStopSummary}
                >
                  <Square size={11} /> 停止
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-primary-sm"
                  disabled={Boolean(summarizingId)}
                  onClick={() => void handleGenerateSummary(activeChapter)}
                >
                  <Sparkles size={12} />
                  <span>AI 生成本章摘要</span>
                </button>
              )}
            </div>
          )}

          {project.chapters.map((ch) => {
            const isBusy = summarizingId === ch.id;
            const isExpanded = expandedMemoryId === ch.id || ch.id === activeChapter?.id;
            return (
              <div key={ch.id} className="memory-card">
                <div
                  className="memory-card-head"
                  onClick={() =>
                    setExpandedMemoryId((prev) => (prev === ch.id ? null : ch.id))
                  }
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setExpandedMemoryId((prev) => (prev === ch.id ? null : ch.id));
                    }
                  }}
                >
                  <strong>{ch.title}</strong>
                  <button
                    type="button"
                    className="btn-ghost-sm"
                    disabled={Boolean(summarizingId)}
                    onClick={(e) => {
                      e.stopPropagation();
                      setExpandedMemoryId(ch.id);
                      void handleGenerateSummary(ch);
                    }}
                    title="调用 AI 自动提炼本章剧情摘要"
                  >
                    {isBusy ? (
                      <Loader2 size={12} className="spin" />
                    ) : (
                      <Sparkles size={12} />
                    )}
                    <span>{isBusy ? '生成中…' : 'AI 提炼'}</span>
                  </button>
                </div>
                {isExpanded ? (
                  <AutoResizeTextarea
                    className="textarea-input-sm memory-textarea"
                    minRows={3}
                    maxHeight={200}
                    expandTitle={`章节记忆摘要 · ${ch.title}`}
                    value={ch.summary}
                    onChange={(e) => onUpdateChapterSummary(ch.id, e.target.value)}
                    placeholder="填写或点击右上角 AI 自动提炼本章剧情摘要（续写后续章节时将自动作为长期记忆喂给模型）…"
                  />
                ) : (
                  <p className="memory-collapsed-preview">
                    {ch.summary.trim() || '（暂无摘要，点击展开或点「AI 提炼」）'}
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}

      <ModalDialog
        open={Boolean(editingForeshadow)}
        title="伏笔详情编辑"
        onClose={() => setEditingForeshadowId(null)}
        width="lg"
        footer={
          editingForeshadow ? (
            <>
              <label className="check-chip">
                <input
                  type="checkbox"
                  checked={editingForeshadow.resolved}
                  onChange={(e) =>
                    onUpdateForeshadow(editingForeshadow.id, { resolved: e.target.checked })
                  }
                />
                <span>已回收</span>
              </label>
              <div style={{ flex: 1 }} />
              <button
                type="button"
                className="btn-danger-sm"
                onClick={() => {
                  onDeleteForeshadow(editingForeshadow.id);
                  setEditingForeshadowId(null);
                }}
              >
                <Trash2 size={12} />
                <span>删除</span>
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => setEditingForeshadowId(null)}
              >
                完成
              </button>
            </>
          ) : undefined
        }
      >
        {editingForeshadow && (
          <div className="expanded-single-editor">
            <input
              type="text"
              className="text-input expanded-single-header-input"
              value={editingForeshadow.title}
              onChange={(e) =>
                onUpdateForeshadow(editingForeshadow.id, { title: e.target.value })
              }
              placeholder="伏笔 / 悬念标题…"
            />
            <textarea
              className="textarea-input expanded-single-textarea"
              value={editingForeshadow.detail}
              onChange={(e) =>
                onUpdateForeshadow(editingForeshadow.id, { detail: e.target.value })
              }
              placeholder="详细记录埋笔线索、关联人物、预计回收章节或反转构想…"
              spellCheck={false}
            />
          </div>
        )}
      </ModalDialog>
    </div>
  );
}
