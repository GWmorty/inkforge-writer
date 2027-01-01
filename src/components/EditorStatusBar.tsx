import {
  CheckCircle2,
  Maximize2,
  Minimize2,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Save,
} from 'lucide-react';
import type { AppInfo } from '../types/electron';
import type { SaveState } from '../types/app';
import { formatTime } from '../utils/appHelpers';

export interface EditorStatusBarProps {
  visible: boolean;
  saveState: SaveState;
  lastSavedAt: string;
  activeWordStats: { cjk: number; total: number };
  totalBookWords: number;
  wordGoal: number;
  goalPercent: number;
  onCycleWordGoal: () => void;
  appInfo: AppInfo | null;
  onRetrySave: () => void;
  saveError?: string | null;
  todayWords?: number;
  /** 左右侧栏与专注模式切换（状态栏兜底入口） */
  showLeft: boolean;
  onToggleLeft: () => void;
  showRight: boolean;
  onToggleRight: () => void;
  isFocusMode: boolean;
  onToggleFocus: () => void;
}

export function EditorStatusBar({
  visible,
  saveState,
  lastSavedAt,
  activeWordStats,
  totalBookWords,
  wordGoal,
  goalPercent,
  onCycleWordGoal,
  appInfo,
  onRetrySave,
  saveError = null,
  todayWords,
  showLeft,
  onToggleLeft,
  showRight,
  onToggleRight,
  isFocusMode,
  onToggleFocus,
}: EditorStatusBarProps) {
  const shortSaveError =
    saveError && saveError.length > 40 ? `${saveError.slice(0, 40)}…` : saveError;
  return (
    <footer
      className="statusbar"
      style={visible ? undefined : { display: 'none' }}
    >
      <div className="statusbar-left">
        <button
          type="button"
          className="statusbar-icon-btn"
          onClick={onToggleLeft}
          title={showLeft ? '收起左栏' : '展开左栏'}
          aria-label={showLeft ? '收起左栏' : '展开左栏'}
        >
          {showLeft ? <PanelLeftClose size={13} /> : <PanelLeftOpen size={13} />}
        </button>
        <span className="divider">·</span>
        <span>
          本章 {activeWordStats.total.toLocaleString()} 字
          <span className="statusbar-cjk-detail">
            （汉字 {activeWordStats.cjk.toLocaleString()}）
          </span>
        </span>
        <span className="divider">·</span>
        <span>全书 {totalBookWords.toLocaleString()} 字</span>
        {todayWords !== undefined && (
          <>
            <span className="divider">·</span>
            <span>今日 +{todayWords.toLocaleString()}</span>
          </>
        )}
        <span className="divider">·</span>
        <span className={`save-indicator save-${saveState}`}>
          {saveState === 'saved' && (
            <>
              <CheckCircle2 size={12} />
              <span>已自动保存 {formatTime(lastSavedAt)}</span>
            </>
          )}
          {saveState === 'saving' && (
            <>
              <Save size={12} />
              <span>正在保存…</span>
            </>
          )}
          {saveState === 'dirty' && <span>有未保存修改…</span>}
          {saveState === 'error' && (
            <button type="button" className="btn-ghost-sm" onClick={onRetrySave} title={saveError ?? 'Ctrl+S'}>
              保存失败{shortSaveError ? '：' + shortSaveError : ''} · 点击重试
            </button>
          )}
        </span>
      </div>

      <div className="statusbar-right">
        <button
          type="button"
          className="goal-pill-btn"
          onClick={onCycleWordGoal}
          title="点击切换单章目标字数（1000 / 2000 / 3000 / 4000 字）"
        >
          <span>
            目标 {activeWordStats.total.toLocaleString()} / {wordGoal.toLocaleString()} ({goalPercent}%)
          </span>
          <span className="goal-bar-track">
            <span className="goal-bar-fill" style={{ width: `${goalPercent}%` }} />
          </span>
        </button>
        <span className="divider">·</span>
        <span title={appInfo?.userDataPath ?? ''}>
          {appInfo ? `本地存储 · v${appInfo.version}` : '浏览器预览'}
        </span>
        <span className="divider">·</span>
        <button
          type="button"
          className={`statusbar-icon-btn ${isFocusMode ? 'active' : ''}`}
          onClick={onToggleFocus}
          title={isFocusMode ? '退出专注模式 (Ctrl+\\)' : '专注码字模式 (Ctrl+\\)'}
          aria-label={isFocusMode ? '退出专注模式' : '专注码字模式'}
        >
          {isFocusMode ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
        </button>
        <button
          type="button"
          className="statusbar-icon-btn"
          onClick={onToggleRight}
          title={showRight ? '收起右栏' : '展开右栏'}
          aria-label={showRight ? '收起右栏' : '展开右栏'}
        >
          {showRight ? <PanelRightClose size={13} /> : <PanelRightOpen size={13} />}
        </button>
      </div>
    </footer>
  );
}
