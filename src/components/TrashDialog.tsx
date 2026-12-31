import { useState } from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import { countTextWords, type DeletedChapter } from '../types/models';
import { ModalDialog } from './ModalDialog';

interface TrashDialogProps {
  open: boolean;
  deletedChapters: DeletedChapter[];
  onClose: () => void;
  onRestore: (chapterId: string) => void;
  onPermanentDelete: (chapterId: string) => void;
  onEmptyTrash: () => void;
}

function formatDeletedTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('zh-CN', { hour12: false });
}

export function TrashDialog({
  open,
  deletedChapters,
  onClose,
  onRestore,
  onPermanentDelete,
  onEmptyTrash,
}: TrashDialogProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const activeItem =
    deletedChapters.find((c) => c.id === selectedId) ?? deletedChapters[0] ?? null;

  return (
    <ModalDialog
      open={open}
      title={`章节回收站（共 ${deletedChapters.length} 章，最多保留最近 30 章）`}
      onClose={onClose}
      width="lg"
      footer={
        <>
          {deletedChapters.length > 0 && (
            <button
              type="button"
              className="btn-danger-sm"
              onClick={onEmptyTrash}
              title="彻底删除回收站中的全部章节"
            >
              <Trash2 size={13} />
              <span>清空回收站</span>
            </button>
          )}
          <div style={{ flex: 1 }} />
          <button type="button" className="btn-secondary" onClick={onClose}>
            关闭
          </button>
        </>
      }
    >
      {deletedChapters.length === 0 ? (
        <div className="empty-box" style={{ minHeight: 220 }}>
          <Trash2 size={24} />
          <p>回收站是空的</p>
          <span>删除的章节会暂存在这里，支持随时一键恢复，并自动同步大纲与章节进度。</span>
        </div>
      ) : (
        <div className="snapshot-layout">
          <div className="snapshot-list">
            {deletedChapters.map((item) => {
              const words = countTextWords(item.content).total;
              return (
                <div
                  key={item.id}
                  className={`snapshot-item ${activeItem?.id === item.id ? 'active' : ''}`}
                  onClick={() => setSelectedId(item.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedId(item.id);
                    }
                  }}
                >
                  <div className="snapshot-item-main">
                    <strong>{item.title}</strong>
                    <span>
                      {words.toLocaleString()} 字 · 删除于 {formatDeletedTime(item.deletedAt)}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="icon-btn-xs"
                    title="彻底删除"
                    onClick={(e) => {
                      e.stopPropagation();
                      onPermanentDelete(item.id);
                    }}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              );
            })}
          </div>

          <div className="snapshot-preview-col">
            {activeItem && (
              <>
                <div className="snapshot-preview-head">
                  <span>
                    {activeItem.title}（{countTextWords(activeItem.content).total.toLocaleString()}{' '}
                    字）
                  </span>
                  <button
                    type="button"
                    className="btn-primary-sm"
                    onClick={() => onRestore(activeItem.id)}
                  >
                    <RotateCcw size={12} />
                    <span>一键恢复到目录</span>
                  </button>
                </div>
                <pre className="snapshot-preview-body">
                  {activeItem.content || '（空章节）'}
                </pre>
              </>
            )}
          </div>
        </div>
      )}
    </ModalDialog>
  );
}
