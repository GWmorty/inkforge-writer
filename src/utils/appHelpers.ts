import { getProviderPreset, type ModelProfile } from '../types/ai';
import type { StartupView } from '../types/app';

export const FONT_SIZES = [15, 16.5, 18, 20];
export const WORD_GOALS = [1000, 2000, 3000, 4000];

export function readLocalPref<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function readStartupView(): StartupView {
  const value = readLocalPref<string>('inkforge.startupView', 'editor');
  if (
    value === 'workbench' ||
    value === 'editor' ||
    value === 'research' ||
    value === 'quick_play'
  ) {
    return value;
  }
  return 'editor';
}

export function makeLocalId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

export function profileNeedsKey(profile: ModelProfile): boolean {
  const preset = getProviderPreset(profile.provider);
  return preset.requiresApiKey && !profile.apiKey.trim();
}

export function formatTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('zh-CN', { hour12: false });
}
