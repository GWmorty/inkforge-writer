import { useEffect, useState } from 'react';
import type { WritingStatsResult } from '../../types/electron';
import {
  PROJECT_KIND_LABELS,
  countTextWords,
  type ProjectSummary,
} from '../../types/models';
import { readLocalPref } from '../../utils/appHelpers';
import { loadQuickPlayBooks } from '../../utils/quickPlayEngine';

interface StatsPanelProps {
  projects: ProjectSummary[];
  onBack: () => void;
  onOpenProject: (projectId: string) => void;
  refreshKey?: unknown; // 变化时重新拉取统计
}

const RANGE_OPTIONS: Array<{ value: 30 | 90 | 365; label: string }> = [
  { value: 30, label: '近 30 天' },
  { value: 90, label: '近 90 天' },
  { value: 365, label: '近一年' },
];

function formatMonthDay(date: string): string {
  const parts = date.split('-');
  if (parts.length < 3) return date;
  return `${Number(parts[1])}/${Number(parts[2])}`;
}

export function StatsPanel({
  projects,
  onBack,
  onOpenProject,
  refreshKey,
}: StatsPanelProps) {
  const [range, setRange] = useState<30 | 90 | 365>(30);
  const [stats, setStats] = useState<WritingStatsResult | null>(null);
  const [researchCount, setResearchCount] = useState(0);

  // 拉取所选范围的每日创作统计
  useEffect(() => {
    let cancelled = false;
    if (!window.inkforge) {
      setStats(null);
      return;
    }
    void window.inkforge
      .getWritingStats(range)
      .then((res) => {
        if (!cancelled) setStats(res);
      })
      .catch(() => {
        if (!cancelled) setStats(null);
      });
    return () => {
      cancelled = true;
    };
  }, [range, refreshKey]);

  // 统计拆书记录条数
  useEffect(() => {
    let cancelled = false;
    if (!window.inkforge) {
      setResearchCount(0);
      return;
    }
    void window.inkforge
      .research('list')
      .then((list) => {
        if (!cancelled) setResearchCount(Array.isArray(list) ? list.length : 0);
      })
      .catch(() => {
        if (!cancelled) setResearchCount(0);
      });
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  const days = stats?.days ?? [];
  const streak = stats?.streak ?? 0;
  const todayChars = days.length > 0 ? days[days.length - 1].chars : 0;
  const weekChars = days.slice(-7).reduce((sum, d) => sum + d.chars, 0);
  const monthChars = days.slice(-30).reduce((sum, d) => sum + d.chars, 0);
  const totalChars = days.reduce((sum, d) => sum + d.chars, 0);
  const activeDays = days.filter((d) => d.chars > 0);
  const dailyAvg =
    activeDays.length > 0
      ? Math.round(
          activeDays.reduce((sum, d) => sum + d.chars, 0) / activeDays.length
        )
      : 0;
  const maxChars = Math.max(1, ...days.map((d) => d.chars));
  const wordGoal = readLocalPref<number>('inkforge.wordGoal', 0);
  const goalPercent =
    wordGoal > 0 ? Math.min(100, Math.round((todayChars / wordGoal) * 100)) : 0;

  const topProjects = [...projects]
    .sort((a, b) => b.wordCount - a.wordCount)
    .slice(0, 8);
  const maxProjectWords = Math.max(1, ...topProjects.map((p) => p.wordCount));

  const quickPlayBooks = loadQuickPlayBooks();
  const quickPlayChapterCount = quickPlayBooks.reduce(
    (sum, b) => sum + b.chapters.length,
    0
  );
  const quickPlayWords = quickPlayBooks.reduce(
    (sum, b) =>
      sum + b.chapters.reduce((s, ch) => s + countTextWords(ch.content).total, 0),
    0
  );

  const canExport = typeof window !== 'undefined' && Boolean(window.inkforge);

  const handleExportCsv = async () => {
    if (!window.inkforge) return;
    const lines = ['日期,字数', ...days.map((d) => `${d.date},${d.chars}`)];
    try {
      await window.inkforge.exportFile({
        defaultFileName: '墨枢创作统计',
        content: lines.join('\n'),
        format: 'txt',
      });
    } catch {
      // 忽略导出异常
    }
  };

  return (
    <div className="stats-panel">
      <div className="stats-panel-header">
        <button
          type="button"
          className="btn-secondary-sm"
          aria-label="返回工作台"
          onClick={onBack}
        >
          返回工作台
        </button>
        <h2 className="stats-panel-title">创作统计</h2>
        <div className="stats-range-switch">
          {RANGE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className="stats-range-btn"
              aria-pressed={range === opt.value}
              onClick={() => setRange(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="btn-secondary-sm stats-export-btn"
          aria-label="导出统计 CSV"
          disabled={!canExport}
          onClick={() => void handleExportCsv()}
        >
          导出 CSV
        </button>
      </div>

      <div className="stats-metrics">
        <div className="stats-metric">
          <span className="stats-metric-label">今日创作</span>
          <strong className="stats-metric-value">
            {todayChars.toLocaleString()} 字
          </strong>
        </div>
        <div className="stats-metric">
          <span className="stats-metric-label">本周创作</span>
          <strong className="stats-metric-value">
            {weekChars.toLocaleString()} 字
          </strong>
        </div>
        <div className="stats-metric">
          <span className="stats-metric-label">本月创作</span>
          <strong className="stats-metric-value">
            {monthChars.toLocaleString()} 字
          </strong>
        </div>
        <div className="stats-metric">
          <span className="stats-metric-label">累计创作</span>
          <strong className="stats-metric-value">
            {totalChars.toLocaleString()} 字
          </strong>
        </div>
        <div className="stats-metric">
          <span className="stats-metric-label">连续写作</span>
          <strong className="stats-metric-value">{streak} 天</strong>
        </div>
        <div className="stats-metric">
          <span className="stats-metric-label">日均创作</span>
          <strong className="stats-metric-value">
            {dailyAvg.toLocaleString()} 字
          </strong>
        </div>
      </div>

      <div
        className={`stats-chart ${range === 365 ? 'stats-chart-wide' : ''}`}
        aria-label="每日创作字数"
      >
        {days.map((day, idx) => {
          const showDate = idx === days.length - 1 || (idx + 1) % 7 === 0;
          const heightPercent = Math.max(
            2,
            Math.round((day.chars / maxChars) * 100)
          );
          return (
            <div
              key={day.date}
              className={`stats-chart-col ${day.chars > 0 ? 'has-data' : ''}`}
              title={`${day.date} · ${day.chars} 字`}
            >
              <div
                className="stats-chart-bar"
                style={{ height: `${heightPercent}%` }}
              />
              {showDate && (
                <span className="stats-chart-date">{formatMonthDay(day.date)}</span>
              )}
            </div>
          );
        })}
      </div>

      <div className="stats-goal">
        {wordGoal > 0 ? (
          <>
            <div className="stats-goal-text">
              今日 {todayChars.toLocaleString()} / 目标{' '}
              {wordGoal.toLocaleString()} 字
            </div>
            <div className="stats-goal-bar">
              <div
                className="stats-goal-fill"
                style={{ width: `${goalPercent}%` }}
              />
            </div>
          </>
        ) : (
          <div className="stats-goal-hint">
            尚未设置每日目标（在写作台状态栏点击目标字数即可设置）
          </div>
        )}
      </div>

      <div className="stats-projects">
        <div className="stats-section-title">作品字数分布</div>
        {topProjects.length === 0 ? (
          <div className="stats-empty">还没有作品</div>
        ) : (
          topProjects.map((p) => {
            const percent = Math.max(
              2,
              Math.round((p.wordCount / maxProjectWords) * 100)
            );
            return (
              <button
                key={p.id}
                type="button"
                className="stats-project-row"
                onClick={() => onOpenProject(p.id)}
              >
                <span className="stats-project-title">{p.title}</span>
                <span className="stats-project-kind">
                  {PROJECT_KIND_LABELS[p.kind]}
                </span>
                <span className="stats-project-words">
                  {p.wordCount.toLocaleString()} 字
                </span>
                <span className="stats-project-track">
                  <span
                    className="stats-project-bar"
                    style={{ width: `${percent}%` }}
                  />
                </span>
              </button>
            );
          })
        )}
      </div>

      <div className="stats-extra">
        <div className="stats-extra-card">
          <span className="stats-extra-label">耍一本</span>
          <strong className="stats-extra-value">
            {quickPlayBooks.length} 本 · {quickPlayChapterCount} 章 ·{' '}
            {quickPlayWords.toLocaleString()} 字
          </strong>
        </div>
        <div className="stats-extra-card">
          <span className="stats-extra-label">拆书记录</span>
          <strong className="stats-extra-value">{researchCount} 条</strong>
        </div>
      </div>
    </div>
  );
}
