import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  KIND_LABELS,
  getBackgroundJobsSnapshot,
  getTaskMeta,
  subscribeBackgroundJobs,
  type BackgroundJobState,
} from '../../utils/backgroundJobs';

export interface TaskCenterPopoverProps {
  open: boolean;
  onClose: () => void;
  onView: (job: BackgroundJobState) => void;
  onResume?: (job: BackgroundJobState) => void;
  onStop: (key: string) => void;
  onAck: (key: string) => void;
  onDismiss: (key: string) => void;
}

const ERROR_PREVIEW_LEN = 60;

function formatElapsed(startedAt: number, now: number): string {
  const totalSeconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function jobTitle(job: BackgroundJobState): string {
  return job.label ?? job.projectTitle;
}

export function TaskCenterPopover({
  open,
  onClose,
  onView,
  onResume,
  onStop,
  onAck,
  onDismiss,
}: TaskCenterPopoverProps) {
  const jobs = useSyncExternalStore(subscribeBackgroundJobs, getBackgroundJobsSnapshot);
  const [now, setNow] = useState(() => Date.now());
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const hasRunning = jobs.some((j) => j.running);
  useEffect(() => {
    if (!open || !hasRunning) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [open, hasRunning]);

  if (!open) return null;

  const running = jobs.filter((j) => j.running);
  const attention = jobs.filter((j) => j.attention && !j.running);
  const completed = jobs.filter((j) => j.banner && !j.running && !j.error);
  const isEmpty = running.length === 0 && attention.length === 0 && completed.length === 0;

  return (
    <div className="task-center-popover" role="menu">
      <div className="task-center-header">
        <span className="task-center-header-title">任务中心</span>
        <button
          type="button"
          className="task-center-close"
          onClick={onClose}
          aria-label="关闭任务中心"
        >
          ×
        </button>
      </div>

      {isEmpty && <div className="task-center-empty">暂无任务</div>}

      {running.length > 0 && (
        <section className="task-center-section">
          <div className="task-center-section-title">进行中</div>
          {running.map((job) => {
            const progress = job.progress;
            const pct =
              progress && progress.total > 0
                ? Math.min(100, Math.round((progress.done / progress.total) * 100))
                : 0;
            return (
              <div key={job.key} className="task-center-item">
                <div className="task-center-item-head">
                  <span className="task-center-item-title" title={jobTitle(job)}>
                    {jobTitle(job)}
                  </span>
                  <span className="task-center-kind-tag">{KIND_LABELS[job.kind]}</span>
                  <span className="task-center-elapsed">
                    {formatElapsed(job.startedAt, now)}
                  </span>
                </div>
                {job.stage && <div className="task-center-item-stage">{job.stage}</div>}
                {progress && progress.total > 0 && (
                  <div className="task-center-progress-wrap">
                    <div className="task-center-progress">
                      <div
                        className="task-center-progress-bar"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="task-center-progress-text">
                      {progress.done}/{progress.total}
                    </span>
                  </div>
                )}
                <div className="task-center-actions">
                  <button
                    type="button"
                    className="task-center-action-btn"
                    onClick={() => onView(job)}
                  >
                    查看
                  </button>
                  <button
                    type="button"
                    className="task-center-action-btn danger"
                    onClick={() => onStop(job.key)}
                  >
                    停止
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {attention.length > 0 && (
        <section className="task-center-section">
          <div className="task-center-section-title">需要注意</div>
          {attention.map((job) => {
            const message = job.error ?? '任务异常结束';
            const isLong = message.length > ERROR_PREVIEW_LEN;
            const isExpanded = Boolean(expanded[job.key]);
            const shown = isExpanded || !isLong ? message : `${message.slice(0, ERROR_PREVIEW_LEN)}…`;
            const canResume = Boolean(getTaskMeta(job.key)?.resume);
            return (
              <div key={job.key} className="task-center-item error">
                <div className="task-center-item-head">
                  <span className="task-center-item-title" title={jobTitle(job)}>
                    {jobTitle(job)}
                  </span>
                  <span className="task-center-kind-tag">{KIND_LABELS[job.kind]}</span>
                </div>
                <div className="task-center-error-text">{shown}</div>
                {isLong && (
                  <button
                    type="button"
                    className="task-center-link"
                    onClick={() =>
                      setExpanded((prev) => ({ ...prev, [job.key]: !prev[job.key] }))
                    }
                  >
                    {isExpanded ? '收起' : '查看原因'}
                  </button>
                )}
                <div className="task-center-actions">
                  <button
                    type="button"
                    className="task-center-action-btn"
                    onClick={() => onView(job)}
                  >
                    查看
                  </button>
                  {canResume && onResume && (
                    <button
                      type="button"
                      className="task-center-action-btn primary"
                      onClick={() => onResume(job)}
                    >
                      继续任务
                    </button>
                  )}
                  <button
                    type="button"
                    className="task-center-action-btn"
                    onClick={() => onAck(job.key)}
                  >
                    知道了
                  </button>
                </div>
              </div>
            );
          })}
        </section>
      )}

      {completed.length > 0 && (
        <section className="task-center-section">
          <div className="task-center-section-title">已完成</div>
          {completed.map((job) => (
            <div key={job.key} className="task-center-item">
              <div className="task-center-item-head">
                <span className="task-center-item-title" title={jobTitle(job)}>
                  {jobTitle(job)}
                </span>
                <span className="task-center-kind-tag">{KIND_LABELS[job.kind]}</span>
              </div>
              <div className="task-center-banner-text">{job.banner}</div>
              <div className="task-center-actions">
                <button type="button" className="task-center-action-btn" onClick={() => onView(job)}>查看结果</button>
                <button
                  type="button"
                  className="task-center-action-btn"
                  onClick={() => onDismiss(job.key)}
                >
                  知道了
                </button>
              </div>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
