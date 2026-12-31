import { useMemo, useState } from 'react';
import {
  Check,
  Edit3,
  Loader2,
  Maximize2,
  Network,
  Plus,
  Search,
  Sparkles,
  Square,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  CharacterRelation,
  ProjectData,
  RelationAttitude,
} from '../types/models';
import { AutoResizeTextarea } from './AutoResizeTextarea';

interface CharacterRelationGraphProps {
  project: ProjectData;
  expanded?: boolean;
  generating: boolean;
  stage?: string;
  errorMsg: string | null;
  onGenerateRelations: (expandMissing?: boolean) => void;
  onStopGenerate: () => void;
  onUpdateRelations: (next: CharacterRelation[]) => void;
  onShowToast: (msg: string) => void;
  onRequestExpand?: () => void;
}

const ATTITUDE_META: Record<
  RelationAttitude,
  { label: string; color: string; bg: string }
> = {
  ally: { label: '盟友/信任', color: '#10b981', bg: 'rgba(16, 185, 129, 0.16)' },
  hostile: { label: '敌对/冲突', color: '#ef4444', bg: 'rgba(239, 68, 68, 0.16)' },
  complex: { label: '博弈/复杂', color: '#f59e0b', bg: 'rgba(245, 158, 11, 0.16)' },
  romantic: { label: '情感/羁绊', color: '#ec4899', bg: 'rgba(236, 72, 153, 0.16)' },
  neutral: { label: '中立/往来', color: '#94a3b8', bg: 'rgba(148, 163, 184, 0.16)' },
};

const ATTITUDE_ORDER: RelationAttitude[] = [
  'ally',
  'complex',
  'hostile',
  'romantic',
  'neutral',
];

