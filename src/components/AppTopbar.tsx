import { useEffect, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import {
  BookOpen,
  ChevronDown,
  Compass,
  Dices,
  Download,
  Feather,
  FileText,
  FileUp,
  FolderOpen,
  GitFork,
  HardDrive,
  History,
  LayoutDashboard,
  Settings,
} from 'lucide-react';
import { FreeModeSwitch } from './FreeModeSwitch';
import { ModelSwitchPopover } from './ModelSwitchPopover';
import { TaskCenterTrigger } from './TaskCenter/TaskCenterTrigger';
import { TaskCenterPopover } from './TaskCenter/TaskCenterPopover';
import type { AiSettings, ModelProfile } from '../types/ai';
import type { AppView } from '../types/app';
import { PROJECT_KIND_LABELS, type ProjectData, type ProjectKind } from '../types/models';
import type { BackgroundJobState } from '../utils/backgroundJobs';
import { profileNeedsKey } from '../utils/appHelpers';

function KindBadgeIcon({ kind }: { kind: ProjectKind }) {
  if (kind === 'novel') return <BookOpen size={13} />;
  if (kind === 'fanfic') return <GitFork size={13} />;
  return <FileText size={13} />;
}

export interface AppTopbarProps {
  view: {
    appView: AppView;
    setAppView: Dispatch<SetStateAction<AppView>>;
  };
  project: {
    project: ProjectData | null;
    onOpenProjectDialog: () => void;
  };
  file: {
    onImportAsChapter: () => void;
    onImportAsNewProject: () => void;
    onOpenExportDialog: () => void;
  };
  ai: {
    aiSettings: AiSettings;
    activeAiProfile: ModelProfile | null;
    activeAiNeedsKey: boolean;
    onQuickSelectProfile: (profileId: string) => void | Promise<void>;
    onOpenModelSettings: () => void;
  };
  settings: {
    settingsOpen: boolean;
    onOpenSettings: () => void;
  };
  taskCenter: {
    open: boolean;
    onToggle: () => void;
    onClose: () => void;
    badgeCount: number;
    onView: (job: BackgroundJobState) => void;
    onResume?: (job: BackgroundJobState) => void;
    onStop: (key: string) => void;
    onAck: (key: string) => void;
    onDismiss: (key: string) => void;
  };
  onOpenSnapshot: () => void;
}

export function AppTopbar({
  view,
  project: projectGroup,
  file,
  ai,
  settings,
  taskCenter,
  onOpenSnapshot,
}: AppTopbarProps) {
  const { appView, setAppView } = view;
  const { project, onOpenProjectDialog } = projectGroup;
  const { onImportAsChapter, onImportAsNewProject, onOpenExportDialog } = file;
  const {
    aiSettings,
    activeAiProfile,
    activeAiNeedsKey,
    onQuickSelectProfile,
    onOpenModelSettings,
  } = ai;
  const { settingsOpen, onOpenSettings } = settings;

  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const fileMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!fileMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (fileMenuRef.current && !fileMenuRef.current.contains(e.target as Node)) {
        setFileMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFileMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [fileMenuOpen]);

  return (
    <header className="topbar">
      <div className="topbar-left">
        <div className="brand">
          <Feather size={17} />
          <span className="brand-name">墨枢</span>
        </div>

        <div className="topbar-mode-switch" role="tablist" aria-label="主界面模式切换">
          <button
            type="button"
            role="tab"
            aria-selected={appView === 'workbench'}
            className={`topbar-mode-btn ${appView === 'workbench' ? 'active' : ''}`}
            onClick={() => setAppView('workbench')}
            title="最近作品、快捷入口与创作统计"
          >
            <LayoutDashboard size={13} />
            <span>工作台</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={appView === 'editor'}
            className={`topbar-mode-btn ${appView === 'editor' ? 'active' : ''}`}
            onClick={() => setAppView('editor')}
            title="返回正式写作台"
          >
            <BookOpen size={13} />
            <span>写作</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={appView === 'quick_play'}
            className={`topbar-mode-btn ${appView === 'quick_play' ? 'active' : ''}`}
            onClick={() => setAppView('quick_play')}
            title="趣味盲盒模式：选个类型一键随机生成小说并无限续看"
          >
            <Dices size={13} />
            <span>耍一本</span>
          </button>
          <button type="button" role="tab" aria-selected={appView === 'research'}
            className={appView === 'research' ? 'topbar-mode-btn active' : 'topbar-mode-btn'}
            onClick={() => setAppView('research')}>
            <Compass size={13} />
            <span>选材拆书</span>
          </button>
        </div>

        {appView === 'editor' && project && (
          <button
            type="button"
            className="project-switcher-btn"
            onClick={() => onOpenProjectDialog()}
            title="切换或新建作品"
          >
            <span className={`kind-badge kind-${project.kind}`}>
              <KindBadgeIcon kind={project.kind} />
              {PROJECT_KIND_LABELS[project.kind]}
            </span>
            <span className="project-switcher-title">{project.title}</span>
            <ChevronDown size={14} />
          </button>
        )}

        <FreeModeSwitch />
      </div>

      <div className="topbar-right">
        {appView === 'editor' && project && (
          <>
            <div className="file-menu-wrap" ref={fileMenuRef}>
              <button
                type="button"
                className={`toolbar-btn ${fileMenuOpen ? 'active' : ''}`}
                onClick={() => setFileMenuOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={fileMenuOpen}
                title="导入、导出与本地数据目录"
                aria-label="文件菜单"
              >
                <FolderOpen size={14} />
                <span>文件</span>
                <ChevronDown size={12} className="file-menu-caret" />
              </button>

              {fileMenuOpen && (
                <div className="topbar-popover-menu" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    className="popover-menu-item"
                    onClick={() => {
                      setFileMenuOpen(false);
                      void onImportAsChapter();
                    }}
                  >
                    <FileUp size={14} />
                    <span>导入文稿（.txt / .md）</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="popover-menu-item"
                    onClick={() => {
                      setFileMenuOpen(false);
                      onImportAsNewProject();
                    }}
                  >
                    <FileUp size={14} />
                    <span>导入旧稿建新书…</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="popover-menu-item"
                    onClick={() => {
                      setFileMenuOpen(false);
                      onOpenExportDialog();
                    }}
                  >
                    <Download size={14} />
                    <span>导出文稿（本章 / 全书）</span>
                  </button>
                  <div className="popover-menu-sep" />
                  <button
                    type="button"
                    role="menuitem"
                    className="popover-menu-item"
                    onClick={() => {
                      setFileMenuOpen(false);
                      void window.inkforge?.openDataDir();
                    }}
                  >
                    <HardDrive size={14} />
                    <span>打开本地数据目录</span>
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              className="toolbar-btn topbar-snapshot-btn"
              onClick={() => onOpenSnapshot()}
              title="管理章节历史快照（Ctrl+Shift+S 快捷存档）"
              aria-label="章节历史快照"
            >
              <History size={14} />
              <span>快照</span>
            </button>

            <span className="topbar-sep" aria-hidden="true" />
          </>
        )}

        <TaskCenterTrigger
          open={taskCenter.open}
          onToggle={taskCenter.onToggle}
          badgeCount={taskCenter.badgeCount}
        >
          <TaskCenterPopover
            open={taskCenter.open}
            onClose={taskCenter.onClose}
            onView={taskCenter.onView}
            onResume={taskCenter.onResume}
            onStop={taskCenter.onStop}
            onAck={taskCenter.onAck}
            onDismiss={taskCenter.onDismiss}
          />
        </TaskCenterTrigger>

        <div className="model-switch-anchor">
          <button
            type="button"
            className={`model-pill-btn ${activeAiNeedsKey ? 'needs-key' : ''}`}
            onClick={() => setModelMenuOpen((v) => !v)}
            onMouseDown={(e) => {
              if (modelMenuOpen) e.stopPropagation();
            }}
            title="快速切换写作模型"
          >
            <span className={`model-status-dot ${activeAiNeedsKey ? 'missing' : 'ready'}`} />
            <span>
              {activeAiProfile
                ? `${activeAiProfile.name} · ${activeAiProfile.model}`
                : '配置 AI 模型'}
            </span>
          </button>
          {modelMenuOpen && (
            <ModelSwitchPopover
              profiles={aiSettings.profiles}
              activeId={aiSettings.activeProfileId}
              needsKey={profileNeedsKey}
              onSelect={(profileId) => {
                void onQuickSelectProfile(profileId);
                setModelMenuOpen(false);
              }}
              onManage={() => {
                setModelMenuOpen(false);
                onOpenModelSettings();
              }}
              onClose={() => setModelMenuOpen(false)}
            />
          )}
        </div>

        <span className="topbar-sep" aria-hidden="true" />

        <button
          type="button"
          className={`icon-btn topbar-view-btn ${settingsOpen ? 'active' : ''}`}
          onClick={() => onOpenSettings()}
          title="偏好设置中心（模型、去 AI 味、提示词、主题与诊断日志）"
          aria-label="打开偏好设置中心"
        >
          <Settings size={15} />
        </button>
      </div>
    </header>
  );
}
