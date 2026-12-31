import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createDefaultPromptPresets, type PromptPreset } from '../src/types/prompts';

export class PromptStoreService {
  private readonly filePath: string;

  constructor(dataDir: string) {
    mkdirSync(dataDir, { recursive: true });
    this.filePath = join(dataDir, 'prompt-presets.json');
    this.ensureSeeded();
  }

  private writeAtomic(presets: PromptPreset[]): void {
    const tmp = `${this.filePath}.tmp`;
    writeFileSync(tmp, JSON.stringify(presets, null, 2), 'utf-8');
    renameSync(tmp, this.filePath);
  }

  private ensureSeeded(): void {
    if (existsSync(this.filePath)) return;
    this.writeAtomic(createDefaultPromptPresets());
  }

  list(): PromptPreset[] {
    this.ensureSeeded();
    try {
      const raw = readFileSync(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as PromptPreset[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    } catch {
      // Fallback to defaults if corrupted
    }
    const defaults = createDefaultPromptPresets();
    this.writeAtomic(defaults);
    return defaults;
  }

  save(presets: PromptPreset[]): PromptPreset[] {
    const now = new Date().toISOString();
    const cleaned = presets.map((p) => ({
      ...p,
      name: p.name.trim() || '未命名模板',
      description: p.description.trim(),
      systemPrompt: p.systemPrompt,
      userPromptTemplate: p.userPromptTemplate,
      updatedAt: now,
    }));
    this.writeAtomic(cleaned);
    return cleaned;
  }

  resetDefaults(): PromptPreset[] {
    const defaults = createDefaultPromptPresets();
    this.writeAtomic(defaults);
    return defaults;
  }
}
