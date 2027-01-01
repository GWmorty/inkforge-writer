import { useEffect, useRef } from 'react';
import { Check } from 'lucide-react';
import type { ModelProfile } from '../types/ai';

interface ModelSwitchPopoverProps {
  profiles: ModelProfile[];
  activeId: string | null;
  needsKey: (profile: ModelProfile) => boolean;
  onSelect: (profileId: string) => void;
  onManage: () => void;
  onClose: () => void;
  anchorClassName?: string;
}

export function ModelSwitchPopover({
  profiles,
  activeId,
  needsKey,
  onSelect,
  onManage,
  onClose,
  anchorClassName,
}: ModelSwitchPopoverProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onMouseDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  return (
    <div
      ref={rootRef}
      className={`model-switch-popover${anchorClassName ? ` ${anchorClassName}` : ''}`}
      role="menu"
    >
      <div className="model-switch-list">
        {profiles.map((profile) => {
          const isActive = profile.id === activeId;
          return (
            <button
              key={profile.id}
              type="button"
              role="menuitem"
              className={`model-switch-item${isActive ? ' active' : ''}`}
              onClick={() => onSelect(profile.id)}
            >
              <span className="model-switch-check">
                {isActive && <Check size={13} />}
              </span>
              <span className="model-switch-name">
                {profile.name} · {profile.model}
              </span>
              {needsKey(profile) && (
                <span className="model-switch-warn-dot" title="尚未填写 API Key" />
              )}
            </button>
          );
        })}
      </div>
      <div className="model-switch-footer">
        <button
          type="button"
          className="model-switch-manage"
          onClick={onManage}
        >
          管理全部模型
        </button>
      </div>
    </div>
  );
}
