import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Copy,
  Download,
  FolderOpen,
  RefreshCw,
  ScrollText,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { DiagnosticLogEntry } from '../types/electron';
import { ModalDialog } from './ModalDialog';

interface LogViewerDialogProps {
  open: boolean;
  embedded?: boolean;
  onClose: () => void;
  onShowToast: (msg: string) => void;
}

export function LogViewerDialog({
  open,
  embedded = false,
  onClose,
  onShowToast,
}: LogViewerDialogProps) {
  const [entries, setEntries] = useState<DiagnosticLogEntry[]>([]);
  const [filter, setFilter] = useState<'all' | 'warn_err' | 'llm'>('all');
  const [loading, setLoading] = useState(false);

  const loadLogs = useCallback(async () => {
    if (!window.inkforge) return;
    setLoading(true);
    try {
      const list = await window.inkforge.getDiagnosticLogs(350);
      setEntries([...list].reverse());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      void loadLogs();
    }
  }, [open, loadLogs]);

  const filtered = useMemo(() => {
    if (filter === 'warn_err') {
      return entries.filter((e) => e.level === 'error' || e.level === 'warn');
    }
    if (filter === 'llm') {
      return entries.filter((e) => e.scope === 'llm' || e.scope === 'job');
    }
    return entries;
  }, [entries, filter]);

  const errorCount = useMemo(
    () => entries.filter((e) => e.level === 'error').length,
    [entries]
  );

  const handleExport = async () => {
    if (!window.inkforge) return;
    const res = await window.inkforge.exportDiagnosticLogs();
    if (!res.canceled && res.filePath) {
      onShowToast(`诊断日志已导出：${res.filePath}`);
    }
  };

  const handleCopy = async () => {
    if (!window.inkforge) return;
    const text = await window.inkforge.getDiagnosticBundleText();
    try {
      await navigator.clipboard.writeText(text);
      onShowToast('已复制脱敏诊断日志到剪贴板，可直接粘贴发给开发者排查');
    } catch {
      onShowToast('复制失败，请使用「导出诊断日志」按钮');
    }
  };

  const handleClear = async () => {
    if (!window.inkforge) return;
    await window.inkforge.clearDiagnosticLogs();
    setEntries([]);
    onShowToast('已清空今日诊断日志');
  };

  const footerActions = (
    <>
      <button
        type="button"
        className="btn-ghost-sm"
        onClick={() => void window.inkforge?.openDataDir()}
        title="在资源管理器打开本地作品与配置数据目录"
      >
        <FolderOpen size={13} />
        <span>打开数据目录</span>
      </button>
      <button
        type="button"
        className="btn-ghost-sm"
        onClick={() => void window.inkforge?.openLogsDir()}
        title="在资源管理器打开本地 logs 文件夹（自动保留最近 7 天）"
      >
        <FolderOpen size={13} />
        <span>打开日志目录</span>
      </button>
      <button
        type="button"
        className="btn-ghost-sm"
        onClick={() => void handleClear()}
      >
        <Trash2 size={13} />
        <span>清空今日日志</span>
      </button>
      <div style={{ flex: 1 }} />
      <button type="button" className="btn-secondary" onClick={() => void handleCopy()}>
        <Copy size={13} />
        <span>复制日志</span>
      </button>
      <button type="button" className="btn-primary" onClick={() => void handleExport()}>
        <Download size={13} />
        <span>一键导出 .log</span>
      </button>
    </>
  );

  const mainContent = (
      <div className="log-viewer-root">
        <div className="log-privacy-banner">
          <ShieldCheck size={14} />
          <span>
            隐私保护：日志仅记录接口状态码、模型名、耗时与异常堆栈，<strong>自动脱敏所有 API Key 且绝不包含任何小说正文</strong>，可放心发给朋友或开发者排查问题。
          </span>
        </div>

        <div className="log-toolbar">
          <div className="filter-pill-row">
            <button
              type="button"
              className={`filter-pill ${filter === 'all' ? 'active' : ''}`}
              onClick={() => setFilter('all')}
            >
              全部 ({entries.length})
            </button>
            <button
              type="button"
              className={`filter-pill ${filter === 'warn_err' ? 'active' : ''}`}
              onClick={() => setFilter('warn_err')}
            >
              异常与警告 ({errorCount})
            </button>
            <button
              type="button"
              className={`filter-pill ${filter === 'llm' ? 'active' : ''}`}
              onClick={() => setFilter('llm')}
            >
              模型与后台任务
            </button>
          </div>

          <button
            type="button"
            className="btn-ghost-sm"
            onClick={() => void loadLogs()}
            disabled={loading}
          >
            <RefreshCw size={12} className={loading ? 'spin' : ''} />
            <span>刷新</span>
          </button>
        </div>

        {filtered.length === 0 ? (
          <div className="empty-box" style={{ minHeight: 220 }}>
            <ScrollText size={22} />
            <p>暂无匹配的诊断日志</p>
            <span>发起模型测试、拆书或续写后，这里的日志会实时更新并同步写入本地文件。</span>
          </div>
        ) : (
          <div className="log-table-box">
            {filtered.map((item, idx) => (
              <div key={`${item.timestamp}-${idx}`} className={`log-row level-${item.level}`}>
                <span className="log-time">
                  {item.timestamp.replace('T', ' ').slice(11, 19)}
                </span>
                <span className={`log-level-badge level-${item.level}`}>
                  {item.level.toUpperCase()}
                </span>
                <span className="log-scope">[{item.scope}]</span>
                <span className="log-msg">
                  {item.message}
                  {item.meta ? <span className="log-meta"> · {item.meta}</span> : null}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
  );

  if (embedded) {
    return (
      <div className="embedded-settings-pane">
        <div className="embedded-settings-scroll">{mainContent}</div>
        <div className="embedded-settings-footer">{footerActions}</div>
      </div>
    );
  }

  return (
    <ModalDialog
      open={open}
      title="运行诊断日志（用于排查报错与反馈问题）"
      onClose={onClose}
      width="xl"
      footer={footerActions}
    >
      {mainContent}
    </ModalDialog>
  );
}
