import { useState } from 'react';
import { Loader2, Plus, Send, Sparkles, Square, Trash2 } from 'lucide-react';
import {
  CHARACTER_ROLE_LABELS,
  RELATION_TYPE_LABELS,
  STORYLINE_STATUS_LABELS,
  STORYLINE_TYPE_LABELS,
  WORLD_CARD_CATEGORY_LABELS,
  type BibleCharacterRelation,
  type BibleRelationType,
  type CharacterCard,
  type CharacterRole,
  type Storyline,
  type StorylineStatus,
  type StorylineType,
  type WizardDraftState,
  type WorldCard,
  type WorldCardCategory,
} from '../../types/bookCreation';
import { AutoResizeTextarea } from '../AutoResizeTextarea';

export type BibleAdjustScope =
  | '全部设定'
  | '仅世界背景'
  | '仅核心体系'
  | '仅人物与关系'
  | '仅故事线';

interface WizardStep3BibleProps {
  draft: WizardDraftState;
  busyLabel: string | null;
  onChange: (patch: Partial<WizardDraftState>) => void;
  onGenerateBible: () => void;
  onAdjustBible: (scope: BibleAdjustScope, request: string) => void;
  onCancelAi: () => void;
}

const ADJUST_SCOPES: BibleAdjustScope[] = [
  '全部设定',
  '仅世界背景',
  '仅核心体系',
  '仅人物与关系',
  '仅故事线',
];

