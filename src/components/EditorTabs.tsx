export interface EditorTabItem {
  id: string;
  title: string;
}

export interface EditorTabsProps {
  tabs: EditorTabItem[];
  activeId: string;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
}

function formatTabTitle(title: string): string {
  const text = title.trim() || '未命名';
  return text.length > 14 ? `${text.slice(0, 14)}…` : text;
}

export function EditorTabs({ tabs, activeId, onSelect, onClose }: EditorTabsProps) {
  if (tabs.length === 0) return null;
  return (
    <div className="editor-tabs" role="tablist" aria-label="已打开章节">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={tab.id === activeId}
          className={`editor-tab ${tab.id === activeId ? 'active' : ''}`}
          onClick={() => onSelect(tab.id)}
          title={tab.title}
        >
          <span className="editor-tab-title">{formatTabTitle(tab.title)}</span>
          <span
            className="editor-tab-close"
            role="button"
            aria-label={`关闭 ${tab.title}`}
            onClick={(e) => {
              e.stopPropagation();
              onClose(tab.id);
            }}
          >
            ×
          </span>
        </button>
      ))}
    </div>
  );
}
