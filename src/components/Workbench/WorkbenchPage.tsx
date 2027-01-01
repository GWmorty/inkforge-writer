import { useEffect, useMemo, useState } from 'react';
import type { StartupView } from '../../types/app';
import { PROJECT_KIND_LABELS, type ProjectSummary } from '../../types/models';
import type { Summary } from '../../types/research';
import type { BackgroundJobState } from '../../utils/backgroundJobs';
import { getOrderedChapters } from '../../utils/promptBuilder';
import { readLocalPref, readStartupView } from '../../utils/appHelpers';
import type { WizardDraftBannerInfo } from '../ProjectDialog';
import type { SettingsCenterTab } from '../SettingsCenterDialog';
import { StatsPanel } from './StatsPanel';
import '../../styles/workbench.css';

export interface WorkbenchPageProps {
  visible: boolean;
  projects: ProjectSummary[];
  activeProjectId: string | null;
  hasAiKey: boolean;
  wizardDraftInfo: WizardDraftBannerInfo | null;
  runningJobs: BackgroundJobState[];
  onOpenProject: (id: string) => void;
  onOpenWizard: (resume: boolean) => void;
  onOpenBlankProject: () => void;
  onGoResearch: () => void;
  onGoQuickPlay: () => void;
  onImportDraft: () => void;
  onGenerateNextChapter: (id: string) => void;
  onOpenAllProjects: () => void;
  onOpenSettings: (tab: SettingsCenterTab) => void;
  onViewJob: (job: BackgroundJobState) => void;
  onResumeStudy: (id: string) => void;
}

interface WritingStatsView {
  days: Array<{ date: string; chars: number }>;
  streak: number;
}

function relativeTime(iso: string): string {
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return '';
  const diff = Math.max(0, Date.now() - ts);
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  if (diff < 86_400_000 * 30) return `${Math.floor(diff / 86_400_000)} 天前`;
  return new Date(ts).toLocaleDateString('zh-CN');
}

const STARTUP_OPTIONS: Array<{ value: StartupView; label: string }> = [
  { value: 'workbench', label: '工作台' },
  { value: 'editor', label: '继续上次作品（写作）' },
  { value: 'research', label: '选材拆书' },
  { value: 'quick_play', label: '耍一本' },
];

