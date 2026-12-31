import { useMemo, useState } from 'react';
import {
  Activity,
  Briefcase,
  Check,
  Database,
  Edit3,
  Loader2,
  MapPin,
  Maximize2,
  Plus,
  Search,
  Sparkles,
  Square,
  Target,
  Trash2,
} from 'lucide-react';
import type { CharacterStateMilestone, ProjectData } from '../types/models';
import { AutoResizeTextarea } from './AutoResizeTextarea';
import { getRagIndexStats, searchLocalKnowledgeBase } from '../utils/localRag';

interface StateTimelinePanelProps {
  project: ProjectData;
  expanded?: boolean;
  generating: boolean;
  stage: string;
  errorMsg: string | null;
  onGenerateTimeline: () => void;
  onStopGenerate: () => void;
  onUpdateTimeline: (next: CharacterStateMilestone[]) => void;
  onSelectChapter: (chapterId: string) => void;
  onShowToast: (msg: string) => void;
  onRequestExpand?: () => void;
}

export function StateTimelinePanel({
  project,
  expanded = false,
  generating,
  stage,
  errorMsg,
  onGenerateTimeline,
  onStopGenerate,
  onUpdateTimeline,
  onSelectChapter,
  onShowToast,
  onRequestExpand,
}: StateTimelinePanelProps) {
  const [mode, setMode] = useState<'timeline' | 'rag'>('timeline');
  const [selectedChar, setSelectedChar] = useState<string>('ALL');
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Manual add form
  const [draftName, setDraftName] = useState('');
  const [draftRange, setDraftRange] = useState('');
  const [draftLoc, setDraftLoc] = useState('');
  const [draftStatus, setDraftStatus] = useState('');
  const [draftInv, setDraftInv] = useState('');
  const [draftGoal, setDraftGoal] = useState('');

  // Local RAG manual query
  const [ragQuery, setRagQuery] = useState('');

  const timeline = useMemo(
    () =>
      [...(project.stateTimeline ?? [])].sort((a, b) => {
        const diff = (b.chapterNum ?? 0) - (a.chapterNum ?? 0);
        if (diff !== 0) return diff;
        return a.characterName.localeCompare(b.characterName, 'zh-CN');
      }),
    [project.stateTimeline]
  );

  const characterNames = useMemo(() => {
    const counts = new Map<string, number>();
    for (const m of timeline) {
      counts.set(m.characterName, (counts.get(m.characterName) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name]) => name);
  }, [timeline]);

  const filteredTimeline = useMemo(
    () =>
      selectedChar === 'ALL'
        ? timeline
        : timeline.filter((m) => m.characterName === selectedChar),
    [timeline, selectedChar]
  );

  // Latest snapshot per character for quick reference
  const latestPerChar = useMemo(() => {
    const map = new Map<string, CharacterStateMilestone>();
    for (const m of timeline) {
      if (!map.has(m.characterName)) {
        map.set(m.characterName, m);
      }
    }
    return map;
  }, [timeline]);

  const ragStats = useMemo(
    () => (mode === 'rag' ? getRagIndexStats(project) : null),
    [project, mode]
  );

  const ragHits = useMemo(() => {
    if (mode !== 'rag' || ragQuery.trim().length < 2) return [];
    return searchLocalKnowledgeBase(project, ragQuery, { topK: 8 });
  }, [project, mode, ragQuery]);

  const handleAddManual = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftName.trim() || !draftStatus.trim()) return;
    const now = new Date().toISOString();
    const nums = Array.from(draftRange.matchAll(/\d+/g)).map((m) => Number(m[0]));
    const entry: CharacterStateMilestone = {
      id: `state-${Date.now().toString(36)}`,
      characterName: draftName.trim(),
      chapterRange: draftRange.trim() || '当前阶段',
      chapterNum: nums[nums.length - 1],
      location: draftLoc.trim() || undefined,
      status: draftStatus.trim(),
      inventory: draftInv.trim() || undefined,
      goalOrMental: draftGoal.trim() || undefined,
      updatedAt: now,
    };
    onUpdateTimeline([entry, ...timeline]);
    setDraftName('');
    setDraftRange('');
    setDraftLoc('');
    setDraftStatus('');
    setDraftInv('');
    setDraftGoal('');
    setAdding(false);
    onShowToast(`已记录「${entry.characterName}」的状态节点`);
  };

  const handleUpdateItem = (id: string, patch: Partial<CharacterStateMilestone>) => {
    const now = new Date().toISOString();
    onUpdateTimeline(
      timeline.map((m) => (m.id === id ? { ...m, ...patch, updatedAt: now } : m))
    );
  };

  const handleDeleteItem = (id: string) => {
    onUpdateTimeline(timeline.filter((m) => m.id !== id));
    if (editingId === id) setEditingId(null);
  };

  return (
    <div className={`state-timeline-panel ${expanded ? 'state-timeline-expanded' : ''}`}>
      <div className="progression-mode-row">
        <button
          type="button"
          className={`prog-btn ${mode === 'timeline' ? 'active' : ''}`}
          onClick={() => setMode('timeline')}
        >
          <Activity size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} />
          角色状态时间轴 ({timeline.length})
        </button>
        <button
          type="button"
          className={`prog-btn ${mode === 'rag' ? 'active' : ''}`}
          onClick={() => setMode('rag')}
        >
          <Database size={12} style={{ verticalAlign: '-2px', marginRight: 4 }} />
          本地知识库检索
        </button>
      </div>

      {mode === 'timeline' ? (
        <>
          <div className="plot-flow-topbar">
            <div className="plot-flow-summary">
              <Activity size={13} />
              <span>已追踪 {characterNames.length} 人状态演变</span>
            </div>
            <div className="plot-flow-top-actions">
              {generating ? (
                <button
                  type="button"
                  className="btn-danger-sm"
                  onClick={onStopGenerate}
                >
                  <Square size={11} />
                  <span>停止</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="btn-primary-sm"
                  onClick={onGenerateTimeline}
                  title="结合最新章节自动提炼/更新核心角色的位置、伤势、物品与目标（支持后台运行）"
                >
                  <Sparkles size={12} />
                  <span>{timeline.length > 0 ? 'AI 更新状态轴' : 'AI 提炼状态轴'}</span>
                </button>
              )}
              <button
                type="button"
                className="btn-ghost-sm"
                onClick={() => setAdding((v) => !v)}
                title="手动添加状态节点"
              >
                <Plus size={12} />
              </button>
              {!expanded && onRequestExpand && (
                <button
                  type="button"
                  className="btn-ghost-sm"
                  onClick={onRequestExpand}
                  title="大屏查看与编辑角色状态时间轴"
                >
                  <Maximize2 size={12} />
                </button>
              )}
            </div>
          </div>

          {generating && (
            <div className="analysis-progress-box">
              <div className="analysis-progress-head">
                <Loader2 size={13} className="spin" />
                <span>{stage || '正在提炼角色状态时间轴…'}</span>
              </div>
            </div>
          )}

          {errorMsg && <div className="inline-error">{errorMsg}</div>}

          {adding && (
            <form className="lore-form" onSubmit={handleAddManual}>
              <div className="flow-form-row">
                <input
                  type="text"
                  className="text-input-sm"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  placeholder="角色名（如：赵崇明）"
                />
                <input
                  type="text"
                  className="text-input-sm flow-range-input"
                  value={draftRange}
                  onChange={(e) => setDraftRange(e.target.value)}
                  placeholder="第 48 章"
                />
              </div>
              <input
                type="text"
                className="text-input-sm"
                value={draftLoc}
                onChange={(e) => setDraftLoc(e.target.value)}
                placeholder="所在地点（如：扬州官道）"
              />
              <AutoResizeTextarea
                className="textarea-input-sm"
                minRows={2}
                maxHeight={160}
                expandTitle="编辑角色状态描述"
                value={draftStatus}
                onChange={(e) => setDraftStatus(e.target.value)}
                placeholder="当前状态（身份/官职/境界/伤势/处境）…"
              />
              <input
                type="text"
                className="text-input-sm"
                value={draftInv}
                onChange={(e) => setDraftInv(e.target.value)}
                placeholder="持有关键物品/证据/资产（可选）"
              />
              <input
                type="text"
                className="text-input-sm"
                value={draftGoal}
                onChange={(e) => setDraftGoal(e.target.value)}
                placeholder="当前行动目标或心理状态（可选）"
              />
              <div className="ref-add-actions">
                <button type="button" className="btn-ghost-sm" onClick={() => setAdding(false)}>
                  取消
                </button>
                <button type="submit" className="btn-primary-sm">
                  保存状态
                </button>
              </div>
            </form>
          )}

          {characterNames.length > 0 && (
            <div className="filter-pill-row">
              <button
                type="button"
                className={`filter-pill ${selectedChar === 'ALL' ? 'active' : ''}`}
                onClick={() => setSelectedChar('ALL')}
              >
                全部 ({timeline.length})
              </button>
              {characterNames.map((name) => (
                <button
                  key={name}
                  type="button"
                  className={`filter-pill ${selectedChar === name ? 'active' : ''}`}
                  onClick={() => setSelectedChar(name)}
                >
                  {name}
                </button>
              ))}
            </div>
          )}

          {selectedChar !== 'ALL' && latestPerChar.get(selectedChar) && (
            <div className="rel-focus-card">
              <strong>
                {selectedChar} · 最新状态快照（{latestPerChar.get(selectedChar)?.chapterRange}）
              </strong>
              <p>
                {latestPerChar.get(selectedChar)?.location
                  ? `📍 ${latestPerChar.get(selectedChar)?.location} ｜ `
                  : ''}
                {latestPerChar.get(selectedChar)?.status}
              </p>
              {latestPerChar.get(selectedChar)?.inventory && (
                <p>🎒 持有：{latestPerChar.get(selectedChar)?.inventory}</p>
              )}
            </div>
          )}

          {filteredTimeline.length === 0 ? (
            <div className="empty-box">
              <Activity size={22} />
              <p>尚未建立角色状态时间轴</p>
              <span>
                点击上方「AI 提炼状态轴」，系统会自动追踪核心人物在不同章节的位置、伤势、境界、持有物品与行动目标，并在续写时自动注入防吃设定。
              </span>
              <button
                type="button"
                className="btn-primary-sm"
                disabled={generating}
                onClick={onGenerateTimeline}
              >
                <Sparkles size={12} />
                <span>一键提炼角色状态时间轴</span>
              </button>
            </div>
          ) : (
            <div className="state-timeline-list">
              {filteredTimeline.map((item) => {
                const isEditing = editingId === item.id;
                return (
                  <div key={item.id} className="state-card">
                    {isEditing ? (
                      <>
                        <div className="flow-form-row">
                          <input
                            type="text"
                            className="text-input-sm"
                            value={item.characterName}
                            onChange={(e) =>
                              handleUpdateItem(item.id, { characterName: e.target.value })
                            }
                          />
                          <input
                            type="text"
                            className="text-input-sm flow-range-input"
                            value={item.chapterRange}
                            onChange={(e) =>
                              handleUpdateItem(item.id, { chapterRange: e.target.value })
                            }
                          />
                        </div>
                        <input
                          type="text"
                          className="text-input-sm"
                          value={item.location ?? ''}
                          onChange={(e) =>
                            handleUpdateItem(item.id, { location: e.target.value })
                          }
                          placeholder="所在地点"
                        />
                        <AutoResizeTextarea
                          className="textarea-input-sm"
                          minRows={2}
                          maxHeight={160}
                          expandTitle={`编辑状态 · ${item.characterName}`}
                          value={item.status}
                          onChange={(e) => handleUpdateItem(item.id, { status: e.target.value })}
                        />
                        <input
                          type="text"
                          className="text-input-sm"
                          value={item.inventory ?? ''}
                          onChange={(e) =>
                            handleUpdateItem(item.id, { inventory: e.target.value })
                          }
                          placeholder="持有物品/证据"
                        />
                        <input
                          type="text"
                          className="text-input-sm"
                          value={item.goalOrMental ?? ''}
                          onChange={(e) =>
                            handleUpdateItem(item.id, { goalOrMental: e.target.value })
                          }
                          placeholder="目标/心理"
                        />
                        <div className="flow-card-actions">
                          <button
                            type="button"
                            className="btn-primary-sm"
                            onClick={() => setEditingId(null)}
                          >
                            <Check size={11} />
                            <span>完成</span>
                          </button>
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="flow-card-head">
                          <div className="flow-card-title-group">
                            <span className="flow-range-badge">{item.chapterRange}</span>
                            <strong className="flow-card-title">{item.characterName}</strong>
                          </div>
                          <div className="lore-card-actions">
                            <button
                              type="button"
                              className="icon-btn-xs"
                              title="编辑"
                              onClick={() => setEditingId(item.id)}
                            >
                              <Edit3 size={11} />
                            </button>
                            <button
                              type="button"
                              className="icon-btn-xs"
                              title="删除"
                              onClick={() => handleDeleteItem(item.id)}
                            >
                              <Trash2 size={11} />
                            </button>
                          </div>
                        </div>

                        <p className="flow-card-text">{item.status}</p>

                        <div className="state-meta-stack">
                          {item.location && (
                            <span className="state-meta-line">
                              <MapPin size={11} /> 位置：{item.location}
                            </span>
                          )}
                          {item.inventory && (
                            <span className="state-meta-line">
                              <Briefcase size={11} /> 物品：{item.inventory}
                            </span>
                          )}
                          {item.goalOrMental && (
                            <span className="state-meta-line">
                              <Target size={11} /> 目标：{item.goalOrMental}
                            </span>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <div className="rag-panel">
          <div className="rag-stats-banner">
            <Database size={13} />
            <span>
              本地离线全文索引已就绪：已覆盖 {ragStats?.indexedChapters ?? 0} 章 /{' '}
              {(ragStats?.passageCount ?? 0).toLocaleString()} 个语义片段（续写时自动检索召回早期原文）
            </span>
          </div>

          <div className="search-box">
            <Search size={13} />
            <input
              type="text"
              value={ragQuery}
              onChange={(e) => setRagQuery(e.target.value)}
              placeholder="输入物品、人名、誓言、地名或剧情线索检索全书原文…"
            />
          </div>

          {ragQuery.trim().length < 2 ? (
            <div className="empty-box">
              <Database size={22} />
              <p>随时秒查几十万字前文细节</p>
              <span>
                无需联网或外部服务，支持模糊短语检索。在「AI 续写」中勾选「历史原文召回」后，模型写到第 100 章也能自动找回早期原句呼应伏笔。
              </span>
            </div>
          ) : ragHits.length === 0 ? (
            <div className="empty-box">
              <p>未检索到匹配的历史片段</p>
              <span>可换用更短的关键词（如角色名、地名或道具名）试试。</span>
            </div>
          ) : (
            <div className="rag-hit-list">
              {ragHits.map((hit) => (
                <div key={hit.passage.id} className="rag-hit-card">
                  <div className="flow-card-head">
                    <strong className="flow-card-title">{hit.passage.title}</strong>
                    <div className="lore-card-actions">
                      <span className="flow-word-badge">
                        相关度 {hit.score.toFixed(1)}
                      </span>
                      {hit.passage.chapterId && (
                        <button
                          type="button"
                          className="flow-jump-pill"
                          onClick={() => onSelectChapter(hit.passage.chapterId!)}
                        >
                          跳转本章
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="rag-excerpt">{hit.passage.excerpt}</p>
                  {hit.matchedTerms.length > 0 && (
                    <div className="flow-chip-row">
                      {hit.matchedTerms.map((t) => (
                        <span key={t} className="flow-hook-chip">
                          {t}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
