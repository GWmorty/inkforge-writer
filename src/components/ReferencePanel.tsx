import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BookMarked,
  FileUp,
  Loader2,
  Plus,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import type { AiSettings } from '../types/ai';
import { countTextWords, type ReferenceText } from '../types/models';
import {
  buildReferenceAnalysisMessages,
  parseReferenceAnalysisOutput,
  type ParsedReferenceAnalysis,
} from '../utils/analysisParser';
import { resolveTaskProfileId } from '../utils/taskProfiles';

interface ReferencePanelProps {
  references: ReferenceText[];
  aiSettings: AiSettings;
  onAddReference: (title: string, content: string, sourceFileName?: string) => void;
  onUpdateReference: (id: string, patch: Partial<ReferenceText>) => void;
  onDeleteReference: (id: string) => void;
  onImportReferenceFile: () => Promise<void>;
  onApplyAnalysisResult: (refId: string, refTitle: string, parsed: ParsedReferenceAnalysis) => void;
  onStartFanficContinue: (ref: ReferenceText) => void;
}

export function ReferencePanel({
  references,
  aiSettings,
  onAddReference,
  onUpdateReference,
  onDeleteReference,
  onImportReferenceFile,
  onApplyAnalysisResult,
  onStartFanficContinue,
}: ReferencePanelProps) {
  const [selectedId, setSelectedId] = useState<string | null>(references[0]?.id ?? null);
  const [addingManual, setAddingManual] = useState(false);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftContent, setDraftContent] = useState('');

  const [analyzingRefId, setAnalyzingRefId] = useState<string | null>(null);
  const [analysisStreamPreview, setAnalysisStreamPreview] = useState('');
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const activeReqIdRef = useRef<string | null>(null);
  const analyzingMetaRef = useRef<{ id: string; title: string } | null>(null);
  const bufferRef = useRef('');

  const activeRef =
    references.find((r) => r.id === selectedId) ?? references[0] ?? null;

  useEffect(() => {
    if (!window.inkforge) return;

    const offChunk = window.inkforge.onAiStreamChunk((ev) => {
      if (ev.requestId !== activeReqIdRef.current) return;
      if (ev.contentDelta) {
        bufferRef.current += ev.contentDelta;
        setAnalysisStreamPreview(bufferRef.current);
      }
    });

    const offDone = window.inkforge.onAiStreamDone((ev) => {
      if (ev.requestId !== activeReqIdRef.current) return;
      const meta = analyzingMetaRef.current;
      activeReqIdRef.current = null;
      analyzingMetaRef.current = null;
      setAnalyzingRefId(null);

      if (!ev.aborted && meta) {
        const raw = (ev.content || bufferRef.current).trim();
        const parsed = parseReferenceAnalysisOutput(raw);
        onApplyAnalysisResult(meta.id, meta.title, parsed);
        setAnalysisStreamPreview('');
      }
    });

    const offErr = window.inkforge.onAiStreamError((ev) => {
      if (ev.requestId !== activeReqIdRef.current) return;
      activeReqIdRef.current = null;
      analyzingMetaRef.current = null;
      setAnalyzingRefId(null);
      setAnalysisError(ev.error);
    });

    return () => {
      offChunk();
      offDone();
      offErr();
    };
  }, [onApplyAnalysisResult]);

  const handleSaveManual = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftTitle.trim() && !draftContent.trim()) return;
    onAddReference(
      draftTitle.trim() || `参考原文 ${references.length + 1}`,
      draftContent
    );
    setDraftTitle('');
    setDraftContent('');
    setAddingManual(false);
  };

  const handleAnalyzeReference = async (ref: ReferenceText) => {
    if (!window.inkforge || analyzingRefId) return;
    if (ref.content.trim().length < 20) {
      setAnalysisError('参考原文内容过短（少于 20 字），请先粘贴或导入完整片段再拆书分析。');
      return;
    }

    const profileId =
      resolveTaskProfileId(
        aiSettings,
        'extract',
        aiSettings.analysisProfileId ?? aiSettings.activeProfileId ?? undefined
      ) ?? undefined;
    const reqId = `analyze-${Date.now().toString(36)}`;
    activeReqIdRef.current = reqId;
    analyzingMetaRef.current = { id: ref.id, title: ref.title };
    bufferRef.current = '';
    setAnalysisStreamPreview('');
    setAnalysisError(null);
    setAnalyzingRefId(ref.id);

    await window.inkforge.startAiStream({
      requestId: reqId,
      profileId,
      messages: buildReferenceAnalysisMessages(ref.title, ref.content),
      temperature: 0.35,
      maxTokens: 2500,
    });
  };

  const handleStopAnalyze = () => {
    if (activeReqIdRef.current && window.inkforge) {
      void window.inkforge.cancelAiStream(activeReqIdRef.current);
    }
  };

  const analysisProfileId = resolveTaskProfileId(
    aiSettings,
    'extract',
    aiSettings.analysisProfileId ?? aiSettings.activeProfileId ?? undefined
  );
  const analysisProfile =
    aiSettings.profiles.find((p) => p.id === analysisProfileId) ?? null;

  return (
    <div className="ref-panel">
      <div className="ref-toolbar">
        <button
          type="button"
          className="btn-secondary-sm"
          onClick={onImportReferenceFile}
          title="从本地导入 TXT 或 Markdown 原文（自动识别 UTF-8/GBK）"
        >
          <FileUp size={13} />
          <span>导入 TXT/MD</span>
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

      {addingManual && (
        <form className="ref-add-form" onSubmit={handleSaveManual}>
          <input
            type="text"
            className="text-input-sm"
            value={draftTitle}
            onChange={(e) => setDraftTitle(e.target.value)}
            placeholder="参考文标题（如：原著前3章 / 目标文风样稿）"
          />
          <textarea
            className="textarea-input-sm"
            rows={5}
            value={draftContent}
            onChange={(e) => setDraftContent(e.target.value)}
            placeholder="粘贴要投喂给 AI 分析文风、角色与前文的原文内容…"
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

      {references.length === 0 ? (
        <div className="empty-box">
          <BookMarked size={22} />
          <p>还没有投喂参考原文</p>
          <span>
            点击上方「导入 TXT/MD」或「粘贴投喂」，投喂原著或目标文风文章，即可一键让 AI
            拆解文风、角色设定并用于续写与同人创作。
          </span>
        </div>
      ) : (
        <>
          <div className="ref-list">
            {references.map((ref) => {
              const active = activeRef?.id === ref.id;
              return (
                <div
                  key={ref.id}
                  className={`ref-chip ${active ? 'active' : ''}`}
                  onClick={() => setSelectedId(ref.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedId(ref.id);
                    }
                  }}
                >
                  <div className="ref-chip-info">
                    <span className="ref-chip-title">
                      {ref.title}
                      {ref.analysis && <span className="analyzed-dot" title="已拆书分析" />}
                    </span>
                    <span className="ref-chip-meta">
                      {countTextWords(ref.content).total.toLocaleString()} 字
                      {ref.analysis ? ' · 已拆解文风与角色' : ''}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="icon-btn-xs"
                    title="删除这份参考原文"
                    aria-label={`删除 ${ref.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteReference(ref.id);
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              );
            })}
          </div>

          {activeRef && (
            <div className="ref-editor">
              <input
                type="text"
                className="text-input-sm"
                value={activeRef.title}
                onChange={(e) =>
                  onUpdateReference(activeRef.id, { title: e.target.value })
                }
                aria-label="参考文标题"
              />

              <div className="ref-action-strip">
                {analyzingRefId === activeRef.id ? (
                  <button
                    type="button"
                    className="btn-danger-sm"
                    onClick={handleStopAnalyze}
                  >
                    <Square size={12} />
                    <span>停止拆书</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn-primary-sm"
                    disabled={Boolean(analyzingRefId)}
                    onClick={() => void handleAnalyzeReference(activeRef)}
                    title={
                      analysisProfile
                        ? `将使用「${analysisProfile.name}」拆解文风、角色与世界观`
                        : '拆解文风与角色设定'
                    }
                  >
                    <Sparkles size={13} />
                    <span>
                      {activeRef.analysis ? '重新 AI 拆解文风/角色' : '一键 AI 拆解文风与角色'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  className="btn-secondary-sm quick-bar-btn"
                  onClick={() => onStartFanficContinue(activeRef)}
                  title="切到 AI 写作台并自动选中「同人 / 原著仿写续写」模板"
                >
                  <span>去续写/同人</span>
                  <ArrowRight size={12} />
                </button>
              </div>

              {analysisError && <div className="inline-error">{analysisError}</div>}

              {analyzingRefId === activeRef.id && (
                <div className="analysis-progress-box">
                  <div className="analysis-progress-head">
                    <Loader2 size={13} className="spin" />
                    <span>
                      正在拆解文风画像、角色设定、世界观与线索…（使用{' '}
                      {analysisProfile?.name ?? '当前模型'}）
                    </span>
                  </div>
                  {analysisStreamPreview && (
                    <pre className="analysis-stream-log">
                      {analysisStreamPreview.slice(-420)}
                    </pre>
                  )}
                </div>
              )}

              {activeRef.analysis && (
                <div className="analysis-result-card">
                  <div className="analysis-card-title">
                    <Sparkles size={12} />
                    <span>已提取的文风画像与脉络（续写时自动挂载，可直接修改）</span>
                  </div>
                  <label className="mini-field-label">文风画像</label>
                  <textarea
                    className="textarea-input-sm"
                    rows={3}
                    value={activeRef.analysis.styleNotes}
                    onChange={(e) =>
                      onUpdateReference(activeRef.id, {
                        analysis: {
                          ...activeRef.analysis!,
                          styleNotes: e.target.value,
                        },
                      })
                    }
                  />
                  <label className="mini-field-label">原文脉络摘要</label>
                  <textarea
                    className="textarea-input-sm"
                    rows={2}
                    value={activeRef.analysis.summary}
                    onChange={(e) =>
                      onUpdateReference(activeRef.id, {
                        analysis: {
                          ...activeRef.analysis!,
                          summary: e.target.value,
                        },
                      })
                    }
                  />
                </div>
              )}

              <textarea
                className="ref-textarea"
                value={activeRef.content}
                onChange={(e) =>
                  onUpdateReference(activeRef.id, { content: e.target.value })
                }
                placeholder="在此查看或编辑参考原文…"
                spellCheck={false}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
