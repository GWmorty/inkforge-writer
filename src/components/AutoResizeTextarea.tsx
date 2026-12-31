import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type TextareaHTMLAttributes,
} from 'react';
import { Maximize2 } from 'lucide-react';
import { ModalDialog } from './ModalDialog';

interface AutoResizeTextareaProps
  extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  minRows?: number;
  maxHeight?: number;
  expandTitle?: string;
  expandHeaderValue?: string;
  expandHeaderPlaceholder?: string;
  onExpandHeaderChange?: (next: string) => void;
}

export function AutoResizeTextarea({
  value,
  minRows = 3,
  maxHeight,
  expandTitle,
  expandHeaderValue,
  expandHeaderPlaceholder,
  onExpandHeaderChange,
  className = '',
  style,
  onChange,
  placeholder,
  disabled,
  readOnly,
  ...rest
}: AutoResizeTextareaProps) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  const isSyncingRef = useRef(false);
  const [expandedOpen, setExpandedOpen] = useState(false);

  const syncHeight = useCallback(() => {
    const el = ref.current;
    if (!el || isSyncingRef.current) return;
    // Skip measurement while hidden (e.g. inside a closed <dialog> or hidden tab)
    if (el.offsetWidth === 0 && el.offsetHeight === 0) return;

    isSyncingRef.current = true;
    try {
      const prevScrollTop = el.scrollTop;
      el.style.height = 'auto';
      const minPx = minRows * 22;
      const desired = Math.max(el.scrollHeight, minPx);
      if (maxHeight && desired > maxHeight) {
        el.style.height = `${maxHeight}px`;
        el.style.overflowY = 'auto';
        el.scrollTop = prevScrollTop;
      } else {
        el.style.height = `${desired}px`;
        el.style.overflowY = 'hidden';
      }
    } finally {
      window.requestAnimationFrame(() => {
        isSyncingRef.current = false;
      });
    }
  }, [minRows, maxHeight]);

  useEffect(() => {
    syncHeight();
  }, [value, syncHeight]);

  // Only recalculate when hidden -> visible or when container width actually changes
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    let lastWidth = el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (isSyncingRef.current) return;
      const nextWidth = el.clientWidth;
      if (nextWidth > 0 && (lastWidth === 0 || Math.abs(nextWidth - lastWidth) > 2)) {
        lastWidth = nextWidth;
        syncHeight();
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [syncHeight]);

  const strValue = typeof value === 'string' ? value : String(value ?? '');

  const textareaEl = (
    <textarea
      ref={ref}
      rows={minRows}
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      disabled={disabled}
      readOnly={readOnly}
      className={`auto-resize-textarea ${expandTitle ? 'has-expand-btn' : ''} ${className}`}
      style={{ resize: 'none', ...style }}
      {...rest}
    />
  );

  if (!expandTitle) {
    return textareaEl;
  }

  return (
    <>
      <div className="expandable-textarea-wrap">
        {textareaEl}
        <button
          type="button"
          className="textarea-expand-btn"
          onClick={() => setExpandedOpen(true)}
          title={`放大编辑：${expandTitle}`}
          aria-label={`放大编辑：${expandTitle}`}
        >
          <Maximize2 size={12} />
        </button>
      </div>

      <ModalDialog
        open={expandedOpen}
        title={expandTitle}
        onClose={() => setExpandedOpen(false)}
        width="lg"
        footer={
          <>
            <span className="expanded-char-count">共 {strValue.length.toLocaleString()} 字</span>
            <div style={{ flex: 1 }} />
            <button
              type="button"
              className="btn-primary"
              onClick={() => setExpandedOpen(false)}
            >
              完成
            </button>
          </>
        }
      >
        <div className="expanded-single-editor">
          {expandHeaderValue !== undefined && onExpandHeaderChange && (
            <input
              type="text"
              className="text-input expanded-single-header-input"
              value={expandHeaderValue}
              onChange={(e) => onExpandHeaderChange(e.target.value)}
              placeholder={expandHeaderPlaceholder || '输入标题…'}
            />
          )}
          <textarea
            className="textarea-input expanded-single-textarea"
            value={value}
            onChange={onChange}
            placeholder={placeholder}
            disabled={disabled}
            readOnly={readOnly}
            spellCheck={false}
          />
        </div>
      </ModalDialog>
    </>
  );
}
