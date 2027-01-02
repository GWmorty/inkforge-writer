import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, Plus, RotateCcw, Trash2, Upload } from 'lucide-react';
import {
  PROMPT_GROUP_LABELS,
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
  parseImportedPromptFile,
  serializePromptPack,
  type DefaultPromptsByAction,
} from '../utils/promptIO';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { ModalDialog } from './ModalDialog';

interface PromptManagerDialogProps {
  open: boolean;
  presets: PromptPreset[];
  defaultPromptsByAction?: DefaultPromptsByAction;
  onChangeDefaultPrompt?: (action: WritingActionKind, presetId: string | null) => void;
  onShowToast?: (msg: string) => void;
  embedded?: boolean;
  onClose: () => void;
  onSavePresets: (next: PromptPreset[]) => Promise<void>;
  onResetDefaults: () => Promise<PromptPreset[]>;
}

const ACTION_OPTIONS: WritingActionKind[] = [
  'continue',
  'expand',
  'rewrite',
  'outline',
  'custom',
];

const DEFAULT_ASSIGNABLE_ACTIONS: WritingActionKind[] = [
  'continue',
  'expand',
  'rewrite',
  'custom',
];

const GROUP_TABS: Array<{ id: 'all' | PromptPresetGroup; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'writing', label: '日常写作' },
  { id: 'wizard', label: '从零开书' },
  { id: 'chapter_write', label: '章纲与正文' },
  { id: 'review', label: '状态与核对' },
];

function extractTemplatePlaceholders(text: string): string[] {
  const matches = Array.from(text.matchAll(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g)).map(
    (m) => `{{${m[1]}}}`
  );
  return Array.from(new Set(matches));
}

