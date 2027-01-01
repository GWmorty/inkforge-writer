import {
  getBackgroundJobsSnapshot,
  subscribeBackgroundJobs,
  type BackgroundJobState,
} from './backgroundJobs';

let installed = false;

function truncate(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function notifyJobEnd(job: BackgroundJobState): void {
  try {
    const title = job.label ?? job.projectTitle;
    let heading: string;
    let body: string;
    if (job.error) {
      heading = '任务失败';
      body = `${title}：${truncate(job.error, 80)}`;
    } else if (job.banner) {
      heading = '任务完成';
      body = `${title}：${job.banner}`;
    } else {
      return;
    }
    if (document.hasFocus()) return;
    if (typeof Notification === 'undefined') return;
    if (Notification.permission === 'default') {
      void Notification.requestPermission();
      return;
    }
    if (Notification.permission !== 'granted') return;
    const notification = new Notification(heading, { body, silent: false });
    notification.onclick = () => {
      try {
        window.focus();
        notification.close();
      } catch {
        // 忽略窗口聚焦失败
      }
    };
  } catch {
    // 系统通知失败时静默降级
  }
}

export function installTaskNotifications(): void {
  if (installed) return;
  installed = true;

  const prevRunning = new Map<string, boolean>();
  for (const job of getBackgroundJobsSnapshot()) {
    prevRunning.set(job.key, job.running);
  }

  subscribeBackgroundJobs(() => {
    try {
      const snapshot = getBackgroundJobsSnapshot();
      const seen = new Set<string>();
      for (const job of snapshot) {
        seen.add(job.key);
        const wasRunning = prevRunning.get(job.key) === true;
        const isRunning = job.running;
        if (wasRunning && !isRunning) {
          notifyJobEnd(job);
        }
        prevRunning.set(job.key, isRunning);
      }
      for (const key of Array.from(prevRunning.keys())) {
        if (!seen.has(key)) prevRunning.delete(key);
      }
    } catch {
      // 静默
    }
  });
}
