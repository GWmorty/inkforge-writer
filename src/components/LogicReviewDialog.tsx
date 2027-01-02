import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  Square,
  Wand2,
} from 'lucide-react';
import type { AiSettings } from '../types/ai';
import type { Chapter, ProjectData } from '../types/models';
import { resolveStyleGuard } from '../utils/antiAiStyle';
import {
  buildLogicAuditMessages,
  buildLogicFixMessages,
  evaluateWordFidelity,
  LOGIC_CATEGORY_LABELS,
  parseLogicAuditOutput,
  type LogicAuditReport,
} from '../utils/logicReview';
import { runAiStreamOnce } from '../utils/streamRunner';
import { resolveTaskProfileId } from '../utils/taskProfiles';
import { collapseEqualLines, computeLineDiff } from '../utils/textDiff';
import { ModalDialog } from './ModalDialog';

interface LogicReviewDialogProps {
  open: boolean;
  project: ProjectData;
  chapter: Chapter | null;
  aiSettings: AiSettings;
  onClose: () => void;
  onApplyRevised: (content: string, note: string) => void;
  onShowToast: (msg: string) => void;
}

export function LogicReviewDialog({
  open,
  project,
  chapter,
  aiSettings,
  onClose,
  onApplyRevised,
  onShowToast,
}: LogicReviewDialogProps) {
  const [phase, setPhase] = useState<'idle' | 'auditing' | 'fixing'>('idle');
  const [report, setReport] = useState<LogicAuditReport | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [revisedText, setRevisedText] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'diff' | 'preview'>('diff');
  const [onlyDiff, setOnlyDiff] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort();
      abortRef.current = null;
      setPhase('idle');
      return;
    }
    setReport(null);
    setSelectedIds(new Set());
    setRevisedText(null);
    setErrorMsg(null);
  }, [open, chapter?.id]);

  const busy = phase !== 'idle';

  const fidelity = useMemo(() => {
    if (!chapter || revisedText === null) return null;
    return evaluateWordFidelity(chapter.content ?? '', revisedText);
  }, [chapter, revisedText]);

  const diffSummary = useMemo(() => {
    if (!chapter || revisedText === null) {
      return { lines: [], added: 0, removed: 0 };
    }
    return computeLineDiff(chapter.content ?? '', revisedText);
  }, [chapter, revisedText]);

  const displayDiffItems = useMemo(() => {
    if (!onlyDiff) return diffSummary.lines;
    return collapseEqualLines(diffSummary.lines, 2);
  }, [diffSummary, onlyDiff]);

  const handleStop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setPhase('idle');
  };

  const handleStartAudit = async () => {
    if (!chapter || busy) return;
    if (!(chapter.content ?? '').trim()) {
      onShowToast('当前章节正文为空，无需审稿');
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setPhase('auditing');
    setErrorMsg(null);
    setRevisedText(null);

    try {
      const profileId = resolveTaskProfileId(
        aiSettings,
        'polish',
        aiSettings.analysisProfileId ?? aiSettings.activeProfileId ?? undefined
      );
      const res = await runAiStreamOnce({
        profileId,
        messages: buildLogicAuditMessages(project, chapter),
        temperature: 0.15,
        maxTokens: 2400,
        signal: controller.signal,
      });
      if (res.aborted) return;

      const parsed = parseLogicAuditOutput(res.content);
      setReport(parsed);
      // 默认勾选全部硬伤，阅读风险由作者按需决定是否修
      setSelectedIds(
        new Set(parsed.issues.filter((i) => i.severity === 'hard').map((i) => i.id))
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      abortRef.current = null;
      setPhase('idle');
    }
  };

  const handleStartFix = async () => {
    if (!chapter || !report || busy) return;
    const selected = report.issues.filter((i) => selectedIds.has(i.id));
    if (selected.length === 0) {
      onShowToast('请至少勾选一条需要修复的问题');
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setPhase('fixing');
    setErrorMsg(null);

    try {
      const profileId = resolveTaskProfileId(
        aiSettings,
        'polish',
        aiSettings.activeProfileId ?? undefined
      );
      const styleGuard = resolveStyleGuard(project);
      const res = await runAiStreamOnce({
        profileId,
        messages: buildLogicFixMessages(project, chapter, selected, styleGuard),
        temperature: 0.35,
        maxTokens: Math.max(2400, Math.min(8192, Math.ceil((chapter.content.length + 600) * 1.6))),
        signal: controller.signal,
      });
      if (res.aborted) return;

      const cleaned = res.content
        .trim()
        .replace(/^```(?:markdown|text|md)?\s*\n?/i, '')
        .replace(/\n?```$/, '')
        .trim();
      if (!cleaned) {
        throw new Error('模型未返回有效修订正文');
      }
      setRevisedText(cleaned);
      setViewMode('diff');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      abortRef.current = null;
      setPhase('idle');
    }
  };

  const handleApply = async () => {
    if (!chapter || revisedText === null) return;
    if (window.inkforge) {
      try {
        await window.inkforge.createSnapshot({
          projectId: project.id,
          chapterId: chapter.id,
          title: chapter.title,
          note: '逻辑审稿修复前自动备份',
          content: chapter.content,
        });
      } catch {
        // 快照失败不阻断应用，仍可通过编辑器一键撤回
      }
    }
    onApplyRevised(
      revisedText,
      `已应用逻辑审稿修订稿（${fidelity?.ratio ?? 100}% 字数保真，可一键撤回）`
    );
    onClose();
  };

  const toggleIssue = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const hardCount = report?.issues.filter((i) => i.severity === 'hard').length ?? 0;
  const riskCount = report?.issues.filter((i) => i.severity === 'risk').length ?? 0;

  return (
    <ModalDialog
      open={open}
      title={`写后逻辑审稿 · ${chapter?.title ?? ''}`}
      onClose={onClose}
      width="lg"
    >
      <div className="logic-review-root">
        <div className="logic-review-toolbar">
          <div className="logic-review-hint">
            自动对照上一章结尾、核心设定、人物状态时间线、相邻大纲与未回收伏笔，排查连续性与信息差硬伤。
          </div>
          <div className="logic-review-actions">
            {busy ? (
              <button type="button" className="btn-secondary" onClick={handleStop}>
                <Square size={13} />
                <span>停止</span>
              </button>
            ) : (
              <button
                type="button"
                className="btn-primary"
                onClick={() => void handleStartAudit()}
                disabled={!chapter}
              >
                <ShieldCheck size={14} />
                <span>{report ? '重新审稿' : '开始逻辑审稿'}</span>
              </button>
            )}
          </div>
        </div>

        {busy && (
          <div className="logic-review-loading">
            <Loader2 size={15} className="spin" />
            <span>
              {phase === 'auditing'
                ? '正在核对前文连续性、设定与角色信息差…'
                : '正在按勾选问题执行字数保真（97%–101%）定向修复…'}
            </span>
          </div>
        )}

        {errorMsg && <div className="logic-review-error">{errorMsg}</div>}

        {report && !busy && revisedText === null && (
          <>
            <div
              className={`logic-review-summary ${
                report.verdict === 'pass' ? 'is-pass' : 'is-issues'
              }`}
            >
              {report.verdict === 'pass' ? (
                <CheckCircle2 size={16} />
              ) : (
                <AlertTriangle size={16} />
              )}
              <div className="logic-review-summary-text">
                <strong>
                  {report.verdict === 'pass'
                    ? '审稿通过'
                    : `发现 ${hardCount} 处硬伤 · ${riskCount} 处阅读风险`}
                </strong>
                <span>{report.summary}</span>
              </div>
              {report.issues.length > 0 && (
                <button
                  type="button"
                  className="btn-primary-sm"
                  onClick={() => void handleStartFix()}
                  disabled={selectedIds.size === 0}
                >
                  <Wand2 size={13} />
                  <span>按勾选修复（{selectedIds.size}）</span>
                </button>
              )}
            </div>

            {report.issues.length > 0 && (
              <div className="logic-issue-list">
                {report.issues.map((issue) => {
                  const checked = selectedIds.has(issue.id);
                  return (
                    <label
                      key={issue.id}
                      className={`logic-issue-card is-${issue.severity} ${
                        checked ? 'is-checked' : ''
                      }`}
                    >
                      <div className="logic-issue-head">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleIssue(issue.id)}
                        />
                        <span className={`logic-badge is-${issue.severity}`}>
                          {issue.severity === 'hard' ? '硬伤' : '风险'}
                        </span>
                        <span className="logic-cat-tag">
                          {LOGIC_CATEGORY_LABELS[issue.category]}
                        </span>
                        <strong>{issue.title}</strong>
                      </div>
                      {issue.quote && (
                        <div className="logic-issue-quote">“{issue.quote}”</div>
                      )}
                      {issue.evidence && (
                        <div className="logic-issue-detail">依据：{issue.evidence}</div>
                      )}
                      {issue.suggestion && (
                        <div className="logic-issue-detail is-suggestion">
                          建议：{issue.suggestion}
                        </div>
                      )}
                    </label>
                  );
                })}
              </div>
            )}
          </>
        )}

        {revisedText !== null && fidelity && (
          <div className="logic-fix-result">
            <div className={`logic-fidelity-bar is-${fidelity.status}`}>
              <span>
                原文 <strong>{fidelity.originalWords.toLocaleString()}</strong> 字 → 修后{' '}
                <strong>{fidelity.revisedWords.toLocaleString()}</strong> 字（
                <strong>{fidelity.ratio}%</strong>）· {fidelity.label}
              </span>
              <div className="logic-review-actions">
                <button
                  type="button"
                  className="btn-ghost-sm"
                  onClick={() => setRevisedText(null)}
                >
                  返回问题列表
                </button>
                <button
                  type="button"
                  className="btn-primary-sm"
                  onClick={() => void handleApply()}
                >
                  <span>应用到当前章节</span>
                </button>
              </div>
            </div>

            <div className="snapshot-preview-head">
              <div className="snapshot-view-tabs">
                <button
                  type="button"
                  className={`snapshot-view-tab ${viewMode === 'diff' ? 'active' : ''}`}
                  onClick={() => setViewMode('diff')}
                >
                  <span>改动 Diff</span>
                  <span className="snapshot-diff-badge">
                    <em className="is-add">+{diffSummary.added}</em>
                    <em className="is-del">-{diffSummary.removed}</em>
                  </span>
                </button>
                <button
                  type="button"
                  className={`snapshot-view-tab ${viewMode === 'preview' ? 'active' : ''}`}
                  onClick={() => setViewMode('preview')}
                >
                  <span>预览修后全文</span>
                </button>
              </div>
              {viewMode === 'diff' && (
                <label className="snapshot-only-diff-toggle">
                  <input
                    type="checkbox"
                    checked={onlyDiff}
                    onChange={(e) => setOnlyDiff(e.target.checked)}
                  />
                  <span>只看差异</span>
                </label>
              )}
            </div>

            {viewMode === 'preview' ? (
              <pre className="snapshot-preview-body">{revisedText}</pre>
            ) : diffSummary.added === 0 && diffSummary.removed === 0 ? (
              <div className="snapshot-diff-empty">修订结果与原文一致，未产生实质改动。</div>
            ) : (
              <div className="snapshot-diff-view" role="region" aria-label="逻辑修复差异对比">
                {displayDiffItems.map((item, idx) => {
                  if (item.type === 'skip') {
                    return (
                      <div key={`skip-${idx}`} className="snapshot-diff-skip">
                        ⋯ 已折叠 {item.count} 行相同内容 ⋯
                      </div>
                    );
                  }
                  const sign = item.type === 'add' ? '+' : item.type === 'del' ? '-' : ' ';
                  const lineNum =
                    item.type === 'add' ? item.newLine ?? '' : item.oldLine ?? '';
                  return (
                    <div key={`line-${idx}`} className={`snapshot-diff-line is-${item.type}`}>
                      <span className="snapshot-diff-ln">{lineNum}</span>
                      <span className="snapshot-diff-sign">{sign}</span>
                      <span className="snapshot-diff-text">{item.text || ' '}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </ModalDialog>
  );
}
