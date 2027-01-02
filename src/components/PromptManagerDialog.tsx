import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Copy, Download, Eye, EyeOff, Plus, RotateCcw, Sparkles, Trash2, Upload } from 'lucide-react';
import {
  PROMPT_TEMPLATE_VARS,
  WRITING_ACTION_LABELS,
  createDefaultPromptPresets,
  type PromptPreset,
  type PromptPresetGroup,
  type WritingActionKind,
} from '../types/prompts';
import {
  decodePromptFileBytes,
  downloadPromptJson,
  getPromptFlowCategory,
  parseImportedPromptFile,
  serializePromptPack,
  type DefaultPromptsByAction,
  type GlobalPrefTarget,
  type GlobalWritingPreference,
  type PromptDefaultSlot,
  type PromptFlowCategory,
} from '../utils/promptIO';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { ModalDialog } from './ModalDialog';

interface PromptManagerDialogProps {
  open: boolean;
  presets: PromptPreset[];
  defaultPromptsByAction?: DefaultPromptsByAction;
  onChangeDefaultPrompt?: (slot: PromptDefaultSlot, presetId: string | null) => void;
  globalWritingPref?: GlobalWritingPreference;
  onChangeGlobalWritingPref?: (next: GlobalWritingPreference, quiet?: boolean) => void;
  onOpenNovelPromptExtractor?: () => void;
  onShowToast?: (msg: string) => void;
  embedded?: boolean;
  onClose: () => void;
  onSavePresets: (next: PromptPreset[]) => Promise<void>;
  onResetDefaults: () => Promise<PromptPreset[]>;
}

const DEFAULT_SLOT_CONFIG: Array<{
  slot: PromptDefaultSlot;
  label: string;
  match: (p: PromptPreset) => boolean;
}> = [
  {
    slot: 'research',
    label: '拆书与研读',
    match: (p) => getPromptFlowCategory(p) === 'research',
  },
  {
    slot: 'outline',
    label: '开书与总纲',
    match: (p) => getPromptFlowCategory(p) === 'wizard',
  },
  {
    slot: 'continue',
    label: '正文续写',
    match: (p) => getPromptFlowCategory(p) === 'writing' && p.action === 'continue',
  },
  {
    slot: 'expand',
    label: '细纲扩写 / 按纲精写',
    match: (p) => getPromptFlowCategory(p) === 'writing' && p.action === 'expand',
  },
  {
    slot: 'rewrite',
    label: '润色与划词改写',
    match: (p) => getPromptFlowCategory(p) === 'polish',
  },
  {
    slot: 'custom',
    label: '自由指令',
    match: (p) => getPromptFlowCategory(p) === 'writing' && p.action === 'custom',
  },
];

const ALL_DEFAULT_SLOTS: PromptDefaultSlot[] = [
  'research',
  'outline',
  'continue',
  'expand',
  'rewrite',
  'custom',
];

const FLOW_TABS: Array<{ id: 'all' | Exclude<PromptFlowCategory, 'system'>; label: string }> = [
  { id: 'all', label: '全部可见' },
  { id: 'research', label: '拆书与研读' },
  { id: 'wizard', label: '开书与总纲' },
  { id: 'writing', label: '正文续写' },
  { id: 'polish', label: '润色改写' },
];

const FLOW_CATEGORY_LABELS: Record<PromptFlowCategory, string> = {
  research: '拆书与研读',
  wizard: '开书与总纲',
  writing: '正文续写',
  polish: '润色改写',
  system: '底层系统',
};

const EDITABLE_FLOW_GROUPS: Array<{ value: PromptPresetGroup; label: string }> = [
  { value: 'research', label: '拆书与研读' },
  { value: 'wizard', label: '开书与总纲' },
  { value: 'writing', label: '正文续写与扩写' },
  { value: 'polish', label: '润色与划词改写' },
];

const WRITING_SUB_ACTIONS: WritingActionKind[] = ['continue', 'expand', 'custom'];

