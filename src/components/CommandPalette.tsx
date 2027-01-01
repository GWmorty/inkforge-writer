import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { ModalDialog } from './ModalDialog';
import type { ProjectData, ProjectSummary } from '../types/models';

export type SearchResultKind =
  | 'project'
  | 'chapter-title'
  | 'chapter-content'
  | 'lore'
  | 'foreshadow'
  | 'reference';

export interface SearchResult {
  key: string;
  kind: SearchResultKind;
  group: string;
  title: string;
  snippet?: string;
  chapterId?: string;
  projectId?: string;
  loreId?: string;
  matchIndex?: number;
}

const SNIPPET_RADIUS = 40;

/**
 * 纯函数搜索：作品 / 章节（标题+正文）/ 设定 / 伏笔 / 参考作品。
 * 返回按分组顺序排列的扁平结果数组。
 */
export function buildSearchResults(
  query: string,
  project: ProjectData | null,
  projects: ProjectSummary[]
): SearchResult[] {
  const q = query.trim().toLowerCase();
  if (q.length < 1) return [];

  const results: SearchResult[] = [];

  // 作品
  const projectMatches = projects
    .filter(
      (p) =>
        (p.title ?? '').toLowerCase().includes(q) ||
        (p.description ?? '').toLowerCase().includes(q)
    )
    .slice(0, 5);
  for (const p of projectMatches) {
    results.push({
      key: `project-${p.id}`,
      kind: 'project',
      group: '作品',
      title: p.title,
      snippet: p.description || undefined,
      projectId: p.id,
    });
  }

  if (!project) {
    return results;
  }

  // 章节（每章最多 1 条，按章节顺序，最多 8 条）
  let chapterCount = 0;
  for (const ch of project.chapters) {
    if (chapterCount >= 8) break;
    const titleLower = (ch.title ?? '').toLowerCase();
    const content = ch.content ?? '';
    const contentLower = content.toLowerCase();

    if (titleLower.includes(q)) {
      results.push({
        key: `chapter-title-${ch.id}`,
        kind: 'chapter-title',
        group: '章节',
        title: ch.title,
        chapterId: ch.id,
      });
      chapterCount += 1;
      continue;
    }

    const idx = contentLower.indexOf(q);
    if (idx >= 0) {
      const start = Math.max(0, idx - SNIPPET_RADIUS);
      const end = Math.min(content.length, idx + q.length + SNIPPET_RADIUS);
      results.push({
        key: `chapter-content-${ch.id}`,
        kind: 'chapter-content',
        group: '章节',
        title: ch.title,
        snippet: content.slice(start, end),
        chapterId: ch.id,
        matchIndex: idx,
      });
      chapterCount += 1;
    }
  }

  // 设定
  const loreMatches = project.lore
    .filter(
      (item) =>
        (item.name ?? '').toLowerCase().includes(q) ||
        (item.description ?? '').toLowerCase().includes(q) ||
        (item.tags ?? []).some((tag) => tag.toLowerCase().includes(q))
    )
    .slice(0, 5);
  for (const item of loreMatches) {
    results.push({
      key: `lore-${item.id}`,
      kind: 'lore',
      group: '设定',
      title: item.name,
      snippet: item.description ? item.description.slice(0, 80) : undefined,
      loreId: item.id,
      projectId: project.id,
    });
  }

  // 伏笔
  const foreshadowMatches = project.foreshadows
    .filter(
      (item) =>
        (item.title ?? '').toLowerCase().includes(q) ||
        (item.detail ?? '').toLowerCase().includes(q)
    )
    .slice(0, 5);
  for (const item of foreshadowMatches) {
    results.push({
      key: `foreshadow-${item.id}`,
      kind: 'foreshadow',
      group: '伏笔',
      title: item.title,
      snippet: item.detail ? item.detail.slice(0, 80) : undefined,
      projectId: project.id,
    });
  }

  // 参考作品
  const referenceMatches = project.references
    .filter((ref) => (ref.title ?? '').toLowerCase().includes(q))
    .slice(0, 3);
  for (const ref of referenceMatches) {
    results.push({
      key: `reference-${ref.id}`,
      kind: 'reference',
      group: '参考作品',
      title: ref.title,
      projectId: project.id,
    });
  }

  return results;
}

