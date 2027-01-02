import { useMemo, useState } from 'react';
import { ReplaceAll, Search, Undo2 } from 'lucide-react';
import type { Chapter, ProjectData } from '../types/models';
import {
  applyBookReplace,
  scanBookMatches,
  type BookReplaceOptions,
} from '../utils/bookReplace';
import { ModalDialog } from './ModalDialog';

interface FindReplaceDialogProps {
  open: boolean;
  project: ProjectData;
  activeChapter: Chapter | null;
  onClose: () => void;
  onApplyProject: (nextProject: ProjectData, toastMessage: string) => void;
  onSelectChapter: (chapterId: string) => void;
  onShowToast: (msg: string) => void;
}

export function FindReplaceDialog({
  open,
  project,
  activeChapter,
  onClose,
  onApplyProject,
  onSelectChapter,
  onShowToast,
}: FindReplaceDialogProps) {
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [scope, setScope] = useState<'chapter' | 'book'>('book');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [includeLore, setIncludeLore] = useState(true);
  const [includeOutline, setIncludeOutline] = useState(true);
  const [includeForeshadows, setIncludeForeshadows] = useState(true);
  const [undoSnapshot, setUndoSnapshot] = useState<ProjectData | null>(null);
  const [lastSummary, setLastSummary] = useState<string | null>(null);

  const options: BookReplaceOptions = useMemo(
    () => ({
      scope,
      caseSensitive,
      includeLore,
      includeOutline,
      includeForeshadows,
    }),
    [scope, caseSensitive, includeLore, includeOutline, includeForeshadows]
  );

  const matches = useMemo(
    () => scanBookMatches(project, activeChapter?.id ?? null, query, options),
    [project, activeChapter?.id, query, options]
  );

  const handleExecuteReplace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query || matches.totalMatches === 0) return;

    const { nextProject, stats } = applyBookReplace(
      project,
      activeChapter?.id ?? null,
      query,
      replacement,
      options
    );
    if (stats.totalReplacements === 0) {
      onShowToast('未找到可替换的内容');
      return;
    }

    // 若当前章节正文将被改动，先自动创建一条写前快照
    const activeWillChange =
      activeChapter &&
      nextProject.chapters.some(
        (ch) => ch.id === activeChapter.id && ch.content !== activeChapter.content
      );
    if (activeWillChange && window.inkforge) {
      try {
        await window.inkforge.createSnapshot({
          projectId: project.id,
          chapterId: activeChapter.id,
          title: activeChapter.title,
          note: `整书替换前自动备份（${query} → ${replacement || '删除'}）`,
          content: activeChapter.content,
        });
      } catch {
        // 快照失败不阻断替换，但保留弹窗内一键撤销
      }
    }

    const parts: string[] = [];
    if (stats.chapterReplacements > 0) {
      parts.push(`正文 ${stats.chapterReplacements} 处（${stats.chaptersChanged} 章）`);
    }
    if (stats.loreReplacements > 0) parts.push(`设定卡 ${stats.loreReplacements} 处`);
    if (stats.outlineReplacements > 0) parts.push(`大纲 ${stats.outlineReplacements} 处`);
    if (stats.foreshadowReplacements > 0) parts.push(`伏笔 ${stats.foreshadowReplacements} 处`);
    const summaryText = `已替换 ${stats.totalReplacements} 处：${parts.join('、')}`;

    setUndoSnapshot(project);
    setLastSummary(summaryText);
    onApplyProject(nextProject, summaryText);
  };

  const handleUndo = () => {
    if (!undoSnapshot) return;
    onApplyProject(undoSnapshot, '已撤销上次查找替换');
    setUndoSnapshot(null);
    setLastSummary(null);
  };

  return (
    <ModalDialog
      open={open}
      title="查找与整书替换（Ctrl+H）"
      onClose={onClose}
      width="lg"
    >
      <form className="replace-form" onSubmit={(e) => void handleExecuteReplace(e)}>
        <div className="replace-fields">
          <label className="replace-field">
            <span>查找内容</span>
            <div className="replace-input-wrap">
              <Search size={14} />
              <input
                type="text"
                className="text-input"
                autoFocus
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setLastSummary(null);
                }}
                placeholder="输入要查找的词句、人名或地名…"
              />
            </div>
          </label>
          <label className="replace-field">
            <span>替换为</span>
            <div className="replace-input-wrap">
              <ReplaceAll size={14} />
              <input
                type="text"
                className="text-input"
                value={replacement}
                onChange={(e) => setReplacement(e.target.value)}
                placeholder="留空则删除匹配文本"
              />
            </div>
          </label>
        </div>

        <div className="replace-options-row">
          <div className="replace-scope-group" role="radiogroup" aria-label="替换范围">
            <button
              type="button"
              className={`replace-scope-btn ${scope === 'chapter' ? 'active' : ''}`}
              onClick={() => setScope('chapter')}
            >
              当前章节
            </button>
            <button
              type="button"
              className={`replace-scope-btn ${scope === 'book' ? 'active' : ''}`}
              onClick={() => setScope('book')}
            >
              整本书（{project.chapters.length} 章）
            </button>
          </div>

          <div className="replace-checks">
            <label>
              <input
                type="checkbox"
                checked={includeLore}
                onChange={(e) => setIncludeLore(e.target.checked)}
              />
              <span>设定卡</span>
            </label>
            <label>
              <input
                type="checkbox"
                checked={includeOutline}
                onChange={(e) => setIncludeOutline(e.target.checked)}
              />
              <span>大纲</span>
            </label>
            <label>
              <input
                type="checkbox"
                checked={includeForeshadows}
                onChange={(e) => setIncludeForeshadows(e.target.checked)}
              />
              <span>伏笔</span>
            </label>
            <label>
              <input
                type="checkbox"
                checked={caseSensitive}
                onChange={(e) => setCaseSensitive(e.target.checked)}
              />
              <span>区分大小写</span>
            </label>
          </div>
        </div>

        <div className="replace-summary-bar">
          <div className="replace-stats">
            {!query ? (
              <span>输入关键词后实时统计匹配结果。</span>
            ) : matches.totalMatches === 0 ? (
              <span>未找到与「{query}」匹配的文本。</span>
            ) : (
              <span>
                共命中 <strong>{matches.totalMatches}</strong> 处：正文{' '}
                {matches.chapterMatches} 处（{matches.chapterItems.length} 章）
                {includeLore ? ` · 设定卡 ${matches.loreMatches} 处` : ''}
                {includeOutline ? ` · 大纲 ${matches.outlineMatches} 处` : ''}
                {includeForeshadows ? ` · 伏笔 ${matches.foreshadowMatches} 处` : ''}
              </span>
            )}
          </div>
          <div className="replace-actions">
            {undoSnapshot && (
              <button type="button" className="btn-ghost-sm" onClick={handleUndo}>
                <Undo2 size={13} />
                <span>撤销本次替换</span>
              </button>
            )}
            <button
              type="submit"
              className="btn-primary"
              disabled={!query || matches.totalMatches === 0}
            >
              <ReplaceAll size={14} />
              <span>执行替换（{matches.totalMatches}）</span>
            </button>
          </div>
        </div>

        {lastSummary && <div className="replace-result-banner">{lastSummary}</div>}

        {matches.chapterItems.length > 0 && (
          <div className="replace-match-list">
            <div className="replace-match-list-head">正文命中章节（点击跳转）</div>
            {matches.chapterItems.slice(0, 60).map((item) => (
              <button
                key={item.chapterId}
                type="button"
                className="replace-match-item"
                onClick={() => {
                  onSelectChapter(item.chapterId);
                  onClose();
                }}
              >
                <div className="replace-match-title">
                  <strong>{item.chapterTitle}</strong>
                  <span>{item.count} 处</span>
                </div>
                {item.snippet && <p className="replace-match-snippet">{item.snippet}</p>}
              </button>
            ))}
            {matches.chapterItems.length > 60 && (
              <div className="replace-match-more">
                另有 {matches.chapterItems.length - 60} 个章节命中，执行替换时会一并处理。
              </div>
            )}
          </div>
        )}
      </form>
    </ModalDialog>
  );
}