export function CharacterRelationGraph({
  project,
  expanded = false,
  generating,
  stage,
  errorMsg,
  onGenerateRelations,
  onStopGenerate,
  onUpdateRelations,
  onShowToast,
  onRequestExpand,
}: CharacterRelationGraphProps) {
  const [selectedChar, setSelectedChar] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [attitudeFilter, setAttitudeFilter] = useState<'all' | RelationAttitude>('all');
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [draftSource, setDraftSource] = useState('');
  const [draftTarget, setDraftTarget] = useState('');
  const [draftLabel, setDraftLabel] = useState('');
  const [draftAttitude, setDraftAttitude] = useState<RelationAttitude>('complex');
  const [draftRange, setDraftRange] = useState('');
  const [draftDetail, setDraftDetail] = useState('');

  const relations = project.relations ?? [];

  const loreByName = useMemo(() => {
    const map = new Map<string, { description: string; mentions?: number }>();
    for (const l of project.lore) {
      if (l.category === 'character') {
        map.set(l.name.trim(), { description: l.description, mentions: l.mentions });
      }
    }
    return map;
  }, [project.lore]);

  // Rank ALL characters by connection degree + mentions; use dual concentric rings so 16–28 nodes fit cleanly!
  // When a character is selected, ALWAYS focus the SVG around that character and ALL their neighbors!
  const graphData = useMemo(() => {
    const degreeMap = new Map<string, number>();
    for (const r of relations) {
      degreeMap.set(r.source, (degreeMap.get(r.source) ?? 0) + 1);
      degreeMap.set(r.target, (degreeMap.get(r.target) ?? 0) + 1);
    }

    const sortedAllNames = Array.from(degreeMap.keys()).sort((a, b) => {
      const degDiff = (degreeMap.get(b) ?? 0) - (degreeMap.get(a) ?? 0);
      if (degDiff !== 0) return degDiff;
      return (loreByName.get(b)?.mentions ?? 0) - (loreByName.get(a)?.mentions ?? 0);
    });

    const maxNodes = expanded ? 28 : 16;
    let names: string[];

    if (selectedChar && degreeMap.has(selectedChar)) {
      const neighbors = new Set<string>();
      for (const r of relations) {
        if (r.source === selectedChar) neighbors.add(r.target);
        else if (r.target === selectedChar) neighbors.add(r.source);
      }
      const orderedNeighbors = Array.from(neighbors).sort(
        (a, b) => (degreeMap.get(b) ?? 0) - (degreeMap.get(a) ?? 0)
      );
      names = [selectedChar, ...orderedNeighbors].slice(0, maxNodes);
    } else {
      names = sortedAllNames.slice(0, maxNodes);
    }

    const width = expanded ? 760 : 360;
    const height = expanded ? 480 : 285;
    const cx = width / 2;
    const cy = height / 2;

    const nodes = names.map((name, idx) => {
      // Single center when focused on one character, or dual-protagonist center when overview has >= 10 nodes
      if (selectedChar) {
        if (idx === 0) {
          return { name, x: cx, y: cy, isCenter: true, degree: degreeMap.get(name) ?? 1 };
        }
        const rest = names.length - 1;
        const angle = ((idx - 1) / Math.max(1, rest)) * Math.PI * 2 - Math.PI / 2;
        const rx = expanded ? 275 : 134;
        const ry = expanded ? 175 : 104;
        return {
          name,
          x: cx + Math.cos(angle) * rx,
          y: cy + Math.sin(angle) * ry,
          isCenter: false,
          degree: degreeMap.get(name) ?? 1,
        };
      }

      const centerCount = names.length >= 8 ? 2 : 1;
      if (idx < centerCount) {
        const offsetX =
          centerCount === 2 ? (idx === 0 ? -(expanded ? 62 : 34) : expanded ? 62 : 34) : 0;
        return {
          name,
          x: cx + offsetX,
          y: cy,
          isCenter: true,
          degree: degreeMap.get(name) ?? 1,
        };
      }

      const remaining = names.length - centerCount;
      const innerCapacity = Math.min(remaining, expanded ? 10 : 7);
      const localIdx = idx - centerCount;

      if (localIdx < innerCapacity) {
        const angle = (localIdx / Math.max(1, innerCapacity)) * Math.PI * 2 - Math.PI / 2;
        const rx = expanded ? 195 : 102;
        const ry = expanded ? 122 : 78;
        return {
          name,
          x: cx + Math.cos(angle) * rx,
          y: cy + Math.sin(angle) * ry,
          isCenter: false,
          degree: degreeMap.get(name) ?? 1,
        };
      }

      const outerCount = remaining - innerCapacity;
      const outerIdx = localIdx - innerCapacity;
      const angle =
        ((outerIdx + 0.5) / Math.max(1, outerCount)) * Math.PI * 2 - Math.PI / 2;
      const rx = expanded ? 328 : 154;
      const ry = expanded ? 208 : 122;
      return {
        name,
        x: cx + Math.cos(angle) * rx,
        y: cy + Math.sin(angle) * ry,
        isCenter: false,
        degree: degreeMap.get(name) ?? 1,
      };
    });

    const nodeMap = new Map(nodes.map((n) => [n.name, n]));
    const visibleEdges = relations.filter(
      (r) =>
        nodeMap.has(r.source) &&
        nodeMap.has(r.target) &&
        (attitudeFilter === 'all' || r.attitude === attitudeFilter)
    );

    return { nodes, nodeMap, visibleEdges, width, height, totalChars: sortedAllNames.length, allNames: sortedAllNames };
  }, [relations, loreByName, expanded, attitudeFilter, selectedChar]);

  const filteredRelations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return relations.filter((r) => {
      if (attitudeFilter !== 'all' && r.attitude !== attitudeFilter) return false;
      if (selectedChar && r.source !== selectedChar && r.target !== selectedChar) {
        return false;
      }
      if (
        q &&
        !r.source.toLowerCase().includes(q) &&
        !r.target.toLowerCase().includes(q) &&
        !r.label.toLowerCase().includes(q) &&
        !r.detail.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [relations, attitudeFilter, selectedChar, searchQuery]);

  const handleAddManual = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draftSource.trim() || !draftTarget.trim()) return;
    const now = new Date().toISOString();
    const entry: CharacterRelation = {
      id: `rel-${Date.now().toString(36)}`,
      source: draftSource.trim(),
      target: draftTarget.trim(),
      label: draftLabel.trim() || '关联',
      attitude: draftAttitude,
      chapterRange: draftRange.trim() || undefined,
      detail: draftDetail.trim() || draftLabel.trim() || '人物关系说明',
      updatedAt: now,
    };
    onUpdateRelations([entry, ...relations]);
    setDraftSource('');
    setDraftTarget('');
    setDraftLabel('');
    setDraftRange('');
    setDraftDetail('');
    setAdding(false);
    onShowToast(`已添加关系：${entry.source} ⇄ ${entry.target}`);
  };

  const handleUpdateRel = (id: string, patch: Partial<CharacterRelation>) => {
    const now = new Date().toISOString();
    onUpdateRelations(
      relations.map((r) => (r.id === id ? { ...r, ...patch, updatedAt: now } : r))
    );
  };

  const handleDeleteRel = (id: string) => {
    onUpdateRelations(relations.filter((r) => r.id !== id));
    if (editingId === id) setEditingId(null);
  };

  return (
    <div className={`relation-panel ${expanded ? 'relation-panel-expanded' : ''}`}>
      <div className="plot-flow-topbar">
        <div className="plot-flow-summary">
          <Network size={14} />
          <span>
            {graphData.totalChars} 人入网 · {relations.length} 条关系
          </span>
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
            <>
              <button
                type="button"
                className="btn-primary-sm"
                onClick={() => onGenerateRelations(false)}
                title="结合全书人物与最新剧情提炼/更新关系网（切页或切书均在后台持续运行）"
              >
                <Sparkles size={12} />
                <span>{relations.length > 0 ? '更新' : 'AI 提炼'}</span>
              </button>
              {relations.length > 0 && (
                <button
                  type="button"
                  className="btn-secondary-sm"
                  onClick={() => onGenerateRelations(true)}
                  title="专门补齐尚未入网的中后期人物及配角之间的关系连线"
                >
                  <UserPlus size={12} />
                  <span>扩网</span>
                </button>
              )}
            </>
          )}
          <button
            type="button"
            className="btn-ghost-sm"
            onClick={() => setAdding((v) => !v)}
            title="手动添加人物关系连线"
          >
            <Plus size={12} />
          </button>
          {!expanded && onRequestExpand && (
            <button
              type="button"
              className="btn-ghost-sm"
              onClick={onRequestExpand}
              title="大屏查看交互式动态角色关系网（最多同屏展示 28 位人物）"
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
            <span>{stage || '正在结合人物卡与最新剧情分析角色立场与动态关系变化…'}</span>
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
              value={draftSource}
              onChange={(e) => setDraftSource(e.target.value)}
              placeholder="人物 A"
            />
            <input
              type="text"
              className="text-input-sm"
              value={draftTarget}
              onChange={(e) => setDraftTarget(e.target.value)}
              placeholder="人物 B"
            />
          </div>
          <div className="flow-form-row">
            <input
              type="text"
              className="text-input-sm"
              value={draftLabel}
              onChange={(e) => setDraftLabel(e.target.value)}
              placeholder="关系标签（如：亦师亦友 / 暗中试探）"
            />
            <select
              className="mini-select"
              value={draftAttitude}
              onChange={(e) => setDraftAttitude(e.target.value as RelationAttitude)}
              aria-label="关系倾向"
            >
              {ATTITUDE_ORDER.map((att) => (
                <option key={att} value={att}>
                  {ATTITUDE_META[att].label}
                </option>
              ))}
            </select>
          </div>
          <input
            type="text"
            className="text-input-sm"
            value={draftRange}
            onChange={(e) => setDraftRange(e.target.value)}
            placeholder="演变阶段（可选，如：第 46~48 章）"
          />
          <AutoResizeTextarea
            className="textarea-input-sm"
            minRows={2}
            maxHeight={160}
            expandTitle="编辑人物关系说明"
            value={draftDetail}
            onChange={(e) => setDraftDetail(e.target.value)}
            placeholder="描述两人当前互动张力、利益纠葛或最新变化…"
          />
          <div className="ref-add-actions">
            <button type="button" className="btn-ghost-sm" onClick={() => setAdding(false)}>
              取消
            </button>
            <button type="submit" className="btn-primary-sm">
              保存连线
            </button>
          </div>
        </form>
      )}

      {relations.length === 0 ? (
        <div className="empty-box">
          <Network size={24} />
          <p>尚未建立动态角色关系网</p>
          <span>
            点击上方「AI 提炼关系网」，系统会结合人物设定与最新章节自动绘制核心人物图谱，并在后续续写时自动注入人物立场与暗流，防止人设 OOC。
          </span>
          <button
            type="button"
            className="btn-primary-sm"
            disabled={generating}
            onClick={() => onGenerateRelations(false)}
          >
            <Sparkles size={12} />
            <span>立即提炼动态角色关系网</span>
          </button>
        </div>
      ) : (
        <>
          {/* Search & quick-focus character picker */}
          <div className="flow-form-row">
            <div className="search-box">
              <Search size={12} />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="搜人物名或关系关键词…"
              />
            </div>
            <select
              className="mini-select"
              value={selectedChar ?? ''}
              onChange={(e) => setSelectedChar(e.target.value || null)}
              aria-label="聚焦查看指定人物的关系子网"
            >
              <option value="">全局视角 ({graphData.totalChars}人)</option>
              {graphData.allNames.map((name) => (
                <option key={name} value={name}>
                  聚焦：{name}
                </option>
              ))}
            </select>
          </div>

          {/* Interactive SVG Network Graph */}
          <div className="relation-svg-card">
            <svg
              className="relation-svg"
              viewBox={`0 0 ${graphData.width} ${graphData.height}`}
              role="img"
              aria-label="动态角色关系图谱"
            >
              {graphData.visibleEdges.map((edge, i) => {
                const a = graphData.nodeMap.get(edge.source);
                const b = graphData.nodeMap.get(edge.target);
                if (!a || !b) return null;

                const isHighlighted =
                  !selectedChar ||
                  edge.source === selectedChar ||
                  edge.target === selectedChar;
                const meta = ATTITUDE_META[edge.attitude];
                const mx = (a.x + b.x) / 2;
                const my = (a.y + b.y) / 2;
                // Subtle arc offset so parallel/crossing edges stay clear
                const dx = b.x - a.x;
                const dy = b.y - a.y;
                const bend = (i % 2 === 0 ? 1 : -1) * 14;
                const len = Math.max(1, Math.hypot(dx, dy));
                const qx = mx - (dy / len) * bend;
                const qy = my + (dx / len) * bend;
                const showLabel =
                  expanded ||
                  (selectedChar !== null && isHighlighted) ||
                  graphData.visibleEdges.length <= 7;

                return (
                  <g
                    key={edge.id}
                    opacity={isHighlighted ? 0.92 : 0.16}
                    style={{ transition: 'opacity 0.18s ease' }}
                  >
                    <path
                      d={`M ${a.x} ${a.y} Q ${qx} ${qy} ${b.x} ${b.y}`}
                      fill="none"
                      stroke={meta.color}
                      strokeWidth={isHighlighted && selectedChar ? 2.2 : 1.5}
                      strokeDasharray={edge.attitude === 'complex' ? '4 3' : undefined}
                    />
                    {showLabel && (
                      <text
                        x={qx}
                        y={qy - 3}
                        textAnchor="middle"
                        className="rel-edge-label"
                        fill={meta.color}
                      >
                        {edge.label.slice(0, expanded ? 10 : 6)}
                      </text>
                    )}
                  </g>
                );
              })}

              {graphData.nodes.map((node) => {
                const isSelected = selectedChar === node.name;
                const isConnected =
                  !selectedChar ||
                  isSelected ||
                  graphData.visibleEdges.some(
                    (e) =>
                      (e.source === selectedChar && e.target === node.name) ||
                      (e.target === selectedChar && e.source === node.name)
                  );
                const radius = node.isCenter
                  ? expanded
                    ? 28
                    : 22
                  : expanded
                    ? 22
                    : 17;

                return (
                  <g
                    key={node.name}
                    transform={`translate(${node.x}, ${node.y})`}
                    className="rel-node-group"
                    opacity={isConnected ? 1 : 0.28}
                    onClick={() =>
                      setSelectedChar((prev) => (prev === node.name ? null : node.name))
                    }
                  >
                    <circle
                      r={radius}
                      className={`rel-node-circle ${node.isCenter ? 'is-center' : ''} ${
                        isSelected ? 'is-selected' : ''
                      }`}
                    />
                    <text y={4} textAnchor="middle" className="rel-node-text">
                      {node.name.length > 4 ? node.name.slice(0, 4) : node.name}
                    </text>
                  </g>
                );
              })}
            </svg>

            <div className="relation-legend-row">
              <button
                type="button"
                className={`filter-pill ${attitudeFilter === 'all' ? 'active' : ''}`}
                onClick={() => setAttitudeFilter('all')}
              >
                全部 ({relations.length})
              </button>
              {ATTITUDE_ORDER.map((att) => {
                const count = relations.filter((r) => r.attitude === att).length;
                if (count === 0) return null;
                return (
                  <button
                    key={att}
                    type="button"
                    className={`filter-pill ${attitudeFilter === att ? 'active' : ''}`}
                    onClick={() => setAttitudeFilter(att)}
                  >
                    <span
                      className="legend-dot"
                      style={{ backgroundColor: ATTITUDE_META[att].color }}
                    />
                    {ATTITUDE_META[att].label.split('/')[0]} ({count})
                  </button>
                );
              })}
              {selectedChar && (
                <button
                  type="button"
                  className="filter-pill active"
                  onClick={() => setSelectedChar(null)}
                >
                  已聚焦：{selectedChar} <X size={10} />
                </button>
              )}
            </div>
          </div>

          {selectedChar && loreByName.get(selectedChar) && (
            <div className="rel-focus-card">
              <strong>{selectedChar} · 人物卡速览</strong>
              <p>{loreByName.get(selectedChar)?.description}</p>
            </div>
          )}

          {/* Dynamic Relationship Cards */}
          <div className="relation-card-list">
            {filteredRelations.map((rel) => {
              const meta = ATTITUDE_META[rel.attitude];
              const isEditing = editingId === rel.id;
              return (
                <div key={rel.id} className="relation-card">
                  {isEditing ? (
                    <>
                      <div className="flow-form-row">
                        <input
                          type="text"
                          className="text-input-sm"
                          value={rel.label}
                          onChange={(e) => handleUpdateRel(rel.id, { label: e.target.value })}
                          placeholder="关系标签"
                        />
                        <select
                          className="mini-select"
                          value={rel.attitude}
                          onChange={(e) =>
                            handleUpdateRel(rel.id, {
                              attitude: e.target.value as RelationAttitude,
                            })
                          }
                        >
                          {ATTITUDE_ORDER.map((att) => (
                            <option key={att} value={att}>
                              {ATTITUDE_META[att].label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <input
                        type="text"
                        className="text-input-sm"
                        value={rel.chapterRange ?? ''}
                        onChange={(e) =>
                          handleUpdateRel(rel.id, { chapterRange: e.target.value })
                        }
                        placeholder="演变阶段（如：第 46~48 章）"
                      />
                      <AutoResizeTextarea
                        className="textarea-input-sm"
                        minRows={2}
                        maxHeight={160}
                        expandTitle={`编辑关系说明 · ${rel.source} ↔ ${rel.target}`}
                        value={rel.detail}
                        onChange={(e) => handleUpdateRel(rel.id, { detail: e.target.value })}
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
                          <button
                            type="button"
                            className="rel-char-link"
                            onClick={() => setSelectedChar(rel.source)}
                          >
                            {rel.source}
                          </button>
                          <span className="rel-arrow">⇄</span>
                          <button
                            type="button"
                            className="rel-char-link"
                            onClick={() => setSelectedChar(rel.target)}
                          >
                            {rel.target}
                          </button>
                          <span
                            className="rel-badge"
                            style={{ color: meta.color, backgroundColor: meta.bg }}
                          >
                            {rel.label}
                          </span>
                        </div>
                        <div className="lore-card-actions">
                          <button
                            type="button"
                            className="icon-btn-xs"
                            title="编辑关系"
                            onClick={() => setEditingId(rel.id)}
                          >
                            <Edit3 size={11} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn-xs"
                            title="删除关系"
                            onClick={() => handleDeleteRel(rel.id)}
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                      </div>
                      <p className="flow-card-text">{rel.detail}</p>
                      {rel.chapterRange && (
                        <span className="foreshadow-meta">演变阶段：{rel.chapterRange}</span>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
