import { useEffect, useState } from 'react';
import { History, Plus, RotateCcw, Trash2 } from 'lucide-react';
import type { Chapter, ChapterSnapshot } from '../types/models';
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
                <span>预览（{activeSnap.wordCount.toLocaleString()} 字）</span>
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
              <pre className="snapshot-preview-body">
                {activeSnap.content || '（该版本正文为空）'}
              </pre>
            </div>
          )}
        </div>
      )}
    </ModalDialog>
  );
}