export function PromptManagerDialog({
  open,
  presets,
  defaultPromptsByAction = {},
  onChangeDefaultPrompt,
  onShowToast,
  embedded = false,
  onClose,
  onSavePresets,
  onResetDefaults,
}: PromptManagerDialogProps) {
  const [draft, setDraft] = useState<PromptPreset[]>(presets);
  const [groupFilter, setGroupFilter] = useState<'all' | PromptPresetGroup>('all');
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
      setSelectedId((prev) =>
        presets.some((p) => p.id === prev) ? prev : (presets[0]?.id ?? '')
      );
    }
  }, [open, presets]);

  const writingPresets = useMemo(
    () => draft.filter((p) => !p.group || p.group === 'writing'),
    [draft]
  );

  const visiblePresets = useMemo(() => {
    if (groupFilter === 'all') return draft;
    return draft.filter((p) => (p.group ?? 'writing') === groupFilter);
  }, [draft, groupFilter]);

  const activePreset =
    visiblePresets.find((p) => p.id === selectedId) ??
    draft.find((p) => p.id === selectedId) ??
    visiblePresets[0] ??
    draft[0] ??
    null;

  const activeDefault = activePreset ? defaultPresetMap.get(activePreset.id) ?? null : null;
  const isModifiedBuiltIn = Boolean(
    activePreset &&
      activeDefault &&
      (activePreset.systemPrompt !== activeDefault.systemPrompt ||
        activePreset.userPromptTemplate !== activeDefault.userPromptTemplate ||
        (activePreset.temperature ?? 0.85) !== (activeDefault.temperature ?? 0.85))
  );

  const isActiveDefaultForItsAction = Boolean(
    activePreset &&
      (activePreset.group ?? 'writing') === 'writing' &&
      defaultPromptsByAction[activePreset.action] === activePreset.id
  );

  const activePlaceholders = useMemo(() => {
    if (!activePreset) return [];
    const group = activePreset.group ?? 'writing';
    if (group === 'writing') return [];
    return extractTemplatePlaceholders(
      `${activePreset.systemPrompt}\n${activePreset.userPromptTemplate}`
    );
  }, [activePreset]);

  const updateActive = (patch: Partial<PromptPreset>) => {
    if (!activePreset) return;
    setDraft((prev) =>
      prev.map((p) => (p.id === activePreset.id ? { ...p, ...patch } : p))
    );
  };

  const handleCreate = () => {
    const now = new Date().toISOString();
    const created: PromptPreset = {
      id: `preset-${Date.now().toString(36)}`,
      name: '自定义写作模板',
      action: 'continue',
      group: 'writing',
      description: '按个人文风定制的系统提示词与上下文模板',
      systemPrompt:
        '你是一名风格鲜明的中文作家，请严格按照我的设定与要求创作，直接输出正文。',
      userPromptTemplate:
        '【作品】{{project_title}} · {{chapter_title}}\n{{lore_context}}\n{{reference_context}}\n【前文】\n{{preceding_text}}\n\n【本次要求】\n{{instruction}}\n目标字数：约 {{target_words}} 字。',
      temperature: 0.85,
      builtIn: false,
      updatedAt: now,
    };
    setGroupFilter('all');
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
    setSelectedId(remaining[0]?.id ?? '');
    if (onChangeDefaultPrompt) {
      for (const act of ACTION_OPTIONS) {
        if (defaultPromptsByAction[act] === removedId) {
          onChangeDefaultPrompt(act, null);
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
      setGroupFilter('all');
      setSelectedId(imported[0].id);
      await onSavePresets(next);
      onShowToast?.(
        `已导入并保存 ${imported.length} 个模板${errors.length ? `（跳过 ${errors.length} 个：${errors[0]}）` : ''}`
      );
    } else if (errors.length > 0) {
      onShowToast?.(`导入失败：${errors[0]}`);
    }
  };

  const handleExportAll = () => {
    const json = serializePromptPack(draft);
    downloadPromptJson(`墨枢提示词模板包-${draft.length}套`, json);
    onShowToast?.(`已导出 ${draft.length} 个提示词模板为 JSON`);
  };

  const handleExportSingle = () => {
    if (!activePreset) return;
    const json = serializePromptPack([activePreset]);
    downloadPromptJson(`墨枢模板-${activePreset.name}`, json);
    onShowToast?.(`已导出模板「${activePreset.name}」`);
  };

  const handleSetAsDefaultForAction = async () => {
    if (!activePreset || !onChangeDefaultPrompt) return;
    if ((activePreset.group ?? 'writing') !== 'writing') return;
    // 确保刚新建/未保存的模板也立即落盘
    const existsSaved = presets.some((p) => p.id === activePreset.id);
    if (!existsSaved) {
      await onSavePresets(draft);
    }
    if (isActiveDefaultForItsAction) {
      onChangeDefaultPrompt(activePreset.action, null);
    } else {
      onChangeDefaultPrompt(activePreset.action, activePreset.id);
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
    setSelectedId(restored[0]?.id ?? '');
    if (onChangeDefaultPrompt) {
      for (const act of ACTION_OPTIONS) {
        onChangeDefaultPrompt(act, null);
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

      {onChangeDefaultPrompt && (
        <div className="prompt-task-defaults">
          <div className="prompt-task-defaults-head">
            <strong>分任务默认写作模板（自动同步至「AI 创作」与「本章写作」）</strong>
            <span>不同任务各用专属模板；下方切完立即生效</span>
          </div>
          <div className="prompt-task-defaults-grid">
            {DEFAULT_ASSIGNABLE_ACTIONS.map((act) => {
              const options = writingPresets.filter((p) => p.action === act);
              const allOpts = options.length > 0 ? options : writingPresets;
              const currentId = defaultPromptsByAction[act] ?? '';
              return (
                <label key={act} className="prompt-task-default-item">
                  <span>{WRITING_ACTION_LABELS[act]}</span>
                  <select
                    className="text-input-sm"
                    value={allOpts.some((p) => p.id === currentId) ? currentId : ''}
                    onChange={(e) =>
                      onChangeDefaultPrompt(act, e.target.value || null)
                    }
                  >
                    <option value="">智能默认（按作品类型匹配）</option>
                    {allOpts.map((p) => (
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

      <div className="filter-pill-row prompt-group-filter-bar">
        {GROUP_TABS.map((gt) => {
          const count =
            gt.id === 'all'
              ? draft.length
              : draft.filter((p) => (p.group ?? 'writing') === gt.id).length;
          return (
            <button
              key={gt.id}
              type="button"
              className={`filter-pill ${groupFilter === gt.id ? 'active' : ''}`}
              onClick={() => setGroupFilter(gt.id)}
            >
              {gt.label} ({count})
            </button>
          );
        })}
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
              onClick={handleExportAll}
              title="将全部模板导出为 JSON 文件（方便备份与分享）"
            >
              <Download size={12} />
              <span>导出全部</span>
            </button>
          </div>

          <div className="profile-list">
            {visiblePresets.map((preset) => {
              const grp = preset.group ?? 'writing';
              const def = defaultPresetMap.get(preset.id);
              const dirty = Boolean(
                def &&
                  (preset.systemPrompt !== def.systemPrompt ||
                    preset.userPromptTemplate !== def.userPromptTemplate ||
                    (preset.temperature ?? 0.85) !== (def.temperature ?? 0.85))
              );
              const isAssignedDefault =
                grp === 'writing' && defaultPromptsByAction[preset.action] === preset.id;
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
                      {grp === 'writing'
                        ? WRITING_ACTION_LABELS[preset.action]
                        : PROMPT_GROUP_LABELS[grp]}
                    </span>
                    {isAssignedDefault && (
                      <span className="role-tag role-active-default">默认</span>
                    )}
                    {preset.builtIn && (
                      <span className="role-tag role-local">
                        {dirty ? '内置·已改' : '内置'}
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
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
                  <label htmlFor="preset-action">
                    {(activePreset.group ?? 'writing') === 'writing' ? '适用场景' : '所属流程分组'}
                  </label>
                  {(activePreset.group ?? 'writing') === 'writing' ? (
                    <select
                      id="preset-action"
                      className="text-input"
                      value={activePreset.action}
                      onChange={(e) =>
                        updateActive({ action: e.target.value as WritingActionKind })
                      }
                    >
                      {ACTION_OPTIONS.map((act) => (
                        <option key={act} value={act}>
                          {WRITING_ACTION_LABELS[act]}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id="preset-action"
                      type="text"
                      className="text-input"
                      value={`${PROMPT_GROUP_LABELS[activePreset.group ?? 'writing']}（固定流程自动调用）`}
                      readOnly
                    />
                  )}
                </div>
              </div>

              <div className="form-row-2">
                <div className="form-field">
                  <label htmlFor="preset-desc">简短说明</label>
                  <input
                    id="preset-desc"
                    type="text"
                    className="text-input"
                    value={activePreset.description}
                    onChange={(e) => updateActive({ description: e.target.value })}
                    placeholder="描述该模板的文风或用途"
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
                <label htmlFor="preset-system">系统提示词（System Prompt）</label>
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

              <div className="form-field">
                <label htmlFor="preset-user">
                  用户提示词模板（{(activePreset.group ?? 'writing') === 'writing' ? '点击变量快捷插入' : '请保留原有 {{...}} 占位符以确保正确注入'}）
                </label>
                {(activePreset.group ?? 'writing') === 'writing' ? (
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
                ) : (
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

              <div className="test-bar">
                {onChangeDefaultPrompt && (activePreset.group ?? 'writing') === 'writing' && (
                  <button
                    type="button"
                    className={isActiveDefaultForItsAction ? 'btn-primary-sm' : 'btn-secondary'}
                    onClick={() => void handleSetAsDefaultForAction()}
                  >
                    <Check size={13} />
                    <span>
                      {isActiveDefaultForItsAction
                        ? `已是「${WRITING_ACTION_LABELS[activePreset.action]}」默认`
                        : `设为「${WRITING_ACTION_LABELS[activePreset.action]}」默认`}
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
      title="自定义提示词与文风模板管理"
      onClose={onClose}
      width="xl"
      footer={footerActions}
    >
      {mainContent}
    </ModalDialog>
  );
}
