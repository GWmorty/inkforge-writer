import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { TASK_ROLE_LABELS, type AiSettings, type ModelProfile, type TaskRole } from '../src/types/ai';

function normalizeTaskProfiles(raw: unknown): Partial<Record<TaskRole, string | null>> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const source = raw as Record<string, unknown>;
  const result: Partial<Record<TaskRole, string | null>> = {};
  for (const role of Object.keys(TASK_ROLE_LABELS) as TaskRole[]) {
    if (!(role in source)) continue;
    const value = source[role];
    if (value === null || typeof value === 'string') {
      result[role] = value;
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

export class AiConfigService {
  private readonly filePath: string;

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true });
    this.filePath = join(dataDir, 'ai-settings.json');
    this.ensureSeeded();
  }

  private writeAtomic(settings: AiSettings): void {
    const tmp = `${this.filePath}.tmp`;
    writeFileSync(tmp, JSON.stringify(settings, null, 2), 'utf-8');
    renameSync(tmp, this.filePath);
  }

  private ensureSeeded(): void {
    if (existsSync(this.filePath)) return;
    const now = new Date().toISOString();
    const deepseekId = `prof-${randomUUID().slice(0, 8)}`;
    const ollamaId = `prof-${randomUUID().slice(0, 8)}`;

    const initial: AiSettings = {
      profiles: [
        {
          id: deepseekId,
          name: 'DeepSeek 写作主力',
          provider: 'deepseek',
          baseUrl: 'https://api.deepseek.com/v1',
          apiKey: '',
          model: 'deepseek-chat',
          temperature: 0.85,
          topP: 0.92,
          maxTokens: 4096,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: ollamaId,
          name: '本地 Ollama（零审核）',
          provider: 'ollama',
          baseUrl: 'http://127.0.0.1:11434/v1',
          apiKey: '',
          model: 'qwen2.5:14b',
          temperature: 0.85,
          topP: 0.9,
          maxTokens: 4096,
          createdAt: now,
          updatedAt: now,
        },
      ],
      activeProfileId: deepseekId,
      analysisProfileId: null,
    };

    this.writeAtomic(initial);
  }

  load(): AiSettings {
    this.ensureSeeded();
    try {
      const raw = readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as AiSettings;
      const profiles = Array.isArray(parsed.profiles) ? parsed.profiles : [];
      const activeExists = profiles.some((p) => p.id === parsed.activeProfileId);
      const analysisExists = profiles.some((p) => p.id === parsed.analysisProfileId);
      const taskProfiles = normalizeTaskProfiles(parsed.taskProfiles);
      return {
        profiles,
        activeProfileId: activeExists ? parsed.activeProfileId : profiles[0]?.id ?? null,
        analysisProfileId: analysisExists ? parsed.analysisProfileId : null,
        ...(taskProfiles ? { taskProfiles } : {}),
      };
    } catch {
      return {
        profiles: [],
        activeProfileId: null,
        analysisProfileId: null,
      };
    }
  }

  save(settings: AiSettings): AiSettings {
    const normalized: AiSettings = {
      profiles: settings.profiles.map((p) => ({
        ...p,
        name: p.name.trim() || '未命名模型',
        baseUrl: p.baseUrl.trim().replace(/\/+$/, ''),
        model: p.model.trim(),
        temperature: Number.isFinite(p.temperature) ? p.temperature : 0.8,
        topP: Number.isFinite(p.topP) ? p.topP : 0.9,
        maxTokens: Number.isFinite(p.maxTokens) ? Math.max(64, Math.round(p.maxTokens)) : 2048,
        updatedAt: new Date().toISOString(),
      })),
      activeProfileId: settings.activeProfileId,
      analysisProfileId: settings.analysisProfileId,
    };
    const taskProfiles = normalizeTaskProfiles(settings.taskProfiles);
    if (taskProfiles) normalized.taskProfiles = taskProfiles;

    if (
      normalized.activeProfileId &&
      !normalized.profiles.some((p) => p.id === normalized.activeProfileId)
    ) {
      normalized.activeProfileId = normalized.profiles[0]?.id ?? null;
    }
    if (
      normalized.analysisProfileId &&
      !normalized.profiles.some((p) => p.id === normalized.analysisProfileId)
    ) {
      normalized.analysisProfileId = null;
    }

    this.writeAtomic(normalized);
    return normalized;
  }

  resolveProfile(profileId?: string): ModelProfile | null {
    const settings = this.load();
    const targetId = profileId ?? settings.activeProfileId;
    if (!targetId) return settings.profiles[0] ?? null;
    return settings.profiles.find((p) => p.id === targetId) ?? settings.profiles[0] ?? null;
  }
}
