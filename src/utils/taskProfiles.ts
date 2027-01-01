import type { AiSettings, ModelProfile, TaskRole } from '../types/ai';

const ANALYSIS_FALLBACK_ROLES: TaskRole[] = [
  'research_golden',
  'research_deep',
  'planning',
  'extract',
];

export function resolveTaskProfileId(
  settings: AiSettings,
  role: TaskRole,
  fallbackId?: string | null
): string | null {
  const assigned = settings.taskProfiles?.[role];
  if (assigned && settings.profiles.some((p) => p.id === assigned)) {
    return assigned;
  }
  if (fallbackId) return fallbackId;
  if (ANALYSIS_FALLBACK_ROLES.includes(role)) {
    return settings.analysisProfileId || settings.activeProfileId || null;
  }
  return settings.activeProfileId || null;
}

export function resolveTaskProfile(
  settings: AiSettings,
  role: TaskRole,
  fallbackId?: string | null
): ModelProfile | null {
  const id = resolveTaskProfileId(settings, role, fallbackId);
  const found = id ? settings.profiles.find((p) => p.id === id) ?? null : null;
  return found ?? settings.profiles[0] ?? null;
}

export function describeTaskProfile(settings: AiSettings, role: TaskRole): string {
  const profile = resolveTaskProfile(settings, role);
  return profile ? `${profile.name} · ${profile.model}` : '未配置模型';
}
