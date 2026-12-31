import { useState } from 'react';
import {
  Check,
  Loader2,
  Plus,
  RefreshCw,
  Send,
  Sparkles,
  Square,
  Trash2,
  Wand2,
} from 'lucide-react';
import type { VolumePlan, WizardDraftState } from '../../types/bookCreation';
import { AutoResizeTextarea } from '../AutoResizeTextarea';

export type OutlineAdjustScope =
  | '全部总纲'
  | '仅书名与简介'
  | '仅分卷与阶段规划'
  | '仅前序章纲';

interface WizardStep2OutlineProps {
  draft: WizardDraftState;
  busyLabel: string | null;
  onChange: (patch: Partial<WizardDraftState>) => void;
  onGenerateOutline: () => void;
  onRegenerateTitles: () => void;
  onGenerateIntro: () => void;
  onPolishIntro: () => void;
  onAdjustOutline: (scope: OutlineAdjustScope, request: string) => void;
  onCancelAi: () => void;
}

const SCOPES: OutlineAdjustScope[] = [
  '全部总纲',
  '仅书名与简介',
  '仅分卷与阶段规划',
  '仅前序章纲',
];

export function WizardStep2Outline({
  draft,
  busyLabel,
  onChange,
  onGenerateOutline,
  onRegenerateTitles,
  onGenerateIntro,
  onPolishIntro,
  onAdjustOutline,
  onCancelAi,
}: WizardStep2OutlineProps) {
  const [adjustScope, setAdjustScope] = useState<OutlineAdjustScope>('仅分卷与阶段规划');
  const [adjustText, setAdjustText] = useState('');

  const hasOutline = draft.volumes.length > 0 || draft.titleOptions.length > 0;

  const updateVolume = (volId: string, patch: Partial<VolumePlan>) => {
    onChange({
      volumes: draft.volumes.map((v) => (v.id === volId ? { ...v, ...patch } : v)),
    });
  };

  const updateChapter = (chId: string, patch: { title?: string; summary?: string }) => {
    onChange({
      initialChapters: draft.initialChapters.map((c) =>
        c.id === chId ? { ...c, ...patch } : c
      ),
    });
  };

  const handleAddChapter = () => {
    const firstVol = draft.volumes[0];
    const nextNo =
      draft.initialChapters.reduce((m, c) => Math.max(m, c.chapterNo), 0) + 1;
    onChange({
      initialChapters: [
        ...draft.initialChapters,
        {
          id: `c-${Date.now().toString(36)}`,
          volumeId: firstVol?.id ?? 'v1',
          stageId: firstVol?.stages[0]?.id,
          chapterNo: nextNo,
          title: `新章 ${nextNo}`,
          summary: '',
        },
      ],
    });
  };

  return (
    <div className="wizard-step-body">
      <div className="wizard-action-banner">
        <div>
          <strong>生成立项总纲、分卷阶段与前 {draft.initialChapterCount} 章章纲</strong>
          <p className="wizard-hint">
            所有生成项均为可编辑候选，支持直接手改，或用底部定向调整条只改某一块。
          </p>
        </div>
        {busyLabel ? (
          <button type="button" className="btn-danger-sm" onClick={onCancelAi}>
            <Square size={12} />
            <span>停止</span>
          </button>
        ) : (
          <button type="button" className="btn-primary" onClick={onGenerateOutline}>
            <Sparkles size={14} />
            <span>{hasOutline ? '重新生成整套总纲' : '一键生成总纲与前序章纲'}</span>
          </button>
        )}
      </div>

      {busyLabel && (
        <div className="analysis-progress-box">
          <div className="analysis-progress-head">
            <Loader2 size={13} className="spin" />
            <span>{busyLabel}</span>
          </div>
        </div>
      )}

      {/* Titles & Intro */}
      <div className="wizard-section-card">
        <div className="wizard-section-head">
          <strong>书名候选与作品简介</strong>
          <div className="wizard-inline-actions">
            <button
              type="button"
              className="btn-ghost-sm"
              disabled={Boolean(busyLabel)}
              onClick={onRegenerateTitles}
            >
              <RefreshCw size={12} />
              <span>再换一批书名</span>
            </button>
            <button
              type="button"
              className="btn-ghost-sm"
              disabled={Boolean(busyLabel)}
              onClick={onGenerateIntro}
            >
              <Sparkles size={12} />
              <span>重写简介</span>
            </button>
            <button
              type="button"
              className="btn-ghost-sm"
              disabled={Boolean(busyLabel) || !draft.intro.trim()}
              onClick={onPolishIntro}
            >
              <Wand2 size={12} />
              <span>主编润色</span>
            </button>
          </div>
        </div>

        <div className="title-options-grid">
          {draft.titleOptions.map((opt) => {
            const active = opt.id === draft.selectedTitleId;
            return (
              <div
                key={opt.id}
                className={`title-option-card ${active ? 'active' : ''}`}
                onClick={() => onChange({ selectedTitleId: opt.id })}
              >
                <div className="title-option-top">
                  <input
                    type="text"
                    className="title-inline-input"
                    value={opt.name}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) =>
                      onChange({
                        titleOptions: draft.titleOptions.map((x) =>
                          x.id === opt.id ? { ...x, name: e.target.value } : x
                        ),
                      })
                    }
                  />
                  {active && <Check size={14} className="pinned-icon" />}
                </div>
                {opt.direction && <span className="role-tag role-default">{opt.direction}</span>}
                {opt.reason && <p className="title-option-reason">{opt.reason}</p>}
              </div>
            );
          })}
          {draft.titleOptions.length === 0 && (
            <button
              type="button"
              className="btn-secondary-sm"
              onClick={() =>
                onChange({
                  titleOptions: [
                    { id: 't1', name: '未命名新书', direction: '手动命名', reason: '' },
                  ],
                  selectedTitleId: 't1',
                })
              }
            >
              <Plus size={12} /> 手动填写书名
            </button>
          )}
        </div>

        <div className="form-field" style={{ marginTop: 10 }}>
          <label>作品简介（150~300 字）</label>
          <AutoResizeTextarea
            className="textarea-input"
            minRows={4}
            maxHeight={200}
            expandTitle="编辑作品简介"
            value={draft.intro}
            onChange={(e) => onChange({ intro: e.target.value })}
            placeholder="点击上方一键生成总纲，或手动输入面向读者的黄金三段式简介…"
          />
        </div>

        <div className="form-row-2">
          <div className="form-field">
            <label>全书核心钩子（Story Hook）</label>
            <AutoResizeTextarea
              className="textarea-input"
              minRows={2}
              maxHeight={140}
              expandTitle="编辑全书核心钩子"
              value={draft.storyHook}
              onChange={(e) => onChange({ storyHook: e.target.value })}
              placeholder="贯穿全书的核心悬念或主角终极驱动力"
            />
          </div>
          <div className="form-field">
            <label>世界观要点（每行一条）</label>
            <AutoResizeTextarea
              className="textarea-input"
              minRows={2}
              maxHeight={160}
              expandTitle="编辑世界观要点（每行一条）"
              value={draft.worldItems.join('\n')}
              onChange={(e) =>
                onChange({
                  worldItems: e.target.value
                    .split('\n')
                    .map((s) => s.trim())
                    .filter(Boolean),
                })
              }
              placeholder="每行写一条核心世界观规则"
            />
          </div>
        </div>

        <div className="form-field">
          <label>本书硬规则（写作与冲突核对底线，每行一条）</label>
          <AutoResizeTextarea
            className="textarea-input"
            minRows={2}
            maxHeight={140}
            expandTitle="编辑本书硬规则（每行一条）"
            value={draft.hardRules.join('\n')}
            onChange={(e) =>
              onChange({
                hardRules: e.target.value
                  .split('\n')
                  .map((s) => s.trim())
                  .filter(Boolean),
              })
            }
            placeholder="例如：绝不出现系统面板弹窗；每次使用旧物技艺必付真实记忆代价"
          />
        </div>
      </div>

      {/* Volumes & Stages */}
      <div className="wizard-section-card">
        <div className="wizard-section-head">
          <strong>分卷与阶段边界规划（{draft.volumes.length} 卷）</strong>
          <button
            type="button"
            className="btn-ghost-sm"
            onClick={() =>
              onChange({
                volumes: [
                  ...draft.volumes,
                  {
                    id: `v-${Date.now().toString(36)}`,
                    order: draft.volumes.length,
                    title: `第${draft.volumes.length + 1}卷`,
                    summary: '',
                    chapterCount: 30,
                    chapterCountMode: 'dynamic',
                    chapterRange: { min: 24, max: 40 },
                    stages: [],
                  },
                ],
              })
            }
          >
            <Plus size={12} /> 新增一卷
          </button>
        </div>

        <div className="wizard-stack">
          {draft.volumes.map((vol, vIdx) => (
            <div key={vol.id} className="wizard-subcard">
              <div className="form-row-2">
                <input
                  type="text"
                  className="text-input-sm"
                  value={vol.title}
                  onChange={(e) => updateVolume(vol.id, { title: e.target.value })}
                  placeholder={`第 ${vIdx + 1} 卷名`}
                />
                <div className="wizard-vol-meta">
                  <span className="wizard-hint">
                    预计 {vol.chapterRange ? `${vol.chapterRange.min}~${vol.chapterRange.max}` : vol.chapterCount} 章
                  </span>
                  {draft.volumes.length > 1 && (
                    <button
                      type="button"
                      className="icon-btn-xs"
                      title="删除此卷"
                      onClick={() =>
                        onChange({
                          volumes: draft.volumes.filter((v) => v.id !== vol.id),
                        })
                      }
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              </div>
              <AutoResizeTextarea
                className="textarea-input-sm"
                minRows={2}
                maxHeight={140}
                expandTitle={`编辑卷纲 · ${vol.title}`}
                value={vol.summary}
                onChange={(e) => updateVolume(vol.id, { summary: e.target.value })}
                placeholder="本卷主线、核心冲突与卷末高潮"
              />
              {vol.stages.length > 0 && (
                <div className="stage-list">
                  {vol.stages.map((st) => (
                    <div key={st.id} className="stage-pill-card">
                      <div className="stage-pill-head">
                        <strong>{st.title}</strong>
                        <span className="wizard-hint">{st.goal}</span>
                      </div>
                      <div className="stage-pill-grid">
                        <span>起点 → 终点：{st.startState} → {st.endState}</span>
                        {st.mustHappen.length > 0 && (
                          <span className="stage-must">必发生：{st.mustHappen.join('；')}</span>
                        )}
                        {st.forbidden.length > 0 && (
                          <span className="stage-forbid">严禁提前：{st.forbidden.join('；')}</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Initial Chapters */}
      <div className="wizard-section-card">
        <div className="wizard-section-head">
          <strong>第一卷初始章纲（{draft.initialChapters.length} 章）</strong>
          <button type="button" className="btn-ghost-sm" onClick={handleAddChapter}>
            <Plus size={12} /> 追加一章
          </button>
        </div>

        <div className="wizard-chapter-grid">
          {draft.initialChapters.map((ch) => (
            <div key={ch.id} className="wizard-chapter-card">
              <div className="wizard-chapter-head">
                <span className="beat-num-badge">第 {ch.chapterNo} 章</span>
                <input
                  type="text"
                  className="text-input-sm"
                  value={ch.title}
                  onChange={(e) => updateChapter(ch.id, { title: e.target.value })}
                  placeholder="章名（不含第几章）"
                />
                <button
                  type="button"
                  className="icon-btn-xs"
                  title="删除章纲"
                  onClick={() =>
                    onChange({
                      initialChapters: draft.initialChapters.filter((x) => x.id !== ch.id),
                    })
                  }
                >
                  <Trash2 size={12} />
                </button>
              </div>
              <AutoResizeTextarea
                className="textarea-input-sm"
                minRows={3}
                maxHeight={160}
                expandTitle={`编辑第 ${ch.chapterNo} 章章纲`}
                value={ch.summary}
                onChange={(e) => updateChapter(ch.id, { summary: e.target.value })}
                placeholder="80~160 字纯事件章纲：发生什么、冲突结果、章末落点"
              />
            </div>
          ))}
        </div>
      </div>

      {/* Scoped Adjust Bar */}
      {hasOutline && (
        <div className="wizard-adjust-bar">
          <select
            className="text-input-sm wizard-adjust-scope"
            value={adjustScope}
            onChange={(e) => setAdjustScope(e.target.value as OutlineAdjustScope)}
          >
            {SCOPES.map((sc) => (
              <option key={sc} value={sc}>
                {sc}
              </option>
            ))}
          </select>
          <input
            type="text"
            className="text-input-sm wizard-adjust-input"
            value={adjustText}
            onChange={(e) => setAdjustText(e.target.value)}
            placeholder="例如：第一卷节奏加快，把主角卷入主案提前到第 4 章，其他不变…"
          />
          <button
            type="button"
            className="btn-primary-sm"
            disabled={Boolean(busyLabel) || !adjustText.trim()}
            onClick={() => {
              onAdjustOutline(adjustScope, adjustText.trim());
              setAdjustText('');
            }}
          >
            <Send size={12} />
            <span>定向调整</span>
          </button>
        </div>
      )}
    </div>
  );
}
