import { useEffect, useRef } from 'react';

export interface GlobalShortcutHandlers {
  onSave: () => void; // Ctrl/Cmd+S
  onSnapshot: () => void; // Ctrl/Cmd+Shift+S
  onToggleFocus: () => void; // Ctrl/Cmd+\
  onSearch?: () => void; // Ctrl/Cmd+K
  onQuickAi?: () => void; // Ctrl/Cmd+J
  onFindReplace?: () => void; // Ctrl/Cmd+H
}

/**
 * 全局快捷键：订阅一次 window keydown，通过 ref 始终调用最新的回调。
 */
export function useGlobalShortcuts(handlers: GlobalShortcutHandlers): void {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handlersRef.current.onSnapshot();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handlersRef.current.onSave();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key === '\\') {
        e.preventDefault();
        handlersRef.current.onToggleFocus();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'k') {
        if (handlersRef.current.onSearch) {
          e.preventDefault();
          handlersRef.current.onSearch();
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'j') {
        if (handlersRef.current.onQuickAi) {
          e.preventDefault();
          handlersRef.current.onQuickAi();
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'h') {
        if (handlersRef.current.onFindReplace) {
          e.preventDefault();
          handlersRef.current.onFindReplace();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
}