export function WizardStep3Bible({
  draft,
  busyLabel,
  onChange,
  onGenerateBible,
  onAdjustBible,
  onCancelAi,
}: WizardStep3BibleProps) {
  const [subTab, setSubTab] = useState<'characters' | 'world' | 'system' | 'storylines'>(
    'characters'
  );
  const [adjustScope, setAdjustScope] = useState<BibleAdjustScope>('仅人物与关系');
  const [adjustText, setAdjustText] = useState('');

  const hasBible =
    draft.characters.length > 0 ||
    draft.worldCards.length > 0 ||
    draft.storylines.length > 0;

  const updateChar = (id: string, patch: Partial<CharacterCard>) => {
    onChange({
      characters: draft.characters.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    });
  };

  const updateWorld = (id: string, patch: Partial<WorldCard>) => {
    onChange({
      worldCards: draft.worldCards.map((w) => (w.id === id ? { ...w, ...patch } : w)),
    });
  };

  const updateStoryline = (id: string, patch: Partial<Storyline>) => {
    onChange({
      storylines: draft.storylines.map((s) => (s.id === id ? { ...s, ...patch } : s)),
    });
  };

  const updateRelation = (id: string, patch: Partial<BibleCharacterRelation>) => {
    onChange({
      relations: draft.relations.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    });
  };

  return (
    <div className="wizard-step-body">
      <div className="wizard-action-banner">
        <div>
          <strong>基于已确认总纲，生成完整设定集（世界观 / 核心体系 / 人物腔调 / 故事线）</strong>
          <p className="wizard-hint">
            每位角色都会带「说话腔调（Voice）」，正文生成时按出场人物自动注入，保证对话不串味。
          </p>
        </div>
        {busyLabel ? (
          <button type="button" className="btn-danger-sm" onClick={onCancelAi}>
            <Square size={12} />
            <span>停止</span>
          </button>
        ) : (
          <button type="button" className="btn-primary" onClick={onGenerateBible}>
            <Sparkles size={14} />
            <span>{hasBible ? '重新生成整套设定' : '一键生成整套设定'}</span>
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

      <div className="wizard-mode-tabs">
        <button
          type="button"
          className={`wizard-mode-tab ${subTab === 'characters' ? 'active' : ''}`}
          onClick={() => setSubTab('characters')}
        >
          人物与关系（{draft.characters.length}）
        </button>
        <button
          type="button"
          className={`wizard-mode-tab ${subTab === 'world' ? 'active' : ''}`}
          onClick={() => setSubTab('world')}
        >
          世界背景卡（{draft.worldCards.length}）
        </button>
        <button
          type="button"
          className={`wizard-mode-tab ${subTab === 'system' ? 'active' : ''}`}
          onClick={() => setSubTab('system')}
        >
          核心体系
        </button>
        <button
          type="button"
          className={`wizard-mode-tab ${subTab === 'storylines' ? 'active' : ''}`}
          onClick={() => setSubTab('storylines')}
        >
          故事线（{draft.storylines.length}）
        </button>
      </div>

      {subTab === 'characters' && (
        <div className="wizard-section-card">
          <div className="wizard-section-head">
            <strong>主要人物卡（含说话腔调 Voice）</strong>
            <button
              type="button"
              className="btn-ghost-sm"
              onClick={() =>
                onChange({
                  characters: [
                    ...draft.characters,
                    {
                      id: `p-${Date.now().toString(36)}`,
                      name: '新角色',
                      aliases: [],
                      role: 'supporting',
                      gender: '',
                      age: '',
                      identity: '',
                      appearance: '',
                      personality: '',
                      background: '',
                      ability: '',
                      motivation: '',
                      voice: '',
                      keywords: [],
                    },
                  ],
                })
              }
            >
              <Plus size={12} /> 新增人物
            </button>
          </div>

          <div className="wizard-stack">
            {draft.characters.map((ch) => (
              <div key={ch.id} className="wizard-subcard">
                <div className="wizard-char-head">
                  <input
                    type="text"
                    className="text-input-sm"
                    value={ch.name}
                    onChange={(e) => updateChar(ch.id, { name: e.target.value })}
                    placeholder="角色姓名"
                  />
                  <select
                    className="text-input-sm"
                    value={ch.role}
                    onChange={(e) =>
                      updateChar(ch.id, { role: e.target.value as CharacterRole })
                    }
                  >
                    {(Object.keys(CHARACTER_ROLE_LABELS) as CharacterRole[]).map((r) => (
                      <option key={r} value={r}>
                        {CHARACTER_ROLE_LABELS[r]}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    className="text-input-sm"
                    value={ch.identity}
                    onChange={(e) => updateChar(ch.id, { identity: e.target.value })}
                    placeholder="身份定位"
                  />
                  <button
                    type="button"
                    className="icon-btn-xs"
                    title="删除人物"
                    onClick={() =>
                      onChange({
                        characters: draft.characters.filter((x) => x.id !== ch.id),
                        relations: draft.relations.filter(
                          (r) => r.fromId !== ch.id && r.toId !== ch.id
                        ),
                      })
                    }
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
                <div className="form-row-2">
                  <input
                    type="text"
                    className="text-input-sm"
                    value={ch.motivation}
                    onChange={(e) => updateChar(ch.id, { motivation: e.target.value })}
                    placeholder="核心动机（想得到或守住什么）"
                  />
                  <input
                    type="text"
                    className="text-input-sm"
                    value={ch.voice}
                    onChange={(e) => updateChar(ch.id, { voice: e.target.value })}
                    placeholder="说话腔调（口癖、句式与示范台词）"
                  />
                </div>
                <div className="form-row-2">
                  <AutoResizeTextarea
                    className="textarea-input-sm"
                    minRows={2}
                    maxHeight={140}
                    expandTitle={`编辑性格与外貌 · ${ch.name}`}
                    value={ch.personality}
                    onChange={(e) => updateChar(ch.id, { personality: e.target.value })}
                    placeholder="性格、外貌记忆点与处事习惯"
                  />
                  <AutoResizeTextarea
                    className="textarea-input-sm"
                    minRows={2}
                    maxHeight={140}
                    expandTitle={`编辑背景与能力 · ${ch.name}`}
                    value={ch.background}
                    onChange={(e) => updateChar(ch.id, { background: e.target.value })}
                    placeholder="背景经历与核心能力"
                  />
                </div>
              </div>
            ))}
          </div>

          {draft.characters.length >= 2 && (
            <div className="wizard-relations-box">
              <div className="wizard-section-head">
                <strong>人物关系（{draft.relations.length}）</strong>
                <button
                  type="button"
                  className="btn-ghost-sm"
                  onClick={() =>
                    onChange({
                      relations: [
                        ...draft.relations,
                        {
                          id: `r-${Date.now().toString(36)}`,
                          fromId: draft.characters[0].id,
                          toId: draft.characters[1].id,
                          relationType: 'friend',
                          label: '',
                        },
                      ],
                    })
                  }
                >
                  <Plus size={12} /> 添加关系
                </button>
              </div>
              {draft.relations.map((rel) => (
                <div key={rel.id} className="wizard-rel-row">
                  <select
                    className="text-input-sm"
                    value={rel.fromId}
                    onChange={(e) => updateRelation(rel.id, { fromId: e.target.value })}
                  >
                    {draft.characters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <select
                    className="text-input-sm"
                    value={rel.relationType}
                    onChange={(e) =>
                      updateRelation(rel.id, {
                        relationType: e.target.value as BibleRelationType,
                      })
                    }
                  >
                    {(Object.keys(RELATION_TYPE_LABELS) as BibleRelationType[]).map((t) => (
                      <option key={t} value={t}>
                        {RELATION_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                  <select
                    className="text-input-sm"
                    value={rel.toId}
                    onChange={(e) => updateRelation(rel.id, { toId: e.target.value })}
                  >
                    {draft.characters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    className="text-input-sm"
                    value={rel.label}
                    onChange={(e) => updateRelation(rel.id, { label: e.target.value })}
                    placeholder="关系与矛盾点"
                  />
                  <button
                    type="button"
                    className="icon-btn-xs"
                    onClick={() =>
                      onChange({
                        relations: draft.relations.filter((r) => r.id !== rel.id),
                      })
                    }
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === 'world' && (
        <div className="wizard-section-card">
          <div className="wizard-section-head">
            <strong>世界背景卡（{draft.worldCards.length} 张）</strong>
            <button
              type="button"
              className="btn-ghost-sm"
              onClick={() =>
                onChange({
                  worldCards: [
                    ...draft.worldCards,
                    {
                      id: `w-${Date.now().toString(36)}`,
                      category: 'location',
                      title: '新世界设定',
                      content: '',
                      bullets: [],
                      tags: [],
                    },
                  ],
                })
              }
            >
              <Plus size={12} /> 新增卡片
            </button>
          </div>
          <div className="wizard-stack">
            {draft.worldCards.map((w) => (
              <div key={w.id} className="wizard-subcard">
                <div className="form-row-2">
                  <input
                    type="text"
                    className="text-input-sm"
                    value={w.title}
                    onChange={(e) => updateWorld(w.id, { title: e.target.value })}
                    placeholder="卡片标题"
                  />
                  <div className="wizard-vol-meta">
                    <select
                      className="text-input-sm"
                      value={w.category}
                      onChange={(e) =>
                        updateWorld(w.id, {
                          category: e.target.value as WorldCardCategory,
                        })
                      }
                    >
                      {(Object.keys(WORLD_CARD_CATEGORY_LABELS) as WorldCardCategory[]).map(
                        (cat) => (
                          <option key={cat} value={cat}>
                            {WORLD_CARD_CATEGORY_LABELS[cat]}
                          </option>
                        )
                      )}
                    </select>
                    <button
                      type="button"
                      className="icon-btn-xs"
                      onClick={() =>
                        onChange({
                          worldCards: draft.worldCards.filter((x) => x.id !== w.id),
                        })
                      }
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
                <AutoResizeTextarea
                  className="textarea-input-sm"
                  minRows={2}
                  maxHeight={160}
                  expandTitle={`编辑世界观 · ${w.title}`}
                  value={w.content}
                  onChange={(e) => updateWorld(w.id, { content: e.target.value })}
                  placeholder="详细说明"
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'system' && (
        <div className="wizard-section-card">
          <div className="wizard-section-head">
            <strong>核心体系（成长境界 / 能力机制 / 世界规则 / 核心资源）</strong>
            <span className="wizard-hint">题材无需超凡境界时可自由留空或改写为职场/权谋/悬疑规则</span>
          </div>

          <div className="wizard-stack">
            <div className="wizard-subcard">
              <strong>成长 / 境界体系</strong>
              <AutoResizeTextarea
                className="textarea-input-sm"
                minRows={2}
                maxHeight={140}
                expandTitle="编辑成长 / 境界体系"
                value={draft.coreSystem.cultivation?.intro ?? ''}
                onChange={(e) =>
                  onChange({
                    coreSystem: {
                      ...draft.coreSystem,
                      cultivation: {
                        intro: e.target.value,
                        realms: draft.coreSystem.cultivation?.realms ?? [],
                        more: draft.coreSystem.cultivation?.more,
                      },
                    },
                  })
                }
                placeholder="总体进阶逻辑说明"
              />
              {(draft.coreSystem.cultivation?.realms ?? []).length > 0 && (
                <div className="system-realm-list">
                  {(draft.coreSystem.cultivation?.realms ?? []).map((rm, idx) => (
                    <span key={idx} className="flow-hook-chip">
                      {rm.name}：{rm.desc}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="wizard-subcard">
              <strong>世界机制 / 金手指边界</strong>
              <AutoResizeTextarea
                className="textarea-input-sm"
                minRows={2}
                maxHeight={140}
                expandTitle="编辑世界机制 / 金手指边界"
                value={draft.coreSystem.mechanics?.intro ?? ''}
                onChange={(e) =>
                  onChange({
                    coreSystem: {
                      ...draft.coreSystem,
                      mechanics: {
                        intro: e.target.value,
                        items: draft.coreSystem.mechanics?.items ?? [],
                      },
                    },
                  })
                }
                placeholder="核心机制、限制条件与使用代价"
              />
              {(draft.coreSystem.mechanics?.items ?? []).length > 0 && (
                <div className="system-realm-list">
                  {(draft.coreSystem.mechanics?.items ?? []).map((it, idx) => (
                    <span key={idx} className="flow-hook-chip">
                      {it.title}：{it.desc}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="wizard-subcard">
              <strong>稀缺资源与争夺点</strong>
              <AutoResizeTextarea
                className="textarea-input-sm"
                minRows={2}
                maxHeight={140}
                expandTitle="编辑稀缺资源与争夺点"
                value={draft.coreSystem.resources?.intro ?? ''}
                onChange={(e) =>
                  onChange({
                    coreSystem: {
                      ...draft.coreSystem,
                      resources: {
                        intro: e.target.value,
                        items: draft.coreSystem.resources?.items ?? [],
                      },
                    },
                  })
                }
                placeholder="核心货币、稀缺资源或各方博弈筹码"
              />
              {(draft.coreSystem.resources?.items ?? []).length > 0 && (
                <div className="system-realm-list">
                  {(draft.coreSystem.resources?.items ?? []).map((it, idx) => (
                    <span key={idx} className="flow-hook-chip">
                      {it.title}：{it.desc}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {subTab === 'storylines' && (
        <div className="wizard-section-card">
          <div className="wizard-section-head">
            <strong>故事线（{draft.storylines.length} 条）</strong>
            <button
              type="button"
              className="btn-ghost-sm"
              onClick={() =>
                onChange({
                  storylines: [
                    ...draft.storylines,
                    {
                      id: `s-${Date.now().toString(36)}`,
                      title: '新故事线',
                      lineType: 'branch',
                      status: 'active',
                      importance: 3,
                      goal: '',
                      conflict: '',
                      summary: '',
                      keyEvent: '',
                    },
                  ],
                })
              }
            >
              <Plus size={12} /> 新增故事线
            </button>
          </div>
          <div className="wizard-stack">
            {draft.storylines.map((sl) => (
              <div key={sl.id} className="wizard-subcard">
                <div className="wizard-char-head">
                  <input
                    type="text"
                    className="text-input-sm"
                    value={sl.title}
                    onChange={(e) => updateStoryline(sl.id, { title: e.target.value })}
                    placeholder="故事线名"
                  />
                  <select
                    className="text-input-sm"
                    value={sl.lineType}
                    onChange={(e) =>
                      updateStoryline(sl.id, { lineType: e.target.value as StorylineType })
                    }
                  >
                    {(Object.keys(STORYLINE_TYPE_LABELS) as StorylineType[]).map((t) => (
                      <option key={t} value={t}>
                        {STORYLINE_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                  <select
                    className="text-input-sm"
                    value={sl.status}
                    onChange={(e) =>
                      updateStoryline(sl.id, { status: e.target.value as StorylineStatus })
                    }
                  >
                    {(Object.keys(STORYLINE_STATUS_LABELS) as StorylineStatus[]).map((st) => (
                      <option key={st} value={st}>
                        {STORYLINE_STATUS_LABELS[st]}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="icon-btn-xs"
                    onClick={() =>
                      onChange({
                        storylines: draft.storylines.filter((x) => x.id !== sl.id),
                      })
                    }
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
                <div className="form-row-2">
                  <input
                    type="text"
                    className="text-input-sm"
                    value={sl.goal}
                    onChange={(e) => updateStoryline(sl.id, { goal: e.target.value })}
                    placeholder="目标"
                  />
                  <input
                    type="text"
                    className="text-input-sm"
                    value={sl.conflict}
                    onChange={(e) => updateStoryline(sl.id, { conflict: e.target.value })}
                    placeholder="核心阻力"
                  />
                </div>
                <AutoResizeTextarea
                  className="textarea-input-sm"
                  minRows={2}
                  maxHeight={140}
                  expandTitle={`编辑故事线 · ${sl.title}`}
                  value={sl.summary}
                  onChange={(e) => updateStoryline(sl.id, { summary: e.target.value })}
                  placeholder="概述与关键转折事件"
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {hasBible && (
        <div className="wizard-adjust-bar">
          <select
            className="text-input-sm wizard-adjust-scope"
            value={adjustScope}
            onChange={(e) => setAdjustScope(e.target.value as BibleAdjustScope)}
          >
            {ADJUST_SCOPES.map((sc) => (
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
            placeholder="例如：把反派改成主角同门师兄，说话更温和但城府深，其余人物不变…"
          />
          <button
            type="button"
            className="btn-primary-sm"
            disabled={Boolean(busyLabel) || !adjustText.trim()}
            onClick={() => {
              onAdjustBible(adjustScope, adjustText.trim());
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
