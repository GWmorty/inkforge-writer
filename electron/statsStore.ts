import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface WritingStatsData {
  days: Record<string, { chars: number }>;
  lastTotals: Record<string, number>;
}

function localDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function emptyData(): WritingStatsData {
  return { days: {}, lastTotals: {} };
}

/**
 * 每日创作统计：按本地日期累计正增量字数，删文只更新基线不回减。
 */
export class WritingStatsStore {
  private readonly filePath: string;
  private data: WritingStatsData;

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true });
    this.filePath = join(dataDir, 'writing-stats.json');
    this.data = this.load();
  }

  private load(): WritingStatsData {
    try {
      if (!existsSync(this.filePath)) return emptyData();
      const raw = JSON.parse(readFileSync(this.filePath, 'utf-8')) as Partial<WritingStatsData>;
      const data = emptyData();
      if (raw && typeof raw === 'object') {
        if (raw.days && typeof raw.days === 'object') {
          for (const [date, entry] of Object.entries(raw.days)) {
            const chars = Number((entry as { chars?: unknown })?.chars);
            if (Number.isFinite(chars) && chars > 0) {
              data.days[date] = { chars };
            }
          }
        }
        if (raw.lastTotals && typeof raw.lastTotals === 'object') {
          for (const [projectId, total] of Object.entries(raw.lastTotals)) {
            const value = Number(total);
            if (Number.isFinite(value)) {
              data.lastTotals[projectId] = value;
            }
          }
        }
      }
      return data;
    } catch {
      return emptyData();
    }
  }

  private save(): void {
    try {
      const tmpPath = `${this.filePath}.tmp`;
      writeFileSync(tmpPath, JSON.stringify(this.data, null, 2), 'utf-8');
      renameSync(tmpPath, this.filePath);
    } catch {
      // 统计写入失败不影响正文保存
    }
  }

  recordSave(projectId: string, wordCount: number): void {
    if (!projectId || !Number.isFinite(wordCount)) return;
    const prevTotal = this.data.lastTotals[projectId];
    const delta = wordCount - (prevTotal ?? wordCount);
    if (delta > 0) {
      const key = localDateKey(new Date());
      const entry = this.data.days[key] ?? { chars: 0 };
      entry.chars += delta;
      this.data.days[key] = entry;
    }
    this.data.lastTotals[projectId] = wordCount;
    this.save();
  }

  getDays(n: number): Array<{ date: string; chars: number }> {
    const count = Math.max(1, Math.floor(Number.isFinite(n) ? n : 14));
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const list: Array<{ date: string; chars: number }> = [];
    for (let i = count - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const key = localDateKey(d);
      list.push({ date: key, chars: this.data.days[key]?.chars ?? 0 });
    }
    return list;
  }

  getStreak(): number {
    const cursor = new Date();
    cursor.setHours(0, 0, 0, 0);
    if ((this.data.days[localDateKey(cursor)]?.chars ?? 0) <= 0) {
      cursor.setDate(cursor.getDate() - 1);
    }
    let streak = 0;
    while ((this.data.days[localDateKey(cursor)]?.chars ?? 0) > 0) {
      streak += 1;
      cursor.setDate(cursor.getDate() - 1);
    }
    return streak;
  }
}
