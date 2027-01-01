import { useEffect, useRef, useState } from 'react';
import type { ModelProfile } from '../../types/ai';
import type { GuidanceRule, GuidanceScope } from '../../types/models';
import type { Study } from '../../types/research';
import { runAiStreamOnce } from '../../utils/streamRunner';
import { ModalDialog } from '../ModalDialog';

const TECHNIQUES = [
  '开篇结构',
  '爽点节奏',
  '冲突升级',
  '悬念设计',
  '成长机制',
  '情绪控制',
  '章末钩子',
  '叙述风格',
];

const SCOPE_OPTIONS: Array<{ value: GuidanceScope; label: string }> = [
  { value: 'once', label: '仅下一次生成' },
  { value: 'chapter', label: '当前章节' },
  { value: 'project', label: '当前作品长期生效' },
];

interface ApplyTechniquesDialogProps {
  open: boolean;
  study: Study;
  projects: { id: string; title: string }[];
  defaultProjectId: string | null;
  currentChapterId: string | null;
  profile: ModelProfile | null;
  onClose: () => void;
  onApply: (input: {
    targetProjectId: string;
    rule: Omit<GuidanceRule, 'id' | 'createdAt' | 'enabled'>;
  }) => void;
  onShowToast: (msg: string) => void;
}

const toggle = (list: string[], value: string) =>
  list.includes(value) ? list.filter((x) => x !== value) : [...list, value];