export function WorkbenchPage({
  visible,
  projects,
  activeProjectId,
  hasAiKey,
  wizardDraftInfo,
  runningJobs,
  onOpenProject,
  onOpenWizard,
  onOpenBlankProject,
  onGoResearch,
  onGoQuickPlay,
  onImportDraft,
  onGenerateNextChapter,
  onOpenAllProjects,
  onOpenSettings,
  onViewJob,
  onResumeStudy,
}: WorkbenchPageProps) {
  const [startupView, setStartupView] = useState<StartupView>(() => readStartupView());
  const [activeChapterInfo, setActiveChapterInfo] = useState<{
    num: number;
    title: string;
  } | null>(null);
  const [stats, setStats] = useState<WritingStatsView | null>(null);
  const [incompleteStudies, setIncompleteStudies] = useState<Summary[]>([]);
  const [section, setSection] = useState<'home' | 'stats'>('home');

  const sortedProjects = useMemo(
    () => [...projects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [projects]
  );
  const latestProject = sortedProjects[0] ?? null;

  // 读取最近作品的当前章节标题与序号
  useEffect(() => {
    if (!visible || !latestProject || !window.inkforge) {
      setActiveChapterInfo(null);
      return;
    }
    let cancelled = false;
    void window.inkforge
      .loadProject(latestProject.id)
      .then((loaded) => {
        if (cancelled) return;
        const ordered = getOrderedChapters(loaded);
        const idx = ordered.findIndex((c) => c.id === loaded.activeChapterId);
        const chapter = idx >= 0 ? ordered[idx] : ordered[0];
        if (!chapter) {
          setActiveChapterInfo(null);
          return;
        }
        setActiveChapterInfo({ num: idx >= 0 ? idx + 1 : 1, title: chapter.title });
      })
      .catch(() => {
        if (!cancelled) setActiveChapterInfo(null);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, latestProject?.id, latestProject?.updatedAt]);

  // 每日创作统计
  useEffect(() => {
    if (!visible || !window.inkforge) return;
    let cancelled = false;
    void window.inkforge
      .getWritingStats(14)
      .then((res) => {
        if (!cancelled) setStats(res);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [visible, latestProject?.updatedAt]);

  // 未完成的拆书记录
  useEffect(() => {
    if (!visible || !window.inkforge) return;
    let cancelled = false;
    void window.inkforge
      .research('list')
      .then((list) => {
        if (cancelled) return;
        const records = Array.isArray(list) ? (list as Summary[]) : [];
        setIncompleteStudies(records.filter((s) => s.complete === false));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [visible]);

  if (!visible) return null;

  const statsDays = stats?.days ?? [];
  const todayChars = statsDays.length > 0 ? statsDays[statsDays.length - 1].chars : 0;
  const weekChars = statsDays.slice(-7).reduce((sum, d) => sum + d.chars, 0);
  const streak = stats?.streak ?? 0;
  const maxChars = Math.max(1, ...statsDays.map((d) => d.chars));
  const wordGoal = readLocalPref<number>('inkforge.wordGoal', 0);
  const goalPercent =
    wordGoal > 0 ? Math.min(100, Math.round((todayChars / wordGoal) * 100)) : 0;

  const hasUnfinishedTasks =
    runningJobs.length > 0 || incompleteStudies.length > 0 || Boolean(wizardDraftInfo);

  return (
    <div className="wb-page">
      {section === 'stats' ? (
        <StatsPanel
          projects={projects}
          onBack={() => setSection('home')}
          onOpenProject={onOpenProject}
          refreshKey={latestProject?.updatedAt}
        />
      ) : (
      <div className="wb-container">
        <div className="wb-header">
          <div>
            <h1 className="wb-title">今天，想写点什么？</h1>
            <p className="wb-subtitle">最近作品、快捷入口与创作统计</p>
          </div>
          <div className="wb-header-actions">
            <button
              type="button"
              className="wb-link-btn"
              onClick={onGoQuickPlay}
              title="趣味盲盒模式：选个类型一键随机生成小说"
            >
              耍一本 →
            </button>
            <label className="wb-startup">
            <span>启动时进入</span>
            <select
              className="wb-startup-select"
              value={startupView}
              onChange={(e) => {
                const next = e.target.value as StartupView;
                setStartupView(next);
                try {
                  localStorage.setItem('inkforge.startupView', JSON.stringify(next));
                } catch {
                  // 忽略存储异常
                }
              }}
            >
              {STARTUP_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            </label>
          </div>
        </div>

        <div className="wb-quick-grid">
          <button type="button" className="wb-quick-card" onClick={onOpenBlankProject}>
            <span className="wb-quick-symbol">＋</span>
            <strong>新建作品</strong>
            <span>从零开始创作</span>
          </button>
          <button type="button" className="wb-quick-card" onClick={() => onOpenWizard(false)}>
            <span className="wb-quick-symbol">✦</span>
            <strong>一键开书</strong>
            <span>AI 生成脑洞</span>
          </button>
          <button type="button" className="wb-quick-card" onClick={onGoResearch}>
            <span className="wb-quick-symbol">◎</span>
            <strong>扫榜找题材</strong>
            <span>寻找市场灵感</span>
          </button>
          <button type="button" className="wb-quick-card" onClick={onImportDraft}>
            <span className="wb-quick-symbol">↗</span>
            <strong>导入旧稿</strong>
            <span>继续已有作品</span>
          </button>
        </div>

        {!hasAiKey && (
          <div className="wb-ai-hint">
            <span>
              还没有配置模型 · 3 步上手：① 配置模型 ② 新建作品或一键开书 ③ 在右侧 AI 面板生成
            </span>
            <button
              type="button"
              className="btn-primary-sm"
              onClick={() => onOpenSettings('models')}
            >
              去配置
            </button>
          </div>
        )}

        <section className="wb-section wb-continue">
          <div className="wb-section-head">
            <h2>继续创作</h2>
          </div>
          {latestProject ? (
            <div className="wb-continue-card">
              <div className="wb-continue-main">
                <div className="wb-continue-top">
                  <strong className="wb-continue-title">{latestProject.title}</strong>
                  <span className={`kind-badge kind-${latestProject.kind}`}>
                    {PROJECT_KIND_LABELS[latestProject.kind]}
                  </span>
                  {latestProject.id === activeProjectId && (
                    <span className="wb-current-tag">当前打开</span>
                  )}
                </div>
                <div className="wb-continue-meta">
                  {activeChapterInfo && (
                    <span>
                      第 {activeChapterInfo.num} 章 · {activeChapterInfo.title}
                    </span>
                  )}
                  <span>已写 {latestProject.wordCount.toLocaleString()} 字</span>
                </div>
                <div className="wb-today-progress">
                  <div className="wb-today-progress-head">
                    <span>今日已写 {todayChars.toLocaleString()} 字</span>
                    {wordGoal > 0 && (
                      <span>
                        目标 {wordGoal.toLocaleString()} 字 · {goalPercent}%
                      </span>
                    )}
                  </div>
                  {wordGoal > 0 && (
                    <div className="wb-progress-track">
                      <div
                        className="wb-progress-fill"
                        style={{ width: `${goalPercent}%` }}
                      />
                    </div>
                  )}
                </div>
              </div>
              <div className="wb-continue-actions">
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => onOpenProject(latestProject.id)}
                >
                  继续写作
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => onGenerateNextChapter(latestProject.id)}
                >
                  生成下一章
                </button>
              </div>
            </div>
          ) : (
            <div className="wb-empty">还没有作品，从上面开始</div>
          )}
        </section>

        <div className="wb-columns">
          <section className="wb-section wb-recent">
            <div className="wb-section-head">
              <h2>最近作品</h2>
              <button type="button" className="wb-link-btn" onClick={onOpenAllProjects}>
                查看全部 →
              </button>
            </div>
            {sortedProjects.length > 0 ? (
              <div className="wb-recent-list">
                {sortedProjects.slice(0, 5).map((proj) => (
                  <button
                    key={proj.id}
                    type="button"
                    className="wb-recent-item"
                    onClick={() => onOpenProject(proj.id)}
                  >
                    <div className="wb-recent-top">
                      <span className="wb-recent-title">{proj.title}</span>
                      <span className="wb-recent-time">{relativeTime(proj.updatedAt)}</span>
                    </div>
                    <div className="wb-recent-meta">
                      <span>{proj.wordCount.toLocaleString()} 字</span>
                      <span>· {proj.chapterCount} 章</span>
                      <span>· {PROJECT_KIND_LABELS[proj.kind]}</span>
                    </div>
                  </button>
                ))}
              </div>
            ) : (
              <div className="wb-empty">还没有作品</div>
            )}
          </section>

          <section className="wb-section wb-tasks">
            <div className="wb-section-head">
              <h2>未完成任务</h2>
            </div>
            {hasUnfinishedTasks ? (
              <div className="wb-task-list">
                {runningJobs.map((job) => (
                  <div key={job.key} className="wb-task-item">
                    <div className="wb-task-info">
                      <strong>
                        {job.label || job.projectTitle}
                        {job.label && job.projectTitle ? ` · ${job.projectTitle}` : ''}
                      </strong>
                      {job.stage && <span className="wb-task-stage">{job.stage}</span>}
                      {job.progress && (
                        <div className="wb-progress-track">
                          <div
                            className="wb-progress-fill"
                            style={{
                              width: `${
                                job.progress.total > 0
                                  ? Math.min(
                                      100,
                                      Math.round((job.progress.done / job.progress.total) * 100)
                                    )
                                  : 0
                              }%`,
                            }}
                          />
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      className="btn-secondary-sm"
                      onClick={() => onViewJob(job)}
                    >
                      查看
                    </button>
                  </div>
                ))}

                {incompleteStudies.map((study) => (
                  <div key={study.id} className="wb-task-item">
                    <div className="wb-task-info">
                      <strong>{study.name || '未命名拆书'}</strong>
                      <span className="wb-task-stage">{study.mode}</span>
                    </div>
                    <button
                      type="button"
                      className="btn-secondary-sm"
                      onClick={() => onResumeStudy(study.id)}
                    >
                      继续
                    </button>
                  </div>
                ))}

                {wizardDraftInfo && (
                  <div className="wb-task-item">
                    <div className="wb-task-info">
                      <strong>
                        建书草稿 · 第 {wizardDraftInfo.step} 步
                        {wizardDraftInfo.title ? ` · 《${wizardDraftInfo.title}》` : ''}
                      </strong>
                    </div>
                    <button
                      type="button"
                      className="btn-secondary-sm"
                      onClick={() => onOpenWizard(true)}
                    >
                      继续建书
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="wb-empty">暂无未完成任务</div>
            )}
          </section>
        </div>

        <section className="wb-section wb-stats">
          <div className="wb-stats-head">
            <button
              type="button"
              className="btn-secondary-sm"
              aria-label="打开创作统计"
              onClick={() => setSection('stats')}
            >
              完整统计
            </button>
          </div>
          <div className="wb-stats-numbers">
            <div className="wb-stat">
              <span className="wb-stat-label">今日创作</span>
              <strong className="wb-stat-value">{todayChars.toLocaleString()} 字</strong>
            </div>
            <div className="wb-stat">
              <span className="wb-stat-label">本周创作</span>
              <strong className="wb-stat-value">{weekChars.toLocaleString()} 字</strong>
            </div>
            <div className="wb-stat">
              <span className="wb-stat-label">连续写作</span>
              <strong className="wb-stat-value">{streak} 天</strong>
            </div>
          </div>
          <div className="wb-mini-chart" aria-label="最近 14 天创作字数">
            {statsDays.map((day) => (
              <div
                key={day.date}
                className={`wb-chart-col ${day.chars > 0 ? 'has-data' : ''}`}
                title={`${day.date} · ${day.chars} 字`}
              >
                <div
                  className="wb-chart-bar"
                  style={{ height: `${Math.max(2, Math.round((day.chars / maxChars) * 100))}%` }}
                />
              </div>
            ))}
          </div>
        </section>
      </div>
      )}
    </div>
  );
}
