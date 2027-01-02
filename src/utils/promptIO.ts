import type { PromptPreset, PromptPresetGroup, WritingActionKind } from '../types/prompts';

export type PromptDefaultSlot = WritingActionKind | 'research';
export type DefaultPromptsByAction = Partial<Record<PromptDefaultSlot, string>>;

export const DEFAULT_PROMPTS_BY_ACTION_KEY = 'inkforge.defaultPromptsByAction';

export type GlobalPrefTarget = 'research' | 'outline' | 'writing' | 'polish';

export interface GlobalWritingPreference {
  enabled: boolean;
  text: string;
  targets: Record<GlobalPrefTarget, boolean>;
}

export const GLOBAL_WRITING_PREF_KEY = 'inkforge.globalWritingPreference';

export const DEFAULT_GLOBAL_WRITING_PREFERENCE: GlobalWritingPreference = {
  enabled: false,
  text: '',
  targets: {
    research: true,
    outline: true,
    writing: true,
    polish: true,
  },
};

export type PromptFlowCategory = 'research' | 'wizard' | 'writing' | 'polish' | 'system';

export function getPromptFlowCategory(preset: PromptPreset): PromptFlowCategory {
  if (preset.advancedSystem || preset.group === 'review') return 'system';
  if (preset.group === 'research') return 'research';
  if (preset.group === 'polish' || preset.action === 'rewrite') return 'polish';
  if (preset.group === 'wizard' || preset.action === 'outline') return 'wizard';
  return 'writing';
}

export function readGlobalWritingPreference(): GlobalWritingPreference {
  try {
    const raw = localStorage.getItem(GLOBAL_WRITING_PREF_KEY);
    if (!raw) return { ...DEFAULT_GLOBAL_WRITING_PREFERENCE, targets: { ...DEFAULT_GLOBAL_WRITING_PREFERENCE.targets } };
    const parsed = JSON.parse(raw) as Partial<GlobalWritingPreference> | null;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ...DEFAULT_GLOBAL_WRITING_PREFERENCE, targets: { ...DEFAULT_GLOBAL_WRITING_PREFERENCE.targets } };
    }
    const rawTargets = (
      parsed.targets && typeof parsed.targets === 'object' ? parsed.targets : {}
    ) as Partial<Record<GlobalPrefTarget, unknown>>;
    return {
      enabled: Boolean(parsed.enabled),
      text: typeof parsed.text === 'string' ? parsed.text : '',
      targets: {
        research: typeof rawTargets.research === 'boolean' ? rawTargets.research : true,
        outline: typeof rawTargets.outline === 'boolean' ? rawTargets.outline : true,
        writing: typeof rawTargets.writing === 'boolean' ? rawTargets.writing : true,
        polish: typeof rawTargets.polish === 'boolean' ? rawTargets.polish : true,
      },
    };
  } catch {
    return { ...DEFAULT_GLOBAL_WRITING_PREFERENCE, targets: { ...DEFAULT_GLOBAL_WRITING_PREFERENCE.targets } };
  }
}

export function saveGlobalWritingPreference(pref: GlobalWritingPreference): void {
  try {
    localStorage.setItem(GLOBAL_WRITING_PREF_KEY, JSON.stringify(pref));
  } catch {
    // ignore storage errors
  }
}

export function buildGlobalPreferenceBlock(
  pref: GlobalWritingPreference | undefined,
  target: GlobalPrefTarget
): string {
  if (!pref || !pref.enabled) return '';
  const trimmed = pref.text.trim();
  if (!trimmed) return '';
  if (!pref.targets?.[target]) return '';
  return `\n\n【作者全局创作偏好（请结合当前任务自然落实）】\n${trimmed}`;
}

export interface PromptPackPayload {
  format: 'inkforge-prompt-pack';
  version: 1;
  exportedAt: string;
  presets: PromptPreset[];
}

const VALID_DEFAULT_SLOTS = new Set<PromptDefaultSlot>([
  'research',
  'continue',
  'expand',
  'rewrite',
  'outline',
  'custom',
]);

const VALID_ACTIONS = new Set<WritingActionKind>([
  'continue',
  'expand',
  'rewrite',
  'outline',
  'custom',
]);

const VALID_GROUPS = new Set<PromptPresetGroup>([
  'research',
  'wizard',
  'writing',
  'polish',
  'chapter_write',
  'review',
]);

const DEFAULT_USER_TEMPLATE =
  '【作品】{{project_title}} · {{chapter_title}}\n{{lore_context}}\n{{reference_context}}\n【前文】\n{{preceding_text}}\n\n【本次要求】\n{{instruction}}\n目标字数：约 {{target_words}} 字。';

function sanitizeFileName(name: string): string {
  return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || 'prompt-preset';
}

function makeImportedId(existingIds: Set<string>): string {
  let id = `preset-imp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  while (existingIds.has(id)) {
    id = `preset-imp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  }
  existingIds.add(id);
  return id;
}

