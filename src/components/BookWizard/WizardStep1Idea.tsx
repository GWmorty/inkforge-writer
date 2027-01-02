import { useState } from 'react';
import { Lightbulb, Loader2, Sparkles, Square } from 'lucide-react';
import { AutoResizeTextarea } from '../AutoResizeTextarea';
import {
  CATEGORY_PRESETS,
  PERSPECTIVE_LABELS,
  PLATFORM_LABELS,
  TASTE_PRESETS,
  VOICE_PRESETS,
  type NarrativePerspective,
  type TargetPlatform,
  type WizardDraftState,
} from '../../types/bookCreation';

interface WizardStep1IdeaProps {
  draft: WizardDraftState;
  busyLabel: string | null;
  onChange: (patch: Partial<WizardDraftState>) => void;
  onBrainstormIdeas: () => void;
  onExpandIdea: () => void;
  onCancelAi: () => void;
}

const AUDIENCES = ['男频', '女频', '全年龄/不限'];
const PLATFORMS: TargetPlatform[] = ['qidian', 'fanqie', 'qimao', 'jjwxc', 'custom'];
const PERSPECTIVES: NarrativePerspective[] = [
  'third_limited',
  'first_person',
  'third_omniscient',
];

export function WizardStep1Idea({
  draft,
  busyLabel,
  onChange,
  onBrainstormIdeas,
  onExpandIdea,
  onCancelAi,
}: WizardStep1IdeaProps) {
  const [tagInput, setTagInput] = useState(draft.tags.join('，'));

  const handleTagBlur = () => {
    const parsed = tagInput
      .split(/[,，、\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    onChange({ tags: parsed });
  };

  return (
    <div className="wizard-step-body">
      <div className="wizard-section-card">
        <div className="wizard-section-head">
          <strong>1. 选择起点方式</strong>
          <span className="wizard-hint">哪怕只有一句模糊念头，也可以先让 AI 帮你延展出可立项的方案</span>
        </div>

        <div className="wizard-mode-tabs">
          <button
            type="button"
            className={`wizard-mode-tab ${draft.entryMode === 'no_idea' ? 'active' : ''}`}
            onClick={() => onChange({ entryMode: 'no_idea' })}
          >
            我还没想法（随机方向激发）
          </button>
          <button
            type="button"
            className={`wizard-mode-tab ${draft.entryMode === 'rough_idea' ? 'active' : ''}`}
            onClick={() => onChange({ entryMode: 'rough_idea' })}
          >
            我有一点想法（脑洞扩展）
          </button>
          <button
            type="button"
            className={`wizard-mode-tab ${draft.entryMode === 'full_idea' ? 'active' : ''}`}
            onClick={() => onChange({ entryMode: 'full_idea' })}
          >
            我已有清晰设定（直接进入）
          </button>
        </div>

        <div className="wizard-grid-3">
          <div className="form-field">
            <label>目标平台</label>
            <select
              className="text-input"
              value={draft.platform}
              onChange={(e) => onChange({ platform: e.target.value as TargetPlatform })}
            >
              {PLATFORMS.map((p) => (
                <option key={p} value={p}>
                  {PLATFORM_LABELS[p]}
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label>频道 / 读者定位</label>
            <div className="filter-pill-row">
              {AUDIENCES.map((aud) => (
                <button
                  key={aud}
                  type="button"
                  className={`filter-pill ${draft.audience === aud ? 'active' : ''}`}
                  onClick={() => onChange({ audience: aud })}
                >
                  {aud}
                </button>
              ))}
            </div>
          </div>

          <div className="form-field">
            <label>偏好阅读体验</label>
            <select
              className="text-input"
              value={draft.taste}
              onChange={(e) => onChange({ taste: e.target.value })}
            >
              {TASTE_PRESETS.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
        </div>

        {draft.platform === 'custom' && (
          <div className="form-field">
            <label>自定义平台 / 创作载体</label>
            <input
              type="text"
              className="text-input"
              value={draft.platformCustomName ?? ''}
              onChange={(e) => onChange({ platformCustomName: e.target.value })}
              placeholder="例如：实体出版 / 严肃文学 / 豆瓣阅读 / 轻小说 / 个人连载（不按传统网文套路写）"
            />
          </div>
        )}

        <div className="form-field">
          <label>主分类与题材标签</label>
          <div className="filter-pill-row">
            {CATEGORY_PRESETS.map((cat) => (
              <button
                key={cat}
                type="button"
                className={`filter-pill ${draft.category === cat ? 'active' : ''}`}
                onClick={() => onChange({ category: cat })}
              >
                {cat}
              </button>
            ))}
          </div>
          <div className="form-row-2" style={{ marginTop: 6 }}>
            <input
              type="text"
              className="text-input"
              value={draft.category}
              onChange={(e) => onChange({ category: e.target.value })}
              placeholder="自定义主分类"
            />
            <input
              type="text"
              className="text-input"
              value={tagInput}
              onChange={(e) => setTagInput(e.target.value)}
              onBlur={handleTagBlur}
              placeholder="补充标签（逗号分隔，如：诡异、器物修复、群像、智斗）"
            />
          </div>
        </div>

        {draft.entryMode === 'no_idea' && (
          <div className="wizard-ai-bar">
            {busyLabel ? (
              <button type="button" className="btn-danger-sm" onClick={onCancelAi}>
                <Square size={12} />
                <span>停止生成</span>
              </button>
            ) : (
              <button type="button" className="btn-primary" onClick={onBrainstormIdeas}>
                <Lightbulb size={14} />
                <span>生成 3 个差异化灵感方向</span>
              </button>
            )}
            <span className="wizard-hint">
              根据上方平台、频道、题材与体验偏好，生成 3 个有实质差异的开书构思
            </span>
          </div>
        )}

        {draft.ideaCandidates.length > 0 && draft.entryMode === 'no_idea' && (
          <div className="idea-candidate-grid">
            {draft.ideaCandidates.map((cand, idx) => {
              const selected = draft.ideaText.trim() === cand.ideaText.trim();
              return (
                <button
                  key={idx}
                  type="button"
                  className={`idea-candidate-card ${selected ? 'active' : ''}`}
                  onClick={() => onChange({ ideaText: cand.ideaText })}
                >
                  <div className="idea-candidate-head">
                    <strong>{cand.title || `方向 ${idx + 1}`}</strong>
                    {selected && <span className="role-tag role-default">已选中</span>}
                  </div>
                  <p className="idea-candidate-body">{cand.ideaText}</p>
                  {cand.readerHook && (
                    <div className="idea-candidate-hook">期待点：{cand.readerHook}</div>
                  )}
                </button>
              );
            })}
          </div>
        )}

        <div className="form-field">
          <div className="wizard-label-row">
            <label htmlFor="wizard-idea-text">
              {draft.entryMode === 'rough_idea'
                ? '输入 1~3 句零散脑洞（点击右侧可扩展为完整立项灵感）'
                : draft.entryMode === 'full_idea'
                  ? '粘贴你的完整开书构思稿'
                  : '选定或手改最终故事灵感（200 字左右）'}
            </label>
            {draft.entryMode === 'rough_idea' &&
              (busyLabel ? (
                <button type="button" className="btn-danger-sm" onClick={onCancelAi}>
                  <Square size={11} />
                  <span>停止</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-primary-sm"
                  disabled={!draft.ideaText.trim()}
                  onClick={onExpandIdea}
                >
                  <Sparkles size={12} />
                  <span>AI 扩展为完整灵感</span>
                </button>
              ))}
          </div>
          <AutoResizeTextarea
            id="wizard-idea-text"
            className="textarea-input"
            minRows={4}
            maxHeight={220}
            expandTitle="编辑故事灵感与构思"
            value={draft.ideaText}
            onChange={(e) => onChange({ ideaText: e.target.value })}
            placeholder="例如：穿越到诡异修仙界，主角是个落魄旧物修补匠，每修好一件带执念的残破器物，就能看见原主生前最后一段记忆并借来一次残存技艺，但代价是替原主了结一桩未了因果……"
          />
        </div>
      </div>

      <div className="wizard-section-card">
        <div className="wizard-section-head">
          <strong>2. 前置锁定文风锚点（视角 + 叙述口吻）</strong>
          <span className="wizard-hint">开书前敲定视角和腔调，第一章就不会写得像说明文或人称漂移</span>
        </div>

        <div className="form-field">
          <label>叙事视角</label>
          <div className="filter-pill-row">
            {PERSPECTIVES.map((p) => (
              <button
                key={p}
                type="button"
                className={`filter-pill ${draft.perspective === p ? 'active' : ''}`}
                onClick={() => onChange({ perspective: p })}
              >
                {PERSPECTIVE_LABELS[p]}
              </button>
            ))}
          </div>
        </div>

        <div className="form-field">
          <label>叙述口吻（Voice · 点选预设或自定义一句话）</label>
          <div className="voice-preset-grid">
            {VOICE_PRESETS.map((vp) => {
              const active = draft.voice.trim() === vp.desc;
              return (
                <button
                  key={vp.id}
                  type="button"
                  className={`voice-preset-card ${active ? 'active' : ''}`}
                  onClick={() => onChange({ voice: vp.desc })}
                >
                  <div className="voice-preset-title">{vp.label}</div>
                  <div className="voice-preset-sample">“{vp.sample}”</div>
                </button>
              );
            })}
          </div>
          <input
            type="text"
            className="text-input"
            style={{ marginTop: 8 }}
            value={draft.voice}
            onChange={(e) => onChange({ voice: e.target.value })}
            placeholder="自定义一句话口吻描述，例如：偏民国志怪感，句式短促克制，带一点黑色幽默"
          />
        </div>

        <div className="form-row-2">
          <div className="form-field">
            <label>初始规划章纲数量（第一卷开头）</label>
            <div className="filter-pill-row">
              {[6, 8, 10].map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  className={`filter-pill ${draft.initialChapterCount === cnt ? 'active' : ''}`}
                  onClick={() => onChange({ initialChapterCount: cnt })}
                >
                  前 {cnt} 章
                </button>
              ))}
            </div>
          </div>
          {busyLabel && (
            <div className="wizard-inline-status">
              <Loader2 size={13} className="spin" />
              <span>{busyLabel}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
