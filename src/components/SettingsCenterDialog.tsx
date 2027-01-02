import { useSyncExternalStore } from 'react';
import {
  Cpu,
  Eraser,
  HardDrive,
  Moon,
  Palette,
  ScrollText,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import type { AiSettings } from '../types/ai';
import type { Chapter, ProjectData, StyleGuardConfig } from '../types/models';
import type { PromptPreset } from '../types/prompts';
import type {
  DefaultPromptsByAction,
  GlobalWritingPreference,
  PromptDefaultSlot,
} from '../utils/promptIO';
import {
  getRunningTaskCount,
  subscribeBackgroundJobs,
} from '../utils/backgroundJobs';
import { LogViewerDialog } from './LogViewerDialog';
import { ModalDialog } from './ModalDialog';
import { ModelSettingsDialog } from './ModelSettingsDialog';
import { PromptManagerDialog } from './PromptManagerDialog';
import { StyleGuardDialog } from './StyleGuardDialog';

export type SettingsCenterTab =
  | 'models'
  | 'writing'
  | 'prompts'
  | 'appearance'
  | 'diagnostics';

type ThemeMode = 'dark' | 'light' | 'sepia';
type FontStyle = 'serif' | 'sans';

interface SettingsCenterDialogProps {
  open: boolean;
  activeTab: SettingsCenterTab;
  onSelectTab: (tab: SettingsCenterTab) => void;
  onClose: () => void;
  // Models
  aiSettings: AiSettings;
  onSaveAiSettings: (next: AiSettings) => Promise<void>;
  // Writing & Anti-AI
  project: ProjectData | null;
  activeChapter: Chapter | null;
  onSaveStyleGuard: (next: StyleGuardConfig) => void;
  // Prompts
  presets: PromptPreset[];
  defaultPromptsByAction?: DefaultPromptsByAction;
  onChangeDefaultPrompt?: (slot: PromptDefaultSlot, presetId: string | null) => void;
  globalWritingPref?: GlobalWritingPreference;
  onChangeGlobalWritingPref?: (next: GlobalWritingPreference, quiet?: boolean) => void;
  onOpenNovelPromptExtractor?: () => void;
  onSavePresets: (next: PromptPreset[]) => Promise<void>;
  onResetDefaultPrompts: () => Promise<PromptPreset[]>;
  // Appearance
  theme: ThemeMode;
  onChangeTheme: (next: ThemeMode) => void;
  fontSize: number;
  onChangeFontSize: (next: number) => void;
  fontStyle: FontStyle;
  onChangeFontStyle: (next: FontStyle) => void;
  wordGoal: number;
  onChangeWordGoal: (next: number) => void;
  userDataPath?: string;
  onShowToast: (msg: string) => void;
}

const NAV_ITEMS: Array<{
  id: SettingsCenterTab;
  label: string;
  desc: string;
  icon: typeof Cpu;
}> = [
  { id: 'models', label: '模型配置', desc: '接口、密钥与默认模型', icon: Cpu },
  { id: 'writing', label: '写作与去 AI 味', desc: '底层约束、黑名单与文风', icon: Eraser },
  { id: 'prompts', label: '提示词模板', desc: '自定义续写与改写模板', icon: SlidersHorizontal },
  { id: 'appearance', label: '外观与排版', desc: '主题色、字体与目标字数', icon: Palette },
  { id: 'diagnostics', label: '数据与诊断', desc: '本地存储目录与运行日志', icon: ScrollText },
];

const THEME_CARDS: Array<{
  id: ThemeMode;
  name: string;
  desc: string;
  bg: string;
  surface: string;
  text: string;
  accent: string;
}> = [
  {
    id: 'dark',
    name: '暗夜墨蓝',
    desc: '低眩光深色工作台，适合夜间长篇码字',
    bg: '#15171c',
    surface: '#1c1f26',
    text: '#eceef2',
    accent: '#6c9eff',
  },
  {
    id: 'sepia',
    name: '护眼宣纸',
    desc: '柔和暖米色调，减轻长时间阅读与写作疲劳',
    bg: '#efe9dc',
    surface: '#faf6ec',
    text: '#2e261d',
    accent: '#9a5b25',
  },
  {
    id: 'light',
    name: '纸白明净',
    desc: '高对比清爽白底，日间办公与审稿清晰利落',
    bg: '#f4f5f7',
    surface: '#ffffff',
    text: '#1b2029',
    accent: '#2f6feb',
  },
];

const FONT_SIZE_OPTIONS = [15, 16.5, 18, 20];
const WORD_GOAL_OPTIONS = [1000, 2000, 3000, 4000];

export function SettingsCenterDialog({
  open,
  activeTab,
  onSelectTab,
  onClose,
  aiSettings,
  onSaveAiSettings,
  project,
  activeChapter,
  onSaveStyleGuard,
  presets,
  defaultPromptsByAction,
  onChangeDefaultPrompt,
  globalWritingPref,
  onChangeGlobalWritingPref,
  onOpenNovelPromptExtractor,
  onSavePresets,
  onResetDefaultPrompts,
  theme,
  onChangeTheme,
  fontSize,
  onChangeFontSize,
  fontStyle,
  onChangeFontStyle,
  wordGoal,
  onChangeWordGoal,
  userDataPath,
  onShowToast,
}: SettingsCenterDialogProps) {
  const runningTaskCount = useSyncExternalStore(
    subscribeBackgroundJobs,
    getRunningTaskCount
  );
  return (
    <ModalDialog
      open={open}
      title="墨枢 · 偏好设置中心"
      onClose={onClose}
      width="xl"
    >
      <div className="settings-center-shell">
        <nav className="settings-center-nav" aria-label="设置分类">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`settings-nav-item ${isActive ? 'active' : ''}`}
                onClick={() => onSelectTab(item.id)}
              >
                <Icon size={15} />
                <div className="settings-nav-text">
                  <strong>{item.label}</strong>
                  <span>{item.desc}</span>
                </div>
              </button>
            );
          })}
        </nav>

        <div className="settings-center-content">
          {activeTab === 'models' && (
            <>
              {runningTaskCount > 0 && (
                <div className="settings-running-hint">
                  {runningTaskCount} 个 AI 任务正在运行：这里的修改只会影响之后新启动的任务，运行中的任务继续使用启动时的配置。
                </div>
              )}
              <ModelSettingsDialog
                open={open}
                embedded
                settings={aiSettings}
                onClose={onClose}
                onSaveSettings={onSaveAiSettings}
              />
            </>
          )}

          {activeTab === 'writing' && project && (
            <StyleGuardDialog
              open={open}
              embedded
              project={project}
              activeChapter={activeChapter}
              aiSettings={aiSettings}
              onClose={onClose}
              onSaveStyleGuard={onSaveStyleGuard}
              onShowToast={onShowToast}
            />
          )}

          {activeTab === 'prompts' && (
            <PromptManagerDialog
              open={open}
              embedded
              presets={presets}
              defaultPromptsByAction={defaultPromptsByAction}
              onChangeDefaultPrompt={onChangeDefaultPrompt}
              globalWritingPref={globalWritingPref}
              onChangeGlobalWritingPref={onChangeGlobalWritingPref}
              onOpenNovelPromptExtractor={onOpenNovelPromptExtractor}
              onShowToast={onShowToast}
              onClose={onClose}
              onSavePresets={onSavePresets}
              onResetDefaults={onResetDefaultPrompts}
            />
          )}

          {activeTab === 'appearance' && (
            <div className="embedded-settings-pane">
              <div className="embedded-settings-scroll appearance-settings-body">
                <div className="style-guard-section">
                  <div className="style-section-head">
                    <label>外观主题</label>
                  </div>
                  <div className="theme-card-grid">
                    {THEME_CARDS.map((card) => (
                      <button
                        key={card.id}
                        type="button"
                        className={`theme-preview-card ${theme === card.id ? 'active' : ''}`}
                        onClick={() => onChangeTheme(card.id)}
                      >
                        <div
                          className="theme-swatch"
                          style={{
                            backgroundColor: card.bg,
                            borderColor: card.accent,
                          }}
                        >
                          <div
                            className="theme-swatch-page"
                            style={{ backgroundColor: card.surface, color: card.text }}
                          >
                            {card.id === 'dark' ? <Moon size={14} /> : <Sun size={14} />}
                            <span>Aa</span>
                          </div>
                        </div>
                        <strong>{card.name}</strong>
                        <span>{card.desc}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="style-guard-section">
                  <div className="style-section-head">
                    <label>正文排版与阅读偏好</label>
                  </div>
                  <div className="appearance-row-group">
                    <div className="appearance-row">
                      <span>编辑器字号</span>
                      <div className="filter-pill-row">
                        {FONT_SIZE_OPTIONS.map((sz) => (
                          <button
                            key={sz}
                            type="button"
                            className={`filter-pill ${fontSize === sz ? 'active' : ''}`}
                            onClick={() => onChangeFontSize(sz)}
                          >
                            {sz}px
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="appearance-row">
                      <span>正文字体</span>
                      <div className="filter-pill-row">
                        <button
                          type="button"
                          className={`filter-pill ${fontStyle === 'serif' ? 'active' : ''}`}
                          onClick={() => onChangeFontStyle('serif')}
                        >
                          衬线宋体（沉浸阅读）
                        </button>
                        <button
                          type="button"
                          className={`filter-pill ${fontStyle === 'sans' ? 'active' : ''}`}
                          onClick={() => onChangeFontStyle('sans')}
                        >
                          无衬线雅黑（清爽现代）
                        </button>
                      </div>
                    </div>

                    <div className="appearance-row">
                      <span>单章目标字数</span>
                      <div className="filter-pill-row">
                        {WORD_GOAL_OPTIONS.map((goal) => (
                          <button
                            key={goal}
                            type="button"
                            className={`filter-pill ${wordGoal === goal ? 'active' : ''}`}
                            onClick={() => onChangeWordGoal(goal)}
                          >
                            {goal.toLocaleString()} 字
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="style-guard-section">
                  <div className="style-section-head">
                    <label>本地数据存储</label>
                  </div>
                  <div className="data-path-card">
                    <div className="data-path-info">
                      <HardDrive size={15} />
                      <span>{userDataPath || '本地持久化目录'}</span>
                    </div>
                    <button
                      type="button"
                      className="btn-secondary-sm"
                      onClick={() => void window.inkforge?.openDataDir()}
                    >
                      打开目录
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'diagnostics' && (
            <LogViewerDialog
              open={open}
              embedded
              onClose={onClose}
              onShowToast={onShowToast}
            />
          )}
        </div>
      </div>
    </ModalDialog>
  );
}
