import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { getCaretCoordinates } from '../utils/textareaCaret';

export type SelectionToolbarAction = 'polish' | 'expand' | 'custom';

interface SelectionToolbarProps {
  anchorEl: HTMLTextAreaElement | null;
  selectionEnd: number | null;
  visible: boolean;
  onAction: (action: SelectionToolbarAction, instruction?: string) => void;
}

const SHRINK_INSTRUCTION =
  '在保留全部关键信息与情节推进的前提下压缩篇幅至约六成，语言更紧凑。';

export function SelectionToolbar({
  anchorEl,
  selectionEnd,
  visible,
  onAction,
}: SelectionToolbarProps) {
  const barRef = useRef<HTMLDivElement | null>(null);
  const toneInputRef = useRef<HTMLInputElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [toneOpen, setToneOpen] = useState(false);
  const [toneText, setToneText] = useState('');

  const active = visible && Boolean(anchorEl) && selectionEnd !== null;

  useEffect(() => {
    if (!active) {
      setToneOpen(false);
      setToneText('');
    }
  }, [active]);

  useEffect(() => {
    setToneOpen(false);
    setToneText('');
  }, [selectionEnd]);

  useEffect(() => {
    if (toneOpen) {
      window.setTimeout(() => toneInputRef.current?.focus(), 0);
    }
  }, [toneOpen]);

  useLayoutEffect(() => {
    if (!active || !anchorEl || selectionEnd === null) {
      setPos(null);
      return;
    }

    const recompute = () => {
      const el = anchorEl;
      const bar = barRef.current;
      const barWidth = bar?.offsetWidth ?? 360;
      const barHeight = bar?.offsetHeight ?? 36;
      const rect = el.getBoundingClientRect();
      const coords = getCaretCoordinates(el, selectionEnd);

      let left: number;
      let top: number;

      if (coords) {
        left = rect.left + coords.left;
        top = rect.top + coords.top - barHeight - 8;
        const minLeft = rect.left;
        const maxLeft = Math.max(minLeft, rect.right - barWidth);
        left = Math.min(Math.max(left, minLeft), maxLeft);
      } else {
        // 测量失败：退化为 textarea 顶部居中
        left = rect.left + (rect.width - barWidth) / 2;
        top = rect.top - barHeight - 8;
      }

      setPos({ top: Math.max(8, top), left: Math.max(8, left) });
    };

    recompute();
    window.addEventListener('resize', recompute);
    const pane = anchorEl.closest('.editor-pane') as HTMLElement | null;
    pane?.addEventListener('scroll', recompute, { passive: true });
    window.addEventListener('scroll', recompute, true);
    return () => {
      window.removeEventListener('resize', recompute);
      pane?.removeEventListener('scroll', recompute);
      window.removeEventListener('scroll', recompute, true);
    };
  }, [active, anchorEl, selectionEnd, toneOpen]);

  if (!active) return null;

  const submitTone = () => {
    const text = toneText.trim();
    if (!text) return;
    onAction('custom', `把选段语气调整为：${text}，内容不变。`);
    setToneOpen(false);
    setToneText('');
  };

  return (
    <div
      ref={barRef}
      className="selection-toolbar"
      role="toolbar"
      aria-label="划词快捷操作"
      style={{
        top: pos?.top ?? 0,
        left: pos?.left ?? 0,
        visibility: pos ? 'visible' : 'hidden',
      }}
      onMouseDown={(e) => {
        // 点击工具栏空白处不抢走 textarea 选区
        if (e.target === e.currentTarget) e.preventDefault();
      }}
    >
      <button
        type="button"
        className="selection-toolbar-btn primary"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onAction('polish')}
      >
        润色去 AI 味
      </button>
      <button
        type="button"
        className="selection-toolbar-btn"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onAction('expand')}
      >
        扩写细节
      </button>
      <button
        type="button"
        className="selection-toolbar-btn"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onAction('custom', SHRINK_INSTRUCTION)}
      >
        缩写
      </button>
      <button
        type="button"
        className={`selection-toolbar-btn${toneOpen ? ' active' : ''}`}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setToneOpen((v) => !v)}
      >
        调整语气
      </button>
      <button
        type="button"
        className="selection-toolbar-btn"
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onAction('custom')}
      >
        自定义改写
      </button>
      {toneOpen && (
        <span className="selection-toolbar-tone-row">
          <input
            ref={toneInputRef}
            type="text"
            className="selection-toolbar-tone-input"
            value={toneText}
            onChange={(e) => setToneText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                submitTone();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setToneOpen(false);
                setToneText('');
              }
            }}
            placeholder="如：更冷峻 / 更幽默"
            aria-label="调整语气要求"
          />
        </span>
      )}
    </div>
  );
}
