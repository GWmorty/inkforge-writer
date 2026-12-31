import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

export type LogLevel = 'info' | 'warn' | 'error';

export interface DiagnosticLogEntry {
  timestamp: string;
  level: LogLevel;
  scope: string;
  message: string;
  meta?: string;
}

const MAX_MEMORY_ENTRIES = 400;
const KEEP_LOG_DAYS = 7;

export function redactSensitiveText(input: string): string {
  return input
    .replace(/Bearer\s+[A-Za-z0-9._\-]{8,}/gi, 'Bearer [REDACTED]')
    .replace(/\bsk-[A-Za-z0-9._\-]{8,}\b/g, 'sk-[REDACTED]')
    .replace(/(api[_-]?key["']?\s*[:=]\s*["']?)([^"'\s,}]+)/gi, '$1[REDACTED]');
}

function getTodayLogFileName(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `inkforge-${y}-${m}-${d}.log`;
}

export class DiagnosticLogger {
  private readonly logsDir: string;
  private entries: DiagnosticLogEntry[] = [];

  constructor(dataDir: string) {
    this.logsDir = join(dataDir, 'logs');
    mkdirSync(this.logsDir, { recursive: true });
    this.pruneOldFiles();
    this.hydrateFromTodayFile();
  }

  getLogsDir(): string {
    return this.logsDir;
  }

  private getTodayFilePath(): string {
    return join(this.logsDir, getTodayLogFileName());
  }

  private pruneOldFiles(): void {
    try {
      const files = readdirSync(this.logsDir)
        .filter((f) => /^inkforge-\d{4}-\d{2}-\d{2}\.log$/.test(f))
        .sort()
        .reverse();
      for (const old of files.slice(KEEP_LOG_DAYS)) {
        try {
          unlinkSync(join(this.logsDir, old));
        } catch {
          // ignore
        }
      }
    } catch {
      // ignore
    }
  }

  private hydrateFromTodayFile(): void {
    const filePath = this.getTodayFilePath();
    if (!existsSync(filePath)) return;
    try {
      const lines = readFileSync(filePath, 'utf-8').split(/\r?\n/).filter(Boolean);
      const parsed: DiagnosticLogEntry[] = [];
      for (const line of lines.slice(-MAX_MEMORY_ENTRIES)) {
        const m = line.match(/^\[([^\]]+)\]\s+\[(INFO|WARN|ERROR)\]\s+\[([^\]]+)\]\s+(.*)$/);
        if (m) {
          const rest = m[4];
          const sepIdx = rest.indexOf(' | ');
          parsed.push({
            timestamp: m[1],
            level: m[2].toLowerCase() as LogLevel,
            scope: m[3],
            message: sepIdx >= 0 ? rest.slice(0, sepIdx) : rest,
            meta: sepIdx >= 0 ? rest.slice(sepIdx + 3) : undefined,
          });
        }
      }
      this.entries = parsed;
    } catch {
      // ignore
    }
  }

  log(level: LogLevel, scope: string, message: string, meta?: Record<string, unknown> | string): void {
    const timestamp = new Date().toISOString();
    const safeScope = scope.replace(/[\[\]\r\n]/g, '').slice(0, 40) || 'app';
    const safeMsg = redactSensitiveText(String(message ?? '').replace(/\s+/g, ' ').trim()).slice(0, 600);
    let safeMeta: string | undefined;

    if (meta !== undefined) {
      const rawMeta = typeof meta === 'string' ? meta : JSON.stringify(meta);
      safeMeta = redactSensitiveText(rawMeta).slice(0, 600);
    }

    const entry: DiagnosticLogEntry = {
      timestamp,
      level,
      scope: safeScope,
      message: safeMsg,
      meta: safeMeta,
    };

    this.entries.push(entry);
    if (this.entries.length > MAX_MEMORY_ENTRIES) {
      this.entries = this.entries.slice(-MAX_MEMORY_ENTRIES);
    }

    const formatted = `[${timestamp}] [${level.toUpperCase()}] [${safeScope}] ${safeMsg}${safeMeta ? ` | ${safeMeta}` : ''}\n`;
    try {
      mkdirSync(this.logsDir, { recursive: true });
      appendFileSync(this.getTodayFilePath(), formatted, 'utf-8');
    } catch {
      // Never crash the app if disk logging fails
    }
  }

  info(scope: string, message: string, meta?: Record<string, unknown> | string): void {
    this.log('info', scope, message, meta);
  }

  warn(scope: string, message: string, meta?: Record<string, unknown> | string): void {
    this.log('warn', scope, message, meta);
  }

  error(scope: string, message: string, meta?: Record<string, unknown> | string): void {
    this.log('error', scope, message, meta);
  }

  getRecent(limit = 300): DiagnosticLogEntry[] {
    return this.entries.slice(-Math.max(1, Math.min(limit, MAX_MEMORY_ENTRIES)));
  }

  clear(): void {
    this.entries = [];
    try {
      writeFileSync(this.getTodayFilePath(), '', 'utf-8');
    } catch {
      // ignore
    }
  }

  buildDiagnosticBundleText(header: {
    appVersion: string;
    platform: string;
    electronVersion: string;
    profilesSummary: Array<{
      name: string;
      provider: string;
      baseUrl: string;
      model: string;
      hasKey: boolean;
      maxTokens: number;
      isDefault: boolean;
      isAnalysis: boolean;
    }>;
  }): string {
    const headerLines = [
      '========================================================',
      '墨枢 · AI 写文助手 诊断日志包（已自动脱敏，不含 API Key 与书稿正文）',
      `导出时间: ${new Date().toISOString()}`,
      `软件版本: v${header.appVersion}`,
      `系统平台: ${header.platform} | Electron ${header.electronVersion}`,
      '--------------------------------------------------------',
      '已配置模型概要:',
      ...header.profilesSummary.map(
        (p) =>
          `  - ${p.name} [${p.provider}] model=${p.model} baseUrl=${p.baseUrl} hasKey=${p.hasKey} maxTokens=${p.maxTokens}${p.isDefault ? ' (默认写作)' : ''}${p.isAnalysis ? ' (拆书专用)' : ''}`
      ),
      '========================================================',
      '',
    ];

    const logLines = this.entries.map(
      (e) =>
        `[${e.timestamp}] [${e.level.toUpperCase()}] [${e.scope}] ${e.message}${e.meta ? ` | ${e.meta}` : ''}`
    );

    return `${headerLines.join('\n')}${logLines.join('\n')}\n`;
  }
}