export function ApplyTechniquesDialog({
  open,
  study,
  projects,
  defaultProjectId,
  currentChapterId,
  profile,
  onClose,
  onApply,
  onShowToast,
}: ApplyTechniquesDialogProps) {
  const [targetProjectId, setTargetProjectId] = useState(defaultProjectId ?? projects[0]?.id ?? '');
  const [selectedTechniques, setSelectedTechniques] = useState<string[]>(TECHNIQUES.slice(0, 4));
  const [scope, setScope] = useState<GuidanceScope>('project');
  const [ruleTitle, setRuleTitle] = useState('');
  const [ruleContent, setRuleContent] = useState('');
  const [titleEdited, setTitleEdited] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const autoTitle = (techniques: string[]) =>
    `借鉴《${study.name}》的 ${techniques.slice(0, 2).join('、') || '写作技法'}…`;

  useEffect(() => {
    if (!open) return;
    const initialTechniques = TECHNIQUES.slice(0, 4);
    setTargetProjectId(defaultProjectId ?? projects[0]?.id ?? '');
    setSelectedTechniques(initialTechniques);
    setScope('project');
    setRuleTitle(autoTitle(initialTechniques));
    setTitleEdited(false);
    setRuleContent('');
    setPreviewing(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, study.id]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const targetProject = projects.find((p) => p.id === targetProjectId) ?? null;
  const canUseChapterScope = targetProjectId === defaultProjectId && Boolean(currentChapterId);
  const scopeOptions = SCOPE_OPTIONS.map((opt) =>
    opt.value === 'chapter' ? { ...opt, disabled: !canUseChapterScope } : { ...opt, disabled: false }
  );

  const buildFallbackContent = () => {
    const lines = study.parts
      .map((p) => {
        const bits = [p.opening?.technique, p.hook, p.payoff]
          .map((x) => (x ?? '').trim())
          .filter(Boolean);
        return bits.length ? `- ${p.title}：${bits.join('；')}` : '';
      })
      .filter(Boolean);
    const header = `借鉴《${study.name}》的${selectedTechniques.join('、') || '写作技法'}：`;
    return [header, ...lines].join('\n');
  };

  const handlePreview = async () => {
    if (previewing || selectedTechniques.length === 0) return;
    setPreviewing(true);
    const controller = new AbortController();
    abortRef.current = controller;
    let snapshotId: string | undefined;
    try {
      snapshotId = (await window.inkforge?.createProfileSnapshot(profile?.id))?.snapshotId;
      const targetTitle = targetProject?.title ?? '当前作品';
      const messages = [
        {
          role: 'system' as const,
          content:
            '你是网文编辑。根据拆解报告和用户选择的技法，为用户自己的作品提炼一段可直接用于 AI 写作生成的创作指导规则。只输出规则正文：用祈使句分点，每点一句，总长不超过 400 字；不要出现原书名与人名；聚焦可执行的写法。',
        },
        {
          role: 'user' as const,
          content: `我的作品：${targetTitle}\n选择的技法：${selectedTechniques.join('、')}\n拆解报告：\n${study.report.slice(0, 6000)}\n\n分章要点：\n${JSON.stringify(
            study.parts.map((p) => ({
              标题: p.title,
              开篇: p.opening,
              钩子: p.hook,
              爽点: p.payoff,
            }))
          ).slice(0, 3000)}`,
        },
      ];
      const res = await runAiStreamOnce({
        profileId: profile?.id,
        profileSnapshotId: snapshotId,
        messages,
        temperature: 0.5,
        maxTokens: 1200,
        signal: controller.signal,
      });
      const content = res.content.trim();
      if (res.aborted) return;
      if (!content) throw new Error('empty');
      setRuleContent(content.slice(0, 600));
      onShowToast('已生成创作指导规则，可继续编辑');
    } catch (err) {
      if (!controller.signal.aborted) {
        setRuleContent(buildFallbackContent().slice(0, 600));
        onShowToast(
          '模型预览失败，已使用本地模板生成规则' +
            (err instanceof Error && err.message !== 'empty' ? `：${err.message}` : '')
        );
      }
    } finally {
      if (snapshotId) {
        await window.inkforge?.releaseProfileSnapshot(snapshotId).catch(() => undefined);
      }
      if (abortRef.current === controller) abortRef.current = null;
      setPreviewing(false);
    }
  };

  const handleConfirm = () => {
    const content = ruleContent.trim();
    if (!content || !targetProjectId) return;
    const title = ruleTitle.trim() || autoTitle(selectedTechniques);
    onApply({
      targetProjectId,
      rule: {
        title,
        sourceStudyId: study.id,
        sourceBook: study.name,
        techniques: selectedTechniques,
        scope,
        scopeChapterId: scope === 'chapter' ? currentChapterId ?? undefined : undefined,
        content: content.slice(0, 600),
      },
    });
    onShowToast('已添加创作指导规则');
    onClose();
  };

  const footer = (
    <div className="rs-apply-footer">
      <button type="button" onClick={onClose}>
        取消
      </button>
      <button
        type="button"
        className="rs-primary"
        disabled={!ruleContent.trim() || !targetProjectId}
        onClick={handleConfirm}
      >
        确认应用
      </button>
    </div>
  );

  return (
    <ModalDialog
      open={open}
      title="应用创作技巧到我正在写的作品"
      onClose={onClose}
      width="lg"
      footer={footer}
    >
      <div className="rs-apply">
        <p className="rs-apply-source">
          来源：《{study.name}》· {study.mode}
        </p>

        <label className="rs-apply-field">
          <span>目标作品</span>
          <select
            value={targetProjectId}
            onChange={(e) => {
              const nextId = e.target.value;
              setTargetProjectId(nextId);
              if (scope === 'chapter' && !(nextId === defaultProjectId && currentChapterId)) {
                setScope('project');
              }
            }}
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </label>

        <div className="rs-apply-field">
          <span>选择要借鉴的技法</span>
          <div className="rs-apply-techniques">
            {TECHNIQUES.map((t) => (
              <label key={t} className="rs-apply-check">
                <input
                  type="checkbox"
                  checked={selectedTechniques.includes(t)}
                  onChange={() => {
                    const next = toggle(selectedTechniques, t);
                    setSelectedTechniques(next);
                    if (!titleEdited) setRuleTitle(autoTitle(next));
                  }}
                />
                <span>{t}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="rs-apply-field">
          <span>应用范围</span>
          <div className="rs-apply-scopes">
            {scopeOptions.map((opt) => (
              <label
                key={opt.value}
                className={`rs-apply-scope${opt.disabled ? ' disabled' : ''}`}
              >
                <input
                  type="radio"
                  name="rs-apply-scope"
                  value={opt.value}
                  checked={scope === opt.value}
                  disabled={opt.disabled}
                  onChange={() => setScope(opt.value)}
                />
                <span>{opt.label}</span>
              </label>
            ))}
          </div>
        </div>

        <label className="rs-apply-field">
          <span>规则标题</span>
          <input
            type="text"
            value={ruleTitle}
            onChange={(e) => {
              setRuleTitle(e.target.value);
              setTitleEdited(true);
            }}
            placeholder="为这条创作指导起个名字"
          />
        </label>

        <div className="rs-apply-field">
          <span>规则内容（将注入后续 AI 生成上下文）</span>
          <textarea
            className="rs-apply-content"
            value={ruleContent}
            rows={7}
            onChange={(e) => setRuleContent(e.target.value)}
            placeholder="点击「预览生成规则」，或直接在这里填写要遵守的写法要求…"
          />
        </div>

        <div className="rs-apply-actions">
          <button
            type="button"
            className="rs-primary"
            disabled={previewing || selectedTechniques.length === 0}
            onClick={() => void handlePreview()}
          >
            {previewing ? '正在生成规则…' : '预览生成规则'}
          </button>
          <small>将使用当前分析模型基于拆解报告提炼，可手动修改结果。</small>
        </div>
      </div>
    </ModalDialog>
  );
}