interface CommandPaletteProps {
  open: boolean;
  projects: ProjectSummary[];
  project: ProjectData | null;
  onClose: () => void;
  onOpenProject: (id: string) => void;
  onOpenChapter: (chapterId: string, matchIndex?: number) => void;
  onOpenWorldHub: () => void;
  onOpenOutlineHub: () => void;
}

const GROUP_ORDER = ['作品', '章节', '设定', '伏笔', '参考作品'];

export function CommandPalette({
  open,
  projects,
  project,
  onClose,
  onOpenProject,
  onOpenChapter,
  onOpenWorldHub,
  onOpenOutlineHub,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const results = useMemo(
    () => buildSearchResults(query, project, projects),
    [query, project, projects]
  );

  const grouped = useMemo(() => {
    const map = new Map<string, Array<{ item: SearchResult; index: number }>>();
    results.forEach((item, index) => {
      const list = map.get(item.group) ?? [];
      list.push({ item, index });
      map.set(item.group, list);
    });
    return GROUP_ORDER.filter((group) => map.has(group)).map((group) => ({
      group,
      items: map.get(group) ?? [],
    }));
  }, [results]);

  const trimmedQuery = query.trim();

  useEffect(() => {
    if (!open) {
      setQuery('');
      setActiveIndex(0);
      return;
    }
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (results.length > 0 && activeIndex >= results.length) {
      setActiveIndex(results.length - 1);
    }
  }, [results.length, activeIndex]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(
      `.cmdk-item[data-index="${activeIndex}"]`
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open, results]);

  const openResult = (item: SearchResult) => {
    onClose();
    if (item.kind === 'project' && item.projectId) {
      onOpenProject(item.projectId);
      return;
    }
    if ((item.kind === 'chapter-title' || item.kind === 'chapter-content') && item.chapterId) {
      onOpenChapter(item.chapterId, item.matchIndex);
      return;
    }
    if (item.kind === 'lore' || item.kind === 'foreshadow') {
      onOpenWorldHub();
      return;
    }
    if (item.kind === 'reference') {
      onOpenOutlineHub();
    }
  };

  const handleInputKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (results.length > 0) {
        setActiveIndex((idx) => (idx + 1) % results.length);
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (results.length > 0) {
        setActiveIndex((idx) => (idx - 1 + results.length) % results.length);
      }
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const target = results[activeIndex] ?? results[0];
      if (target) openResult(target);
    }
  };

  return (
    <ModalDialog open={open} title="搜索" onClose={onClose} width="md">
      <div className="cmdk-root">
        <span className="cmdk-sr">搜索章节、角色、设定、伏笔、作品</span>
        <div className="cmdk-search-row">
          <input
            ref={inputRef}
            type="text"
            className="cmdk-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleInputKeyDown}
            placeholder="搜索章节、角色、设定、伏笔、作品…"
            aria-label="全局搜索"
            spellCheck={false}
          />
        </div>

        <div className="cmdk-results" ref={listRef} role="listbox" aria-label="搜索结果">
          {trimmedQuery.length === 0 ? (
            <div className="cmdk-empty">输入关键词搜索章节正文、角色设定、伏笔与作品</div>
          ) : results.length === 0 ? (
            <div className="cmdk-empty">没有找到「{trimmedQuery}」</div>
          ) : (
            grouped.map(({ group, items }) => (
              <div key={group} className="cmdk-group">
                <div className="cmdk-group-label">{group}</div>
                {items.map(({ item, index }) => (
                  <button
                    key={item.key}
                    type="button"
                    role="option"
                    aria-selected={index === activeIndex}
                    data-index={index}
                    className={`cmdk-item${index === activeIndex ? ' active' : ''}`}
                    onMouseEnter={() => setActiveIndex(index)}
                    onClick={() => openResult(item)}
                  >
                    <span className="cmdk-item-title">{item.title}</span>
                    {item.snippet && (
                      <span className="cmdk-item-snippet">{item.snippet}</span>
                    )}
                  </button>
                ))}
              </div>
            ))
          )}
        </div>

        <div className="cmdk-footer">
          <span>↑↓ 选择</span>
          <span>Enter 打开</span>
          <span>Esc 关闭</span>
        </div>
      </div>
    </ModalDialog>
  );
}
