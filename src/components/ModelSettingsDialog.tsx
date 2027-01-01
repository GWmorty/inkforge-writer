import { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
  XCircle,
  Zap,
} from 'lucide-react';
import {
  getProviderPreset,
  PROVIDER_PRESETS,
  TASK_ROLE_LABELS,
  type AiSettings,
  type ConnectionTestResult,
  type ModelProfile,
  type ProviderPresetId,
  type TaskRole,
} from '../types/ai';
import { describeTaskProfile } from '../utils/taskProfiles';
import { ModalDialog } from './ModalDialog';

const TASK_ROLES = Object.keys(TASK_ROLE_LABELS) as TaskRole[];

interface ModelSettingsDialogProps {
  open: boolean;
  settings: AiSettings;
  embedded?: boolean;
  onClose: () => void;
  onSaveSettings: (next: AiSettings) => Promise<void>;
}

function makeProfileFromPreset(presetId: ProviderPresetId): ModelProfile {
  const preset = getProviderPreset(presetId);
  const now = new Date().toISOString();
  return {
    id: `prof-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: preset.label,
    provider: preset.id,
    baseUrl: preset.baseUrl,
    apiKey: '',
    model: preset.defaultModel,
    temperature: 0.85,
    topP: 0.92,
    maxTokens: 4096,
    createdAt: now,
    updatedAt: now,
  };
}

export function ModelSettingsDialog({
  open,
  settings,
  embedded = false,
  onClose,
  onSaveSettings,
}: ModelSettingsDialogProps) {
  const [draft, setDraft] = useState<AiSettings>(settings);
  const [selectedId, setSelectedId] = useState<string | null>(
    settings.activeProfileId ?? settings.profiles[0]?.id ?? null
  );
  const [showKey, setShowKey] = useState(false);
  const [showAddPresets, setShowAddPresets] = useState(false);

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);

  const [fetchingModels, setFetchingModels] = useState(false);
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [modelFilter, setModelFilter] = useState('');
  const [fetchError, setFetchError] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(settings);
      setSelectedId(settings.activeProfileId ?? settings.profiles[0]?.id ?? null);
      setTestResult(null);
      setFetchedModels([]);
      setModelFilter('');
      setFetchError(null);
      setShowAddPresets(false);
    }
  }, [open, settings]);

  const selectedProfile =
    draft.profiles.find((p) => p.id === selectedId) ?? draft.profiles[0] ?? null;

  const activePreset = selectedProfile ? getProviderPreset(selectedProfile.provider) : null;

  const updateSelected = (patch: Partial<ModelProfile>) => {
    if (!selectedProfile) return;
    setTestResult(null);
    setDraft((prev) => ({
      ...prev,
      profiles: prev.profiles.map((p) =>
        p.id === selectedProfile.id ? { ...p, ...patch } : p
      ),
    }));
  };

  const handleAddFromPreset = (presetId: ProviderPresetId) => {
    const profile = makeProfileFromPreset(presetId);
    setDraft((prev) => ({
      ...prev,
      profiles: [...prev.profiles, profile],
      activeProfileId: prev.activeProfileId ?? profile.id,
    }));
    setSelectedId(profile.id);
    setTestResult(null);
    setFetchedModels([]);
    setFetchError(null);
    setShowAddPresets(false);
  };

  const handleDeleteSelected = () => {
    if (!selectedProfile || draft.profiles.length <= 1) return;
    const remaining = draft.profiles.filter((p) => p.id !== selectedProfile.id);
    setDraft((prev) => {
      let taskProfiles = prev.taskProfiles;
      if (taskProfiles) {
        const next: Partial<Record<TaskRole, string | null>> = {};
        for (const role of TASK_ROLES) {
          if (!(role in taskProfiles)) continue;
          const assigned = taskProfiles[role];
          next[role] = assigned === selectedProfile.id ? null : assigned ?? null;
        }
        taskProfiles = next;
      }
      return {
        profiles: remaining,
        activeProfileId:
          prev.activeProfileId === selectedProfile.id
            ? remaining[0]?.id ?? null
            : prev.activeProfileId,
        analysisProfileId:
          prev.analysisProfileId === selectedProfile.id ? null : prev.analysisProfileId,
        ...(taskProfiles ? { taskProfiles } : {}),
      };
    });
    setSelectedId(remaining[0]?.id ?? null);
    setTestResult(null);
  };

  const handleFetchModels = async () => {
    if (!selectedProfile || !window.inkforge || fetchingModels) return;
    setFetchingModels(true);
    setFetchError(null);
    try {
      const res = await window.inkforge.fetchModels(selectedProfile);
      if (res.ok) {
        setFetchedModels(res.models);
        if (res.models.length === 0) {
          setFetchError('接口返回了空模型列表，请手动填写模型名。');
        }
      } else {
        setFetchError(res.error ?? '拉取模型列表失败');
      }
    } finally {
      setFetchingModels(false);
    }
  };

  const handleTestConnection = async () => {
    if (!selectedProfile || !window.inkforge || testing) return;
    setTesting(true);
    setTestResult(null);
    try {
      const res = await window.inkforge.testModelConnection(selectedProfile);
      setTestResult(res);
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await onSaveSettings(draft);
      if (!embedded) onClose();
    } finally {
      setSaving(false);
    }
  };

  const filteredFetchedModels = modelFilter.trim()
    ? fetchedModels.filter((m) =>
        m.toLowerCase().includes(modelFilter.trim().toLowerCase())
      )
    : fetchedModels;

  const footerActions = (
    <>
      {!embedded && (
        <button type="button" className="btn-secondary" onClick={onClose}>
          取消
        </button>
      )}
      <button type="button" className="btn-primary" onClick={handleSave} disabled={saving}>
        <span>{saving ? '保存中…' : '保存模型配置'}</span>
      </button>
    </>
  );

  const mainContent = (
    <>
      <div className="model-settings-layout">
        <div className="model-settings-list-col">
          <div className="model-list-header">
            <span>已配置模型（{draft.profiles.length}）</span>
            <button
              type="button"
              className="btn-primary-sm"
              onClick={() => setShowAddPresets((v) => !v)}
            >
              <Plus size={13} />
              <span>新增</span>
            </button>
          </div>

          {showAddPresets && (
            <div className="preset-picker">
              <div className="preset-picker-title">选择服务商快捷模板</div>
              <div className="preset-grid">
                {PROVIDER_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className="preset-card"
                    onClick={() => handleAddFromPreset(preset.id)}
                  >
                    <strong>{preset.label}</strong>
                    <span>{preset.badge}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="profile-list">
            {draft.profiles.map((prof) => {
              const isSelected = prof.id === selectedProfile?.id;
              const isDefault = draft.activeProfileId === prof.id;
              const isAnalysis = draft.analysisProfileId === prof.id;
              const preset = getProviderPreset(prof.provider);
              const configured = !preset.requiresApiKey || Boolean(prof.apiKey.trim());

              return (
                <button
                  key={prof.id}
                  type="button"
                  className={`profile-item ${isSelected ? 'active' : ''}`}
                  onClick={() => {
                    setSelectedId(prof.id);
                    setTestResult(null);
                    setFetchedModels([]);
                    setModelFilter('');
                    setFetchError(null);
                  }}
                >
                  <div className="profile-item-head">
                    <span className="profile-item-name">{prof.name}</span>
                    <span className={`key-dot ${configured ? 'ready' : 'missing'}`} />
                  </div>
                  <div className="profile-item-model">{prof.model || '未填模型名'}</div>
                  <div className="profile-item-badges">
                    {isDefault && <span className="role-tag role-default">默认写作</span>}
                    {isAnalysis && <span className="role-tag role-analysis">拆书专用</span>}
                    {!preset.requiresApiKey && (
                      <span className="role-tag role-local">纯本地</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        <div className="model-settings-form-col">
          {selectedProfile && activePreset ? (
            <>
              <div className="profile-form-banner">
                <Cpu size={15} />
                <div>
                  <strong>{activePreset.label}</strong>
                  <span> · {activePreset.description}</span>
                </div>
              </div>

              <div className="form-row-2">
                <div className="form-field">
                  <label htmlFor="prof-name">配置名称</label>
                  <input
                    id="prof-name"
                    type="text"
                    className="text-input"
                    value={selectedProfile.name}
                    onChange={(e) => updateSelected({ name: e.target.value })}
                    placeholder="例如：DeepSeek V3 写作"
                  />
                </div>

                <div className="form-field">
                  <label htmlFor="prof-provider">服务商预设</label>
                  <select
                    id="prof-provider"
                    className="text-input"
                    value={selectedProfile.provider}
                    onChange={(e) => {
                      const nextPreset = getProviderPreset(e.target.value as ProviderPresetId);
                      updateSelected({
                        provider: nextPreset.id,
                        baseUrl: nextPreset.baseUrl,
                        model: nextPreset.defaultModel,
                      });
                      setFetchedModels([]);
                      setFetchError(null);
                    }}
                  >
                    {PROVIDER_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}（{p.badge}）
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="form-field">
                <label htmlFor="prof-baseurl">接口地址（OpenAI 兼容 Base URL）</label>
                <input
                  id="prof-baseurl"
                  type="url"
                  className="text-input"
                  value={selectedProfile.baseUrl}
                  onChange={(e) => updateSelected({ baseUrl: e.target.value })}
                  placeholder="https://api.deepseek.com/v1"
                />
              </div>

              <div className="form-field">
                <label htmlFor="prof-apikey">
                  API Key {!activePreset.requiresApiKey && '（本地模型可留空）'}
                </label>
                <div className="input-with-action">
                  <input
                    id="prof-apikey"
                    type={showKey ? 'text' : 'password'}
                    className="text-input"
                    value={selectedProfile.apiKey}
                    onChange={(e) => updateSelected({ apiKey: e.target.value })}
                    placeholder={
                      activePreset.requiresApiKey
                        ? 'sk-...'
                        : '本地 Ollama / LM Studio 通常无需填写'
                    }
                    autoComplete="off"
                  />
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setShowKey((v) => !v)}
                    title={showKey ? '隐藏密钥' : '显示密钥'}
                    aria-label={showKey ? '隐藏密钥' : '显示密钥'}
                  >
                    {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
                <span className="field-hint">
                  <ShieldCheck size={12} /> 密钥仅保存在你本机硬盘，直连上方接口地址。
                </span>
              </div>

              <div className="form-field">
                <label htmlFor="prof-model">模型名称（Model ID）</label>
                <div className="input-with-action">
                  <input
                    id="prof-model"
                    type="text"
                    className="text-input"
                    value={selectedProfile.model}
                    onChange={(e) => updateSelected({ model: e.target.value })}
                    placeholder="填好接口与 API Key 后点右侧「拉取模型」选择，或手动输入"
                  />
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={handleFetchModels}
                    disabled={fetchingModels}
                    title="从上方接口实时拉取该账号真实可用的模型列表"
                  >
                    <RefreshCw size={14} className={fetchingModels ? 'spin' : ''} />
                    <span>{fetchingModels ? '拉取中…' : '拉取模型'}</span>
                  </button>
                </div>

                {fetchError && <div className="inline-error">{fetchError}</div>}

                {fetchedModels.length > 0 ? (
                  <div className="fetched-models-box">
                    <div className="fetched-models-head">
                      <span>已从接口拉取 {fetchedModels.length} 个可用模型（点击选中）：</span>
                      {fetchedModels.length > 8 && (
                        <input
                          type="text"
                          className="text-input-sm fetched-models-filter"
                          value={modelFilter}
                          onChange={(e) => setModelFilter(e.target.value)}
                          placeholder="筛选模型名…"
                        />
                      )}
                    </div>
                    <div className="model-chips fetched-chips-scroll">
                      {filteredFetchedModels.map((m) => (
                        <button
                          key={m}
                          type="button"
                          className={`model-chip ${selectedProfile.model === m ? 'active' : ''}`}
                          onClick={() => updateSelected({ model: m })}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <span className="field-hint">
                    只显示真实存在的模型：请点击右侧「拉取模型」自动获取接口可用列表，或直接手动填写 Model ID。
                  </span>
                )}
              </div>

              <div className="form-row-3">
                <div className="form-field">
                  <label htmlFor="prof-temp">
                    创意度 Temperature ({selectedProfile.temperature.toFixed(2)})
                  </label>
                  <input
                    id="prof-temp"
                    type="range"
                    min="0"
                    max="1.5"
                    step="0.05"
                    value={selectedProfile.temperature}
                    onChange={(e) => updateSelected({ temperature: Number(e.target.value) })}
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="prof-topp">Top-P ({selectedProfile.topP.toFixed(2)})</label>
                  <input
                    id="prof-topp"
                    type="range"
                    min="0.1"
                    max="1"
                    step="0.02"
                    value={selectedProfile.topP}
                    onChange={(e) => updateSelected({ topP: Number(e.target.value) })}
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="prof-max">单次最大输出 Token</label>
                  <input
                    id="prof-max"
                    type="number"
                    className="text-input"
                    min={128}
                    max={32768}
                    step={256}
                    value={selectedProfile.maxTokens}
                    onChange={(e) => updateSelected({ maxTokens: Number(e.target.value) || 2048 })}
                  />
                </div>
              </div>

              <div className="role-assign-bar">
                <button
                  type="button"
                  className={`role-assign-btn ${
                    draft.activeProfileId === selectedProfile.id ? 'active' : ''
                  }`}
                  onClick={() =>
                    setDraft((prev) => ({ ...prev, activeProfileId: selectedProfile.id }))
                  }
                >
                  <Check size={14} />
                  <span>
                    {draft.activeProfileId === selectedProfile.id
                      ? '当前默认写作模型'
                      : '设为默认写作模型'}
                  </span>
                </button>

                <button
                  type="button"
                  className={`role-assign-btn ${
                    draft.analysisProfileId === selectedProfile.id ? 'active' : ''
                  }`}
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      analysisProfileId:
                        prev.analysisProfileId === selectedProfile.id
                          ? null
                          : selectedProfile.id,
                    }))
                  }
                >
                  <Sparkles size={14} />
                  <span>
                    {draft.analysisProfileId === selectedProfile.id
                      ? '已设为拆书/分析专用'
                      : '设为拆书/分析专用（可选）'}
                  </span>
                </button>
              </div>

              <div className="test-bar">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={handleTestConnection}
                  disabled={testing}
                >
                  {testing ? <Loader2 size={14} className="spin" /> : <Zap size={14} />}
                  <span>{testing ? '正在测试连通性…' : '测试连接'}</span>
                </button>

                {draft.profiles.length > 1 && (
                  <button
                    type="button"
                    className="btn-danger-sm"
                    onClick={handleDeleteSelected}
                  >
                    <Trash2 size={13} />
                    <span>删除此配置</span>
                  </button>
                )}
              </div>

              {testResult && (
                <div className={`test-result-box ${testResult.ok ? 'ok' : 'fail'}`}>
                  {testResult.ok ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
                  <div>
                    <strong>
                      {testResult.ok
                        ? `连接成功（耗时 ${testResult.latencyMs} ms）`
                        : '连接测试失败'}
                    </strong>
                    <p>{testResult.ok ? `模型返回：${testResult.reply}` : testResult.error}</p>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="empty-box">
              <p>请从左侧点击「新增」添加一个大模型配置</p>
            </div>
          )}
        </div>
      </div>

      <div className="model-task-assign">
        <div className="model-task-assign-head">
          <strong>按创作任务分配模型</strong>
          <span>为不同任务指定模型；未分配的任务跟随默认模型。</span>
        </div>
        <div className="model-task-assign-list">
          {TASK_ROLES.map((role) => {
            const rawAssigned = draft.taskProfiles?.[role] ?? '';
            const assigned = draft.profiles.some((p) => p.id === rawAssigned) ? rawAssigned : '';
            return (
              <label key={role} className="model-task-assign-row">
                <span>{TASK_ROLE_LABELS[role]}</span>
                <select
                  className="text-input-sm"
                  value={assigned}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      taskProfiles: {
                        ...prev.taskProfiles,
                        [role]: e.target.value || null,
                      },
                    }))
                  }
                >
                  <option value="">跟随默认（当前：{describeTaskProfile(draft, role)}）</option>
                  {draft.profiles.map((prof) => (
                    <option key={prof.id} value={prof.id}>
                      {prof.name}（{prof.model}）
                    </option>
                  ))}
                </select>
              </label>
            );
          })}
        </div>
      </div>
    </>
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
      title="多模型配置中心（BYOK / 本地模型）"
      onClose={onClose}
      width="xl"
      footer={footerActions}
    >
      {mainContent}
    </ModalDialog>
  );
}