const GLOBAL_PREF_TARGET_OPTIONS: Array<{ id: GlobalPrefTarget; label: string }> = [
  { id: 'research', label: '拆书研读' },
  { id: 'outline', label: '开书与总纲' },
  { id: 'writing', label: '正文续写与扩写' },
  { id: 'polish', label: '润色改写' },
];

function extractTemplatePlaceholders(text: string): string[] {
  const matches = Array.from(text.matchAll(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g)).map(
    (m) => `{{${m[1]}}}`
  );
  return Array.from(new Set(matches));
}

function getDefaultSlotForPreset(preset: PromptPreset): PromptDefaultSlot | null {
  const cat = getPromptFlowCategory(preset);
  if (cat === 'system') return null;
  if (cat === 'research') return 'research';
  if (cat === 'wizard') return 'outline';
  if (cat === 'polish') return 'rewrite';
  if (preset.action === 'continue' || preset.action === 'expand' || preset.action === 'custom') {
    return preset.action;
  }
  return 'continue';
}

function getSlotLabel(slot: PromptDefaultSlot): string {
  return DEFAULT_SLOT_CONFIG.find((c) => c.slot === slot)?.label ?? slot;
}

export function PromptManagerDialog({
  open,
  presets,
  defaultPromptsByAction = {},
  onChangeDefaultPrompt,
  globalWritingPref,
  onChangeGlobalWritingPref,
  onOpenNovelPromptExtractor,
  onShowToast,
  embedded = false,
  onClose,
  onSavePresets,
  onResetDefaults,
}: PromptManagerDialogProps) {
  const [draft, setDraft] = useState<PromptPreset[]>(presets);
  const [flowFilter, setFlowFilter] = useState<'all' | Exclude<PromptFlowCategory, 'system'>>('all');
  const [showSystemTemplates, setShowSystemTemplates] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Partial<Record<PromptFlowCategory, boolean>>>({});
  const [selectedId, setSelectedId] = useState<string>(presets[0]?.id ?? '');
  const [saving, setSaving] = useState(false);
  const importInputRef = useRef<HTMLInputElement>(null);

  const defaultPresetMap = useMemo(
    () => new Map(createDefaultPromptPresets().map((p) => [p.id, p])),
    []
  );

  useEffect(() => {
    if (open) {
      setDraft(presets);
      setSelectedId((prev) => {
        if (presets.some((p) => p.id === prev)) return prev;
        const firstVisible = presets.find((p) => getPromptFlowCategory(p) !== 'system');
        return firstVisible?.id ?? presets[0]?.id ?? '';
      });
    }
  }, [open, presets]);

  const systemCount = useMemo(
    () => draft.filter((p) => getPromptFlowCategory(p) === 'system').length,
    [draft]
  );

  const userVisiblePresets = useMemo(
    () => draft.filter((p) => getPromptFlowCategory(p) !== 'system'),
    [draft]
  );

  const visiblePresets = useMemo(() => {
    const base = showSystemTemplates ? draft : userVisiblePresets;
    if (flowFilter === 'all') return base;
    return base.filter((p) => {
      const cat = getPromptFlowCategory(p);
      return cat === flowFilter || (showSystemTemplates && cat === 'system');
    });
  }, [draft, userVisiblePresets, flowFilter, showSystemTemplates]);

  const activePreset =
    visiblePresets.find((p) => p.id === selectedId) ??
    (showSystemTemplates
      ? draft.find((p) => p.id === selectedId)
      : userVisiblePresets.find((p) => p.id === selectedId)) ??
    visiblePresets[0] ??
    null;

  const activeCategory: PromptFlowCategory = activePreset
    ? getPromptFlowCategory(activePreset)
    : 'writing';
  const activeSlot = activePreset ? getDefaultSlotForPreset(activePreset) : null;

  const activeDefault = activePreset ? defaultPresetMap.get(activePreset.id) ?? null : null;
  const isModifiedBuiltIn = Boolean(
    activePreset &&
      activeDefault &&
      (activePreset.systemPrompt !== activeDefault.systemPrompt ||
        activePreset.userPromptTemplate !== activeDefault.userPromptTemplate ||
        (activePreset.temperature ?? 0.85) !== (activeDefault.temperature ?? 0.85))
  );

  const isActiveDefaultForItsSlot = Boolean(
    activePreset && activeSlot && defaultPromptsByAction[activeSlot] === activePreset.id
  );

  const activePlaceholders = useMemo(() => {
    if (!activePreset || activeCategory !== 'system') return [];
    return extractTemplatePlaceholders(
      `${activePreset.systemPrompt}\n${activePreset.userPromptTemplate}`
    );
  }, [activePreset, activeCategory]);

  const updateActive = (patch: Partial<PromptPreset>) => {
    if (!activePreset) return;
    setDraft((prev) =>
      prev.map((p) => (p.id === activePreset.id ? { ...p, ...patch } : p))
    );
  };

  const handleChangeActiveFlowGroup = (nextGroup: PromptPresetGroup) => {
    if (!activePreset) return;
    let nextAction = activePreset.action;
    if (nextGroup === 'research') nextAction = 'custom';
    else if (nextGroup === 'wizard') nextAction = 'outline';
    else if (nextGroup === 'polish') nextAction = 'rewrite';
    else if (nextGroup === 'writing' && !WRITING_SUB_ACTIONS.includes(nextAction)) {
      nextAction = 'continue';
    }
    updateActive({ group: nextGroup, action: nextAction });
  };

  const handleCreate = () => {
    const now = new Date().toISOString();
    const targetFlow = flowFilter === 'all' ? 'writing' : flowFilter;
    const defaultAction: WritingActionKind =
      targetFlow === 'research'
        ? 'custom'
        : targetFlow === 'wizard'
          ? 'outline'
          : targetFlow === 'polish'
            ? 'rewrite'
            : 'continue';
    const defaultUserTpl =
      targetFlow === 'research' || targetFlow === 'wizard'
        ? '{{instruction}}'
        : '【作品】{{project_title}} · {{chapter_title}}\n{{lore_context}}\n{{reference_context}}\n【前文】\n{{preceding_text}}\n\n【本次要求】\n{{instruction}}\n目标字数：约 {{target_words}} 字。';
    const defaultSysTpl =
      targetFlow === 'research'
        ? '【拆书与研读侧重】请重点分析核心卖点、人物动机、情绪节奏与可复用写作技法。'
        : targetFlow === 'wizard'
          ? '【策划与大纲偏好】请围绕核心矛盾与人物变化推进，阶段之间要有明确转折与状态改变。'
          : targetFlow === 'polish'
            ? '你是一名资深中文文学编辑。请保留原意，提升画面感、动作质感与中文语感。'
            : '你是一名风格鲜明的中文作家，请严格按照我的设定与要求创作，直接输出正文。';

    const created: PromptPreset = {
      id: `preset-${Date.now().toString(36)}`,
      name: `自定义${FLOW_CATEGORY_LABELS[targetFlow]}模板`,
      action: defaultAction,
      group: targetFlow,
      description: '按个人创作偏好定制的提示词模板',
      systemPrompt: defaultSysTpl,
      userPromptTemplate: defaultUserTpl,
      temperature: targetFlow === 'research' ? 0.45 : targetFlow === 'wizard' ? 0.65 : 0.85,
      builtIn: false,
      updatedAt: now,
    };
    setDraft((prev) => [...prev, created]);
    setSelectedId(created.id);
  };

  const handleDuplicate = () => {
    if (!activePreset) return;
    const copy: PromptPreset = {
      ...activePreset,
      id: `preset-${Date.now().toString(36)}`,
      name: `${activePreset.name}（副本）`,
      builtIn: false,
      advancedSystem: false,
      updatedAt: new Date().toISOString(),
    };
    setDraft((prev) => [...prev, copy]);
    setSelectedId(copy.id);
  };

  const handleDelete = () => {
    if (!activePreset || draft.length <= 1 || activePreset.builtIn) return;
    const removedId = activePreset.id;
    const remaining = draft.filter((p) => p.id !== removedId);
    setDraft(remaining);
    const nextSel =
      remaining.find((p) => getPromptFlowCategory(p) !== 'system') ?? remaining[0];
    setSelectedId(nextSel?.id ?? '');
    if (onChangeDefaultPrompt) {
      for (const slot of ALL_DEFAULT_SLOTS) {
        if (defaultPromptsByAction[slot] === removedId) {
          onChangeDefaultPrompt(slot, null);
        }
      }
    }
  };

  const handleImportFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    const existingIds = new Set(draft.map((p) => p.id));
    const imported: PromptPreset[] = [];
    const errors: string[] = [];

    for (const file of files) {
      try {
        const bytes = await file.arrayBuffer();
        const text = decodePromptFileBytes(bytes);
        const list = parseImportedPromptFile(file.name, text, existingIds);
        for (const item of list) {
          existingIds.add(item.id);
          imported.push(item);
        }
      } catch (err) {
        errors.push(`${file.name}：${err instanceof Error ? err.message : String(err)}`);
      }
    }

    if (imported.length > 0) {
      const next = [...draft, ...imported];
      setDraft(next);
      setFlowFilter('all');
      setSelectedId(imported[0].id);
      await onSavePresets(next);
      onShowToast?.(
        `已导入并保存 ${imported.length} 个模板${errors.length ? `（跳过 ${errors.length} 个：${errors[0]}）` : ''}`
      );
    } else if (errors.length > 0) {
      onShowToast?.(`导入失败：${errors[0]}`);
    }
  };

  const handleExportCurrent = () => {
    const exportList =
      flowFilter === 'all' && !showSystemTemplates ? userVisiblePresets : visiblePresets;
    const label =
      flowFilter === 'all'
        ? showSystemTemplates
          ? '全部含底层'
          : '全部可见'
        : FLOW_CATEGORY_LABELS[flowFilter];
    const json = serializePromptPack(exportList);
    downloadPromptJson(`墨枢提示词-${label}-${exportList.length}套`, json);
    onShowToast?.(`已导出 ${exportList.length} 个「${label}」模板为 JSON`);
  };

  const handleExportSingle = () => {
    if (!activePreset) return;
    const json = serializePromptPack([activePreset]);
    downloadPromptJson(`墨枢模板-${activePreset.name}`, json);
    onShowToast?.(`已导出模板「${activePreset.name}」`);
  };

  const handleSetAsDefaultForSlot = async () => {
    if (!activePreset || !onChangeDefaultPrompt || !activeSlot) return;
    const existsSaved = presets.some((p) => p.id === activePreset.id);
    if (!existsSaved) {
      await onSavePresets(draft);
    }
    if (isActiveDefaultForItsSlot) {
      onChangeDefaultPrompt(activeSlot, null);
    } else {
      onChangeDefaultPrompt(activeSlot, activePreset.id);
    }
  };

  const handleResetSingle = () => {
    if (!activePreset || !activeDefault) return;
    updateActive({
      name: activeDefault.name,
      description: activeDefault.description,
      systemPrompt: activeDefault.systemPrompt,
      userPromptTemplate: activeDefault.userPromptTemplate,
      temperature: activeDefault.temperature,
      group: activeDefault.group,
      advancedSystem: activeDefault.advancedSystem,
    });
  };

  const handleInsertVar = (token: string) => {
    if (!activePreset) return;
    updateActive({
      userPromptTemplate: `${activePreset.userPromptTemplate}${activePreset.userPromptTemplate.endsWith('\n') ? '' : '\n'}${token}`,
    });
  };

  const handleResetAll = async () => {
    const restored = await onResetDefaults();
    setDraft(restored);
    const firstVis = restored.find((p) => getPromptFlowCategory(p) !== 'system') ?? restored[0];
    setSelectedId(firstVis?.id ?? '');
    if (onChangeDefaultPrompt) {
      for (const slot of ALL_DEFAULT_SLOTS) {
        onChangeDefaultPrompt(slot, null);
      }
    }
  };

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await onSavePresets(draft);
      if (!embedded) onClose();
    } finally {
      setSaving(false);
    }
  };

  const footerActions = (
    <>
      {!embedded && (
        <button type="button" className="btn-secondary" onClick={onClose}>
          取消
        </button>
      )}
      <button type="button" className="btn-primary" onClick={handleSave} disabled={saving}>
        <span>{saving ? '保存中…' : '保存全部模板'}</span>
      </button>
    </>
  );

  const mainContent = (
    <div className="prompt-mgr-shell">
      <input
        ref={importInputRef}
        type="file"
        accept=".json,.md,.markdown,.txt"
        multiple
        style={{ display: 'none' }}
        onChange={(e) => {
          void handleImportFiles(e.currentTarget.files);
          e.currentTarget.value = '';
        }}
      />

      {globalWritingPref && onChangeGlobalWritingPref && (
        <div className="prompt-global-pref-card">
          <div className="prompt-global-pref-head">
            <label className="prompt-global-pref-toggle">
              <input
                type="checkbox"
                checked={globalWritingPref.enabled}
                onChange={(e) =>
                  onChangeGlobalWritingPref({
                    ...globalWritingPref,
                    enabled: e.target.checked,
                  })
                }
              />
              <strong>全局创作偏好（一次设置，全流程自动叠加）</strong>
            </label>
            <div className="prompt-global-pref-targets">
              {GLOBAL_PREF_TARGET_OPTIONS.map((opt) => (
                <label key={opt.id} className="prompt-target-chip">
                  <input
                    type="checkbox"
                    checked={globalWritingPref.targets[opt.id]}
                    disabled={!globalWritingPref.enabled}
                    onChange={(e) =>
                      onChangeGlobalWritingPref({
                        ...globalWritingPref,
                        targets: {
                          ...globalWritingPref.targets,
                          [opt.id]: e.target.checked,
                        },
                      })
                    }
                  />
                  <span>{opt.label}</span>
                </label>
              ))}
            </div>
          </div>
          <AutoResizeTextarea
            className="textarea-input-sm"
            minRows={2}
            maxHeight={120}
            expandTitle="编辑全局创作偏好"
            value={globalWritingPref.text}
            placeholder="例如：偏冷峻克制的写实语感；多用动作细节与对话潜台词推进，拒绝模板化形容词；角色各自保持独立利益与口癖…"
            onChange={(e) =>
              onChangeGlobalWritingPref(
                { ...globalWritingPref, text: e.target.value },
                true
              )
            }
            onBlur={() => {
              if (globalWritingPref.enabled && globalWritingPref.text.trim()) {
                onShowToast?.('已保存全局创作偏好');
              }
            }}
          />
        </div>
      )}

      {onChangeDefaultPrompt && (
        <div className="prompt-task-defaults">
          <div className="prompt-task-defaults-head">
            <strong>各流程默认模板（设置后自动同步到拆书、开书、大纲与写作入口）</strong>
            <span>不同流程各用专属模板；切换立即生效</span>
          </div>
          <div className="prompt-task-defaults-grid prompt-task-defaults-grid-3">
            {DEFAULT_SLOT_CONFIG.map(({ slot, label, match }) => {
              const matched = userVisiblePresets.filter(match);
              const options = matched.length > 0 ? matched : userVisiblePresets;
              const currentId = defaultPromptsByAction[slot] ?? '';
              return (
                <label key={slot} className="prompt-task-default-item">
                  <span>{label}</span>
                  <select
                    className="text-input-sm"
                    value={options.some((p) => p.id === currentId) ? currentId : ''}
                    onChange={(e) => onChangeDefaultPrompt(slot, e.target.value || null)}
                  >
                    <option value="">智能默认（按流程自动匹配）</option>
                    {options.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>
              );
            })}
          </div>
        </div>
      )}

      <div className="prompt-filter-toolbar">
        <div className="filter-pill-row prompt-group-filter-bar">
          {FLOW_TABS.map((ft) => {
            const count =
              ft.id === 'all'
                ? userVisiblePresets.length
                : userVisiblePresets.filter((p) => getPromptFlowCategory(p) === ft.id).length;
            return (
              <button
                key={ft.id}
                type="button"
                className={`filter-pill ${flowFilter === ft.id ? 'active' : ''}`}
                onClick={() => setFlowFilter(ft.id)}
              >
                {ft.label} ({count})
              </button>
            );
          })}
        </div>

        <button
          type="button"
          className={`btn-ghost-sm prompt-system-toggle ${showSystemTemplates ? 'active' : ''}`}
          onClick={() => setShowSystemTemplates((v) => !v)}
          title="默认隐藏强依赖 JSON 结构的底层系统提示词，开启后可查看或微调"
        >
          {showSystemTemplates ? <Eye size={12} /> : <EyeOff size={12} />}
          <span>{showSystemTemplates ? `隐藏底层系统 (${systemCount})` : `显示底层系统 (${systemCount})`}</span>
        </button>
      </div>

      <div className="model-settings-layout">
        <div className="model-settings-list-col">
          <div className="model-list-header">
            <span>模板列表（{visiblePresets.length}）</span>
            <button type="button" className="btn-primary-sm" onClick={handleCreate}>
              <Plus size={13} />
              <span>新建</span>
            </button>
          </div>

          <div className="prompt-io-row">
            <button
              type="button"
              className="btn-secondary-sm"
              onClick={() => importInputRef.current?.click()}
              title="支持导入 JSON 模板包、单条 JSON、Markdown 或 TXT 提示词文件"
            >
              <Upload size={12} />
              <span>导入</span>
            </button>
            <button
              type="button"
              className="btn-secondary-sm"
              onClick={handleExportCurrent}
              title="将当前分类（或全部可见）模板导出为 JSON 文件"
            >
              <Download size={12} />
              <span>{flowFilter === 'all' ? '导出全部' : '导出当前类'}</span>
            </button>
          </div>
          {onOpenNovelPromptExtractor && (
            <button
              type="button"
              className="btn-secondary-sm prompt-extract-entry"
              onClick={onOpenNovelPromptExtractor}
              title="前往批量研读页导入小说，自动拆解生成 4 条同款写作提示词模板"
            >
              <Sparkles size={12} />
              <span>从小说提炼同款模板</span>
            </button>
          )}

          <div className="profile-list">
            {(() => {
              const renderPresetItem = (preset: PromptPreset) => {
                const cat = getPromptFlowCategory(preset);
                const slot = getDefaultSlotForPreset(preset);
                const def = defaultPresetMap.get(preset.id);
                const dirty = Boolean(
                  def &&
                    (preset.systemPrompt !== def.systemPrompt ||
                      preset.userPromptTemplate !== def.userPromptTemplate ||
                      (preset.temperature ?? 0.85) !== (def.temperature ?? 0.85))
                );
                const isAssignedDefault =
                  Boolean(slot) && defaultPromptsByAction[slot!] === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    className={`profile-item ${preset.id === activePreset?.id ? 'active' : ''}`}
                    onClick={() => setSelectedId(preset.id)}
                  >
                    <div className="profile-item-head">
                      <span className="profile-item-name">{preset.name}</span>
                    </div>
                    <div className="profile-item-badges">
                      <span className="role-tag role-default">
                        {cat === 'writing'
                          ? WRITING_ACTION_LABELS[preset.action]
                          : FLOW_CATEGORY_LABELS[cat]}
                      </span>
                      {isAssignedDefault && (
                        <span className="role-tag role-active-default">默认</span>
                      )}
                      {cat === 'system' && (
                        <span className="role-tag role-system-hidden">底层</span>
                      )}
                      {preset.builtIn && (
                        <span className="role-tag role-local">
                          {dirty ? '内置·已改' : '内置'}
                        </span>
                      )}
                    </div>
                  </button>
                );
              };

              if (flowFilter !== 'all') {
                return visiblePresets.map(renderPresetItem);
              }

              const orderedCats: PromptFlowCategory[] = showSystemTemplates
                ? ['research', 'wizard', 'writing', 'polish', 'system']
                : ['research', 'wizard', 'writing', 'polish'];
              return orderedCats.map((cat) => {
                const groupItems = visiblePresets.filter(
                  (p) => getPromptFlowCategory(p) === cat
                );
                if (groupItems.length === 0) return null;
                const collapsed = Boolean(collapsedGroups[cat]);
                return (
                  <div key={cat} className="prompt-list-group">
                    <button
                      type="button"
                      className="prompt-list-group-head"
                      onClick={() =>
                        setCollapsedGroups((prev) => ({ ...prev, [cat]: !prev[cat] }))
                      }
                    >
                      {collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                      <span>{FLOW_CATEGORY_LABELS[cat]}</span>
                      <span className="prompt-list-group-count">{groupItems.length}</span>
                    </button>
                    {!collapsed && groupItems.map(renderPresetItem)}
                  </div>
                );
              });
            })()}
          </div>

          <button
            type="button"
            className="btn-secondary-sm"
            onClick={handleResetAll}
            title="将全部内置模板重置为系统默认版本"
          >
            <RotateCcw size={13} />
            <span>重置全部内置模板</span>
          </button>
        </div>

        <div className="model-settings-form-col">
          {activePreset ? (
            <>
              <div className="form-row-2">
                <div className="form-field">
                  <label htmlFor="preset-name">模板名称</label>
                  <input
                    id="preset-name"
                    type="text"
                    className="text-input"
                    value={activePreset.name}
                    onChange={(e) => updateActive({ name: e.target.value })}
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="preset-flow-group">适用分类</label>
                  {activeCategory === 'system' ? (
                    <input
                      id="preset-flow-group"
                      type="text"
                      className="text-input"
                      value="底层系统模板（强依赖 JSON 结构，默认隐藏）"
                      readOnly
                    />
                  ) : (
                    <select
                      id="preset-flow-group"
                      className="text-input"
                      value={
                        activeCategory === 'research'
                          ? 'research'
                          : activeCategory === 'wizard'
                            ? 'wizard'
                            : activeCategory === 'polish'
                              ? 'polish'
                              : 'writing'
                      }
                      onChange={(e) =>
                        handleChangeActiveFlowGroup(e.target.value as PromptPresetGroup)
                      }
                    >
                      {EDITABLE_FLOW_GROUPS.map((g) => (
                        <option key={g.value} value={g.value}>
                          {g.label}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>

              {activeCategory === 'writing' && (
                <div className="form-field">
                  <label htmlFor="preset-sub-action">写作细分场景</label>
                  <select
                    id="preset-sub-action"
                    className="text-input"
                    value={
                      WRITING_SUB_ACTIONS.includes(activePreset.action)
                        ? activePreset.action
                        : 'continue'
                    }
                    onChange={(e) =>
                      updateActive({ action: e.target.value as WritingActionKind })
                    }
                  >
                    {WRITING_SUB_ACTIONS.map((act) => (
                      <option key={act} value={act}>
                        {WRITING_ACTION_LABELS[act]}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="form-row-2">
                <div className="form-field">
                  <label htmlFor="preset-desc">简短说明</label>
                  <input
                    id="preset-desc"
                    type="text"
                    className="text-input"
                    value={activePreset.description}
                    onChange={(e) => updateActive({ description: e.target.value })}
                    placeholder="描述该模板的适用流程或文风特点"
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="preset-temp">
                    采样温度 Temperature ({(activePreset.temperature ?? 0.85).toFixed(2)})
                  </label>
                  <input
                    id="preset-temp"
                    type="range"
                    min="0"
                    max="2"
                    step="0.05"
                    value={activePreset.temperature ?? 0.85}
                    onChange={(e) => updateActive({ temperature: Number(e.target.value) })}
                  />
                </div>
              </div>

              <div className="form-field">
                <label htmlFor="preset-system">
                  系统提示词（System Prompt）
                  {activeCategory === 'research' || activeCategory === 'wizard'
                    ? ' — 将自动作为该流程的附加策划/研读视角注入'
                    : ''}
                </label>
                <AutoResizeTextarea
                  id="preset-system"
                  className="textarea-input"
                  minRows={5}
                  maxHeight={240}
                  expandTitle={`编辑系统提示词 · ${activePreset.name}`}
                  value={activePreset.systemPrompt}
                  onChange={(e) => updateActive({ systemPrompt: e.target.value })}
                />
              </div>

              {activeCategory !== 'research' && activeCategory !== 'wizard' && (
                <div className="form-field">
                  <label htmlFor="preset-user">
                    用户提示词模板（
                    {activeCategory === 'system'
                      ? '请保留原有 {{...}} 占位符以确保正确解析'
                      : '点击变量快捷插入'}
                    ）
                  </label>
                  {activeCategory === 'system' ? (
                    activePlaceholders.length > 0 && (
                      <div className="model-chips">
                        {activePlaceholders.map((ph) => (
                          <button
                            key={ph}
                            type="button"
                            className="model-chip"
                            onClick={() => handleInsertVar(ph)}
                            title={`点击插入占位符 ${ph}`}
                          >
                            {ph}
                          </button>
                        ))}
                      </div>
                    )
                  ) : (
                    <div className="model-chips">
                      {PROMPT_TEMPLATE_VARS.map((v) => (
                        <button
                          key={v.key}
                          type="button"
                          className="model-chip"
                          onClick={() => handleInsertVar(v.key)}
                          title={`点击插入 ${v.key}（${v.desc}）`}
                        >
                          {v.desc}
                        </button>
                      ))}
                    </div>
                  )}
                  <AutoResizeTextarea
                    id="preset-user"
                    className="textarea-input"
                    minRows={6}
                    maxHeight={260}
                    expandTitle={`编辑用户提示词模板 · ${activePreset.name}`}
                    value={activePreset.userPromptTemplate}
                    onChange={(e) => updateActive({ userPromptTemplate: e.target.value })}
                  />
                </div>
              )}

              <div className="test-bar">
                {onChangeDefaultPrompt && activeSlot && (
                  <button
                    type="button"
                    className={isActiveDefaultForItsSlot ? 'btn-primary-sm' : 'btn-secondary'}
                    onClick={() => void handleSetAsDefaultForSlot()}
                  >
                    <Check size={13} />
                    <span>
                      {isActiveDefaultForItsSlot
                        ? `已是「${getSlotLabel(activeSlot)}」默认`
                        : `设为「${getSlotLabel(activeSlot)}」默认`}
                    </span>
                  </button>
                )}
                <button type="button" className="btn-secondary" onClick={handleExportSingle}>
                  <Download size={13} />
                  <span>导出此模板</span>
                </button>
                {activeDefault && (
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={handleResetSingle}
                    disabled={!isModifiedBuiltIn}
                    title="将当前这一条模板恢复为内置默认内容与温度"
                  >
                    <RotateCcw size={13} />
                    <span>单条恢复默认</span>
                  </button>
                )}
                <button type="button" className="btn-secondary" onClick={handleDuplicate}>
                  <Copy size={14} />
                  <span>复制一份</span>
                </button>
                {!activePreset.builtIn && draft.length > 1 && (
                  <button type="button" className="btn-danger-sm" onClick={handleDelete}>
                    <Trash2 size={13} />
                    <span>删除模板</span>
                  </button>
                )}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );

  if (embedded) {
    return (
      <div className="embedded-settings-pane">
        <div className="embedded-settings-scroll">{mainContent}</div>
        <div className="embedded-settings-footer">{footerActions}</div>
      </div>
    );
  }

  return (
    <ModalDialog
      open={open}
      title="提示词模板与全局创作偏好"
      onClose={onClose}
      width="xl"
      footer={footerActions}
    >
      {mainContent}
    </ModalDialog>
  );
}
