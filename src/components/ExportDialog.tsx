import { useState } from 'react';
import { Download, FileText, BookOpen } from 'lucide-react';
import type { Chapter, ProjectData } from '../types/models';
import { formatBookExport, formatChapterExport } from '../utils/exportFormat';
import { ModalDialog } from './ModalDialog';

interface ExportDialogProps {
  open: boolean;
  project: ProjectData;
  activeChapter: Chapter | null;
  onClose: () => void;
  onExport: (defaultFileName: string, content: string, format: 'txt' | 'md') => Promise<void>;
}

export function ExportDialog({
  open,
  project,
  activeChapter,
  onClose,
  onExport,
}: ExportDialogProps) {
  const [scope, setScope] = useState<'chapter' | 'book'>('chapter');
  const [format, setFormat] = useState<'md' | 'txt'>('txt');
  const [exporting, setExporting] = useState(false);

  const handleExport = async () => {
    if (exporting) return;
    setExporting(true);
    try {
      if (scope === 'chapter' && activeChapter) {
        const content = formatChapterExport(activeChapter, format);
        await onExport(activeChapter.title || project.title, content, format);
      } else {
        const content = formatBookExport(project, format);
        await onExport(project.title, content, format);
      }
      onClose();
    } finally {
      setExporting(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      title="导出文稿"
      onClose={onClose}
      width="sm"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={handleExport}
            disabled={exporting}
          >
            <Download size={15} />
            <span>{exporting ? '正在导出…' : '选择位置并导出'}</span>
          </button>
        </>
      }
    >
      <div className="export-form">
        <div className="form-field">
          <label>导出范围</label>
          <div className="export-choice-row">
            <button
              type="button"
              className={`export-choice ${scope === 'chapter' ? 'active' : ''}`}
              onClick={() => setScope('chapter')}
              disabled={!activeChapter}
            >
              <FileText size={16} />
              <div>
                <strong>{project.kind === 'article' ? '当前文章' : '当前章节'}</strong>
                <span>{activeChapter?.title ?? '无选中'}</span>
              </div>
            </button>
            <button
              type="button"
              className={`export-choice ${scope === 'book' ? 'active' : ''}`}
              onClick={() => setScope('book')}
            >
              <BookOpen size={16} />
              <div>
                <strong>整部作品</strong>
                <span>共 {project.chapters.length} 篇/章</span>
              </div>
            </button>
          </div>
        </div>

        <div className="form-field">
          <label>文件格式</label>
          <div className="export-choice-row">
            <button
              type="button"
              className={`export-choice ${format === 'txt' ? 'active' : ''}`}
              onClick={() => setFormat('txt')}
            >
              <div>
                <strong>纯文本 (.txt)</strong>
                <span>适合网文平台投稿与通用阅读</span>
              </div>
            </button>
            <button
              type="button"
              className={`export-choice ${format === 'md' ? 'active' : ''}`}
              onClick={() => setFormat('md')}
            >
              <div>
                <strong>Markdown (.md)</strong>
                <span>保留分卷、章节标题与备注结构</span>
              </div>
            </button>
          </div>
        </div>
      </div>
    </ModalDialog>
  );
}
