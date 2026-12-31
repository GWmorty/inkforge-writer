import { useEffect, useMemo, useState } from 'react';
import {
  CloudDownload,
  Eraser,
  Loader2,
  Plus,
  RotateCcw,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import type { AiSettings } from '../types/ai';
import type {
  AntiAiStrength,
  Chapter,
  ProjectData,
  StyleGuardConfig,
} from '../types/models';
import {
  analyzeAiFlavor,
  buildBlacklistUpdateMessages,
  CORE_WRITING_RULE_META,
  DEFAULT_BANNED_PHRASES,
  DEFAULT_CORE_WRITING_RULES,
  extractStyleSamplesFromProject,
  parseBlacklistUpdateOutput,
  resolveStyleGuard,
} from '../utils/antiAiStyle';
import { runAiStreamOnce } from '../utils/streamRunner';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { ModalDialog } from './ModalDialog';

interface StyleGuardDialogProps {
  open: boolean;
  project: ProjectData;
  activeChapter: Chapter | null;
  aiSettings: AiSettings;
  embedded?: boolean;
  onClose: () => void;
  onSaveStyleGuard: (next: StyleGuardConfig) => void;
  onShowToast: (msg: string) => void;
}

const STRENGTH_OPTIONS: Array<{
  id: AntiAiStrength;
  label: string;
  desc: string;
}> = [
  { id: 'light', label: '轻度克制', desc: '过滤公文腔与明显套话，保留模型自由发挥空间' },
  { id: 'standard', label: '标准去味（推荐）', desc: 'Show Don\'t Tell + 长短句呼吸感 + 禁用高频套话' },
  { id: 'strict', label: '极致白描', desc: '强硬动词白描、零说教收尾、强力打碎匀速句式' },
];

export function StyleGuardDialog({
  open,
  project,
  activeChapter,
  aiSettings,
  embedded = false,
  onClose,
  onSaveStyleGuard,
  onShowToast,
}: StyleGuardDialogProps) {
  const [draft, setDraft] = useState<StyleGuardConfig>(() => resolveStyleGuard(project));
  const [newPhrase, setNewPhrase] = useState('');
  const [updatingWords, setUpdatingWords] = useState(false);
  const [showRemoteSync, setShowRemoteSync] = useState(false);
  const [remoteUrl, setRemoteUrl] = useState('');
  const [syncError, setSyncError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setDraft(resolveStyleGuard(project));
      setNewPhrase('');
      setSyncError(null);
      setShowRemoteSync(false);
    }
  }, [open, project]);

  const handleAiRefreshBlacklist = async () => {
    if (updatingWords) return;
    setUpdatingWords(true);
    setSyncError(null);
    try {
      const profileId = aiSettings.analysisProfileId ?? aiSettings.activeProfileId ?? undefined;
      const res = await runAiStreamOnce({
        profileId,
        messages: buildBlacklistUpdateMessages(project, draft.bannedPhrases),
        temperature: 0.55,
        maxTokens: 1500,
      });
      if (res.aborted) return;
      const incoming = parseBlacklistUpdateOutput(res.content);
      const existingSet = new Set(draft.bannedPhrases);
      const added = incoming.filter((w) => !existingSet.has(w));
      if (added.length === 0) {
        onShowToast('当前黑名单已很完善，本次未新增重复词条');
        return;
      }
      setDraft((prev) => ({
        ...prev,
        bannedPhrases: [...added, ...prev.bannedPhrases],
      }));
      onShowToast(`AI 已联网扩充 ${added.length} 个最新高频 AI 套话词条`);
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : String(err));
    } finally {
      setUpdatingWords(false);
    }
  };

  const handleRemoteUrlSync = async () => {
    const url = remoteUrl.trim();
    if (!url || updatingWords) return;
    setUpdatingWords(true);
    setSyncError(null);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`拉取词库失败 (${res.status})`);
      const text = await res.text();
      const incoming = parseBlacklistUpdateOutput(text);
      const existingSet = new Set(draft.bannedPhrases);
      const added = incoming.filter((w) => !existingSet.has(w));
      if (added.length === 0) {
        onShowToast('远程词库同步完成，暂无新增词条');
      } else {
        setDraft((prev) => ({
          ...prev,
          bannedPhrases: [...added, ...prev.bannedPhrases],
        }));
        onShowToast(`已从远程链接同步新增 ${added.length} 个词条`);
      }
      setShowRemoteSync(false);
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : String(err));
    } finally {
      setUpdatingWords(false);
    }
  };

  const chapterReport = useMemo(() => {
    if (!open || !activeChapter?.content.trim()) return null;
    return analyzeAiFlavor(activeChapter.content, draft.bannedPhrases);
  }, [open, activeChapter?.content, draft.bannedPhrases]);

  const handleAddPhrase = () => {
    const incoming = newPhrase
      .split(/[，,、;\n；]+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    if (incoming.length === 0) return;
    setDraft((prev) => ({
      ...prev,
      bannedPhrases: Array.from(new Set([...incoming, ...prev.bannedPhrases])),
    }));
    setNewPhrase('');
  };

  const handleRemovePhrase = (phrase: string) => {
    setDraft((prev) => ({
      ...prev,
      bannedPhrases: prev.bannedPhrases.filter((p) => p !== phrase),
    }));
  };

  const handleAutoSample = () => {
    const extracted = extractStyleSamplesFromProject(project);
    if (extracted.length === 0) {
      onShowToast('未在原著或正文找到足够长的参考段落（需至少 400 字）');
      return;
    }
    setDraft((prev) => ({
      ...prev,
      useFewShotSamples: true,
      styleSamples: extracted,
    }));
    onShowToast(`已从原著自动抽取 ${extracted.length} 段高质感文风 DNA 样本`);
  };

  const handleSave = () => {
    onSaveStyleGuard(draft);
    if (!embedded) onClose();
  };

  const activeCoreRules = {
    ...DEFAULT_CORE_WRITING_RULES,
    ...(draft.coreRules ?? {}),
  };

  const toggleCoreRule = (key: keyof typeof DEFAULT_CORE_WRITING_RULES) => {
    setDraft((prev) => ({
      ...prev,
      coreRules: {
        ...DEFAULT_CORE_WRITING_RULES,
        ...(prev.coreRules ?? {}),
        [key]: !(prev.coreRules?.[key] ?? DEFAULT_CORE_WRITING_RULES[key]),
      },
    }));
  };

  const footerActions = (
    <>
      <button
        type="button"
        className="btn-ghost-sm"
        onClick={() =>
          setDraft((prev) => ({
            ...prev,
            bannedPhrases: [...DEFAULT_BANNED_PHRASES],
            coreRules: { ...DEFAULT_CORE_WRITING_RULES },
          }))
        }
      >
        <RotateCcw size={12} />
        <span>恢复默认词库与规则 ({DEFAULT_BANNED_PHRASES.length} 词)</span>
      </button>
      <div style={{ flex: 1 }} />
      {!embedded && (
        <button type="button" className="btn-secondary" onClick={onClose}>
          取消
        </button>
      )}
      <button type="button" className="btn-primary" onClick={handleSave}>
        保存生效
      </button>
    </>
  );

  const bodyContent = (
      <div className="style-guard-body">
        {/* Live report for currently open chapter */}
        {chapterReport && activeChapter && (
          <div className={`flavor-report-card level-${chapterReport.level}`}>
            <div className="flavor-report-head">
              <div className="flavor-score-group">
                <Eraser size={14} />
                <strong>当前章「{activeChapter.title}」AI 味体检</strong>
                <span className={`flavor-level-pill level-${chapterReport.level}`}>
                  {chapterReport.levelLabel} · 指数 {chapterReport.score}/100
                </span>
              </div>
              <span className="flavor-rhythm-note">{chapterReport.rhythmNote}</span>
            </div>
            {chapterReport.hits.length > 0 ? (
              <div className="flavor-hits-row">
                {chapterReport.hits.slice(0, 10).map((h) => (
                  <span key={h.phrase} className="flavor-hit-tag">
                    {h.phrase} ×{h.count}
                  </span>
                ))}
              </div>
            ) : (
              <p className="flavor-clean-msg">未命中常见 AI 套话黑名单，当前正文自然度良好。</p>
            )}
          </div>
        )}

        {/* Master switch & strength */}
        <div className="style-guard-section">
          <div className="style-switch-row">
            <label className="check-chip style-master-toggle">
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(e) => setDraft((p) => ({ ...p, enabled: e.target.checked }))}
              />
              <span>续写 / 扩写 / 改写时自动注入「去 AI 味」强约束</span>
            </label>

            <label className="check-chip style-master-toggle">
              <input
                type="checkbox"
                checked={draft.useFewShotSamples}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, useFewShotSamples: e.target.checked }))
                }
              />
              <span>自动注入原著 Few-Shot 文风样本（模仿真实句式与对话节奏）</span>
            </label>
          </div>

          <div className="strength-grid">
            {STRENGTH_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                className={`strength-card ${draft.strength === opt.id ? 'active' : ''}`}
                onClick={() => setDraft((p) => ({ ...p, strength: opt.id }))}
              >
                <strong>{opt.label}</strong>
                <span>{opt.desc}</span>
              </button>
            ))}
          </div>
        </div>

        {/* Inspectable & toggleable underlying core writing constraints */}
        <div className="style-guard-section">
          <div className="style-section-head">
            <label>底层核心写作约束（自动注入系统提示词，可按需查看或单独开关）</label>
          </div>
          <div className="core-rules-grid">
            {CORE_WRITING_RULE_META.map((rule) => {
              const checked = activeCoreRules[rule.key];
              return (
                <label
                  key={rule.key}
                  className={`core-rule-card ${checked ? 'is-enabled' : ''}`}
                >
                  <div className="core-rule-head">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleCoreRule(rule.key)}
                    />
                    <strong>{rule.title}</strong>
                    <span className="core-rule-scope">{rule.scope}</span>
                  </div>
                  <p className="core-rule-preview">{rule.promptPreview}</p>
                </label>
              );
            })}
          </div>
        </div>

        {/* High-frequency AI cliché blacklist */}
        <div className="style-guard-section">
          <div className="style-section-head">
            <label>高频 AI 套话禁用黑名单（共 {draft.bannedPhrases.length} 词，已预置社区词库）</label>
            <div className="plot-flow-top-actions">
              <button
                type="button"
                className="btn-primary-sm"
                disabled={updatingWords}
                onClick={() => void handleAiRefreshBlacklist()}
                title="调用当前已配置大模型（如 DeepSeek），针对本书题材智能联网扩充最新高频 AI 套话黑名单"
              >
                {updatingWords ? <Loader2 size={12} className="spin" /> : <Sparkles size={12} />}
                <span>{updatingWords ? 'AI 扩充中…' : 'AI 联网扩充词库'}</span>
              </button>
              <button
                type="button"
                className="btn-ghost-sm"
                onClick={() => setShowRemoteSync((v) => !v)}
                title="从远程 JSON 或纯文本链接同步自定义黑名单词库"
              >
                <CloudDownload size={12} />
                <span>链接同步</span>
              </button>
            </div>
          </div>

          {showRemoteSync && (
            <div className="input-with-action">
              <input
                type="url"
                className="text-input"
                value={remoteUrl}
                onChange={(e) => setRemoteUrl(e.target.value)}
                placeholder="输入远程词库 URL（支持 JSON 数组或每行一词的 TXT 链接）…"
              />
              <button
                type="button"
                className="btn-secondary"
                disabled={updatingWords || !remoteUrl.trim()}
                onClick={() => void handleRemoteUrlSync()}
              >
                同步
              </button>
            </div>
          )}

          {syncError && <div className="inline-error">{syncError}</div>}

          <div className="input-with-action">
            <input
              type="text"
              className="text-input"
              value={newPhrase}
              onChange={(e) => setNewPhrase(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddPhrase();
                }
              }}
              placeholder="新增不想看到的 AI 口头禅（支持逗号分隔批量添加，如：勾唇、邪魅一笑、微微一愣）…"
            />
            <button type="button" className="btn-secondary" onClick={handleAddPhrase}>
              <Plus size={14} />
              <span>添加</span>
            </button>
          </div>

          <div className="banned-tag-pool">
            {draft.bannedPhrases.map((phrase) => (
              <span key={phrase} className="banned-tag">
                <span>{phrase}</span>
                <button
                  type="button"
                  onClick={() => handleRemovePhrase(phrase)}
                  aria-label={`移除 ${phrase}`}
                >
                  <X size={10} />
                </button>
              </span>
            ))}
          </div>
        </div>

        {/* Few-Shot Style DNA samples */}
        <div className="style-guard-section">
          <div className="style-section-head">
            <label>Few-Shot 原著文风范本（留空则自动从原著实时采样 2 段，也可手动粘贴你最满意的段落）</label>
            <button type="button" className="btn-secondary-sm" onClick={handleAutoSample}>
              <Sparkles size={12} />
              <span>从原著自动抽取 2 段范本</span>
            </button>
          </div>

          <div className="form-row-2">
            <div className="form-field">
              <label>文风范本 1（推荐对话/交锋片段，200~450 字）</label>
              <AutoResizeTextarea
                className="textarea-input-sm"
                minRows={4}
                maxHeight={200}
                expandTitle="编辑文风范本 1（对话/交锋）"
                value={draft.styleSamples[0] ?? ''}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    styleSamples: [e.target.value, p.styleSamples[1] ?? ''],
                  }))
                }
                placeholder="留空将自动从投喂的原著中采样最能代表作者口吻的对话片段…"
              />
            </div>
            <div className="form-field">
              <label>文风范本 2（推荐叙事/白描片段，200~450 字）</label>
              <AutoResizeTextarea
                className="textarea-input-sm"
                minRows={4}
                maxHeight={200}
                expandTitle="编辑文风范本 2（叙事/白描）"
                value={draft.styleSamples[1] ?? ''}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    styleSamples: [p.styleSamples[0] ?? '', e.target.value],
                  }))
                }
                placeholder="留空将自动从投喂的原著中采样叙事节奏样本…"
              />
            </div>
          </div>

          <div className="form-field">
            <label>
              <Wand2 size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} />
              作者自定义补充文风规范（可选）
            </label>
            <AutoResizeTextarea
              className="textarea-input-sm"
              minRows={2}
              maxHeight={160}
              expandTitle="编辑自定义补充文风规范"
              value={draft.customRules}
              onChange={(e) => setDraft((p) => ({ ...p, customRules: e.target.value }))}
              placeholder="例如：古风权谋口吻克制冷峻，对话多用明清白话半文言，严禁现代网络热词…"
            />
          </div>
        </div>
      </div>
  );

  if (embedded) {
    return (
      <div className="embedded-settings-pane">
        <div className="embedded-settings-scroll">{bodyContent}</div>
        <div className="embedded-settings-footer">{footerActions}</div>
      </div>
    );
  }

  return (
    <ModalDialog
      open={open}
      title="去 AI 味引擎 & 原著文风 DNA 配置"
      onClose={onClose}
      width="xl"
      footer={footerActions}
    >
      {bodyContent}
    </ModalDialog>
  );
}
