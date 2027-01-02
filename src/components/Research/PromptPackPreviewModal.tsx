import { useEffect, useState } from 'react';
import { Check, Download, Sparkles } from 'lucide-react';
import { WRITING_ACTION_LABELS, type PromptPreset } from '../../types/prompts';
import {
  downloadPromptJson,
  getPromptFlowCategory,
  serializePromptPack,
} from '../../utils/promptIO';
import type {
  ExtractedPromptPackResult,
  ImportedPromptPackPayload,
} from '../../utils/research/promptExtractor';
import { AutoResizeTextarea } from '../AutoResizeTextarea';
import { ModalDialog } from '../ModalDialog';

interface PromptPackPreviewModalProps {
  open: boolean;
  result: ExtractedPromptPackResult | null;
  onClose: () => void;
  onConfirmImport: (payload: ImportedPromptPackPayload) => Promise<void>;
  onShowToast?: (msg: string) => void;
}

const FLOW_BADGE_LABELS: Record<string, string> = {
  research: '拆书与研读',
  wizard: '开书与总纲',
  writing: '正文写作',
  polish: '润色改写',
  system: '系统',
};

export function PromptPackPreviewModal({
  open,
  result,
  onClose,
  onConfirmImport,
  onShowToast,
}: PromptPackPreviewModalProps) {
  const [items, setItems] = useState<Array<{ preset: PromptPreset; checked: boolean }>>([]);
  const [setAsDefaults, setSetAsDefaults] = useState(true);
  const [applyGlobalPref, setApplyGlobalPref] = useState(false);
  const [globalPrefText, setGlobalPrefText] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open && result) {
      setItems(result.presets.map((preset) => ({ preset: { ...preset }, checked: true })));
      setSetAsDefaults(true);
      setApplyGlobalPref(false);
      setGlobalPrefText(result.globalPreferenceDraft);
    }
  }, [open, result]);

  const selectedPresets = items.filter((it) => it.checked).map((it) => it.preset);

  const updateItem = (idx: number, patch: Partial<PromptPreset>) => {
    setItems((prev) =>
      prev.map((it, i) => (i === idx ? { ...it, preset: { ...it.preset, ...patch } } : it))
    );
  };

  const toggleItem = (idx: number) => {
    setItems((prev) =>
      prev.map((it, i) => (i === idx ? { ...it, checked: !it.checked } : it))
    );
  };

  const handleExport = () => {
    if (selectedPresets.length === 0) return;
    const json = serializePromptPack(selectedPresets);
    downloadPromptJson(
      `墨枢风格包-${result?.packName || '提炼模板'}-${selectedPresets.length}套`,
      json
    );
    onShowToast?.(`已导出 ${selectedPresets.length} 条提炼模板为 JSON`);
  };

  const handleConfirm = async () => {
    if (saving || selectedPresets.length === 0) return;
    setSaving(true);
    try {
      await onConfirmImport({
        presets: selectedPresets,
        setAsDefaults,
        applyGlobalPref,
        globalPrefText: globalPrefText.trim(),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalDialog
      open={open && Boolean(result)}
      title={`预览同款提示词包 · ${result?.packName ?? ''}`}
      onClose={onClose}
      width="xl"
      footer={
        <>
          <button
            type="button"
            className="btn-secondary"
            disabled={selectedPresets.length === 0}
            onClick={handleExport}
          >
            <Download size={13} />
            <span>导出为 JSON</span>
          </button>
          <button type="button" className="btn-secondary" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn-primary"
            disabled={saving || selectedPresets.length === 0}
            onClick={() => void handleConfirm()}
          >
            <Check size={14} />
            <span>{saving ? '保存中…' : `保存所选模板 (${selectedPresets.length})`}</span>
          </button>
        </>
      }
    >
      {result && (
        <div className="extract-pack-modal">
          <div className="extract-pack-summary">
            <div className="extract-pack-summary-head">
              <Sparkles size={14} />
              <strong>{result.packName}</strong>
            </div>
            <p>{result.styleSummary}</p>
          </div>

          <div className="extract-pack-list">
            {items.map((item, idx) => {
              const cat = getPromptFlowCategory(item.preset);
              const badge =
                cat === 'writing'
                  ? WRITING_ACTION_LABELS[item.preset.action]
                  : FLOW_BADGE_LABELS[cat] ?? cat;
              return (
                <div
                  key={item.preset.id}
                  className={`extract-pack-card ${item.checked ? '' : 'is-unchecked'}`}
                >
                  <div className="extract-pack-card-head">
                    <label className="extract-pack-check">
                      <input
                        type="checkbox"
                        checked={item.checked}
                        onChange={() => toggleItem(idx)}
                      />
                      <span className="role-tag role-default">{badge}</span>
                    </label>
                    <input
                      type="text"
                      className="text-input-sm extract-pack-name"
                      value={item.preset.name}
                      onChange={(e) => updateItem(idx, { name: e.target.value })}
                      aria-label="模板名称"
                    />
                    <span className="extract-pack-temp">
                      温度 {(item.preset.temperature ?? 0.85).toFixed(2)}
                    </span>
                  </div>
                  <AutoResizeTextarea
                    className="textarea-input-sm"
                    minRows={3}
                    maxHeight={200}
                    expandTitle={`编辑 · ${item.preset.name}`}
                    value={item.preset.systemPrompt}
                    onChange={(e) => updateItem(idx, { systemPrompt: e.target.value })}
                  />
                </div>
              );
            })}
          </div>

          <div className="extract-pack-options">
            <label className="prompt-global-pref-toggle">
              <input
                type="checkbox"
                checked={setAsDefaults}
                onChange={(e) => setSetAsDefaults(e.target.checked)}
              />
              <span>保存后自动设为各流程默认模板（切回写作面板立即生效）</span>
            </label>
            <label className="prompt-global-pref-toggle">
              <input
                type="checkbox"
                checked={applyGlobalPref}
                onChange={(e) => setApplyGlobalPref(e.target.checked)}
              />
              <span>同时写入「全局创作偏好」并启用</span>
            </label>
            {applyGlobalPref && (
              <AutoResizeTextarea
                className="textarea-input-sm"
                minRows={2}
                maxHeight={120}
                expandTitle="编辑全局创作偏好草稿"
                value={globalPrefText}
                onChange={(e) => setGlobalPrefText(e.target.value)}
                placeholder="提炼出的全局创作偏好摘要…"
              />
            )}
          </div>
        </div>
      )}
    </ModalDialog>
  );
}