export function readDefaultPromptsByAction(): DefaultPromptsByAction {
  try {
    const raw = localStorage.getItem(DEFAULT_PROMPTS_BY_ACTION_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: DefaultPromptsByAction = {};
    for (const slot of VALID_DEFAULT_SLOTS) {
      const val = (parsed as Record<string, unknown>)[slot];
      if (typeof val === 'string' && val.trim()) {
        out[slot] = val.trim();
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function saveDefaultPromptsByAction(map: DefaultPromptsByAction): void {
  try {
    localStorage.setItem(DEFAULT_PROMPTS_BY_ACTION_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
}

export function serializePromptPack(presets: PromptPreset[]): string {
  const payload: PromptPackPayload = {
    format: 'inkforge-prompt-pack',
    version: 1,
    exportedAt: new Date().toISOString(),
    presets: presets.map((p) => ({
      ...p,
      builtIn: false,
    })),
  };
  return JSON.stringify(payload, null, 2);
}

export function decodePromptFileBytes(bytes: ArrayBuffer): string {
  const u8 = new Uint8Array(bytes);
  if (u8.length >= 3 && u8[0] === 0xef && u8[1] === 0xbb && u8[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(u8.subarray(3));
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(u8);
  } catch {
    try {
      return new TextDecoder('gb18030').decode(u8);
    } catch {
      return new TextDecoder('utf-8').decode(u8);
    }
  }
}

function normalizeImportedPresetObject(
  raw: unknown,
  fallbackName: string,
  existingIds: Set<string>,
  now: string
): PromptPreset | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const sys =
    typeof obj.systemPrompt === 'string'
      ? obj.systemPrompt.trim()
      : typeof obj.prompt === 'string'
        ? obj.prompt.trim()
        : '';
  const usr =
    typeof obj.userPromptTemplate === 'string' ? obj.userPromptTemplate.trim() : '';
  if (!sys && !usr) return null;

  const rawAction = typeof obj.action === 'string' ? (obj.action as WritingActionKind) : 'continue';
  const action: WritingActionKind = VALID_ACTIONS.has(rawAction) ? rawAction : 'continue';
  const rawGroup = typeof obj.group === 'string' ? (obj.group as PromptPresetGroup) : 'writing';
  const group: PromptPresetGroup = VALID_GROUPS.has(rawGroup) ? rawGroup : 'writing';

  const name =
    typeof obj.name === 'string' && obj.name.trim()
      ? obj.name.trim()
      : fallbackName || '导入写作模板';
  const description =
    typeof obj.description === 'string' && obj.description.trim()
      ? obj.description.trim()
      : '从文件导入的自定义提示词模板';
  const tempRaw = typeof obj.temperature === 'number' ? obj.temperature : 0.85;
  const temperature = Number.isFinite(tempRaw)
    ? Math.min(2, Math.max(0, Math.round(tempRaw * 100) / 100))
    : 0.85;

  // 导入始终生成独立新 ID 且 builtIn: false，防止覆盖内置模板
  const id = makeImportedId(existingIds);
  return {
    id,
    name,
    action,
    group,
    description,
    systemPrompt: sys || '请按用户要求与模板指令完成写作。',
    userPromptTemplate: usr || DEFAULT_USER_TEMPLATE,
    temperature,
    builtIn: false,
    updatedAt: now,
  };
}

export function parseImportedPromptFile(
  fileName: string,
  rawText: string,
  existingIds: Iterable<string> = []
): PromptPreset[] {
  const cleaned = rawText.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!cleaned) {
    throw new Error('文件内容为空');
  }

  const baseName = fileName.replace(/\.[^.]+$/, '').trim() || '导入模板';
  const idSet = new Set<string>(existingIds);
  const now = new Date().toISOString();

  const looksJson =
    /\.json$/i.test(fileName) || cleaned.startsWith('{') || cleaned.startsWith('[');
  if (looksJson) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      if (/\.json$/i.test(fileName)) {
        throw new Error('JSON 文件格式错误，无法解析');
      }
      parsed = undefined;
    }

    if (parsed !== undefined) {
      let candidates: unknown[] = [];
      if (Array.isArray(parsed)) {
        candidates = parsed;
      } else if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        if (Array.isArray(obj.presets)) {
          candidates = obj.presets;
        } else {
          candidates = [obj];
        }
      }
      const result = candidates
        .map((item, idx) =>
          normalizeImportedPresetObject(
            item,
            candidates.length > 1 ? `${baseName}-${idx + 1}` : baseName,
            idSet,
            now
          )
        )
        .filter((x): x is PromptPreset => x !== null);
      if (result.length === 0) {
        throw new Error('JSON 中未找到包含 systemPrompt 或 userPromptTemplate 的有效模板');
      }
      return result;
    }
  }

  // Pure Markdown / TXT fallback: first `# heading` becomes name, full content becomes systemPrompt
  let title = baseName;
  const firstHeading = cleaned.match(/^#\s+([^\n]+)/);
  if (firstHeading?.[1]?.trim()) {
    title = firstHeading[1].trim().slice(0, 48);
  }
  return [
    {
      id: makeImportedId(idSet),
      name: title,
      action: 'continue',
      group: 'writing',
      description: `从 ${fileName} 导入的提示词模板（可在右侧按需调整适用场景）`,
      systemPrompt: cleaned,
      userPromptTemplate: DEFAULT_USER_TEMPLATE,
      temperature: 0.85,
      builtIn: false,
      updatedAt: now,
    },
  ];
}

export function downloadPromptJson(fileName: string, jsonText: string): void {
  const safeName = `${sanitizeFileName(fileName)}.json`;
  const blob = new Blob([jsonText], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
