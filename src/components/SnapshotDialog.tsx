import { useEffect, useMemo, useState } from 'react';
import { History, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type { Chapter, ChapterSnapshot } from '../types/models';
import { collapseEqualLines, computeLineDiff } from '../utils/textDiff';
import { ModalDialog } from './ModalDialog';

interface SnapshotDialogProps {
  open: boolean;
  projectId: string;
  chapter: Chapter | null;
  onClose: () => void;
  onRestoreContent: (content: string, note: string) => void;
  onShowToast: (msg: string) => void;
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('zh-CN', { hour12: false });
}

export function SnapshotDialog({
  open,
  projectId,
  chapter,
  onClose,
  onRestoreContent,
  onShowToast,
}: SnapshotDialogProps) {
  const [snapshots, setSnapshots] = useState<ChapterSnapshot[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [viewMode, setViewMode] = useState<'preview' | 'diff'>('diff');
  const [onlyDiff, setOnlyDiff] = useState(true);

  useEffect(() => {
    if (!open || !chapter || !window.inkforge) return;
    let cancelled = false;
    void window.inkforge.listSnapshots(projectId, chapter.id).then((list) => {
      if (!cancelled) {
        setSnapshots(list);
        setSelectedId(list[0]?.id ?? null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, projectId, chapter]);

  const activeSnap =
    snapshots.find((s) => s.id === selectedId) ?? snapshots[0] ?? null;

  const diffSummary = useMemo(() => {
    if (!activeSnap || !chapter) return { lines: [], added: 0, removed: 0 };
    return computeLineDiff(chapter.content ?? '', activeSnap.content ?? '');
  }, [activeSnap, chapter]);

  const displayDiffItems = useMemo(() => {
    if (!onlyDiff) return diffSummary.lines;
    return collapseEqualLines(diffSummary.lines, 2);
  }, [diffSummary, onlyDiff]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chapter || !window.inkforge || busy) return;
    setBusy(true);
    try {
      const next = await window.inkforge.createSnapshot({
        projectId,
        chapterId: chapter.id,
        title: chapter.title,
        note: note.trim() || '版本备份',
        content: chapter.content,
      });
      setSnapshots(next);
      setSelectedId(next[0]?.id ?? null);
      setNote('');
      onShowToast('已保存章节历史快照');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (snapId: string) => {
    if (!chapter || !window.inkforge) return;
    const next = await window.inkforge.deleteSnapshot(projectId, chapter.id, snapId);
    setSnapshots(next);
    if (selectedId === snapId) {
      setSelectedId(next[0]?.id ?? null);
    }
  };

  return (
    <ModalDialog
      open={open}
      title={`历史版本快照 · ${chapter?.title ?? ''}`}
      onClose={onClose}
      width="lg"
    >
      <form className="snapshot-create-row" onSubmit={handleCreate}>
        <input
          type="text"
          className="text-input"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="快照备注（例如：AI 大改前备份 / 初稿定稿）"
        />
        <button type="submit" className="btn-primary" disabled={busy || !chapter}>
          <Plus size={14} />
          <span>保存当前版本</span>
        </button>
      </form>

      {snapshots.length === 0 ? (
        <div className="empty-box">
          <History size={22} />
          <p>本章还没有保存过历史快照</p>
          <span>大改剧情或批量 AI 润色前，点击上方「保存当前版本」（或按 Ctrl+Shift+S）即可随时回退。</span>
        </div>
      ) : (
        <div className="snapshot-layout">
          <div className="snapshot-list">
            {snapshots.map((snap) => (
              <div
                key={snap.id}
                className={`snapshot-item ${snap.id === activeSnap?.id ? 'active' : ''}`}
                onClick={() => setSelectedId(snap.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedId(snap.id);
                  }
                }}
              >
                <div className="snapshot-item-main">
                  <strong>{snap.note}</strong>
                  <span>
                    {formatDateTime(snap.createdAt)} · {snap.wordCount.toLocaleString()} 字
                  </span>
                </div>
                <button
                  type="button"
                  className="icon-btn-xs"
                  title="删除快照"
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleDelete(snap.id);
                  }}
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>

          {activeSnap && (
            <div className="snapshot-preview-col">
              <div className="snapshot-preview-head">
                <div className="snapshot-view-tabs">
                  <button
                    type="button"
                    className={`snapshot-view-tab ${viewMode === 'diff' ? 'active' : ''}`}
                    onClick={() => setViewMode('diff')}
                  >
                    <span>与当前正文对比</span>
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
                    <span>预览原文（{activeSnap.wordCount.toLocaleString()} 字）</span>
                  </button>
                </div>
                <div className="snapshot-preview-actions">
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
                  <button
                    type="button"
                    className="btn-primary-sm"
                    onClick={() => {
                      onRestoreContent(activeSnap.content, activeSnap.note);
                      onClose();
                    }}
                  >
                    <RotateCcw size={12} />
                    <span>恢复此版本</span>
                  </button>
                </div>
              </div>
              {viewMode === 'preview' ? (
                <pre className="snapshot-preview-body">
                  {activeSnap.content || '（该版本正文为空）'}
                </pre>
              ) : diffSummary.added === 0 && diffSummary.removed === 0 ? (
                <div className="snapshot-diff-empty">
                  该快照与当前正文完全一致，没有任何差异。
                </div>
              ) : (
                <div className="snapshot-diff-view" role="region" aria-label="快照差异对比">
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
                      item.type === 'add'
                        ? item.newLine ?? ''
                        : item.oldLine ?? '';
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
      )}
    </ModalDialog>
  );
}
