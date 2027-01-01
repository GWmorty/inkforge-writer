import { useEffect, useRef, type ReactNode } from 'react';

export interface TaskCenterTriggerProps {
  open: boolean;
  onToggle: () => void;
  badgeCount: number;
  children?: ReactNode;
}

export function TaskCenterTrigger({
  open,
  onToggle,
  badgeCount,
  children,
}: TaskCenterTriggerProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        onToggle();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onToggle();
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onToggle]);

  return (
    <div ref={rootRef} className="task-center-anchor">
      <button
        type="button"
        className={`task-center-btn${open ? ' active' : ''}`}
        onClick={onToggle}
        aria-haspopup="menu"
        aria-expanded={open}
        title="查看后台任务"
      >
        <span>任务中心</span>
        {badgeCount > 0 && <span className="task-center-badge">{badgeCount}</span>}
      </button>
      {children}
    </div>
  );
}
