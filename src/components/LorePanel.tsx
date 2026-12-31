import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Edit3,
  Maximize2,
  Pin,
  PinOff,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { LoreEntry } from '../types/models';
import { AutoResizeTextarea } from './AutoResizeTextarea';

interface LorePanelProps {
  entries: LoreEntry[];
  expanded?: boolean;
  initialEditId?: string | null;
  onAddEntry: (entry: Omit<LoreEntry, 'id' | 'updatedAt'>) => void;
  onUpdateEntry: (id: string, patch: Partial<LoreEntry>) => void;
  onDeleteEntry: (id: string) => void;
  onRequestExpand?: (editEntryId?: string | null) => void;
}

type CategoryFilter = 'all' | LoreEntry['category'];

const CATEGORY_META: Array<{ id: LoreEntry['category']; label: string }> = [
  { id: 'character', label: '人物' },
  { id: 'world', label: '世界观' },
  { id: 'faction', label: '势力' },
  { id: 'item', label: '物品/体系' },
  { id: 'style', label: '文风规范' },
];

function getCategoryLabel(cat: LoreEntry['category']): string {
  return CATEGORY_META.find((c) => c.id === cat)?.label ?? cat;
}

export function LorePanel({
  entries,
  expanded = false,
  initialEditId = null,
  onAddEntry,
  onUpdateEntry,
  onDeleteEntry,
  onRequestExpand,
}: LorePanelProps) {
  const [filter, setFilter] = useState<CategoryFilter>('all');
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Form state for add / edit
  const [category, setCategory] = useState<LoreEntry['category']>('character');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [pinned, setPinned] = useState(true);

  useEffect(() => {
    if (!initialEditId) return;
    const found = entries.find((e) => e.id === initialEditId);
    if (found) {
      setAdding(false);
      setEditingId(found.id);
      setCategory(found.category);
      setName(found.name);
      setDescription(found.description);
      setTagsText(found.tags.join('，'));
      setPinned(found.pinned);
    }
  }, [initialEditId, entries]);

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    const matched = entries.filter((item) => {
      if (filter !== 'all' && item.category !== filter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.tags.some((t) => t.toLowerCase().includes(q))
      );
    });

    // Sort characters by mention frequency descending (protagonist at the top!)
    return [...matched].sort((a, b) => {
      const mDiff = (b.mentions ?? -1) - (a.mentions ?? -1);
      if (mDiff !== 0) return mDiff;
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return 0;
    });
  }, [entries, filter, query]);

  const resetForm = () => {
    setName('');
    setDescription('');
    setTagsText('');
    setCategory('character');
    setPinned(true);
    setAdding(false);
    setEditingId(null);
  };

  const startEdit = (entry: LoreEntry) => {
    setAdding(false);
    setEditingId(entry.id);
    setCategory(entry.category);
    setName(entry.name);
    setDescription(entry.description);
    setTagsText(entry.tags.join('，'));
    setPinned(entry.pinned);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const tags = tagsText
      .split(/[,，、\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    if (editingId) {
      onUpdateEntry(editingId, {
        category,
        name: name.trim(),
        description: description.trim(),
        tags,
        pinned,
      });
    } else {
      onAddEntry({
        category,
        name: name.trim(),
        description: description.trim(),
        tags,
        pinned,
      });
    }
    resetForm();
  };

  return (
    <div className={`lore-panel ${expanded ? 'lore-panel-expanded' : ''}`}>
      <div className="lore-top-bar">
        <div className="search-box">
          <Search size={13} />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索角色、世界观或触发词…"
            aria-label="搜索设定集"
          />
        </div>
        <button
          type="button"
          className="btn-primary-sm"
          onClick={() => {
            setEditingId(null);
            setAdding((v) => !v);
          }}
        >
          <Plus size={13} />
          <span>新增</span>
        </button>
        {!expanded && onRequestExpand && (
          <button
            type="button"
            className="btn-secondary-sm"
            onClick={() => onRequestExpand(editingId)}
            title="打开大屏窗口查看与编辑人物/世界观设定"
          >
            <Maximize2 size={12} />
            <span>大屏</span>
          </button>
        )}
      </div>

      <div className="filter-pill-row lore-filter-row">
        <button
          type="button"
          className={`filter-pill ${filter === 'all' ? 'active' : ''}`}
          onClick={() => setFilter('all')}
        >
          全部 ({entries.length})
        </button>
        {CATEGORY_META.map((cat) => (
          <button
            key={cat.id}
            type="button"
            className={`filter-pill ${filter === cat.id ? 'active' : ''}`}
            onClick={() => setFilter(cat.id)}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {(adding || editingId) && (
        <form className="lore-form" onSubmit={handleSubmit}>
          <div className="form-row-2">
            <select
              className="text-input-sm"
              value={category}
              onChange={(e) => setCategory(e.target.value as LoreEntry['category'])}
              aria-label="设定分类"
            >
              {CATEGORY_META.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <input
              type="text"
              className="text-input-sm"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="名称（如：林砚 / 青冥录）"
              required
            />
          </div>

          <AutoResizeTextarea
            className="textarea-input-sm lore-desc-input"
            minRows={expanded ? 5 : 4}
            maxHeight={expanded ? 340 : 240}
            expandTitle={name.trim() ? `编辑设定 · ${name.trim()}` : '编辑设定详情'}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="详细设定（人物性格、口癖、背景、能力、与其他角色关系等）…"
          />

          <input
            type="text"
            className="text-input-sm"
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
            placeholder="触发关键词 / 别名（用逗号分隔，前文提到时自动挂载给 AI）"
          />

          <div className="lore-form-footer">
            <label className="check-chip">
              <input
                type="checkbox"
                checked={pinned}
                onChange={(e) => setPinned(e.target.checked)}
              />
              <span>置顶常驻（每次写作必定注入）</span>
            </label>
            <div className="ref-add-actions">
              <button type="button" className="btn-ghost-sm" onClick={resetForm}>
                <X size={12} /> 取消
              </button>
              <button type="submit" className="btn-primary-sm">
                <Check size={12} /> {editingId ? '保存修改' : '添加词条'}
              </button>
            </div>
          </div>
        </form>
      )}

      {filteredEntries.length === 0 ? (
        <div className="empty-box">
          <Users size={22} />
          <p>{entries.length === 0 ? '设定集还是空的' : '没有匹配的词条'}</p>
          <span>
            可以点击右上角「新增」手动录入人物/世界观，或在「参考投喂」中一键 AI
            拆书自动提取！
          </span>
        </div>
      ) : (
        <div className="lore-list">
          {filteredEntries.map((entry) => (
            <div key={entry.id} className={`lore-card ${entry.pinned ? 'pinned' : ''}`}>
              <div className="lore-card-head">
                <div className="lore-card-title-row">
                  <span className={`lore-cat-badge cat-${entry.category}`}>
                    {getCategoryLabel(entry.category)}
                  </span>
                  <strong className="lore-card-name">{entry.name}</strong>
                  {typeof entry.mentions === 'number' && entry.mentions > 0 && (
                    <span className="mention-badge" title="在原著/前文中出现的次数">
                      出场 {entry.mentions} 次
                    </span>
                  )}
                  {entry.sourceRefId && (
                    <span className="extracted-tag" title="由参考原文拆书提取">
                      <Sparkles size={10} /> 拆书
                    </span>
                  )}
                </div>

                <div className="lore-card-actions">
                  <button
                    type="button"
                    className={`icon-btn-xs ${entry.pinned ? 'pinned-icon' : ''}`}
                    title={
                      entry.pinned
                        ? '已置顶常驻上下文（点击改为关键词触发）'
                        : '当前为关键词自动触发（点击置顶常驻）'
                    }
                    onClick={() => onUpdateEntry(entry.id, { pinned: !entry.pinned })}
                  >
                    {entry.pinned ? <Pin size={12} /> : <PinOff size={12} />}
                  </button>
                  <button
                    type="button"
                    className="icon-btn-xs"
                    title="编辑词条"
                    onClick={() => startEdit(entry)}
                  >
                    <Edit3 size={12} />
                  </button>
                  {!expanded && onRequestExpand && (
                    <button
                      type="button"
                      className="icon-btn-xs"
                      title="在大屏弹窗中编辑此设定"
                      onClick={() => onRequestExpand(entry.id)}
                    >
                      <Maximize2 size={11} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="icon-btn-xs"
                    title="删除词条"
                    onClick={() => onDeleteEntry(entry.id)}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>

              <p className="lore-card-desc">{entry.description}</p>

              {entry.tags.length > 0 && (
                <div className="lore-tags">
                  {entry.tags.map((tag) => (
                    <span key={tag} className="lore-tag">
                      #{tag}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="step-roadmap-note">
        智能世界书机制：<strong>置顶词条 &amp; 文风规范</strong>每次写作必定注入；未置顶词条在前文或指令提到名称/关键词时自动触发挂载。
      </div>
    </div>
  );
}
